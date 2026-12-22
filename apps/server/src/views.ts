import { scoreDeltas } from "./score.js";
import {
  OUTCOME_LABEL,
  PATTERN_LABEL,
  detectPattern,
  countByRank,
  isValidCardId,
  type Rank,
  type CardId,
  type GiveTask,
  type PatternKind,
  type PickTask,
  type Role,
  type RoundResult,
  type RoundState,
  type Seat,
} from "@gx-a3/rules";

/**
 * 脱敏视图：每个连接只拿到自己的手牌与“已公开”的身份/牌。
 * 永不包含：他人的手牌、未公开的身份（roles/revealedSeats 之外的）、
 * 贡牌牌池中未公开的细节以外的任何隐藏信息、洗好的牌序。
 */

export interface PublicPlayerView {
  seat: Seat;
  playerId: string | null;
  name: string;
  score: number;
  connected: boolean;
  ready: boolean;
  /** 仅已公开身份才非 null */
  role: Role | null;
  /** 是否已完赛及其名次（1..4） */
  rank: number | null;
  handCount: number;
  /** 报单（剩 1 张） */
  reportedOne: boolean;
  /** 报双（剩 2 张） */
  reportedTwo: boolean;
  /** 是否处于托管 */
  autoPlay: boolean;
  /** 是否为人机（服务端自动代打，无真实连接） */
  isBot: boolean;
  isHost: boolean;
}

export type GiveTaskView = Omit<GiveTask, "cards"> & { cards: CardId[] | null };
export type PickTaskView = Omit<PickTask, "cards"> & { cards: CardId[] | null };
export interface ReturnTaskView {
  giver: Seat;
  receiver: Seat;
  done: boolean;
  card: CardId | null;
}

export interface TributeView {
  exempt: boolean;
  exemptionApplied: boolean;
  /** 保留协议字段，公共视图始终为空；声明任务只通过 you.task 下发。 */
  declareSeat: Seat | null;
  giveTasks: GiveTaskView[];
  /** 牌池（已贡入、尚未被挑走的牌）；所有人可见 */
  pool: CardId[];
  /** 收贡顺序：赢家按名次依次挑选，最后一名自动获得剩余牌 */
  pickTasks: PickTaskView[];
  returnTasks: ReturnTaskView[];
  /** 独狼胜（Q9）：独狼收下三张贡牌后，从手牌选 returnGiveCount 张放入回牌池 */
  returnGiveSeat: Seat | null;
  returnGiveCount: number;
  /** 回牌池（独狼选出，三农民按贡牌大小依次挑选）；所有人可见 */
  returnPool: CardId[];
  /** 回牌挑选顺序（按各自所贡牌大小降序）；最后一名自动得剩余 */
  returnPickTasks: {
    seat: Seat;
    tributeCard: CardId | null;
    done: boolean;
    card: CardId | null;
  }[];
  /** 当前贡牌/挑牌/回牌行动者 */
  current: Seat | null;
}

export interface LastPlayView {
  seat: Seat;
  cards: CardId[];
  kind: PatternKind;
}

export interface RoundView {
  handNo: number;
  firstRound: boolean;
  phase: RoundState["phase"];
  shufflerSeat: Seat;
  /** 当前行动者 */
  current: Seat | null;
  /** 领出者 */
  leader: Seat | null;
  lastPlay: LastPlayView | null;
  trickPlays: { seat: Seat; cards: CardId[] }[];
  /** 本局已公开打出的牌数。换墩不清空，贡牌、回牌和亮身份不重复计入。 */
  playedByRank: Record<Rank, number>;
  /** 本墩已过牌玩家 */
  passed: Seat[];
  finished: Seat[];
  /** 报单（剩 1 张） */
  reported: Seat[];
  /** 报双（剩 2 张） */
  reportedTwo: Seat[];
  /** 已公开身份的座位及其对外角色（独狼也不发牌即公开；♠A/♠3 打出后公开，两张都打出后才显示独狼） */
  revealed: { seat: Seat; role: Role }[];
  /** 本局第一次领出必须包含的牌（方块4） */
  mustInclude: CardId | null;
  /** 无人接手时由出完者的下家获得出牌权（借风） */
  borrowWind: { from: Seat; recipient: Seat } | null;
  tribute: TributeView;
  result: (RoundResult & { deltas: number[] }) | null;
  /** 上一局信息（结算展示/跨局说明）：不含手牌 */
  match: {
    handNo: number;
    shufflerSeat: Seat;
    prevOutcome: string | null;
    prevRanks: Seat[] | null;
  };
  /** 回合计时：当前行动者截止时间（epoch ms） */
  deadline: number | null;
  /** 每个座位的托管状态 */
  autoPlay: boolean[];
}

export interface PlayerPrivateView {
  /** 自己的座位与手牌 */
  seat: Seat;
  hand: CardId[];
  /** 自己当前需要执行的任务提示（贡牌/挑牌/回牌/独狼声明/出牌/过牌/等待） */
  task:
    | { kind: "declareDouble" }
    | { kind: "tribute"; cards: CardId[] }
    | { kind: "pick"; pool: CardId[] }
    | { kind: "return"; receiver: Seat }
    | { kind: "returnGive"; count: number; pool: CardId[] }
    | { kind: "returnPick"; pool: CardId[] }
    | { kind: "play"; mustInclude: CardId | null; leading: boolean; lastPlay: LastPlayView | null }
    | { kind: "pass"; lastPlay: LastPlayView | null }
    | { kind: "wait" };
}

export interface RoomStateView {
  roomCode: string;
  status: "waiting" | "playing" | "settled";
  hostSeat: Seat | null;
  viewers: number;
  players: (PublicPlayerView | null)[];
  spectators: number;
  /** 房间当前对局视图（未开局为 null） */
  round: RoundView | null;
  /** 最近聊天（最多 50 条） */
  chat: ChatMessageView[];
  serverTime: number;
}

export interface ChatMessageView {
  id: string;
  seat: Seat | null;
  name: string;
  text: string;
  at: number;
  system?: boolean;
}

export interface PlayerView extends RoomStateView {
  you: { seat: Seat; playerId: string } & PlayerPrivateView;
}

export interface SpectatorView extends RoomStateView {
  you: { spectator: true };
}

export interface PlayerLike {
  seat: Seat;
  id: string;
  name: string;
  score: number;
  connected: boolean;
  ready: boolean;
  resumeToken: string;
  isBot?: boolean;
}

export function buildPublicPlayers(
  players: (PlayerLike | null)[],
  opts: { hostSeat: Seat | null; round: RoundState | null; autoPlay: boolean[]; connectedSockets?: Set<Seat> },
): (PublicPlayerView | null)[] {
  const round = opts.round;
  const revealed = new Map<Seat, Role>();
  if (round) {
    for (const s of round.revealedSeats) {
      // 对外身份用 revealedRoles（独狼在第一张关键牌打出后暂显示为地主，两张都打出后才显示独狼）
      const publicRole = round.revealedRoles[s];
      if (publicRole) revealed.set(s, publicRole);
    }
  }
  return players.map((p, seat) => {
    if (!p) return null;
    const rank = round?.result?.ranks.indexOf(seat as Seat);
    return {
      seat: seat as Seat,
      playerId: p.id,
      score: p.score,
      name: p.name,
      connected: opts.connectedSockets ? opts.connectedSockets.has(seat as Seat) : p.connected,
      ready: p.ready,
      role: revealed.get(seat as Seat) ?? null,
      rank: rank !== undefined && rank >= 0 ? rank + 1 : null,
      handCount: round ? round.hands[seat as Seat].length : 0,
      reportedOne: round ? round.reported.includes(seat as Seat) : false,
      reportedTwo: round ? round.reportedTwo.includes(seat as Seat) : false,
      autoPlay: opts.autoPlay[seat as Seat] ?? false,
      isBot: !!p.isBot,
      isHost: opts.hostSeat === (seat as Seat),
    };
  });
}

function lastPlayView(round: RoundState): LastPlayView | null {
  if (!round.lastPlay) return null;
  const kind = detectPattern(round.lastPlay.cards)?.kind ?? "single";
  return { seat: round.lastPlay.seat, cards: [...round.lastPlay.cards], kind };
}

/** 贡牌/挑牌/回牌视图（所有人可见牌池与已完成/进行中的信息） */
export function buildTributeView(round: RoundState, viewerSeat: Seat | null): TributeView {
  // Q9 的挑牌顺序由未贡出的手牌预计算，单独遮住牌面仍会泄露大小关系。
  const orderPublic = round.giveTasks.length > 0 && round.giveTasks.every(t => t.done);
  const giveTasks: GiveTaskView[] = round.giveTasks.map((t) => ({
    giver: t.giver,
    done: t.done,
    cards: t.done || viewerSeat === t.giver ? [...t.cards] : null,
  }));
  const pickTasks: PickTaskView[] = round.pickTasks.map((p) => ({
    seat: p.seat,
    done: p.done,
    cards: p.cards ? [...p.cards] : null,
  }));
  const returnTasks: ReturnTaskView[] = round.returnTasks.map((r) => ({
    giver: r.giver,
    receiver: r.receiver,
    done: r.done,
    card: r.card,
  }));
  return {
    exempt: round.exemptionApplied && round.giveTasks.length === 0,
    exemptionApplied: round.exemptionApplied,
    // 引擎在声明完成后仍保留原座位，不能用于公开身份。
    declareSeat: null,
    giveTasks,
    pool: [...round.tributePool],
    pickTasks,
    returnTasks,
    returnGiveSeat: round.returnGiveSeat,
    returnGiveCount: round.returnGiveCount,
    returnPool: [...round.returnPool],
    returnPickTasks: !orderPublic ? [] : round.returnPickTasks.map((t) => ({
      seat: t.seat,
      tributeCard: t.tributeCard,
      done: t.done,
      card: t.card,
    })),
    current:
      round.phase === "tributeGive" ||
      round.phase === "tributePick" ||
      round.phase === "tributeReturn" ||
      round.phase === "tributeReturnGive" ||
      round.phase === "tributeReturnPick"
        ? round.current
        : null,
  };
}

/** 公共对局视图（不含手牌） */
export function buildRoundView(
  round: RoundState,
  opts: {
    viewerSeat: Seat | null;
    match: { handNo: number; shufflerSeat: Seat; prevOutcome: string | null; prevRanks: Seat[] | null };
    deadline: number | null;
    autoPlay: boolean[];
  },
): RoundView {
  return {
    handNo: round.handNo,
    firstRound: round.firstRound,
    phase: round.phase,
    shufflerSeat: round.shufflerSeat,
    current: round.phase === "declareDouble" ? null : round.current,
    leader: round.leader,
    lastPlay: lastPlayView(round),
    trickPlays: round.trickPlays.map((p) => ({ seat: p.seat, cards: [...p.cards] })),
    playedByRank: countByRank(round.events.flatMap(event =>
      event.type === "play" && Array.isArray(event.cards) ? event.cards.filter(isValidCardId) : [])),
    passed: [...round.passed],
    finished: [...round.finished],
    reported: [...round.reported],
    reportedTwo: [...round.reportedTwo],
    revealed: round.revealedSeats
      .filter((s) => round.revealedRoles[s])
      .map((s) => ({ seat: s, role: round.revealedRoles[s]! })),
    mustInclude: round.mustInclude,
    borrowWind: round.borrowWind ? { ...round.borrowWind } : null,
    tribute: buildTributeView(round, opts.viewerSeat),
    result: round.result
      ? {
          outcome: round.result.outcome,
          ranks: [...round.result.ranks],
          deltas: scoreDeltas(round.result.ranks),
          winnerSeats: [...round.result.winnerSeats],
          loserSeats: [...round.result.loserSeats],
        }
      : null,
    match: { ...opts.match },
    deadline: opts.deadline,
    autoPlay: [...opts.autoPlay],
  };
}

/** 计算玩家当前任务（用于 UI 操作栏） */
export function computeTask(round: RoundState, seat: Seat): PlayerPrivateView["task"] {
  const lp = lastPlayView(round);
  if (round.phase === "settled") return { kind: "wait" };
  if (round.phase === "declareDouble") {
    return round.declareSeat === seat ? { kind: "declareDouble" } : { kind: "wait" };
  }
  if (round.phase === "tributeGive") {
    const idx = round.giveTasks.findIndex((t) => !t.done);
    const t = idx >= 0 ? round.giveTasks[idx] : undefined;
    if (!t || t.giver !== seat) return { kind: "wait" };
    return { kind: "tribute", cards: [...t.cards] };
  }
  if (round.phase === "tributePick") {
    const idx = round.pickTasks.findIndex((p) => !p.done);
    const t = idx >= 0 ? round.pickTasks[idx] : undefined;
    if (!t || t.seat !== seat) return { kind: "wait" };
    return { kind: "pick", pool: [...round.tributePool] };
  }
  if (round.phase === "tributeReturn") {
    const idx = round.returnTasks.findIndex((t) => !t.done);
    const t = idx >= 0 ? round.returnTasks[idx] : undefined;
    if (!t || t.giver !== seat) return { kind: "wait" };
    return { kind: "return", receiver: t.receiver };
  }
  if (round.phase === "tributeReturnGive") {
    if (round.returnGiveSeat !== seat) return { kind: "wait" };
    return {
      kind: "returnGive",
      count: round.returnGiveCount,
      pool: [...round.returnPickTasks.map((p) => p.tributeCard).filter((c): c is CardId => !!c)],
    };
  }
  if (round.phase === "tributeReturnPick") {
    const idx = round.returnPickTasks.findIndex((t) => !t.done);
    const t = idx >= 0 ? round.returnPickTasks[idx] : undefined;
    if (!t || t.seat !== seat) return { kind: "wait" };
    return { kind: "returnPick", pool: [...round.returnPool] };
  }
  if (round.phase === "playing") {
    if (round.current !== seat) return { kind: "wait" };
    const leading = round.lastPlay === null;
    if (leading) {
      return {
        kind: "play",
        mustInclude: round.mustInclude,
        leading: true,
        lastPlay: null,
      };
    }
    return { kind: "pass", lastPlay: lp };
  }
  return { kind: "wait" };
}

export { OUTCOME_LABEL, PATTERN_LABEL };
