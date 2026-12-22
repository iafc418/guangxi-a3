import { useCallback, useEffect, useState } from "react";
import { fetchNetwork, shareOrigin, type NetworkAddress } from "../network.js";
import { isNative, serverOrigin } from "../socket.js";
import { hostOrigin } from "../hotspot.js";
import { generateQrSvg } from "../qr.js";
import { GameDialog } from "../components/GameMenu.js";
import { RoomCode } from "../RoomCode.js";

/** 房主局域网/热点联机面板：仅展示本地生成的二维码（无任何外部请求） */
export function RoomLanPanel({ roomCode }: { roomCode: string }) {
  const [addresses, setAddresses] = useState<NetworkAddress[]>([]);
  const [qr, setQr] = useState("");
  const [large, setLarge] = useState(false);
  const close = useCallback(() => setLarge(false), []);

  useEffect(() => {
    let alive = true;
    fetchNetwork().then((list) => { if (alive) setAddresses(list.slice(0, 4)); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const target = isNative ? serverOrigin : shareOrigin(addresses);
    if (!target) return;
    const url = `${target}/room/${roomCode}`;
    generateQrSvg(url, 176).then((svg) => { if (alive) setQr(svg); }).catch(() => {});
    return () => { alive = false; };
  }, [addresses, roomCode]);

  return (
    <div className="card panel lan-panel">
      <div className="lan-body">
        <button className="lan-qr" aria-label="放大房间二维码" disabled={!qr} onClick={() => setLarge(true)}
          dangerouslySetInnerHTML={{ __html: qr || '<span class="lan-qr-placeholder">等待连接…</span>' }}/>
        <div className="invite-info">
          <h3>邀请好友</h3>
          <div>{hostOrigin ? "好友连接同一热点后，打开游戏即可收到邀请。" : "连上同一网络，用「扫码加入」或输入房间码。"}</div>
          <button disabled={!qr} className="qr-expand" onClick={() => setLarge(true)}>放大二维码</button>
        </div>
      </div>
      {large && <GameDialog title="扫码加入房间" close={close}>
        <div className="qr-detail">
          <div className="lan-qr" dangerouslySetInnerHTML={{ __html: qr }}/>
          <RoomCode code={roomCode}/>
        </div>
      </GameDialog>}
    </div>
  );
}
