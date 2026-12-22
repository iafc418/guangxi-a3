import { nextSeat } from "./config.js";
import type { BorrowWindInfo, Seat } from "./types.js";

/**
 * 借风（已确认 Q13）：
 *  - 有人出完牌且未立刻结算 → 剩余仍在场玩家依次尝试接手（跟牌/过牌）；
 *  - 有人接手（压过/出牌）→ 继续此轮；
 *  - 无人接手（其余有牌玩家都过牌）→ 第一名（出完者）的逆时针下家获得出牌权，领出新一轮。
 *
 * 注意：不再区分同阵营/身份，不再看 ♠A/♠3 是否已出。
 */
export interface BorrowWindContext {
  /** 出完最后一手的玩家 */
  from: Seat;
  /** 仍有手牌的活跃座位（不含已完赛者） */
  activeSeats: readonly Seat[];
}

export function resolveBorrowWind(ctx: BorrowWindContext): BorrowWindInfo {
  const { from, activeSeats } = ctx;
  for (let step = 1; step < 4; step++) {
    const s = nextSeat(from, step);
    if (activeSeats.includes(s)) return { from, recipient: s };
  }
  // 没有其他有牌玩家（理论上已结算）→ 回给出完者自身，避免死锁
  return { from, recipient: from };
}
