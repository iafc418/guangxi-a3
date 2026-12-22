import { useEffect, useState } from "react";
import {
  AUTO_PLAY_AFTER_TIMEOUTS, FIVE_KIND_ORDER, ROLE_LABEL, OUTCOME_LABEL, PATTERN_LABEL, RANK_ORDER,
  STRAIGHT_SEQUENCES, SUIT_LABEL, SUIT_ORDER, TRIBUTE_CONFIG, WIN_TABLE,
} from "@gx-a3/rules";
import { isNative, serverOrigin } from "../socket.js";

const TOKEN_LABEL = { L: ROLE_LABEL.landlord, F: ROLE_LABEL.farmer, D: ROLE_LABEL.doubleLandlord };
const sequences = STRAIGHT_SEQUENCES.map(row => row.join(""));
const highest = STRAIGHT_SEQUENCES[STRAIGHT_SEQUENCES.length - 1]!;

export function Rules({ embedded = false }: { embedded?: boolean }) {
  const [mismatch, setMismatch] = useState(false);
  useEffect(() => {
    if (!serverOrigin || (isNative && serverOrigin.startsWith("http://"))) return;
    const ctrl = new AbortController();
    fetch(`${serverOrigin}/api/rules`, { redirect: "error", signal: ctrl.signal })
      .then(r => r.ok ? r.json() : null)
      .then(r => {
        if (Array.isArray(r?.straightSequences)) setMismatch(r.straightSequences.join() !== sequences.join());
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  return (
    <div className={embedded ? "rules-page" : "rules-page card panel standalone"}>
      {!embedded && <h1>玩法规则</h1>}
      {mismatch && <p role="alert" className="err">当前服务器的顺子规则与本机不同，请房主同步更新。</p>}
      <div className="rule-example">
        <h3>最大顺子</h3>
        <div className="rule-cards" aria-label={highest.join("")}>
          {highest.map((rank, i) => <span key={rank} aria-hidden="true" className={i % 2 ? "red" : ""}>
            {rank}<small>{["♠", "♥", "♣", "♦", "♠"][i]}</small>
          </span>)}
        </div>
        <p>顺子和同花顺从 <b>{sequences[0]}</b> 到 <b>{highest.join("")}</b>，不能带 2 或 3。</p>
      </div>
      <details>
        <summary>顺子与牌型大小</summary>
        <p>合法顺子共 {sequences.length} 组，按从小到大排列。</p>
        <div className="sequence-list">{sequences.map(s => <code key={s}>{s}</code>)}</div>
        <p>点数从小到大为 {RANK_ORDER.join(" ")}，花色从小到大为 {SUIT_ORDER.map(s => SUIT_LABEL[s]).join("  ")}。</p>
        <p>跟牌张数必须相同。单张、对子、三张同点各自比较，先比点数，同点比花色。</p>
        <p>五张牌可以跨牌型比较，大小依次为</p>
        <strong>{FIVE_KIND_ORDER.map(k => PATTERN_LABEL[k]).join(" ＜ ")}</strong>
        <ul>
          <li>顺子需要五个连续点数，同花顺还需花色一致。两者都从最大的一张开始比点数、花色。</li>
          <li>普通同花先比花色，花色相同再逐张比点数。同一花色的 JQKA2 和 QKA23 只算普通同花。</li>
          <li>三带二为三张同点加一对，只比三张。四带一为四张同点加一张，只比四张。</li>
        </ul>
      </details>
      <details>
        <summary>发牌与身份</summary>
        <p>一副牌去掉大小王，4 人逆时针依次发牌，每人 13 张。下一局由本局拿到 ♠A 的玩家洗牌。</p>
        <p>分别拿到 ♠A 和 ♠3 的两人为「黑」，另外两人为「白」。若一人同时拿到这两张牌，则由独狼对战三位「白」。</p>
        <p>打出关键牌才公开身份。独狼打出第一张时显示「黑」，两张都打出后才显示「独狼」。</p>
      </details>
      <details>
        <summary>先出、跟牌与借风</summary>
        <p>每局由持有 ♦4 的玩家先出，首手必须包含 ♦4。按逆时针轮流出牌，可跟更大的牌或过牌。</p>
        <p>无人接牌时，出最大牌的人重新领出。如果这位玩家已出完，由其逆时针下家领出，这叫借风。</p>
        <p>剩 2 张自动报双，剩 1 张自动报单。超时由系统代为操作，连续 {AUTO_PLAY_AFTER_TIMEOUTS} 次超时后进入托管。</p>
      </details>
      <details>
        <summary>胜负与积分</summary>
        <p>按出完牌的先后顺序，从第一名开始对照下表。能判定胜负就结算。</p>
        <table className="rules-table">
          <thead><tr><th>出完顺序</th><th>结果</th></tr></thead>
          <tbody>{WIN_TABLE.map(row => <tr key={row.prefix.join("")}>
            <td>{row.prefix.map(t => TOKEN_LABEL[t]).join(" → ")}</td><td>{OUTCOME_LABEL[row.outcome]}</td>
          </tr>)}</tbody>
        </table>
        <p>独狼第一名为胜，第二名为平，第三或第四名为负。</p>
        <p>个人积分只看名次，第一到第四名依次为 +3、+1、−1、−3 分，平局照常计分。</p>
      </details>
      <details>
        <summary>贡牌、挑牌与回牌</summary>
        <p>首局及平局后免贡。贡牌时跳过 ♠A 和 ♠3，按点数及花色从大到小选牌。</p>
        <ul>
          <li>两人一队时，输家各贡 {TRIBUTE_CONFIG.pairGiveCount} 张。赢家按上局名次依次挑选，最后一人收剩下的牌。</li>
          <li>独狼输时贡 {TRIBUTE_CONFIG.doubleLandlordGiveCount} 张，三家按名次各挑一张。独狼赢时，三家各贡一张给独狼。</li>
          <li>每收一张，就回一张给原贡牌者。可以回刚收到的牌，不能回 ♠A 或 ♠3。</li>
        </ul>
      </details>
      <details>
        <summary>整理手牌、记牌与快捷用语</summary>
        <p>左右拖动一张牌就能调整位置，等别人出牌时也可以整理。点「换位」后依次点两张牌可交换位置，点「整理」恢复默认顺序。</p>
        <p>轮到你时，轻点选牌。先上提一张牌再横滑，可以连选整段。从已选中的牌开始上提横滑，可以取消这一段。</p>
        <p>点「记牌器」打开或关闭。外牌是其他三家手中剩下的牌，数字按点数统计。观战时显示全场余牌。</p>
        <p>点聊天栏的「快捷」，再点一句就会发到牌桌。输入框里没发出的文字会保留。</p>
      </details>
    </div>
  );
}
