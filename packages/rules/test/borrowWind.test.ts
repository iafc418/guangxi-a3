import { describe, expect, it } from "vitest";
import { resolveBorrowWind } from "../src/borrowWind.js";
import type { Seat } from "../src/types.js";

/**
 * 借风（已确认 Q13）：出完者无人接手时，逆时针下一个仍有手牌的玩家获得出牌权。
 * 不再看身份（同阵营/农民/独狼），不再看 ♠A/♠3 是否已出。
 */
describe("借风：出完牌无人接手 → 下家获得出牌权", () => {
  it("下家仍在场 → 给下家", () => {
    expect(resolveBorrowWind({ from: 0, activeSeats: [1, 2, 3] })).toEqual({ from: 0, recipient: 1 });
    expect(resolveBorrowWind({ from: 1, activeSeats: [0, 2, 3] })).toEqual({ from: 1, recipient: 2 });
    expect(resolveBorrowWind({ from: 3, activeSeats: [0, 1, 2] })).toEqual({ from: 3, recipient: 0 });
  });

  it("下家已完赛 → 顺延到逆时针下一个有牌玩家", () => {
    expect(resolveBorrowWind({ from: 0, activeSeats: [2, 3] })).toEqual({ from: 0, recipient: 2 });
    expect(resolveBorrowWind({ from: 1, activeSeats: [3] })).toEqual({ from: 1, recipient: 3 });
  });

  it("不再按身份区分：无论谁出完，都只看下一个有牌玩家", () => {
    // 出完者为地主、农民、独狼时结果完全由 activeSeats 决定，与身份无关
    for (const from of [0, 1, 2, 3] as Seat[]) {
      const active = ([0, 1, 2, 3] as Seat[]).filter((s) => s !== from);
      const expected = active.find((s) => s === ((from + 1) % 4)) ?? active[0]!;
      expect(resolveBorrowWind({ from, activeSeats: active }).recipient).toBe(expected);
    }
  });

  it("已无其他有牌玩家（理论上已结算）→ 返回出完者自身避免死锁", () => {
    expect(resolveBorrowWind({ from: 2, activeSeats: [] })).toEqual({ from: 2, recipient: 2 });
  });
});
