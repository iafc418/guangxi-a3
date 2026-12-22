import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ackError, getSocket, loadSession, on, request, saveSession, serverOrigin, takeJoinRequest } from "../socket.js";
import { validRoomCode } from "../endpoint.js";
import { getNickname, setNickname, subscribeNickname } from "../nickname.js";
import { Avatar, Glyph } from "../components/Glyph.js";
import { RoomCode } from "../RoomCode.js";
import type { AnyView, PlayerView } from "../types.js";
import { Table } from "./Table.js";
import { RoomLanPanel } from "./RoomLanPanel.js";
import { setCurrentSeat } from "../audioEvents.js";

/**
 * 房间页：负责会话恢复（resume/localStorage）与 room:state 订阅；
 * 等待阶段渲染房间/准备界面，开局后交给牌桌（Table）。
 */
export function Room() {
  const code = useParams().code ?? "";
  const navigate = useNavigate();
  if (!validRoomCode(code)) return <div className="card panel">无效房间码。<button className="btn ghost" onClick={() => navigate("/")}>返回大厅</button></div>;
  return <RoomSession key={code} code={code} />;
}

function RoomSession({ code }: { code: string }) {
  const navigate = useNavigate();
  const [view, setView] = useState<AnyView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [myName, setLocalName] = useState(getNickname);
  const [busy, setBusy] = useState(false);
  const spectator = useRef("");
  useEffect(() => subscribeNickname(setLocalName), []);

  useEffect(() => {
    const socket = getSocket();
    let active = true;
    let pendingId: string | undefined;
    const offState = on<AnyView>("room:state", v => {
      if (v.roomCode !== code) return;
      setView(v);
      setError(null);
      setConnected(true);
      setCurrentSeat("spectator" in v.you ? null : v.you.seat);
    });
    async function restore() {
      const id = socket.id;
      if (!active || !socket.connected || !id || id === pendingId) return;
      const saved = loadSession();
      const join = takeJoinRequest(code);
      if (join && !saved && getNickname().trim()) {
        pendingId = id;
        setConnected(true);
        setBusy(true);
        const res = await request("room:join", { code, name: getNickname().trim() });
        if (!active || id !== socket.id) return;
        pendingId = undefined;
        setBusy(false);
        if (!res.ok) setError(ackError(res));
        return;
      }
      if (saved?.roomCode !== code && !spectator.current) { setConnected(true); return; }
      pendingId = id;
      const res = saved?.roomCode === code
        ? await request("room:resume", { code, playerId: saved.playerId, resumeToken: saved.resumeToken })
        : await request("room:spectate", { code, name: spectator.current });
      if (!active || id !== socket.id) return;
      pendingId = undefined;
      if (!res.ok) {
        if (saved && ["INVALID_RESUME", "ROOM_NOT_FOUND"].includes(res.code) && loadSession()?.resumeToken === saved.resumeToken) saveSession(null);
        setView(null);
        setError(ackError(res));
        setConnected(socket.connected);
      }
    }
    const offConn = on("connect", restore);
    const offDisc = on("disconnect", () => { setConnected(false); setBusy(false); pendingId = undefined; });
    const offError = on("connect_error", () => setError("服务器暂时不可达，正在重试…"));
    // Foreground refreshes the authoritative snapshot even if the socket still appears open.
    const foreground = () => { if (!document.hidden && !spectator.current) void restore(); };
    window.addEventListener("gx:resume", foreground);
    document.addEventListener("visibilitychange", foreground);
    queueMicrotask(() => void restore());
    return () => {
      active = false;
      offState(); offConn(); offDisc(); offError();
      window.removeEventListener("gx:resume", foreground);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [code]);

  async function enter(watch: boolean) {
    if (busy || loadSession()) return;
    const name = myName.trim() || "观众";
    setBusy(true);
    const res = await request(watch ? "room:spectate" : "room:join", { code, name });
    if (!res.ok) setError(ackError(res));
    else if (watch) spectator.current = name;
    setBusy(false);
  }

  if (!view) {
    const saved = loadSession();
    return <div className="card panel center narrow">
      <h2>进入房间 <span className="room-code">{code}</span></h2>
      {!connected && serverOrigin && <p>正在连接服务器…</p>}
      {error && <p className="err">{error}</p>}
      {saved ? saved.roomCode === code ? (
        error ? <button className="btn ghost" onClick={() => {
          const socket = getSocket();
          if (!socket.connected) socket.connect();
          else window.dispatchEvent(new Event("gx:resume"));
        }}>重试恢复</button> : <p>正在恢复会话…</p>
      ) : <p>你仍有房间 {saved.roomCode} 的会话，请先在大厅返回或离开该房间。</p> : <>
        <label className="field">昵称<input value={myName} maxLength={12} placeholder="请输入昵称" onChange={e => setNickname(e.target.value)} /></label>
        <div className="btn-row">
          <button className="btn primary" disabled={!connected || busy || !myName.trim()} onClick={() => void enter(false)}>作为玩家加入</button>
          <button className="btn ghost" disabled={!connected || busy} onClick={() => void enter(true)}>观战</button>
        </div>
      </>}
      <button className="btn ghost" onClick={() => navigate("/")}>返回大厅</button>
    </div>;
  }

  // 开局后显示牌桌
  if (view.round) {
    return <Table view={view} setView={setView} toast={toast} setToast={setToast} connected={connected} />;
  }

  const isPlayer = !("spectator" in view.you);
  const me = isPlayer ? view.players.find((p) => p && p.playerId === (view as PlayerView).you.playerId) : null;

  return (
    <RoomLobby
      view={view}
      me={me ?? null}
      connected={connected}
      toast={toast}
      setToast={setToast}
    />
  );
}

function RoomLobby(props: {
  view: AnyView;
  me: PlayerView["players"][number];
  connected: boolean;
  toast: string | null;
  setToast: (v: string | null) => void;
}) {
  const { view, me, connected, toast, setToast } = props;
  const navigate = useNavigate();
  const isPlayer = !("spectator" in view.you);
  const isHost = isPlayer && (view as PlayerView).you.seat === view.hostSeat;
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (event: string, payload: unknown, onOk?: () => void) => {
    if (busy) return;
    setBusy(true);
    setToast(null);
    const res = await request(event, payload);
    setBusy(false);
    if (!res.ok) setToast(ackError(res));
    else onOk?.();
  }, [busy, setToast]);

  const doReady = (ready: boolean) => run("room:ready", { ready });
  const doStart = () => run("room:start", {});
  const doLeave = () => run("room:leave", {}, () => {
    saveSession(null);
    navigate("/");
  });

  const seated = view.players.filter(Boolean).length;
  const ready = view.players.filter(p => p?.ready).length;
  const allReady = view.players.every((p) => p && p.ready);
  const full = view.players.every((p) => p !== null);
  const canStart = isHost && full && allReady;
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(timer);
  }, [toast, setToast]);

  return (
    <div className="lobby-room">
      <div className="room-head">
        <div>
          <h2><span>房间码</span><RoomCode code={view.roomCode}/></h2>
          <span className="waiting-link"><i className={`connection-dot ${connected ? "online" : ""}`}/>{connected ? "已连接" : "重连中…"}</span>
        </div>
        {isPlayer ? <button disabled={busy} className="btn ghost danger" onClick={doLeave}>离开</button> :
          <button className="btn ghost" onClick={() => navigate("/")}>返回大厅</button>}
      </div>

      <div className="room-actions">
        <span aria-live="polite">入座 <b>{seated}/4</b><i/>已准备 <b>{ready}/4</b></span>
        {isHost && !full && <button className="btn ghost" disabled={busy || !connected} onClick={() => run("room:addBot", {})}>
          <Glyph name="bot" size={18}/>添加人机
        </button>}
      </div>
      <div className="seat-grid">
        {view.players.map((p, seatIdx) => (
          <div key={seatIdx} className={`seat-card ${p ? "occupied" : "empty"} ${me?.seat === seatIdx ? "me" : ""}`}>
            <div className="seat-num">{seatIdx + 1} 号位</div>
            {p ? <>
              <span className="seat-owner">{p.isBot ? "人机" : view.hostSeat === seatIdx ? "房主" : ""}</span>
              <Avatar name={p.name} bot={p.isBot} seat={seatIdx}/>
              <div className="seat-name"><span title={p.name}>{p.name}</span>{p.seat === me?.seat && <em>我</em>}</div>
              <div className="seat-badges">
                {!p.connected && !p.isBot ? <span className="disconnected">掉线</span> : p.ready ?
                  <span className="ready"><Glyph name="check" size={14}/>已准备</span> : <span>未准备</span>}
                {isHost && p.isBot && <button className="remove-bot" disabled={busy || !connected} aria-label={`移除${p.name}`}
                  onClick={() => run("room:removeBot", { seat: p.seat })}>移除</button>}
              </div>
            </> : <>
              <span className="player-avatar vacant"><Glyph name="person"/></span>
              <div className="seat-name muted">等待加入</div>
            </>}
          </div>
        ))}
      </div>

      <div className="room-footer">
        {isPlayer ? (
          <div className="btn-row">
            <button className={`btn ${me?.ready ? "ghost" : "primary"}`} disabled={busy || !connected} onClick={() => doReady(!me?.ready)}>
              {me?.ready ? "取消准备" : "准备"}
            </button>
            {isHost && <button className="btn primary" disabled={!canStart || busy || !connected} onClick={doStart} title={canStart ? "" : "4 人准备后即可开局"}>
              开始对局
            </button>}
          </div>
        ) : <div className="muted">正在观战 · 开局后自动进入牌桌</div>}
      </div>

      {isHost && <RoomLanPanel roomCode={view.roomCode} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
