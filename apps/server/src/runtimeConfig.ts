/** Browser timers are numeric; Node timers should not keep the process alive. */
export function unrefTimer(timer: number | { unref(): void }): void {
  if (typeof timer !== "number") timer.unref();
}

export interface RuntimeConfig {
  /** 每步决策超时（毫秒）。超时后自动执行默认动作（过牌/最小牌/贡牌/声明独狼）。 */
  turnTimeoutMs: number;
  /** 托管玩家自动行动的延迟（毫秒） */
  autoPlayDelayMs: number;
  /** 人机（bot）每次行动的延迟（毫秒），让节奏像真人 */
  botDelayMs: number;
  /** 连续超时多少次进入托管 */
  autoPlayAfterTimeouts: number;
  /** 房间无人连接后的保留时长（毫秒） */
  roomTtlMs: number;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  /** 是否允许客户端在 room:create 时传 seed（仅测试/E2E） */
  allowClientSeed: boolean;
}

export const runtimeDefaults: RuntimeConfig = {
  turnTimeoutMs: 30_000,
  autoPlayDelayMs: 800,
  botDelayMs: 700,
  autoPlayAfterTimeouts: 2,
  roomTtlMs: 30 * 60 * 1000,
  rateLimitWindowMs: 10_000,
  rateLimitMax: 30,
  allowClientSeed: false,
};

export interface ReplayEvent {
  type: string;
  [key: string]: unknown;
}

export interface ReplayRecord {
  roomCode: string;
  handNo: number;
  outcome: string;
  ranks: number[];
  events: ReplayEvent[];
  finishedAt: string;
}
