import { useEffect, useRef, useState } from "react";
import { findRooms, hostOrigin } from "./hotspot.js";
import { allowLan, applyServer, isNative, loadSession, testServer } from "./socket.js";
import { getNickname, setNickname } from "./nickname.js";

type Invitation = Awaited<ReturnType<typeof findRooms>>[number];

export function NearbyRooms({ paused = false }: { paused?: boolean }) {
  if (!isNative || !allowLan || hostOrigin || paused || loadSession()) return null;
  return <Discovery/>;
}

function Discovery() {
  const [rooms, setRooms] = useState<Invitation[]>([]);
  const [ignored, setIgnored] = useState("");
  const [name, setName] = useState(getNickname);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [scanned, setScanned] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const signature = rooms.map(r => r.origin + "/" + r.code).join(",");
  const open = signature !== "" && signature !== ignored;

  useEffect(() => {
    if (joining) return;
    let done = false, scanning = false, timer = 0, misses = 0;
    async function scan() {
      if (done || document.hidden || scanning) return;
      clearTimeout(timer);
      scanning = true;
      const found = await findRooms().catch(() => []);
      scanning = false;
      if (done) return;
      setScanned(true);
      if (found.length) {
        misses = 0;
        setRooms(found.sort((a,b) => a.origin.localeCompare(b.origin) || a.code.localeCompare(b.code)));
      } else if (++misses >= 2) {
        setRooms([]);
        setIgnored("");
      }
      timer = window.setTimeout(scan, 2500);
    }
    const wake = () => void scan();
    wake();
    window.addEventListener("gx:resume", wake);
    window.addEventListener("online", wake);
    return () => {
      done = true;
      clearTimeout(timer);
      window.removeEventListener("gx:resume", wake);
      window.removeEventListener("online", wake);
    };
  }, [joining]);

  function dismiss() {
    controller.current?.abort();
    setJoining(false);
    setIgnored(signature);
    setError("");
  }
  useEffect(() => {
    if (!open) return;
    setName(getNickname());
    setError("");
    const back = (event: Event) => { event.preventDefault(); dismiss(); };
    window.addEventListener("gx:back", back);
    return () => {
      window.removeEventListener("gx:back", back);
      controller.current?.abort();
    };
  }, [open, signature]);

  async function join(room: Invitation) {
    if (joining || !name.trim()) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    setJoining(true);
    setError("");
    try {
      const reachable = await testServer(room.origin, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (!reachable) throw Error();
      setNickname(name.trim());
      applyServer(room.origin, room.code, true);
    } catch {
      if (!ctrl.signal.aborted) {
        setError("房间暂时无法连接，请检查热点或扫码加入。");
        setJoining(false);
      }
    }
  }

  if (!open) return rooms.length
    ? <button className="btn ghost nearby-reopen" onClick={() => setIgnored("")}>查看附近房间（{rooms.length}）</button>
    : <p className="discovery-status" role="status"><i/>{scanned ? "正在查找同一热点的房间" : "正在查找附近房间…"}</p>;
  return <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) dismiss(); }}>
    <div className="modal card nearby" role="dialog" aria-modal="true" aria-label="发现附近房间">
      <h2>发现附近房间</h2>
      <p className="muted small">请核对好友的房间码</p>
      <label className="field">你的昵称
        <input value={name} maxLength={12} placeholder="输入昵称即可加入" disabled={joining}
          onChange={e => setName(e.target.value)}/>
      </label>
      {rooms.map(room => <div key={room.origin + room.code} className="nearby-invite">
        <strong className="room-code">{room.code}</strong>
        <button className="btn primary" disabled={joining || !name.trim()} onClick={() => void join(room)}>
          {joining ? "连接中…" : "加入房间"}
        </button>
      </div>)}
      {error && <p className="err" role="alert">{error}</p>}
      <button className="btn ghost" onClick={dismiss}>{joining ? "取消连接" : "暂不加入"}</button>
    </div>
  </div>;
}
