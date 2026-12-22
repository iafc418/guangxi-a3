import { useLayoutEffect, useState } from "react";
import { countByRank, type CardId } from "@gx-a3/rules";
import type { RoundView } from "./types.js";
import { COUNTER_KEY, remainingCards } from "./cardCounter.js";

export function useCardCounter() {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(COUNTER_KEY) === "1"; } catch { return false; }
  });
  function toggle() {
    setOpen(!open);
    try { localStorage.setItem(COUNTER_KEY, open ? "0" : "1"); } catch { /* Keep it usable in memory. */ }
  }
  const button = <button type="button" className="btn ghost counter-switch" aria-pressed={open}
    aria-label="记牌器" title={open ? "关闭记牌器" : "打开记牌器"} onClick={toggle}>
    <i aria-hidden="true" />记牌器
  </button>;
  return { open, button };
}

// Keyed by room, deal and seat. Older hosts send only the current trick, so
// remember observed plays even while hidden. Never store card history on disk.
export function CardCounterPanel({ open, round, hand, allHands }: {
  open: boolean; round: RoundView; hand: CardId[] | null; allHands: number;
}) {
  const [observed, setObserved] = useState<CardId[]>([]);
  useLayoutEffect(() => {
    if (round.playedByRank || !round.trickPlays.length) return;
    setObserved(prev => {
      const cards = new Set(prev);
      for (const play of round.trickPlays) for (const id of play.cards) cards.add(id);
      return cards.size === prev.length ? prev : [...cards];
    });
  }, [round.playedByRank, round.trickPlays]);
  if (!open) return null;
  if (round.phase !== "playing" && round.phase !== "settled") {
    return <div className="counter-note">出牌阶段开始记牌</div>;
  }
  const result = remainingCards(round.playedByRank ?? countByRank(observed), hand ?? [], allHands);
  if (!result) return <div className="counter-note">出牌记录不全，请房主更新后再开局</div>;
  const label = hand ? "其他三家剩余" : "全场剩余";
  return <div className="card-counter" role="group" aria-label={label + result.total + "张"}>
    <span className="counter-total" title={label + result.total + "张"}>
      <b>{hand ? "外牌" : "全场"}</b><strong>{result.total}</strong>
    </span>
    {result.counts.map(({ rank, count }) =>
      <span key={rank} data-rank={rank} data-count={count} aria-label={rank + " 还剩 " + count + " 张"}>
        <b>{rank}</b><strong>{count}</strong>
      </span>
    )}
  </div>;
}
