import {
  FIVE_KIND_ORDER,
  MAX_PLAY_CARDS,
  PATTERN_LABEL,
  STRAIGHT_LENGTH,
  STRAIGHT_SEQUENCES,
} from "./config.js";
import {
  cardLabel,
  groupByRank,
  hasDuplicateCards,
  isValidCardId,
  parseCard,
  sortCardsDesc,
} from "./cards.js";
import type { Card } from "./cards.js";
import type { CardId, Pattern } from "./types.js";

const STRAIGHT_SETS: ReadonlySet<string> = new Set(
  STRAIGHT_SEQUENCES.map((seq) => [...seq].sort().join(",")),
);

function suitsDesc(cards: readonly Card[]): number[] {
  return cards.map((c) => c.suitPower).sort((a, b) => b - a);
}

/**
 * 识别一手牌（1/2/3/5 张）的合法牌型。
 * 非法（张数不对、不成的组合）返回 null。调用方需先保证牌 id 合法且不重复。
 *
 * 比较键（key）按规则只包含参与比较的牌：
 *  - 单张：[点数, 花色]
 *  - 一对：[对子点数, 最大花色, 次大花色]
 *  - 三个不带：[三张点数, 花色降序]
 *  - 顺子/同花顺：按点数、花色降序逐张比
 *  - 普通同花：先花色，再按点数从大到小逐张比
 *  - 三带二：[三张点数, 花色降序]（"只比较三张牌"）
 *  - 四带一：[四张点数, 花色降序]（"比较四张牌"）
 */
export function detectPattern(cardIds: readonly CardId[]): Pattern | null {
  if (cardIds.length === 0 || cardIds.length > MAX_PLAY_CARDS || hasDuplicateCards(cardIds)) return null;
  if (!cardIds.every(isValidCardId)) return null;

  const cards = cardIds.map((id) => parseCard(id));
  const sorted = sortCardsDesc(cardIds);
  const sortedCards = sorted.map((id) => parseCard(id));
  const groups = groupByRank(cardIds);
  const counts = [...groups.values()].map((g) => g.length).sort((a, b) => b - a);

  if (sortedCards.length === 1) {
    const c = sortedCards[0]!;
    return { kind: "single", cards: sorted, key: [c.rankPower, c.suitPower] };
  }

  if (sortedCards.length === 2) {
    if (groups.size !== 1) return null;
    const pair = sortedCards;
    return { kind: "pair", cards: sorted, key: [pair[0]!.rankPower, ...suitsDesc(pair)] };
  }

  if (sortedCards.length === 3) {
    if (groups.size !== 1) return null;
    return { kind: "triple", cards: sorted, key: [sortedCards[0]!.rankPower, ...suitsDesc(sortedCards)] };
  }

  if (sortedCards.length !== STRAIGHT_LENGTH) return null;

  const distinctRanks = [...groups.keys()];
  const allSameSuit = cards.every((c) => c.suit === cards[0]!.suit);
  const maxCard = sortedCards[0]!;
  const isStraightShape =
    groups.size === STRAIGHT_LENGTH && STRAIGHT_SETS.has([...distinctRanks].sort().join(","));

  // 1) 同花顺
  if (isStraightShape && allSameSuit) {
    return {
      kind: "straightFlush",
      cards: sorted,
      key: fullKey(sortedCards),
    };
  }
  // 2) 四带一
  if (counts[0] === 4) {
    const quad = [...groups.values()].find((g) => g.length === 4)!;
    return {
      kind: "fourWithOne",
      cards: sorted,
      key: [quad[0]!.rankPower, ...suitsDesc(quad)],
    };
  }
  // 3) 三带二
  if (counts[0] === 3 && counts[1] === 2 && groups.size === 2) {
    const triple = [...groups.values()].find((g) => g.length === 3)!;
    return {
      kind: "threeWithTwo",
      cards: sorted,
      key: [triple[0]!.rankPower, ...suitsDesc(triple)],
    };
  }
  // 4) 同花
  if (allSameSuit) {
    return {
      kind: "flush",
      cards: sorted,
      key: [maxCard.suitPower, ...sortedCards.map(c => c.rankPower)],
    };
  }
  // 5) 顺子
  if (isStraightShape) {
    return {
      kind: "straight",
      cards: sorted,
      key: fullKey(sortedCards),
    };
  }
  return null;
}

/**
 * 五张牌型比较键：按牌力降序的每张牌 [点数, 花色] 依次拼接。
 * 前两位即“最大牌点数、最大牌花色”；同最大牌时按后续牌降序兜底，保证严格全序。
 */
function fullKey(sortedCards: readonly Card[]): number[] {
  const key: number[] = [];
  for (const c of sortedCards) key.push(c.rankPower, c.suitPower);
  return key;
}

/** 字典序比较键：a > b 返回正数，a < b 返回负数，相同返回 0 */
export function compareKeys(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

/** 同张数比较；保留原牌型内 key，提示、托管与实际出牌使用同一顺序。 */
export function comparePatterns(a: Pattern, b: Pattern): number {
  if (a.cards.length !== b.cards.length) return 0;
  if (a.kind === b.kind) return compareKeys(a.key, b.key);
  if (a.cards.length !== 5) return 0;
  const left = FIVE_KIND_ORDER.indexOf(a.kind);
  const right = FIVE_KIND_ORDER.indexOf(b.kind);
  return left < 0 || right < 0 ? 0 : left - right;
}

export function canBeat(prev: Pattern | null, next: Pattern): boolean {
  return !prev || comparePatterns(next, prev) > 0;
}

/** 人类可读的牌型描述（规则说明/日志用） */
export function describePattern(p: Pattern): string {
  return `${PATTERN_LABEL[p.kind]}：${p.cards.map(cardLabel).join(" ")}`;
}

/** 枚举所有能压过 prev 的合法出牌（prev=null 时返回所有单张领出）；按牌力升序 */
export function findBeatingPlays(hand: readonly CardId[], prev: Pattern | null): Pattern[] {
  const results: Pattern[] = [];
  const tryPattern = (ids: CardId[]) => {
    const p = detectPattern(ids);
    if (p && canBeat(prev, p)) results.push(p);
  };

  if (!prev) {
    for (const id of hand) tryPattern([id]);
    return results;
  }

  const n = prev.cards.length;
  if (n === 1) {
    for (const id of hand) tryPattern([id]);
  } else if (n === 2) {
    for (const combo of combinations(hand, 2)) {
      const c = parseCard(combo[0]!);
      if (c.rank === parseCard(combo[1]!).rank) tryPattern(combo);
    }
  } else if (n === 3) {
    for (const combo of combinations(hand, 3)) {
      const r = parseCard(combo[0]!).rank;
      if (combo.every((id) => parseCard(id).rank === r)) tryPattern(combo);
    }
  } else if (n === STRAIGHT_LENGTH) {
    for (const combo of combinations(hand, STRAIGHT_LENGTH)) tryPattern(combo);
  }
  return results.sort(comparePatterns);
}

/** 枚举所有合法的 5 张牌型组合（借风/提示用） */
export function findFiveCardPatterns(hand: readonly CardId[]): Pattern[] {
  const out: Pattern[] = [];
  for (const combo of combinations(hand, STRAIGHT_LENGTH)) {
    const p = detectPattern(combo);
    if (p) out.push(p);
  }
  return out.sort(comparePatterns);
}

/** 组合枚举：从 items 取 k 个的所有组合 */
export function combinations<T>(items: readonly T[], k: number): T[][] {
  const out: T[][] = [];
  const n = items.length;
  if (k > n || k < 0) return out;
  const idx = Array.from({ length: k }, (_, i) => i);
  while (true) {
    out.push(idx.map((i) => items[i]!));
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) break;
    idx[i]!++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1]! + 1;
  }
  return out;
}
