import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { hostOrigin } from "../hotspot.js";
import { isNative, serverOrigin } from "../socket.js";
import { AudioSettingsPanel } from "../pages/AudioSettingsPanel.js";
import { Rules } from "../pages/Rules.js";
import { Glyph } from "./Glyph.js";

type Panel = "rules" | "audio";

export function GameDialog({ title, children, close }: { title: ReactNode; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const back = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    dialog.showModal();
    window.addEventListener("gx:back", back, true);
    window.addEventListener("gx:table-enter", close);
    return () => {
      window.removeEventListener("gx:back", back, true);
      window.removeEventListener("gx:table-enter", close);
      dialog.close();
    };
  }, [close]);
  return (
    <dialog ref={ref} className="game-dialog" aria-labelledby="menu-title" onCancel={close}
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="menu-inner">
        <div className="menu-heading">
          <h2 id="menu-title">{title}</h2>
          <button className="icon-close" aria-label="关闭" onClick={close}><Glyph name="close" size={23}/></button>
        </div>
        <div className="menu-content">{children}</div>
      </div>
    </dialog>
  );
}

export function GameMenu({ home, connected }: { home: boolean; connected: boolean }) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const navigate = useNavigate();
  const close = useCallback(() => setPanel(null), []);
  const { pathname } = useLocation();
  useEffect(() => setPanel(null), [pathname]);
  const status = hostOrigin ? "房间主机" : !serverOrigin ? "联机设置" : connected ? "已连接" : "连接中";
  return (
    <header className="topbar">
      {home ? isNative ? (
        <button className="nav-item server-link" onClick={() => navigate(hostOrigin ? "/hosting" : "/server")}>
          <Glyph name="wifi" size={18}/>{status}
        </button>
      ) : <span className="nav-item connection"><i className={connected ? "online" : ""}/>{status}</span>
      : <button className="brand" onClick={() => navigate("/")} aria-label="返回大厅">
        <Glyph name="back"/>广西烟三
      </button>}
      <nav aria-label="游戏菜单">
        <button className="nav-item audio-link" aria-expanded={panel === "audio"} aria-haspopup="dialog" onClick={() => setPanel("audio")}>
          <Glyph name="sound" size={17}/>声音
        </button>
        {pathname !== "/rules" && <button className="nav-item rules-link" aria-expanded={panel === "rules"} aria-haspopup="dialog" onClick={() => setPanel("rules")}>
          <Glyph name="book" size={17}/>规则
        </button>}
      </nav>
      {panel && <GameDialog close={close} title={<><Glyph name={panel === "rules" ? "book" : "sound"}/>{panel === "rules" ? "玩法规则" : "声音设置"}</>}>
        {panel === "rules" ? <Rules embedded/> : <AudioSettingsPanel/>}
      </GameDialog>}
    </header>
  );
}
