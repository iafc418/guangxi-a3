import {
  CARD_SA,
  CARD_S3,
  RANK_ORDER,
  RANK_POWER,
  SUIT_LABEL,
  SUIT_NAME,
  SUIT_ORDER,
  SUIT_POWER,
} from "./config.js";
import type { CardId, Rank, Suit } from "./types.js";

export interface Card {
  id: CardId;
  suit: Suit;
  rank: Rank;
  /** 点数牌力 0..12（4 最小，3 最大） */
  rankPower: number;
  /** 花色牌力 0..3（方块最小，黑桃最大） */
  suitPower: number;
  /** 单牌整体牌力：点数为主，同点数比花色 */
  power: number;
}

const RANK_SET = new Set<string>(RANK_ORDER);
const SUIT_SET = new Set<string>(SUIT_ORDER);

export function parseCard(id: string): Card {
  if (typeof id !== "string" || id.length < 2 || id.length > 3) {
    throw new Error(`INVALID_CARD: ${String(id)}`);
  }
  const suit = id[0]!;
  const rank = id.slice(1);
  if (!SUIT_SET.has(suit) || !RANK_SET.has(rank)) {
    throw new Error(`INVALID_CARD: ${id}`);
  }
  const rankPower = RANK_POWER[rank as Rank];
  const suitPower = SUIT_POWER[suit as Suit];
  return {
    id,
    suit: suit as Suit,
    rank: rank as Rank,
    rankPower,
    suitPower,
    power: rankPower * 100 + suitPower,
  };
}

export function isValidCardId(id: unknown): id is CardId {
  if (typeof id !== "string") return false;
  try {
    parseCard(id);
    return true;
  } catch {
    return false;
  }
}

/** 完整 52 张牌（不含大小王） */
export function createDeck(): CardId[] {
  const deck: CardId[] = [];
  for (const suit of SUIT_ORDER) {
    for (const rank of RANK_ORDER) {
      deck.push(`${suit}${rank}`);
    }
  }
  return deck;
}

export const FULL_DECK: readonly CardId[] = Object.freeze(createDeck());
export const DECK_SET: ReadonlySet<CardId> = new Set(FULL_DECK);

export function cardLabel(id: CardId): string {
  const c = parseCard(id);
  return `${SUIT_LABEL[c.suit]}${c.rank}`;
}

export function cardName(id: CardId): string {
  const c = parseCard(id);
  return SUIT_NAME[c.suit] + c.rank;
}

/** 牌力降序排序（最大在前） */
export function sortCardsDesc(ids: readonly CardId[]): CardId[] {
  return [...ids].sort((a, b) => parseCard(b).power - parseCard(a).power);
}

export function sortCardsAsc(ids: readonly CardId[]): CardId[] {
  return [...ids].sort((a, b) => parseCard(a).power - parseCard(b).power);
}

export function isKeyCard(id: CardId): boolean {
  return id === CARD_SA || id === CARD_S3;
}

/** Count by rank without retaining seat, suit or play order. */
export function countByRank(cards: readonly CardId[]): Record<Rank, number> {
  const counts = Object.fromEntries(RANK_ORDER.map(rank => [rank, 0])) as Record<Rank, number>;
  for (const id of cards) counts[parseCard(id).rank]++;
  return counts;
}

/** 从一组牌中取点数互不相同且成组为 count 张的同点数牌（用于三带二/四带一等配对解析） */
export function groupByRank(ids: readonly CardId[]): Map<Rank, Card[]> {
  const map = new Map<Rank, Card[]>();
  for (const id of ids) {
    const c = parseCard(id);
    const arr = map.get(c.rank) ?? [];
    arr.push(c);
    map.set(c.rank, arr);
  }
  return map;
}

/** 解析牌 id 列表为牌对象；未知牌抛出 INVALID_CARD */
export function parseCards(ids: readonly string[]): Card[] {
  return ids.map((id) => parseCard(id));
}

/** 去重检查：重复牌返回 true */
export function hasDuplicateCards(ids: readonly CardId[]): boolean {
  return new Set(ids).size !== ids.length;
}
