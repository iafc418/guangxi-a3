import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ackError, isNative, serverOrigin, loadSession, request, saveSession } from "../socket.js";
import { hostOrigin } from "../hotspot.js";
import { validRoomCode } from "../endpoint.js";
import { getNickname, setNickname, subscribeNickname } from "../nickname.js";
import type { PlayerView } from "../types.js";
import { NearbyRooms } from "../NearbyRooms.js";
import { Glyph } from "../components/Glyph.js";
import { Wordmark } from "../components/Wordmark.js";

export function Lobby() {
  const navigate = useNavigate();
  const [nickname, setLocalName] = useState(getNickname);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = loadSession();
  const nameField = useRef<HTMLInputElement>(null);

  useEffect(() => subscribeNickname(setLocalName), []);

  const enter = useCallback(async (room?: string) => {
    if (busy) return;
    if (!serverOrigin) return navigate("/server");
    if (room !== undefined && !validRoomCode(room)) return setError("请输入 4 位数字房间码");
    const previous = loadSession();
    if (previous) {
      if (room === previous.roomCode) return navigate(`/room/${room}`);
      return setError(`请先返回或离开房间 ${previous.roomCode}，以免丢失当前座位。`);
    }
    if (!nickname.trim()) {
      nameField.current?.focus();
      return setError("请先输入昵称");
    }
    setError(null);
    setBusy(true);
    const res = await request<{ roomCode: string }>(room ? "room:join" : "room:create", { code: room, name: nickname.trim() });
    setBusy(false);
    if (!res.ok) return setError(ackError(res));
    // The server emits session:info before its ack. Never navigate to an arbitrary response URL.
    if (validRoomCode(res.roomCode)) navigate(`/room/${res.roomCode}`);
  }, [busy, nickname, navigate]);
  const join = () => enter(code.trim());

  const leaveSaved = async () => {
    if (!saved || busy || !window.confirm(`确认离开房间 ${saved.roomCode}？`)) return;
    setBusy(true);
    setError(null);
    const resumed = await request("room:resume", { code: saved.roomCode, playerId: saved.playerId, resumeToken: saved.resumeToken });
    const res = resumed.ok ? await request("room:leave") : resumed;
    if (res.ok || res.code === "ROOM_NOT_FOUND" || res.code === "INVALID_RESUME") saveSession(null);
    else setError(ackError(res));
    setBusy(false);
  };

  return (
    <div className="lobby">
      <h1 className="lobby-title" aria-label="广西烟三"><Wordmark/></h1>
      <div className="lobby-controls">
        {saved ? (
          <div className="saved-session">
            <span>你在房间 <strong>{saved.roomCode}</strong></span>
            <button className="btn primary big" onClick={() => navigate(`/room/${saved.roomCode}`)} disabled={busy}><Glyph name="join"/>返回房间</button>
            <button className="btn ghost" disabled={busy} onClick={() => void leaveSaved()}>离开房间</button>
          </div>
        ) : <>
          <label className="topbar-nickname">
            <Glyph name="person" size={21}/>
            <input ref={nameField} value={nickname} maxLength={12} placeholder="请输入昵称" aria-label="昵称"
              autoComplete="nickname" enterKeyHint="done"
              onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
              onChange={e => { setNickname(e.target.value); setError(null); }} />
            <Glyph name="edit" size={16}/>
          </label>
          <button className="btn primary big create-btn" disabled={busy}
            onClick={() => serverOrigin ? void enter() : navigate("/hosting")}>
            <Glyph name="add" size={22}/>{serverOrigin ? "创建房间" : "热点开房"}
          </button>
          {serverOrigin && <div className="join-row">
            <input className="code-input" value={code} aria-label="4 位房间码" inputMode="numeric" enterKeyHint="go" maxLength={4}
              placeholder="4 位房间码" autoComplete="off"
              onChange={e => { setCode(e.target.value.replace(/\D/g, "")); setError(null); }}
              onKeyDown={e => { if (e.key === "Enter") void join(); }} />
            <button className="btn join-btn" disabled={busy || !validRoomCode(code)} onClick={() => void join()}>
              <Glyph name="join" size={19}/>加入房间
            </button>
          </div>}
          {isNative && !hostOrigin && <div className="lan-actions">
            {serverOrigin && <button className="btn ghost" onClick={() => navigate("/hosting")} disabled={busy}>
              <Glyph name="wifi" size={18}/>热点开房
            </button>}
            <button className="btn ghost" onClick={() => navigate("/server?scan=1")} disabled={busy}>
              <Glyph name="scan" size={19}/>扫码加入
            </button>
          </div>}
        </>}
        {error && <div className="lobby-error" role="alert">{error}</div>}
        {!error && hostOrigin && <p className="discovery-status">主机已开启，请保持游戏在前台</p>}
        <NearbyRooms paused={busy}/>
      </div>
      <small className="version">v0.1.10</small>
    </div>
  );
}

export type { PlayerView };
