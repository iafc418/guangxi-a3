import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { hostOrigin, listAddresses, stopHosting } from "../hotspot.js";
import { ackError, createHostedRoom, isNative } from "../socket.js";
import { getNickname, setNickname } from "../nickname.js";
import { validateName } from "../../../server/src/text.js";
import { Glyph } from "../components/Glyph.js";
import "../serverSettings.css";

function priority({ iface, ip }: { iface: string; ip: string }) {
  if (/^(softap|swlan|ap|sap|wlan[1-9]|wifi_ap|bridge_ap)/i.test(iface)) return 3;
  if (ip === "192.168.43.1" || (/^wlan/i.test(iface) && ip.endsWith(".1"))) return 2;
  return /^wlan/i.test(iface) ? 1 : 0;
}

export function Hosting() {
  const navigate = useNavigate();
  const [addresses, setAddresses] = useState<Awaited<ReturnType<typeof listAddresses>>>([]);
  const [ip, setIp] = useState("");
  const [name, setName] = useState(getNickname);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!isNative || hostOrigin) return;
    let active = true;
    setStatus("正在查找可用网络…");
    setIp("");
    setAddresses([]);
    listAddresses().then(list => {
      if (!active) return;
      list.sort((a, b) => priority(b) - priority(a));
      setAddresses(list);
      setIp(list[0]?.ip ?? "");
      setStatus(list.length ? "" : "请打开个人热点或连接 Wi-Fi 后刷新。");
    }).catch(() => { if (active) setStatus("无法读取网络，请检查连接后重试。"); });
    return () => { active = false; };
  }, [refresh]);
  useEffect(() => {
    function back(event: Event) {
      event.preventDefault();
      if (!busy) navigate("/", { replace: true });
    }
    function refreshNetwork() {
      if (!busy && !hostOrigin) setRefresh(n => n + 1);
    }
    window.addEventListener("gx:back", back);
    window.addEventListener("gx:resume", refreshNetwork);
    return () => {
      window.removeEventListener("gx:back", back);
      window.removeEventListener("gx:resume", refreshNetwork);
    };
  }, [busy, navigate]);

  if (!isNative) return <Navigate replace to="/" />;
  async function toggle() {
    if (busy || (!hostOrigin && !ip)) return;
    const checked = validateName(name.trim());
    if (!hostOrigin && !checked.ok) return setStatus(checked.message || "请输入昵称");
    if (hostOrigin && !window.confirm("关闭房间主机将断开所有玩家，当前房间和对局无法恢复。确认停止？")) return;
    setBusy(true);
    setStatus(hostOrigin ? "正在停止…" : "正在创建房间…");
    try {
      if (hostOrigin) return await stopHosting();
      const playerName = checked.name!;
      setNickname(playerName);
      const res = await createHostedRoom(ip, playerName);
      if (!res.ok) window.alert(ackError(res));
      window.dispatchEvent(new Event("gx:hosting"));
    } catch {
      setStatus("启动失败，请检查热点或重新选择网络。");
      setBusy(false);
    }
  }
  return <section className="card panel gx-server host-settings">
    <h2><Glyph name="wifi" size={22}/>{hostOrigin ? "房间主机已开启" : "热点开房"}</h2>
    {hostOrigin ? (
      <p>主机需要保持前台。想扫码加入其他房间时，请先关闭主机。</p>
    ) : <>
      <label className="field">我的昵称
        <input disabled={busy} value={name} maxLength={12} autoComplete="nickname" placeholder="请输入昵称"
          onChange={e => { setName(e.target.value); setNickname(e.target.value); if (ip) setStatus(""); }}/>
      </label>
      <div className="network-row">
        <span>{ip ? "已找到可用网络" : "个人热点或 Wi-Fi"}</span>
        <button disabled={busy} className="btn ghost" onClick={() => setRefresh(n => n + 1)}>刷新网络</button>
      </div>
      {addresses.length > 1 && <label className="field">选择开房网络
        <select disabled={busy} value={ip} onChange={e => setIp(e.target.value)}>
          {addresses.map(({ ip, iface }, i) => <option key={`${iface}:${ip}`} value={ip}>{priority({ip, iface}) >= 2 ? "个人热点" : /^wlan/i.test(iface) ? "Wi-Fi" : "本地网络"} {i+1}{i === 0 ? "（推荐）" : ""}</option>)}
        </select>
      </label>}
      <p className="muted">请先打开热点或连上同一 Wi-Fi。好友打开游戏后会收到邀请。开房期间请保持前台。</p>
    </>}
    {status && <p role="status">{status}</p>}
    <button disabled={busy || (!hostOrigin && (!ip || !name.trim()))} className="btn primary" onClick={() => void toggle()}>{hostOrigin ? "关闭房间主机" : "创建房间"}</button>
    <button disabled={busy} className="btn ghost" onClick={() => navigate("/", { replace: true })}>返回大厅</button>
  </section>;
}
