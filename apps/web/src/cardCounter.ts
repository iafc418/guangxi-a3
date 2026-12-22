import { countByRank, RANK_ORDER, SUIT_ORDER, type CardId, type Rank } from "@gx-a3/rules";

export const COUNTER_KEY = "gx-a3:show-card-counter";
export const counterRanks = [...RANK_ORDER].reverse();

/** Only public plays and this device's hand are needed. Never guess after missed tricks. */
export function remainingCards(played: Record<Rank, number>, hand: readonly CardId[], allHands: number) {
  const held = countByRank(hand);
  const counts = counterRanks.map(rank => ({
    rank, count: SUIT_ORDER.length - played[rank] - held[rank],
  }));
  const total = counts.reduce((sum, cell) => sum + cell.count, 0);
  if (total !== allHands - hand.length ||
      counts.some(({ count }) => !Number.isInteger(count) || count < 0 || count > SUIT_ORDER.length)) return null;
  return { total, counts };
}
