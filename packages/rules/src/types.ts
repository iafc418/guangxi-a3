/** 广西♠A♠3 规则引擎 — 公共类型 */

export type Suit = "D" | "C" | "H" | "S";
export type Rank =
  | "4" | "5" | "6" | "7" | "8" | "9" | "10"
  | "J" | "Q" | "K" | "A" | "2" | "3";

/** 牌 id：花色字母 + 点数，例如 "D4"（方块4）、"SA"（黑桃A）、"S3"（黑桃3） */
export type CardId = string;

/** 座位 0..3，出牌/发牌顺序为 seat → (seat+1)%4（逆时针） */
export type Seat = 0 | 1 | 2 | 3;

export type Role = "landlord" | "farmer" | "doubleLandlord";

export type PatternKind =
  | "single"
  | "pair"
  | "triple"
  | "straight"
  | "flush"
  | "threeWithTwo"
  | "fourWithOne"
  | "straightFlush";

export type Outcome =
  | "landlordWin"
  | "farmerWin"
  | "doubleLandlordWin"
  | "draw";

export type Phase =
  | "dealing"
  | "declareDouble"
  | "tributeGive"
  | "tributePick"
  | "tributeReturn"
  | "tributeReturnGive"
  | "tributeReturnPick"
  | "playing"
  | "settled";

export interface Pattern {
  kind: PatternKind;
  /** 已按牌力降序排列 */
  cards: CardId[];
  /** 用于同类比较的有序数值键（字典序比较，值大者胜） */
  key: number[];
}

export interface GiveTask {
  giver: Seat;
  /** 该贡牌者需要投入牌池的牌（规则预先确定，客户端不可自选） */
  cards: CardId[];
  done: boolean;
}

export interface ReturnTask {
  /** 收贡的赢家：由他回一张牌给输家 */
  giver: Seat;
  /** 进贡的输家：收到回牌 */
  receiver: Seat;
  done: boolean;
  /** 赢家回给输家的牌 */
  card: CardId | null;
}

/** 收贡挑选任务：赢家按名次从牌池挑选；最后一名赢家自动获得剩余牌 */
export interface PickTask {
  seat: Seat;
  done: boolean;
  /** 该玩家挑到的牌（未完成或自动获得前为 null） */
  cards: CardId[] | null;
}

/**
 * 回牌挑选任务（独狼胜专用）：独狼选出回牌池后，
 * 三名农民按各自所贡牌的大小从大到小依次从回牌池选 1 张；最后一名自动得剩余。
 */
export interface ReturnPickTask {
  seat: Seat;
  /** 该农民所贡的牌（公开；用于决定挑选顺序） */
  tributeCard: CardId | null;
  done: boolean;
  /** 该农民选到的回牌 */
  card: CardId | null;
}

export interface RoundResult {
  outcome: Outcome;
  /** 四名玩家完整名次：第 1 名 → 第 4 名 */
  ranks: Seat[];
  winnerSeats: Seat[];
  loserSeats: Seat[];
}

export interface RoundEvent {
  type: string;
  [key: string]: unknown;
}

/** 借风（无人接手）：由出完者的逆时针下家领出新一轮 */
export interface BorrowWindInfo {
  from: Seat;
  recipient: Seat;
}

export interface PrevRoundInfo {
  ranks: Seat[];
  outcome: Outcome;
  roles: Record<Seat, Role>;
  saHolder: Seat;
}

/** 单局完整状态（服务端权威，仅服务端持有完整手牌与全部身份） */
export interface RoundState {
  handNo: number;
  /** 是否首局（首局无贡牌） */
  firstRound: boolean;
  /** 本局洗牌者（展示用）：首局房主；之后为上一局黑桃A持有者 */
  shufflerSeat: Seat;
  /** 本局拿到黑桃A的玩家（下一局洗牌者） */
  saHolder: Seat;
  hands: Record<Seat, CardId[]>;
  roles: Record<Seat, Role>;
  phase: Phase;
  /** 需要声明独狼的输家座位（仅 declareDouble 阶段） */
  declareSeat: Seat | null;
  /** 免贡已生效（无贡牌或通过独狼声明） */
  exemptionApplied: boolean;
  /** 贡牌任务：输家把最大的牌投入牌池 */
  giveTasks: GiveTask[];
  /** 牌池（贡牌全部完成后的待分配牌） */
  tributePool: CardId[];
  /** 收贡顺序：赢家按名次依次挑选，最后一名获得剩余牌 */
  pickTasks: PickTask[];
  returnTasks: ReturnTask[];
  /** 独狼胜：由该座位从手牌中选 returnGiveCount 张放入回牌池（否则为 null / 0） */
  returnGiveSeat: Seat | null;
  returnGiveCount: number;
  /** 回牌池：独狼选出、供三农民按贡牌大小依次挑选的牌 */
  returnPool: CardId[];
  /** 回牌挑选任务（独狼胜）：按所贡牌大小降序排列 */
  returnPickTasks: ReturnPickTask[];
  /** 当前这一墩（trick）的领出者 / 新墩即将领出的玩家 */
  leader: Seat | null;
  /** 当前行动玩家 */
  current: Seat | null;
  /** 当前要压过的牌（null 表示领出） */
  lastPlay: { seat: Seat; cards: CardId[] } | null;
  /** 当前一墩内已出的牌（按顺序） */
  trickPlays: { seat: Seat; cards: CardId[] }[];
  /** 本墩已过牌的玩家 */
  passed: Seat[];
  /** 已完赛玩家（第 1 名 → 第 n 名） */
  finished: Seat[];
  /** 报单（剩 1 张）的玩家 */
  reported: Seat[];
  /** 报双（剩 2 张）的玩家 */
  reportedTwo: Seat[];
  /** 身份已公开的玩家（打出一张关键牌后进入；可能先公开为地主，双关键牌都打出后公开为独狼） */
  revealedSeats: Seat[];
  /** 已公开的“对外身份”：独狼在只打出一张 ♠A/♠3 时对外仍显示地主，两张都打出后才显示独狼 */
  revealedRoles: Partial<Record<Seat, Role>>;
  /** 已打出的关键牌（按座位记录），用于判断独狼是否两张都已打出 */
  playedKeyCards: Partial<Record<Seat, CardId[]>>;
  /** 本局第一次领出尚未进行（每局首手必须包含方块4） */
  initialLeadPending: boolean;
  /** 本局首次领出时必须包含的牌（方块4）；仅首次领出且未出牌前非空 */
  mustInclude: CardId | null;
  borrowWind: BorrowWindInfo | null;
  result: RoundResult | null;
  events: RoundEvent[];
}

export interface MatchState {
  /** 即将进行/当前进行到第几局（从 1 开始） */
  handNo: number;
  prev: PrevRoundInfo | null;
  /** 本局（即将开始的一局）的洗牌者：首局房主；之后为上一局黑桃A持有者 */
  shufflerSeat: Seat;
}

export interface ActionFailure {
  ok: false;
  code: string;
  message: string;
}

export interface ActionSuccess<T = RoundState> {
  ok: true;
  state: T;
}

export type ActionResult = ActionSuccess | ActionFailure;
