import { expect } from "vitest";
import { FULL_DECK, parseCard } from "../src/cards.js";
import type { CardId, Role, Seat } from "../src/types.js";

export type Hands = Record<Seat, CardId[]>;

/**
 * 构造 4 家各 13 张的完整手牌（必须恰好用完全部 52 张牌）。
 */
export function handsFrom(full: Hands): Hands {
  const all = ([0, 1, 2, 3] as Seat[]).flatMap((s) => full[s]);
  expect(all).toHaveLength(52);
  expect(new Set(all).size).toBe(52);
  for (const s of [0, 1, 2, 3] as Seat[]) expect(full[s]).toHaveLength(13);
  return full;
}

/**
 * 按发牌顺序（起始座位 0，round-robin 给座位 0,1,2,3）把完整手牌排成 52 张牌序。
 */
export function deckFromHands(hands: Hands): CardId[] {
  const deck: CardId[] = [];
  for (let r = 0; r < 13; r++) {
    for (let s = 0; s < 4; s++) deck.push(hands[s as Seat][r]!);
  }
  return deck;
}

/**
 * 生成完整手牌：`overrides` 指定某些座位的指定牌；其余牌按牌力从大到小，
 * 优先填满 `safeSeats`（如赢家，用来吸收 2/3、♠A/♠3 等关键牌），再填其他座位。
 */
export function buildDeal(
  overrides: Partial<Record<Seat, CardId[]>>,
  safeSeats: Seat[] = [],
  opts: { fill?: "high" | "low"; safeLowSeats?: Seat[] } = {},
): Hands {
  const hands: Hands = { 0: [], 1: [], 2: [], 3: [] };
  const used = new Set<CardId>();
  for (const s of [0, 1, 2, 3] as Seat[]) {
    for (const c of overrides[s] ?? []) {
      if (used.has(c)) throw new Error(`duplicate override card ${c}`);
      hands[s].push(c);
      used.add(c);
    }
  }
  const fillLow = opts.fill === "low";
  const rest = FULL_DECK.filter((c) => !used.has(c)).sort((a, b) =>
    fillLow ? parseCard(a).power - parseCard(b).power : parseCard(b).power - parseCard(a).power,
  );
  const lowSeats = opts.safeLowSeats ?? [];
  // 先填 safeSeats（高牌吸收），再填 safeLowSeats（低牌吸收），最后其余按座位号
  const order: Seat[] = [
    ...safeSeats,
    ...lowSeats,
    ...([0, 1, 2, 3] as Seat[]).filter((s) => !safeSeats.includes(s) && !lowSeats.includes(s)),
  ];
  // 每个坑位从不同端取牌：safeLowSeats 取低端，其余取高端（若 fill=low 则整体取低端）
  // rest 已按 fillLow 排序：fillLow 时升序（低端在前），否则降序（高端在前）。
  const wantHighSide = !fillLow;
  let hi = wantHighSide ? 0 : rest.length - 1;
  let lo = wantHighSide ? rest.length - 1 : 0;
  const take = (seat: Seat) => {
    const wantLow = fillLow ? true : lowSeats.includes(seat);
    return wantLow ? rest[lo--]! : rest[hi++]!;
  };
  for (const s of order) {
    while (hands[s].length < 13) hands[s].push(take(s));
  }
  return handsFrom(hands);
}

export function roles2v2(l1: Seat, l2: Seat): Record<Seat, Role> {
  const r = {} as Record<Seat, Role>;
  for (const s of [0, 1, 2, 3] as Seat[]) r[s] = s === l1 || s === l2 ? "landlord" : "farmer";
  return r;
}

export function rolesDouble(dl: Seat): Record<Seat, Role> {
  const r = {} as Record<Seat, Role>;
  for (const s of [0, 1, 2, 3] as Seat[]) r[s] = s === dl ? "doubleLandlord" : "farmer";
  return r;
}
