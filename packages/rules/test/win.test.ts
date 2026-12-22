import { describe, expect, it } from "vitest";
import {
  WIN_TABLE,
  judgeWin,
  judgeWinPartial,
  judgeWinPrefix,
  type WinToken,
} from "../src/win.js";
import type { Outcome, Role, Seat } from "../src/types.js";

function rolesFromTokens(tokens: WinToken[]): Record<Seat, Role> {
  // tokens 依次分配给座位 0..n-1，剩余座位为农民（只影响补齐名次，不影响判定）
  const r = {} as Record<Seat, Role>;
  for (const s of [0, 1, 2, 3] as Seat[]) {
    const t = tokens[s] ?? "F";
    r[s] = t === "L" ? "landlord" : t === "F" ? "farmer" : "doubleLandlord";
  }
  return r;
}

describe("胜负表：配置面板", () => {
  it("共 8 条（用户表第 3、6 行重复合并），互不为前缀", () => {
    expect(WIN_TABLE).toHaveLength(8);
    for (let i = 0; i < WIN_TABLE.length; i++) {
      for (let j = 0; j < WIN_TABLE.length; j++) {
        if (i === j) continue;
        const a = WIN_TABLE[i]!.prefix;
        const b = WIN_TABLE[j]!.prefix;
        const isPrefix = a.length <= b.length && a.every((t, k) => t === b[k]);
        expect(isPrefix, `${a.join("")} is prefix of ${b.join("")}`).toBe(false);
      }
    }
  });
});

describe("胜负表：逐行验证（2v2）", () => {
  // [前缀身份, 期望]
  const cases: [WinToken[], Outcome, string][] = [
    [["L", "L"], "landlordWin", "地主、地主、空、空 => 地主胜"],
    [["L", "F", "L"], "landlordWin", "地主、农民、地主、空 => 地主胜"],
    [["F", "F"], "farmerWin", "农民、农民、空、空 => 农民胜（第 3、6 行）"],
    [["F", "L", "F"], "farmerWin", "农民、地主、农民、空 => 农民胜"],
    [["L", "F", "F"], "draw", "地主、农民、农民、空 => 平局"],
    [["F", "L", "L"], "draw", "农民、地主、地主、空 => 平局"],
  ];
  for (const [prefix, expected, label] of cases) {
    it(label, () => {
      const roles = rolesFromTokens(prefix);
      const finished = prefix.map((_, i) => i as Seat);
      expect(judgeWinPrefix(finished, roles)).toBe(expected);
      expect(judgeWin(finished, roles)?.outcome).toBe(expected);
    });
  }
});

describe("胜负表：逐行验证（独狼）", () => {
  it("独狼 => 独狼胜", () => {
    const roles = rolesFromTokens(["D"]);
    expect(judgeWinPrefix([0], roles)).toBe("doubleLandlordWin");
    const j = judgeWin([0], roles)!;
    expect(j.winnerSeats).toEqual([0]);
    expect(j.loserSeats.slice().sort()).toEqual([1, 2, 3]);
  });

  it("农民、独狼、空、空 => 平局", () => {
    const roles = rolesFromTokens(["F", "D"]);
    const j = judgeWin([0, 1], roles)!;
    expect(j.outcome).toBe("draw");
    expect(j.winnerSeats).toEqual([]);
    expect(j.loserSeats).toEqual([]);
  });

  it("缺项补全：农民、农民、独狼 => 农民胜；独狼最后 => 农民胜（TODO 待确认）", () => {
    const roles = rolesFromTokens(["F", "F", "D"]);
    // 座位 0,1 农民；座位 2 独狼；座位 3 农民
    expect(judgeWin([0, 1, 2], roles)?.outcome).toBe("farmerWin");
    expect(judgeWin([0, 1, 2, 3], roles)?.outcome).toBe("farmerWin");
    // 独狼第 3 名之前农民已包揽前二
    expect(judgeWin([0, 1], roles)?.outcome).toBe("farmerWin");
  });

  it("仅一名农民完赛不能判定", () => {
    const roles = rolesFromTokens(["D"]);
    expect(judgeWinPrefix([1], roles)).toBeNull();
    expect(judgeWinPartial([1], roles)).toBeNull();
    // 独狼是第 1 名才直接判独狼胜
    expect(judgeWinPrefix([0], roles)).toBe("doubleLandlordWin");
  });
});

describe("胜负判定：2v2 全排列穷举", () => {
  const roles: Record<Seat, Role> = { 0: "landlord", 1: "landlord", 2: "farmer", 3: "farmer" };

  function permutations(arr: Seat[]): Seat[][] {
    if (arr.length <= 1) return [arr];
    return arr.flatMap((x, i) =>
      permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p]),
    );
  }

  /** 独立于配置表的参考判定：按身份前缀查表 */
  function reference(order: Seat[]): Outcome | null {
    const t = order.map((s) => (roles[s] === "landlord" ? "L" : "F"));
    const map: Record<string, Outcome> = {
      LL: "landlordWin",
      LFL: "landlordWin",
      FF: "farmerWin",
      FLF: "farmerWin",
      LFF: "draw",
      FLL: "draw",
    };
    for (let k = 1; k <= 3; k++) {
      const hit = map[t.slice(0, k).join("")];
      if (hit) return hit;
    }
    return null;
  }

  it("24 种完赛顺序全部被判定，且与参考实现一致", () => {
    const orders = permutations([0, 1, 2, 3]);
    expect(orders).toHaveLength(24);
    for (const order of orders) {
      const expected = reference(order);
      expect(expected).not.toBeNull();
      for (let k = 1; k <= 4; k++) {
        expect(judgeWinPrefix(order.slice(0, k), roles), `${order.join("")} k=${k}`).toBe(
          reference(order.slice(0, k)),
        );
      }
      expect(judgeWinPrefix(order, roles)).toBe(expected);
      expect(judgeWin(order, roles)?.outcome).toBe(expected);
    }
  });

  it("决定名次：一旦可判定立即结算（不需要等四人全部完赛）", () => {
    // 同队包揽前二
    expect(judgeWinPrefix([0, 1], roles)).toBe("landlordWin");
    expect(judgeWinPrefix([2, 3], roles)).toBe("farmerWin");
    // 第 1 名单独无法判定
    expect(judgeWinPrefix([0], roles)).toBeNull();
    expect(judgeWinPrefix([2], roles)).toBeNull();
    // 交错
    expect(judgeWinPrefix([0, 2, 1], roles)).toBe("landlordWin"); // 地主,农民,地主
    expect(judgeWinPrefix([2, 0, 3], roles)).toBe("farmerWin"); // 农民,地主,农民
    expect(judgeWinPrefix([0, 2, 3], roles)).toBe("draw"); // 地主,农民,农民
    expect(judgeWinPrefix([2, 0, 1], roles)).toBe("draw"); // 农民,地主,地主
    // 前两名为 L,F 时尚未确定（可能 LFL→地主胜 / LFF→平局 / L? 第三名决出）
    expect(judgeWinPrefix([0, 2], roles)).toBeNull();
    expect(judgeWinPrefix([2, 0], roles)).toBeNull();
  });

  it("名次补齐：未完成玩家按剩余手牌张数升序（相同按座位号）", () => {
    const j1 = judgeWin([0, 2, 1], roles)!;
    expect(j1.outcome).toBe("landlordWin");
    expect(j1.winnerSeats.slice().sort()).toEqual([0, 1]);
    expect(j1.loserSeats.slice().sort()).toEqual([2, 3]);

    const j2 = judgeWin([3, 2], roles)!;
    expect(j2.outcome).toBe("farmerWin");
    // 未完成座位 [0,1] 均为 0 张 → 按座位号
    expect(j2.ranks.slice(0, 2)).toEqual([3, 2]);

    const j3 = judgeWin([0, 2, 3], roles, { 1: 4 })!;
    expect(j3.ranks).toEqual([0, 2, 3, 1]);
    expect(j3.outcome).toBe("draw");

    // 无剩余手牌信息时按座位号补齐
    const j4 = judgeWin([2, 0, 1], roles)!;
    expect(j4.ranks.length).toBe(4);
    expect(j4.ranks.slice(0, 3)).toEqual([2, 0, 1]);
  });

  it("重复表行（农民、农民）合并后结果一致", () => {
    const rows = WIN_TABLE.filter((r) => r.prefix.join("") === "FF");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("farmerWin");
  });
});
