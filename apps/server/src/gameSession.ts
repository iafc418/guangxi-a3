import {
  advanceMatch,
  applyAutoAction,
  autoActionFor,
  declareDouble,
  pass,
  playCards,
  startNextRound,
  submitReturn,
  submitReturnGive,
  submitReturnPick,
  submitPick,
  submitTribute,
  type ActResult,
  type AutoAction,
  type CardId,
  type MatchState,
  type RoundEvent,
  type RoundState,
  type Seat,
} from "@gx-a3/rules";
import { unrefTimer, type RuntimeConfig } from "./runtimeConfig.js";
import type { Rng } from "@gx-a3/rules";

export interface GameSessionHost {
  /** 状态发生变化：通知房间广播脱敏视图 */
  broadcast(): void;
  /** 本局结束：落盘回放日志 */
  persistRound(round: RoundState): void;
}

/**
 * 一局/多局的权威对局会话（房间内唯一）。
 * - 包装 rules 包的状态机函数；所有动作先校验再由服务端执行。
 * - 维护回合计时器：超时自动过牌/出最小合法牌/自动贡牌回牌/自动声明独狼；
 *   连续超时达到阈值进入“托管”（本局内自动代打），手动操作或取消托管可退出。
 */
export class GameSession {
  public round: RoundState;
  public match: MatchState;
  /** 每个座位的连续超时计数 */
  private timeoutCounts: [number, number, number, number] = [0, 0, 0, 0];
  /** 托管标记（自动代打） */
  public autoPlay: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  /** 人机座位：这些座位由服务端按规则引擎自动动作代打 */
  public botSeats: Set<Seat> = new Set();
  /** 当前行动截止时间（epoch ms），无截止时为 null */
  public turnDeadline: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private eventCursor = 0;
  private persistedHandNo = 0;
  private disposed = false;

  constructor(
    private readonly cfg: RuntimeConfig,
    private readonly rng: Rng,
    private readonly host: GameSessionHost,
  ) {
    this.match = { handNo: 1, prev: null, shufflerSeat: 0 };
    this.round = startNextRound(this.match, rng);
    this.eventCursor = this.round.events.length; // roundStart 已随初始状态广播
  }

  /** 首局启动：设置回合计时器并广播初始状态（须在房间挂上 session 后调用） */
  public start(): void {
    this.sync();
  }

  /** 设置人机座位（对局开始前调用；这些座位由服务端自动代打） */
  public setBots(seats: readonly Seat[]): void {
    this.botSeats = new Set(seats);
  }

  public isBot(seat: Seat): boolean {
    return this.botSeats.has(seat);
  }

  /** 开始下一局（本局必须已结算） */
  public beginNextHand(): { ok: true } | { ok: false; code: string; message: string } {
    if (this.round.phase !== "settled") return { ok: false, code: "ROUND_NOT_SETTLED", message: "本局尚未结束" };
    this.match = advanceMatch(this.round, this.match);
    this.resetPerHand();
    this.round = startNextRound(this.match, this.rng);
    this.eventCursor = 0;
    this.sync();
    return { ok: true };
  }

  private resetPerHand(): void {
    this.timeoutCounts = [0, 0, 0, 0];
    this.autoPlay = [false, false, false, false];
  }

  /** 手动操作后：重置超时计数并退出托管（重新接管） */
  private onManualAction(seat: Seat): void {
    this.timeoutCounts[seat] = 0;
    this.autoPlay[seat] = false;
  }

  public play(seat: Seat, cardIds: readonly CardId[]): ActResult {
    return this.apply(seat, () => playCards(this.round, seat, cardIds));
  }
  public pass(seat: Seat): ActResult {
    return this.apply(seat, () => pass(this.round, seat));
  }
  public tribute(seat: Seat, cardIds: readonly CardId[]): ActResult {
    return this.apply(seat, () => submitTribute(this.round, seat, cardIds));
  }
  public returnCards(seat: Seat, cardIds: readonly CardId[]): ActResult {
    return this.apply(seat, () => submitReturn(this.round, seat, cardIds));
  }
  public returnGive(seat: Seat, cardIds: readonly CardId[]): ActResult {
    return this.apply(seat, () => submitReturnGive(this.round, seat, cardIds));
  }
  public returnPick(seat: Seat, cardIds: readonly CardId[]): ActResult {
    return this.apply(seat, () => submitReturnPick(this.round, seat, cardIds));
  }
  public pick(seat: Seat, cardIds: readonly CardId[]): ActResult {
    return this.apply(seat, () => submitPick(this.round, seat, cardIds));
  }
  public declareDouble(seat: Seat): ActResult {
    return this.apply(seat, () => declareDouble(this.round, seat));
  }

  private apply(seat: Seat, fn: () => ActResult): ActResult {
    if (this.disposed) return { ok: false, code: "DISPOSED", message: "对局已结束" };
    if (this.round.phase === "settled") return { ok: false, code: "SETTLED", message: "本局已结束" };
    const res = fn();
    if (res.ok) {
      this.onManualAction(seat);
      this.sync();
    }
    return res;
  }

  /** 取消自己的托管（若已开启） */
  public cancelAuto(seat: Seat): boolean {
    const was = this.autoPlay[seat];
    this.autoPlay[seat] = false;
    this.timeoutCounts[seat] = 0;
    if (was && !this.disposed) this.sync();
    return was;
  }

  private pushEvent(round: RoundState, type: string, payload: Record<string, unknown> = {}): void {
    round.events.push({ type, ...payload, at: Date.now() });
  }

  /** 当前行动者（无则 null） */
  public actor(): Seat | null {
    if (this.disposed) return null;
    const r = this.round;
    if (r.phase === "settled" || r.phase === "dealing") return null;
    return r.current;
  }

  /**
   * 状态同步：广播新增事件 → 重置/设置回合计时器 → 广播脱敏状态；结算时落盘一次。
   */
  public sync(): void {
    if (this.disposed) return;
    const round = this.round;
    // 1) 新增事件
    const fresh = round.events.slice(this.eventCursor);
    this.eventCursor = round.events.length;
    if (fresh.length > 0) this.host.onEvents?.(round.handNo, fresh);

    // 2) 计时器
    this.clearTimer();
    if (round.phase === "settled") {
      this.turnDeadline = null;
      if (this.persistedHandNo !== round.handNo) {
        this.persistedHandNo = round.handNo;
        this.host.persistRound(round);
      }
    } else {
      const seat = this.actor();
      if (seat === null) {
        this.turnDeadline = null;
      } else {
        const isBot = this.botSeats.has(seat);
        const delay = isBot
          ? this.cfg.botDelayMs
          : this.autoPlay[seat]
            ? this.cfg.autoPlayDelayMs
            : this.cfg.turnTimeoutMs;
        this.turnDeadline = Date.now() + delay;
        this.timer = setTimeout(() => this.onTimer(), delay);
        unrefTimer(this.timer);
      }
    }

    // 3) 广播
    this.host.broadcast();
  }

  private onTimer(): void {
    this.timer = null;
    if (this.disposed) return;
    const round = this.round;
    const seat = round.current;
    if (round.phase === "settled" || round.phase === "dealing" || seat === null) return;
    if (round.current !== seat) return;

    const act = autoActionFor(round, seat);
    if (act.kind === "none") return;
    const isBot = this.botSeats.has(seat);
    const wasAuto = this.autoPlay[seat];
    const res = applyAutoAction(round, seat);
    if (!res.ok) {
      console.error(`[game] auto action failed for seat ${seat}: ${res.code} ${res.message}`);
      // 兜底：重新排程，避免卡死
      this.sync();
      return;
    }
    if (isBot) {
      // 人机正常行动：记 bot 事件，不计超时/托管
      this.pushEvent(round, "botAction", {
        seat,
        action: act.kind,
        cards: "cardIds" in act ? act.cardIds : undefined,
      });
    } else {
      if (!wasAuto) {
        this.timeoutCounts[seat] = this.timeoutCounts[seat]! + 1;
        if (this.timeoutCounts[seat]! >= this.cfg.autoPlayAfterTimeouts) this.autoPlay[seat] = true;
      }
      this.pushEvent(round, "turnTimeout", {
        seat,
        autoPlay: wasAuto,
        autoPlayEnabled: this.autoPlay[seat],
        action: act.kind,
        cards: "cardIds" in act ? act.cardIds : undefined,
      });
    }
    this.sync();
  }

  /** 清空托管（例如新一局或房间清理）— 保留方法以便显式调用 */
  public clearAuto(): void {
    this.autoPlay = [false, false, false, false];
    this.timeoutCounts = [0, 0, 0, 0];
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimer();
    this.turnDeadline = null;
  }

  /** 供 tests 使用的当前超时计数 */
  public debugTimeoutCounts(): readonly number[] {
    return [...this.timeoutCounts];
  }
}

// 类型扩展：onEvents 可选钩子（在 host 上）
declare module "./gameSession.js" {
  interface GameSessionHost {
    onEvents?(handNo: number, events: RoundEvent[]): void;
  }
}
