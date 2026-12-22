import { describe, expect, it } from "vitest";
import { mulberry32 } from "../src/rng.js";
import {
  startRound,
  applyAutoAction,
  autoActionFor,
  advanceMatch,
  initialMatch,
  startNextRound,
} from "../src/roundState.js";
import type { Seat } from "../src/types.js";

describe("随机整局模拟（托管动作）：状态机必达结算且不变量成立", () => {
  it("200 个种子第 1 局均正常结算", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = mulberry32(seed);
      const state = startRound({
        handNo: 1, firstRound: true, shufflerSeat: 0, rng,
      });
      let steps = 0;
      while (state.phase !== "settled" && steps < 5000) {
        const seat = state.current!;
        const act = autoActionFor(state, seat);
        expect(act.kind, `seed=${seed} phase=${state.phase} seat=${seat}`).not.toBe("none");
        const res = applyAutoAction(state, seat);
        expect(res.ok, `seed=${seed} step=${steps}: ${res.ok ? "" : res.code + " " + res.message}`).toBe(true);
        steps++;
        // 手牌不重复，总数不超过 52
        const cards = ([0, 1, 2, 3] as Seat[]).flatMap((s) => state.hands[s]);
        expect(cards.length).toBeLessThanOrEqual(52);
        expect(new Set(cards).size).toBe(cards.length);
      }
      expect(state.phase, `seed=${seed}`).toBe("settled");
      expect(state.result).not.toBeNull();
      expect(state.result!.ranks).toHaveLength(4);
      expect(new Set(state.result!.ranks).size).toBe(4);
      expect(steps).toBeLessThan(5000);
    }
  });

  it("连续多局跨局状态：洗牌者=上局 ♠A 持有者，局号递增", () => {
    const rng = mulberry32(42);
    let match = initialMatch(0);
    let state = startRound({
      handNo: 1, firstRound: true, shufflerSeat: 0, rng,
    });
    for (let hand = 1; hand <= 8; hand++) {
      let steps = 0;
      while (state.phase !== "settled" && steps < 5000) {
        const seat = state.current!;
        const res = applyAutoAction(state, seat);
        expect(res.ok, `hand=${hand} step=${steps}: ${res.ok ? "" : res.code + " " + res.message}`).toBe(true);
        steps++;
      }
      expect(state.phase).toBe("settled");
      const next = advanceMatch(state, match);
      expect(next.handNo).toBe(hand + 1);
      expect(next.shufflerSeat).toBe(state.saHolder);
      expect(next.prev?.ranks).toEqual(state.result!.ranks);
      match = next;
      state = startNextRound(match, rng);
      expect(state.handNo).toBe(hand + 1);
      expect(state.firstRound).toBe(false);
      expect(state.shufflerSeat).toBe(match.shufflerSeat);
    }
  });
});
