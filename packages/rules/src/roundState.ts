import { CARD_D4, CARD_SA, CARD_S3, TRIBUTE_CONFIG, nextSeat } from "./config.js";
import { DECK_SET, createDeck, parseCard, sortCardsDesc } from "./cards.js";
import { canBeat, detectPattern, findBeatingPlays } from "./patterns.js";
import { shuffle, type Rng } from "./rng.js";
import { buildTributePlan, pairReturnsByOrigin } from "./tribute.js";
import { judgeWinPrefix } from "./win.js";
import { resolveBorrowWind } from "./borrowWind.js";
import type {
  CardId,
  GiveTask,
  MatchState,
  PickTask,
  PrevRoundInfo,
  ReturnTask,
  Role,
  RoundState,
  Seat,
} from "./types.js";

export interface StartRoundOptions {
  handNo: number;
  firstRound: boolean;
  /** 本局洗牌者（仅展示）：首局房主；之后为上一局黑桃A持有者 */
  shufflerSeat: Seat;
  /** 测试/E2E 用：指定洗好的牌序（52 张，按发牌顺序从座位 0 开始逆时针）；缺省用 rng 洗牌 */
  deck?: CardId[];
  rng: Rng;
  prev?: PrevRoundInfo | null;
}

export type ActResult =
  | { ok: true; state: RoundState }
  | { ok: false; code: string; message: string };

function fail(code: string, message: string): ActResult {
  return { ok: false, code, message };
}

function pushEvent(state: RoundState, type: string, payload: Record<string, unknown> = {}): void {
  state.events.push({ type, ...payload, at: Date.now() });
}

function allSeats(): Seat[] {
  return [0, 1, 2, 3];
}

function remainingNotFinished(state: RoundState, exclude?: Seat): Seat[] {
  return allSeats().filter((s) => s !== exclude && !state.finished.includes(s) && state.hands[s].length > 0);
}

/**
 * 开局（已确认 Q16/Q5）：不再掷骰子打色；洗牌后从座位 0 起逆时针逐张发 13 轮，每人 13 张。
 * 先出判定（已确认 Q5）：手内拥有方块4的玩家先出 — 不论贡牌、不论上一局输赢。
 * 每局第一次领出必须包含方块4（已确认第三轮：不只首局；该次领出后本局不再要求）。
 */
export function startRound(opts: StartRoundOptions): RoundState {
  const { handNo, firstRound, shufflerSeat, rng, prev = null } = opts;
  const deck = opts.deck ? [...opts.deck] : shuffle(createDeck(), rng);

  const hands: Record<Seat, CardId[]> = { 0: [], 1: [], 2: [], 3: [] };
  for (let round = 0; round < 13; round++) {
    for (let i = 0; i < 4; i++) {
      hands[i as Seat]!.push(deck[round * 4 + i]!);
    }
  }
  for (const s of allSeats()) hands[s] = sortCardsDesc(hands[s]);

  const saHolder = allSeats().find((s) => hands[s].includes(CARD_SA))!;
  const s3Holder = allSeats().find((s) => hands[s].includes(CARD_S3))!;
  const roles = {} as Record<Seat, Role>;
  for (const s of allSeats()) {
    if (s === saHolder && s === s3Holder) roles[s] = "doubleLandlord";
    else if (s === saHolder || s === s3Holder) roles[s] = "landlord";
    else roles[s] = "farmer";
  }
  // 已确认 Q6：身份不公开（包括独狼）；♠A/♠3 被打出时公开出牌者身份，独狼两张都打出后才公开为独狼
  const revealedSeats: Seat[] = [];
  const revealedRoles: Partial<Record<Seat, Role>> = {};
  const playedKeyCards: Partial<Record<Seat, CardId[]>> = {};

  const plan = buildTributePlan(firstRound ? null : prev ?? null, hands, TRIBUTE_CONFIG);

  // 先出者：方块4持有者（不论贡牌/输赢；♦4 在谁手里谁先出）
  const firstLeader: Seat = allSeats().find((s) => hands[s].includes(CARD_D4))!;

  const state: RoundState = {
    handNo,
    firstRound,
    shufflerSeat,
    saHolder,
    hands,
    roles,
    phase: "dealing",
    declareSeat: plan.declareSeat,
    exemptionApplied: plan.exempt,
    giveTasks: plan.giveTasks,
    tributePool: [],
    pickTasks: plan.pickTasks,
    returnTasks: plan.returnTasks,
    returnGiveSeat: plan.returnGiveSeat,
    returnGiveCount: plan.returnGiveCount,
    returnPool: [],
    returnPickTasks: plan.returnPickTasks,
    leader: null,
    current: null,
    lastPlay: null,
    trickPlays: [],
    passed: [],
    finished: [],
    reported: [],
    reportedTwo: [],
    revealedSeats,
    revealedRoles,
    playedKeyCards,
    initialLeadPending: true,
    mustInclude: null,
    borrowWind: null,
    result: null,
    events: [],
  };

  if (plan.giveTasks.length > 0) {
    state.phase = "tributeGive";
    state.current = firstUndoneGive(state);
  } else {
    beginPlay(state, firstLeader);
  }

  pushEvent(state, "roundStart", {
    handNo,
    firstRound,
    shufflerSeat,
    saHolder,
    firstLeader,
    exempt: state.phase === "playing" || plan.exempt,
    declareSeat: plan.declareSeat,
  });
  return state;
}

// ============ 内部助手 ============

function firstUndoneGive(state: RoundState): Seat | null {
  return state.giveTasks.find((t) => !t.done)?.giver ?? null;
}

function nextUndonePick(state: RoundState): PickTask | null {
  return state.pickTasks.find((p) => !p.done) ?? null;
}

function firstUndoneReturn(state: RoundState): Seat | null {
  return state.returnTasks.find((t) => !t.done)?.giver ?? null;
}

/**
 * 进入出牌阶段（新的一轮，leader 领出）。
 * 已确认 Q5：先出者 = 手内拥有 ♦4 的玩家（每局，不论贡牌/输赢）。
 * 已确认（第三轮）：每局（包括后续局）第一次领出必须包含 ♦4；该次领出成功后不再要求。
 */
function beginPlay(state: RoundState, leader: Seat): void {
  state.phase = "playing";
  state.leader = leader;
  state.current = leader;
  state.lastPlay = null;
  state.trickPlays = [];
  state.passed = [];
  state.borrowWind = null;
  state.mustInclude =
    state.initialLeadPending && state.hands[leader].includes(CARD_D4) ? CARD_D4 : null;
}

/** 逆时针下一个仍有牌且本轮尚未过牌的玩家 */
function nextEligible(state: RoundState, from: Seat): Seat | null {
  for (let step = 1; step < 4; step++) {
    const s = nextSeat(from, step);
    if (state.hands[s].length > 0 && !state.passed.includes(s)) return s;
  }
  return null;
}

/** 报单（剩 1 张）与报双（剩 2 张）：服务端在出牌后自动更新；必须报单/报双，无客户端伪报入口 */
function syncReports(state: RoundState): void {
  const active = allSeats().filter((s) => !state.finished.includes(s));
  const one = active.filter((s) => state.hands[s].length === 1);
  const two = active.filter((s) => state.hands[s].length === 2);
  for (const s of one) {
    if (!state.reported.includes(s)) {
      state.reported.push(s);
      pushEvent(state, "reportedOne", { seat: s });
    }
  }
  for (const s of two) {
    if (!state.reportedTwo.includes(s)) {
      state.reportedTwo.push(s);
      pushEvent(state, "reportedTwo", { seat: s });
    }
  }
  state.reported = state.reported.filter((s) => one.includes(s));
  state.reportedTwo = state.reportedTwo.filter((s) => two.includes(s));
}

/** 无人接手（其余有牌玩家都过牌）时：第一名的下家获得出牌权，领出新一轮 */
function handOverToNext(state: RoundState, from: Seat): void {
  const bw = resolveBorrowWind({ from, activeSeats: remainingNotFinished(state, from) });
  beginPlay(state, bw.recipient);
  state.borrowWind = bw;
  pushEvent(state, "borrowWind", { from: bw.from, recipient: bw.recipient });
}

/** 判定与补齐名次：一旦前缀可判定立即结算；未完成玩家按剩余手牌张数升序补齐 */
function trySettle(state: RoundState): boolean {
  const ranksSoFar = state.finished;
  const outcome = judgeWinPrefix(ranksSoFar, state.roles);
  if (!outcome) return false;

  const rest = allSeats()
    .filter((s) => !ranksSoFar.includes(s))
    .sort((a, b) => state.hands[a].length - state.hands[b].length || a - b);
  const ranks: Seat[] = [...ranksSoFar, ...rest];

  const landlords = allSeats().filter((s) => state.roles[s] === "landlord");
  const doubleL = allSeats().find((s) => state.roles[s] === "doubleLandlord");
  const farmers = allSeats().filter((s) => state.roles[s] === "farmer");
  let winnerSeats: Seat[];
  if (outcome === "landlordWin") winnerSeats = landlords;
  else if (outcome === "doubleLandlordWin") winnerSeats = doubleL !== undefined ? [doubleL] : [];
  else if (outcome === "farmerWin") winnerSeats = farmers;
  else winnerSeats = [];
  const loserSeats = outcome === "draw" ? [] : allSeats().filter((s) => !winnerSeats.includes(s));

  state.result = { outcome, ranks, winnerSeats, loserSeats };
  state.phase = "settled";
  state.current = null;
  state.leader = null;
  state.mustInclude = null;
  state.passed = [];
  pushEvent(state, "settle", { outcome, ranks: [...ranks], winnerSeats, loserSeats });
  return true;
}

/** 出牌后手牌清空：记录名次；判定胜负，或等待其他有牌玩家决定是否接手（都过 → 下家领出） */
function handleEmptyHand(state: RoundState, seat: Seat): void {
  state.finished.push(seat);
  state.reported = state.reported.filter((s) => s !== seat);
  state.reportedTwo = state.reportedTwo.filter((s) => s !== seat);
  pushEvent(state, "playerFinished", { seat, rank: state.finished.length });
  if (trySettle(state)) return;

  const next = nextEligible(state, seat);
  if (next !== null) {
    state.current = next;
    return;
  }
  // 其余有牌玩家都已过牌（无人接手）→ 出完者的下家获得出牌权
  handOverToNext(state, seat);
}

// ============ 动作：贡牌 / 挑牌 / 回牌 ============

/** 兼容旧客户端请求，不允许跳过贡牌。 */
export function declareDouble(_state: RoundState, _seat: Seat): ActResult {
  return fail("WRONG_PHASE", "已取消独狼声明免贡");
}

/** 本局先出者：手内拥有 ♦4 的玩家（Q5：不论贡牌、不论上一局输赢） */
function firstLeaderOf(state: RoundState): Seat {
  const seat = allSeats().find((s) => state.hands[s].includes(CARD_D4));
  if (seat !== undefined) return seat;
  // ♦4 已不在任何人手里（理论上只会在首手已打出后）→ 回退：上一个领出者或第一个有牌玩家
  if (state.leader !== null) return state.leader;
  return allSeats().find((s) => state.hands[s].length > 0) ?? 0;
}

/** 某座位当前是否轮到贡牌；仅当“第一个未完成的贡牌任务”属于该座位时返回 */
export function giveDue(
  state: RoundState,
  seat: Seat,
): { taskIndex: number; cards: CardId[] } | null {
  if (state.phase !== "tributeGive") return null;
  const idx = state.giveTasks.findIndex((t) => !t.done);
  if (idx < 0) return null;
  const t = state.giveTasks[idx]!;
  if (t.giver !== seat) return null;
  return { taskIndex: idx, cards: [...t.cards] };
}

/** 贡牌：只能贡出服务端预先计算的“除 ♠A/♠3 外最大”的牌；客户端不可自选或伪造 */
export function submitTribute(state: RoundState, seat: Seat, cardIds: readonly CardId[]): ActResult {
  if (state.phase !== "tributeGive") return fail("WRONG_PHASE", "当前不在贡牌阶段");
  const due = giveDue(state, seat);
  if (!due) return fail("NOT_YOUR_TRIBUTE", "现在不是你的贡牌回合");
  if (cardIds.length === 0) return fail("TRIBUTE_MISMATCH", "未选择贡牌");
  if (new Set(cardIds).size !== cardIds.length) return fail("DUPLICATE_CARD", "贡牌中有重复牌");
  for (const id of cardIds) {
    if (!state.hands[seat].includes(id)) return fail("CARD_NOT_IN_HAND", `你的手牌中没有这张牌：${id}`);
  }
  const task = state.giveTasks[due.taskIndex]!;
  const expected = [...task.cards].sort();
  const got = [...cardIds].sort();
  if (expected.length !== got.length || expected.some((c, i) => c !== got[i])) {
    return fail("TRIBUTE_MISMATCH", "必须贡出除黑桃A/黑桃3外最大的牌");
  }
  for (const id of cardIds) {
    state.hands[seat] = state.hands[seat].filter((c) => c !== id);
    state.tributePool.push(id);
  }
  task.done = true;
  pushEvent(state, "tributeGive", { from: seat, cards: [...cardIds] });

  const nextGive = firstUndoneGive(state);
  if (nextGive !== null) {
    state.current = nextGive;
    return { ok: true, state };
  }
  // 全部贡牌完成 → 进入收贡挑选阶段（赢家按名次依次从牌池挑选）
  state.phase = "tributePick";
  const pick = nextUndonePick(state);
  if (pick) {
    state.current = pick.seat;
    // 只剩最后一名赢家时，自动获得剩余全部牌
    if (remainingPicks(state) === 1) {
      completeLastPick(state, pick);
    }
    return { ok: true, state };
  }
  // 无收贡任务（理论上不会：有贡必有收）→ 直接回牌
  state.phase = "tributeReturn";
  state.current = firstUndoneReturn(state);
  return { ok: true, state };
}

function remainingPicks(state: RoundState): number {
  return state.pickTasks.filter((p) => !p.done).length;
}

/** 某赢家当前可挑选的牌池（其他人不可见，由视图层按视角裁剪） */
export function pickDue(state: RoundState, seat: Seat): { taskIndex: number; pool: CardId[] } | null {
  if (state.phase !== "tributePick") return null;
  const idx = state.pickTasks.findIndex((p) => !p.done);
  if (idx < 0) return null;
  const t = state.pickTasks[idx]!;
  if (t.seat !== seat) return null;
  return { taskIndex: idx, pool: [...state.tributePool] };
}

/** 挑牌：按名次顺序挑选；最后一名自动获得剩余牌 */
export function submitPick(state: RoundState, seat: Seat, cardIds: readonly CardId[]): ActResult {
  if (state.phase !== "tributePick") return fail("WRONG_PHASE", "当前不在收贡挑选阶段");
  const due = pickDue(state, seat);
  if (!due) return fail("NOT_YOUR_PICK", "现在不是你的挑选回合");
  const task = state.pickTasks[due.taskIndex]!;
  // 规则：除最后一名赢家外，每人挑选 1 张；最后一名自动获得牌池剩余全部牌
  const isLast = remainingPicks(state) === 1;
  if (isLast) {
    // 最后一名：自动获得剩余（不接受手动提交）
    return fail("AUTO_PICK", "最后一名赢家自动获得剩余牌");
  }
  if (cardIds.length !== 1) return fail("INVALID_ARGS", "本次挑选需选择 1 张牌");
  if (new Set(cardIds).size !== cardIds.length) return fail("DUPLICATE_CARD", "挑选中有重复牌");
  const id = cardIds[0]!;
  if (!state.tributePool.includes(id)) return fail("CARD_NOT_IN_POOL", "牌池中没有这张牌");
  state.tributePool = state.tributePool.filter((c) => c !== id);
  state.hands[seat].push(id);
  state.hands[seat] = sortCardsDesc(state.hands[seat]);
  task.cards = [id];
  task.done = true;
  pushEvent(state, "tributePick", { seat, cards: [id] });

  const next = nextUndonePick(state);
  if (next) {
    state.current = next.seat;
    if (remainingPicks(state) === 1) completeLastPick(state, next);
    return { ok: true, state };
  }
  finishPicks(state);
  return { ok: true, state };
}

/** 最后一名赢家自动获得剩余全部牌 */
function completeLastPick(state: RoundState, task: PickTask): void {
  const rest = [...state.tributePool];
  state.tributePool = [];
  state.hands[task.seat].push(...rest);
  state.hands[task.seat] = sortCardsDesc(state.hands[task.seat]);
  task.cards = rest;
  task.done = true;
  pushEvent(state, "tributePick", { seat: task.seat, cards: rest, auto: true });
  finishPicks(state);
}

/** 收贡挑选完成 → 生成回牌任务（赢家各回一张给“自己所收贡牌的原贡牌者”） */
function finishPicks(state: RoundState): void {
  const assignments: Partial<Record<Seat, CardId[]>> = {};
  const winnersOrdered: Seat[] = [];
  for (const p of state.pickTasks) {
    if (p.cards) assignments[p.seat] = [...p.cards];
    winnersOrdered.push(p.seat);
  }
  // 保留 buildTributePlan 定义的收贡顺序：按 pickTasks 原顺序（名次）生成回牌
  const returns = pairReturnsByOrigin(winnersOrdered, assignments, state.giveTasks);
  // 回牌顺序：按名次顺序（与收贡顺序一致）
  state.returnTasks = returns;
  state.phase = "tributeReturn";
  state.current = firstUndoneReturn(state);
  pushEvent(state, "tributePicked", {
    assignments: Object.fromEntries(Object.entries(assignments).map(([k, v]) => [k, v])),
  });
}

/** 某座位当前是否轮到回牌；仅当“第一个未完成的回牌任务”属于该座位时返回 */
export function returnDue(state: RoundState, seat: Seat): { taskIndex: number; receiver: Seat } | null {
  if (state.phase !== "tributeReturn") return null;
  const idx = state.returnTasks.findIndex((t) => !t.done);
  if (idx < 0) return null;
  const t = state.returnTasks[idx]!;
  if (t.giver !== seat) return null;
  return { taskIndex: idx, receiver: t.receiver };
}

/** 兼容旧协议：不再创建回牌池，所有赢家均使用 submitReturn。 */
export function returnGiveDue(_state: RoundState, _seat: Seat): { count: number } | null {
  return null;
}
export function returnPickDue(_state: RoundState, _seat: Seat): { taskIndex: number; pool: CardId[] } | null {
  return null;
}
export function submitReturnGive(_state: RoundState, _seat: Seat, _cardIds: readonly CardId[]): ActResult {
  return fail("WRONG_PHASE", "请逐人回牌");
}
export function submitReturnPick(_state: RoundState, _seat: Seat, _cardIds: readonly CardId[]): ActResult {
  return fail("WRONG_PHASE", "已取消回牌池");
}

/** 回牌：回任意一张手牌（默认允许回刚收到的贡牌与关键牌，配置可关） */
export function submitReturn(state: RoundState, seat: Seat, cardIds: readonly CardId[]): ActResult {
  if (state.phase !== "tributeReturn") return fail("WRONG_PHASE", "当前不在回牌阶段");
  const due = returnDue(state, seat);
  if (!due) return fail("NOT_YOUR_RETURN", "现在不是你的回牌回合");
  if (cardIds.length !== 1) return fail("INVALID_PATTERN", "回牌只能回一张");
  const id = cardIds[0]!;
  if (!state.hands[seat].includes(id)) return fail("CARD_NOT_IN_HAND", "你的手牌中没有这张牌");
  if (!TRIBUTE_CONFIG.allowReturnKeyCards && (id === CARD_SA || id === CARD_S3)) {
    return fail("INVALID_CARD", "规则配置不允许回黑桃A/黑桃3");
  }
  if (
    !TRIBUTE_CONFIG.allowReturningGivenCard &&
    state.giveTasks.some((t) => t.cards.includes(id))
  ) {
    return fail("INVALID_CARD", "规则配置不允许把贡牌回出去");
  }
  const task = state.returnTasks[due.taskIndex]!;
  state.hands[seat] = state.hands[seat].filter((c) => c !== id);
  state.hands[task.receiver].push(id);
  state.hands[task.receiver] = sortCardsDesc(state.hands[task.receiver]);
  task.done = true;
  task.card = id;
  pushEvent(state, "tributeReturn", { from: seat, to: task.receiver, cards: [id] });

  const nextReturn = firstUndoneReturn(state);
  if (nextReturn !== null) {
    state.current = nextReturn;
    return { ok: true, state };
  }
  // 回牌结束 → 由手内拥有方块4的玩家先出（Q5：不论贡牌、不论输赢）
  const leader = firstLeaderOf(state);
  pushEvent(state, "tributeDone", { leader });
  beginPlay(state, leader);
  return { ok: true, state };
}

// ============ 动作：出牌 / 过牌 ============

/** 出牌校验并执行（核心） */
export function playCards(state: RoundState, seat: Seat, cardIds: readonly CardId[]): ActResult {
  if (state.phase === "settled") return fail("SETTLED", "本局已结束");
  if (state.phase !== "playing") return fail("WRONG_PHASE", "当前不在出牌阶段");
  if (state.current !== seat) return fail("NOT_YOUR_TURN", "还没轮到你出牌");
  if (state.finished.includes(seat)) return fail("ALREADY_DONE", "你已经出完牌了");
  if (cardIds.length === 0) return fail("INVALID_PATTERN", "至少要出一张牌");
  if (new Set(cardIds).size !== cardIds.length) return fail("DUPLICATE_CARD", "出牌中有重复牌");
  for (const id of cardIds) {
    if (!DECK_SET.has(id)) return fail("INVALID_CARD", "未知的牌");
    if (!state.hands[seat].includes(id)) return fail("CARD_NOT_IN_HAND", "你的手牌中没有这张牌");
  }

  const isLeading = state.lastPlay === null;
  const pattern = detectPattern(cardIds);
  if (!pattern) return fail("INVALID_PATTERN", "这组牌不构成合法牌型");

  // 每局第一次领出必须包含方块4（已确认第三轮：不只首局）
  if (isLeading && state.mustInclude && !cardIds.includes(state.mustInclude)) {
    return fail("MUST_INCLUDE_CARD", "本局第一次出牌必须包含方块4（♦4）");
  }

  if (!isLeading) {
    const prevPattern = detectPattern(state.lastPlay!.cards)!;
    if (pattern.cards.length !== prevPattern.cards.length) {
      return fail("INVALID_PATTERN", "跟牌张数必须与上家相同");
    }
    if (!canBeat(prevPattern, pattern)) return fail("CANNOT_BEAT", "打不过上家的牌");
  }

  // 关键牌打出 → 公开出牌者身份（已确认 Q6：只有打出 ♠A/♠3 时才公开；独狼两张都打出后才公开为独狼）
  const keyCards = cardIds.filter((c) => c === CARD_SA || c === CARD_S3);
  if (keyCards.length > 0) {
    const prevKeys = state.playedKeyCards[seat] ?? [];
    state.playedKeyCards[seat] = [...new Set([...prevKeys, ...keyCards])];
    const totalKeys = state.playedKeyCards[seat]!.length;
    // 独狼需♠A与♠3都打出后才公开为独狼；在此之前（或 2v2 地主）公开为地主
    const publicRole: Role =
      state.roles[seat] === "doubleLandlord" && totalKeys < 2 ? "landlord" : state.roles[seat];
    const firstReveal = !state.revealedSeats.includes(seat);
    const roleChanged = state.revealedRoles[seat] !== publicRole;
    if (firstReveal) state.revealedSeats.push(seat);
    if (firstReveal || roleChanged) {
      state.revealedRoles[seat] = publicRole;
      pushEvent(state, "identityRevealed", {
        seat,
        role: publicRole,
        cards: keyCards,
      });
    }
  }

  state.hands[seat] = state.hands[seat].filter((c) => !cardIds.includes(c));
  state.lastPlay = { seat, cards: [...cardIds] };
  state.trickPlays.push({ seat, cards: [...cardIds] });
  // 有人压过 → 新的应牌周期开始，清空此前所有人的过牌标记（包括自己）
  state.passed = [];
  if (isLeading && state.mustInclude) {
    // 首局首次领出（必须含 ♦4）已完成；之后不再要求
    state.mustInclude = null;
    state.initialLeadPending = false;
  }

  pushEvent(state, "play", { seat, cards: [...cardIds], kind: pattern.kind, leading: isLeading });

  if (state.hands[seat].length === 0) {
    handleEmptyHand(state, seat);
    return { ok: true, state };
  }

  syncReports(state);

  const next = nextEligible(state, seat);
  if (next === null) {
    // 其余有牌玩家都已过牌 → 当前玩家重新领出
    beginPlay(state, seat);
    return { ok: true, state };
  }
  state.current = next;
  return { ok: true, state };
}

/** 过牌（要不起 / 不要接） */
export function pass(state: RoundState, seat: Seat): ActResult {
  if (state.phase === "settled") return fail("SETTLED", "本局已结束");
  if (state.phase !== "playing") return fail("WRONG_PHASE", "当前不在出牌阶段");
  if (state.current !== seat) return fail("NOT_YOUR_TURN", "还没轮到你操作");
  if (state.finished.includes(seat)) return fail("ALREADY_DONE", "你已经出完牌了");
  if (state.lastPlay === null) return fail("MUST_LEAD", "轮到你领出，不能过牌");

  state.passed.push(seat);
  pushEvent(state, "pass", { seat });

  const lastSeat = state.lastPlay!.seat;
  const lastSeatFinished = state.hands[lastSeat].length === 0;

  const next = nextEligible(state, seat);
  if (next !== null && next !== lastSeat) {
    state.current = next;
    return { ok: true, state };
  }

  // 除 lastSeat 外其余有牌玩家均已过牌 → 一墩结束
  if (lastSeatFinished) {
    // 出完者最后一手无人接手（其余有牌玩家都过牌）→ 其下家获得出牌权
    handOverToNext(state, lastSeat);
    return { ok: true, state };
  }
  // 出牌者仍在场 → 由其重新领出
  beginPlay(state, lastSeat);
  return { ok: true, state };
}

// ============ 超时自动动作 ============

export type AutoAction =
  | { kind: "declareDouble" }
  | { kind: "tribute"; cardIds: CardId[] }
  | { kind: "pick"; cardIds: CardId[] }
  | { kind: "return"; cardIds: CardId[] }
  | { kind: "returnGive"; cardIds: CardId[] }
  | { kind: "returnPick"; cardIds: CardId[] }
  | { kind: "play"; cardIds: CardId[] }
  | { kind: "pass" }
  | { kind: "none" };

const byPowerAsc = (a: CardId, b: CardId): number =>
  parseCard(a).power - parseCard(b).power || a.localeCompare(b);

/** 计算某座位在当前阶段超时时服务端应自动执行的动作 */
export function autoActionFor(state: RoundState, seat: Seat): AutoAction {
  if (state.phase === "tributeGive") {
    const due = giveDue(state, seat);
    if (due) return { kind: "tribute", cardIds: due.cards };
  }
  if (state.phase === "tributePick") {
    const due = pickDue(state, seat);
    if (due) {
      // 自动挑选：从牌池取最小的一张（最后一名由状态机自动获得剩余）
      const sorted = [...due.pool].sort(byPowerAsc);
      return { kind: "pick", cardIds: sorted.length ? [sorted[0]!] : [] };
    }
  }
  if (state.phase === "tributeReturn") {
    const due = returnDue(state, seat);
    if (due) {
      const sorted = [...state.hands[seat]].sort(byPowerAsc);
      const allowed = sorted.filter(
        (id) => TRIBUTE_CONFIG.allowReturnKeyCards || (id !== CARD_SA && id !== CARD_S3),
      );
      // 自动回牌：优先回最小的一张，但尽量不回 ♦4（把先出权留给对手不划算）
      const pick = allowed.find((id) => id !== CARD_D4) ?? allowed[0];
      return { kind: "return", cardIds: pick ? [pick] : [] };
    }
  }
  if (state.phase === "playing" && state.current === seat) {
    const isLeading = state.lastPlay === null;
    const hand = state.hands[seat];
    if (isLeading) {
      if (state.mustInclude && hand.includes(state.mustInclude)) {
        // 每局首手：出含 ♦4 的合法牌型（单张 ♦4 即合法）
        return { kind: "play", cardIds: [state.mustInclude] };
      }
      const lowest = [...hand].sort((a, b) => parseCard(a).power - parseCard(b).power)[0]!;
      return { kind: "play", cardIds: [lowest] };
    }
    const prev = detectPattern(state.lastPlay!.cards)!;
    // findBeatingPlays 已按完整牌力升序排列。
    const options = findBeatingPlays(hand, prev);
    if (options.length === 0) return { kind: "pass" };
    return { kind: "play", cardIds: [...options[0]!.cards] };
  }
  return { kind: "none" };
}

/** 执行自动动作 */
export function applyAutoAction(state: RoundState, seat: Seat): ActResult {
  const act = autoActionFor(state, seat);
  switch (act.kind) {
    case "declareDouble":
      return declareDouble(state, seat);
    case "tribute":
      return submitTribute(state, seat, act.cardIds);
    case "pick":
      return submitPick(state, seat, act.cardIds);
    case "return":
      return submitReturn(state, seat, act.cardIds);
    case "returnGive":
      return submitReturnGive(state, seat, act.cardIds);
    case "returnPick":
      return submitReturnPick(state, seat, act.cardIds);
    case "play":
      return playCards(state, seat, act.cardIds);
    case "pass":
      return pass(state, seat);
    case "none":
      return fail("WRONG_PHASE", "当前阶段不需要该玩家行动");
  }
}

// ============ 跨局状态 ============

/** 本局结束后的上一局信息（下一局贡牌/先出依据） */
export function toPrevRoundInfo(state: RoundState): PrevRoundInfo {
  if (!state.result) throw new Error("round not settled");
  return {
    ranks: [...state.result.ranks],
    outcome: state.result.outcome,
    roles: { ...state.roles },
    saHolder: state.saHolder,
  };
}

/** 下一局洗牌者：本局拿到黑桃A的玩家 */
export function nextShuffler(state: RoundState): Seat {
  return state.saHolder;
}

/** 创建初始 MatchState（首局，房主座位为洗牌者） */
export function initialMatch(hostSeat: Seat = 0): MatchState {
  return { handNo: 1, prev: null, shufflerSeat: hostSeat };
}

/** 由已结束本局生成下一局 MatchState */
export function advanceMatch(state: RoundState, match: MatchState): MatchState {
  return { handNo: match.handNo + 1, prev: toPrevRoundInfo(state), shufflerSeat: nextShuffler(state) };
}

/** 按 MatchState 开始下一局 */
export function startNextRound(match: MatchState, rng: Rng): RoundState {
  return startRound({
    handNo: match.handNo,
    firstRound: match.handNo === 1,
    shufflerSeat: match.shufflerSeat,
    rng,
    prev: match.prev,
  });
}

export { cardPowerOf as cardPower };

function cardPowerOf(id: CardId | undefined): number {
  if (!id) return -1;
  const p = detectPattern([id]);
  return p ? p.key[0]! * 100 + p.key[1]! : -1;
}

// 供测试/工具重导出
export type { GiveTask, ReturnTask };
