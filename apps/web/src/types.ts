/** 前端从服务端视图使用的类型（与 apps/server/src/views.ts 对齐；仅类型，不打包服务端代码） */
import type { CardId, Outcome, PatternKind, Rank, Role, Seat } from "@gx-a3/rules";

export interface ChatMessage {
  id: string;
  seat: Seat | null;
  name: string;
  text: string;
  at: number;
  system?: boolean;
}

export interface PublicPlayer {
  seat: Seat;
  playerId: string | null;
  name: string;
  connected: boolean;
  ready: boolean;
  role: Role | null;
  rank: number | null;
  score: number;
  handCount: number;
  reportedOne: boolean;
  reportedTwo: boolean;
  autoPlay: boolean;
  /** 人机玩家（服务端自动代打） */
  isBot: boolean;
  isHost: boolean;
}

export interface LastPlayView {
  seat: Seat;
  cards: CardId[];
  kind: PatternKind;
}

export interface GiveTaskView {
  giver: Seat;
  done: boolean;
  cards: CardId[] | null;
}

export interface PickTaskView {
  seat: Seat;
  done: boolean;
  cards: CardId[] | null;
}

export interface ReturnTaskView {
  giver: Seat;
  receiver: Seat;
  done: boolean;
  card: CardId | null;
}

export interface TributeView {
  exempt: boolean;
  exemptionApplied: boolean;
  declareSeat: Seat | null;
  giveTasks: GiveTaskView[];
  pool: CardId[];
  pickTasks: PickTaskView[];
  returnTasks: ReturnTaskView[];
  /** Q9 独狼胜：独狼先收三张贡牌，再选 returnGiveCount 张回牌入回牌池 */
  returnGiveSeat: Seat | null;
  returnGiveCount: number;
  /** 回牌池：三农民按各自贡牌大小依次挑选 */
  returnPool: CardId[];
  /** 回牌挑选顺序（按贡牌大小降序；最后一名自动得剩余） */
  returnPickTasks: {
    seat: Seat;
    tributeCard: CardId | null;
    done: boolean;
    card: CardId | null;
  }[];
  current: Seat | null;
}

export interface RoundResultView {
  outcome: Outcome;
  ranks: Seat[];
  /** 按座位索引的本局积分变动 */
  deltas: number[];
  winnerSeats: Seat[];
  loserSeats: Seat[];
}

export interface RoundView {
  handNo: number;
  firstRound: boolean;
  phase:
    | "dealing"
    | "declareDouble"
    | "tributeGive"
    | "tributePick"
    | "tributeReturn"
    | "tributeReturnGive"
    | "tributeReturnPick"
    | "playing"
    | "settled";
  shufflerSeat: Seat;
  current: Seat | null;
  leader: Seat | null;
  lastPlay: LastPlayView | null;
  trickPlays: { seat: Seat; cards: CardId[] }[];
  /** Older hotspot hosts supply only the current trick. */
  playedByRank?: Record<Rank, number>;
  passed: Seat[];
  finished: Seat[];
  reported: Seat[];
  reportedTwo: Seat[];
  revealed: { seat: Seat; role: Role }[];
  mustInclude: CardId | null;
  borrowWind: { from: Seat; recipient: Seat } | null;
  tribute: TributeView;
  result: RoundResultView | null;
  match: {
    handNo: number;
    shufflerSeat: Seat;
    prevOutcome: string | null;
    prevRanks: Seat[] | null;
  };
  deadline: number | null;
  autoPlay: boolean[];
}

export type PlayerTask =
  | { kind: "declareDouble" }
  | { kind: "tribute"; cards: CardId[] }
  | { kind: "pick"; pool: CardId[] }
  | { kind: "return"; receiver: Seat }
  | { kind: "returnGive"; count: number; pool: CardId[] }
  | { kind: "returnPick"; pool: CardId[] }
  | { kind: "play"; mustInclude: CardId | null; leading: boolean; lastPlay: LastPlayView | null }
  | { kind: "pass"; lastPlay: LastPlayView | null }
  | { kind: "wait" };

export interface RoomStateView {
  roomCode: string;
  status: "waiting" | "playing" | "settled";
  hostSeat: Seat | null;
  viewers: number;
  players: (PublicPlayer | null)[];
  spectators: number;
  round: RoundView | null;
  chat: ChatMessage[];
  serverTime: number;
}

export interface PlayerView extends RoomStateView {
  you: { seat: Seat; playerId: string; hand: CardId[]; task: PlayerTask };
}

export interface SpectatorView extends RoomStateView {
  you: { spectator: true };
}

export type AnyView = PlayerView | SpectatorView;

export function isPlayerView(v: AnyView | null | undefined): v is PlayerView {
  return !!v && !("spectator" in v.you);
}
