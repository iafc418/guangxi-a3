import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { parseInvite, parseServer } from "../endpoint.js";
import { allowLan, applyServer, isNative, testServer } from "../socket.js";
import { NearbyRooms } from "../NearbyRooms.js";
import { hostOrigin } from "../hotspot.js";
import "../serverSettings.css";

function Scanner({ close }: { close: (text?: string, error?: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const callback = useRef(close);
  callback.current = close;
  useEffect(() => {
    const preview = video.current!;
    let stream: MediaStream | undefined;
    let timer = 0;
    let stopped = false;
    function stop() {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      preview.srcObject = null;
    }
    function finish(text?: string, error?: string) {
      if (stopped) return;
      stop();
      callback.current(text, error);
    }
    const hide = () => { if (document.hidden) finish(); };
    const cancel = () => finish();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", cancel);
    async function start() {
      const { default: jsQR } = await import("jsqr");
      if (stopped) return;
      const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (stopped) { camera.getTracks().forEach(track => track.stop()); return; }
      stream = camera;
      preview.srcObject = camera;
      await preview.play();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw Error();
      function frame() {
        if (stopped) return;
        try {
          const w = preview.videoWidth, h = preview.videoHeight;
          if (preview.readyState >= 2 && w && h) {
            const scale = Math.min(1, 850 / Math.max(w, h));
            canvas.width = Math.round(w * scale);
            canvas.height = Math.round(h * scale);
            ctx!.drawImage(preview, 0, 0, canvas.width, canvas.height);
            const image = ctx!.getImageData(0, 0, canvas.width, canvas.height);
            const qr = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
            if (qr) return finish(qr.data);
          }
          timer = window.setTimeout(frame, 150);
        } catch { finish(undefined, "图像识别失败，请重新扫码或手动输入。"); }
      }
      frame();
    }
    void start().catch(() => finish(undefined, "无法打开摄像头，请允许相机权限，或手动输入服务器和房间码。"));
    return () => {
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", cancel);
    };
  }, []);
  return <>
    <h2>扫描房间二维码</h2>
    <video muted playsInline ref={video} aria-label="扫描预览" />
    <button className="btn ghost" onClick={() => close()}>关闭相机</button>
  </>;
}

export function ServerSettings() {
  const navigate = useNavigate();
  const { search } = useLocation();
  const [scanning, setScanning] = useState(() => new URLSearchParams(search).get("scan") === "1");
  const [invite, setInvite] = useState<ReturnType<typeof parseInvite> | null>(null);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    function back(e: Event) {
      if (!scanning && !invite && !busy) return;
      e.preventDefault();
      controller.current?.abort();
      setBusy(false);
      setScanning(false);
      setInvite(null);
      setStatus("");
    }
    window.addEventListener("gx:back", back);
    return () => window.removeEventListener("gx:back", back);
  }, [scanning, invite, busy]);
  if (!isNative) return <Navigate to="/" replace />;
  if (hostOrigin) return <Navigate replace to="/hosting" />;

  function scanned(text?: string, error?: string) {
    setScanning(false);
    setStatus(error ?? "");
    if (text === undefined) return;
    try { setInvite(parseInvite(text, allowLan)); }
    catch (err) { setStatus((err as Error).message); }
  }
  async function connect(save: boolean) {
    if (busy) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    try {
      const target = invite?.origin ?? parseServer(input, allowLan);
      setBusy(true);
      setStatus("正在测试连接…");
      const ok = await testServer(target, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (!ok) { setStatus("无法连接，原设置未变。请检查服务器地址、端口、网络和证书。"); return; }
      if (save) applyServer(target, invite?.code);
      else setStatus("连接成功，尚未保存。");
    } catch (e) { if (!ctrl.signal.aborted) setStatus((e as Error).message); }
    finally { if (!ctrl.signal.aborted) setBusy(false); }
  }
  return <section className="card panel gx-server">
    {scanning ? <Scanner close={scanned} /> : invite ? <>
      <h2>确认房间邀请</h2>
      <p>{invite.origin.startsWith("http:") ? "来自局域网的邀请" : `来自 ${new URL(invite.origin).hostname.replace(/^\d+\.\d+\.\d+\.\d+$/, "游戏服务器")} 的邀请`}</p>
      <p>房间码：<strong>{invite.code}</strong></p>
      <p>请核对邀请来源。确认后将测试并保存此服务器，重新打开客户端的房间页。原服务器的凭证保留。</p>
      <button disabled={busy} className="btn primary" onClick={() => void connect(true)}>确认连接并打开房间</button>
      <button disabled={busy} className="btn ghost" onClick={() => { setInvite(null); setStatus(""); }}>取消</button>
    </> : <>
      <h2>联机设置</h2>
      <NearbyRooms paused={busy}/>
      <button disabled={busy} className="btn primary" onClick={() => navigate("/hosting")}>热点开房</button>
      <button disabled={busy} className="btn ghost" onClick={() => { setStatus(""); setScanning(true); }}>扫码加入</button>
      <details><summary>手动设置服务器</summary>
      <label className="field">服务器地址（WSS 自动转为 HTTPS）
        <input type="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={280} disabled={busy} value={input}
          placeholder="请输入服务器地址"
          onChange={e => { setInput(e.target.value); setStatus(""); }} />
      </label>
      <p className="muted">{allowLan ? "局域网测试可用私有 IPv4 的 HTTP 地址；公网必须用 HTTPS。" : "仅支持 HTTPS。"} 请只连接可信服务器。保存后将重新载入，原服务器的凭证保留。</p>
      <div className="btn-row">
        <button disabled={busy} className="btn ghost" onClick={() => void connect(false)}>测试连接</button>
        <button disabled={busy} className="btn primary" onClick={() => void connect(true)}>保存并连接</button>
      </div>
      </details>
      <button className="btn ghost" onClick={() => navigate("/", { replace: true })}>返回大厅</button>
    </>}
    {status && <p role="status">{status}</p>}
  </section>;
}
