import type { CardId, PatternKind, Rank, Seat, Suit } from "./types.js";

/**
 * 规则配置表 — 所有牌点、花色、牌型等级、顺子序列、胜负表可在此调整，UI 不硬编码规则。
 * 歧义与确认记录见 docs/rules-ambiguities.md。
 */

/** 点数由小到大（牌力序）：4<5<...<A<2<3 */
export const RANK_ORDER: readonly Rank[] = [
  "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2", "3",
] as const;

/** 花色由小到大：方块<梅花<红心<黑桃 */
export const SUIT_ORDER: readonly Suit[] = ["D", "C", "H", "S"] as const;

export const SUIT_LABEL: Record<Suit, string> = {
  D: "♦",
  C: "♣",
  H: "♥",
  S: "♠",
};

export const SUIT_NAME: Record<Suit, string> = {
  D: "方块",
  C: "梅花",
  H: "红心",
  S: "黑桃",
};

export const RANK_POWER: Record<Rank, number> = Object.fromEntries(
  RANK_ORDER.map((r, i) => [r, i]),
) as Record<Rank, number>;

export const SUIT_POWER: Record<Suit, number> = Object.fromEntries(
  SUIT_ORDER.map((s, i) => [s, i]),
) as Record<Suit, number>;

/** 仅允许五张之间跨型，顺序从小到大。 */
export const ALLOW_CROSS_KIND = true;
export const FIVE_KIND_ORDER: readonly PatternKind[] = ['straight','flush','threeWithTwo','fourWithOne','straightFlush'];

/** 已确认：牌型上限 5 张，单次最多出 5 张（Q4） */
export const MAX_PLAY_CARDS = 5;

export const PATTERN_LABEL: Record<PatternKind, string> = {
  single: "单张",
  pair: "一对",
  triple: "三个不带",
  straight: "顺子",
  flush: "同花",
  threeWithTwo: "三带二",
  fourWithOne: "四带一",
  straightFlush: "同花顺",
};

/** 顺子和同花顺只取 4 至 A 的连续五个点数，2 和 3 仅参与其他牌型。 */
export const STRAIGHT_LENGTH = 5;
export const STRAIGHT_SEQUENCES: readonly (readonly Rank[])[] = [
  ["4", "5", "6", "7", "8"],
  ["5", "6", "7", "8", "9"],
  ["6", "7", "8", "9", "10"],
  ["7", "8", "9", "10", "J"],
  ["8", "9", "10", "J", "Q"],
  ["9", "10", "J", "Q", "K"],
  ["10", "J", "Q", "K", "A"],
] as const;

/** 关键牌 */
export const CARD_SA: CardId = "SA";
export const CARD_S3: CardId = "S3";
export const CARD_D4: CardId = "D4";

/** 贡牌规则配置 */
export interface TributeConfig {
  /** 贡牌时排除的关键牌（不参与选贡；若最大的牌是它们则顺位往下取） */
  excludedFromTribute: CardId[];
  /** 独狼输时贡三张，三家各收一张。 */
  doubleLandlordGiveCount: number;
  /** 每位普通输家贡牌数。 */
  pairGiveCount: number;
  /** 每收一张，向原贡牌者回一张。 */
  winReturnCount: number;
  /** 回牌是否允许把刚收到的贡牌回出去 */
  allowReturningGivenCard: boolean;
  /** 回牌是否允许回 ♠A/♠3（已确认：不能回黑桃A与黑桃3） */
  allowReturnKeyCards: boolean;
  /** 平局是否免贡（已确认：平局无输家 → 无贡牌） */
  drawExempt: boolean;
}

export const TRIBUTE_CONFIG: TributeConfig = {
  excludedFromTribute: [CARD_SA, CARD_S3],
  doubleLandlordGiveCount: 3,
  pairGiveCount: 1,
  winReturnCount: 1,
  allowReturningGivenCard: true,
  allowReturnKeyCards: false,
  drawExempt: true,
};

export const DEFAULT_TURN_TIMEOUT_MS = 30_000;
/** 连续超时多少次进入托管 */
export const AUTO_PLAY_AFTER_TIMEOUTS = 2;

/** 下一座位（逆时针） */
export function nextSeat(seat: Seat, step = 1, seatCount = 4): Seat {
  return (((seat + step) % seatCount) + seatCount) % seatCount as Seat;
}

/** 座位显示名（仅用于日志/事件，非 UI 硬编码规则） */
export const SEAT_LABEL = ["座位1", "座位2", "座位3", "座位4"] as const;
