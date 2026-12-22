import { useEffect, useState } from "react";
import { App as NativeApp } from "@capacitor/app";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { hostOrigin } from "./hotspot.js";
import { Hosting } from "./pages/Hosting.js";
import { Lobby } from "./pages/Lobby.js";
import { Room } from "./pages/Room.js";
import { Rules } from "./pages/Rules.js";
import { ServerSettings } from "./pages/ServerSettings.js";
import { getSocket, isNative, on, serverOrigin } from "./socket.js";
import { GameMenu } from "./components/GameMenu.js";
import { audio } from "./audio.js";
import { handleGameEvent } from "./audioEvents.js";

export default function App() {
  const [connected, setConnected] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const home = pathname === "/";

  useEffect(() => {
    if (!serverOrigin) return;
    const socket = getSocket();
    setConnected(socket.connected);
    const up = on("connect", () => { setConnected(true); audio.resumeOnForeground(); });
    const down = on("disconnect", () => setConnected(false));
    const events = on<{ events: Record<string, unknown>[] }>("game:event", payload => {
      if (!Array.isArray(payload?.events)) return;
      for (const event of payload.events) if (event && typeof event === "object") handleGameEvent(event);
    });
    return () => { up(); down(); events(); };
  }, []);

  useEffect(() => {
    // On touch screens pointerup may be the first gesture the WebView considers active.
    const unlock = () => { if (!audio.isUnlocked) audio.unlock(); };
    const foreground = () => {
      if (document.hidden) return;
      audio.resumeOnForeground();
      if (serverOrigin && !getSocket().connected) getSocket().connect();
      window.dispatchEvent(new Event("gx:resume"));
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("pointerup", unlock, { passive: true });
    document.addEventListener("visibilitychange", foreground);
    const native = isNative ? [
      NativeApp.addListener("appStateChange", ({ isActive }) => { if (isActive) foreground(); }),
      NativeApp.addListener("backButton", () => {
        if (!window.dispatchEvent(new CustomEvent("gx:back", { cancelable: true }))) return;
        if (location.pathname === "/") {
          if (!hostOrigin || window.confirm("主机需要保持前台，切到后台可能中断所有人的对局。仍要切到后台吗？")) void NativeApp.minimizeApp();
        } else navigate("/", { replace: true });
      }),
    ] : [];
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("pointerup", unlock);
      document.removeEventListener("visibilitychange", foreground);
      for (const listener of native) void listener.then(h => h.remove());
    };
  }, [navigate]);

  return (
    <div className={home ? "app at-home" : "app"}>
      <GameMenu home={home} connected={connected}/>
      <main>
        <Routes>
          <Route path="/" element={<Lobby />} />
          <Route path="/room/:code" element={serverOrigin ? <Room /> : <Navigate replace to="/" />} />
          <Route path="/server" element={<ServerSettings />} />
          <Route path="/hosting" element={<Hosting />} />
          <Route path="/rules" element={<Rules />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
