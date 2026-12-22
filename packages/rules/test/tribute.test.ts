import { describe, expect, it } from "vitest";
import {
  buildTributePlan,
  losersOf,
  winnersOf,
  pickTributeCards,
  describeTributePlan,
  outcomeLabel,
  pairReturnsByOrigin,
} from "../src/tribute.js";
import type { PrevRoundInfo, Seat } from "../src/types.js";
import { buildDeal, roles2v2, rolesDouble } from "./helpers.js";

describe("胜负阵营划分", () => {
  const roles = roles2v2(0, 1);
  it("地主胜：农民是输家，地主是赢家", () => {
    const prev: PrevRoundInfo = { ranks: [0, 1, 2, 3], outcome: "landlordWin", roles, saHolder: 0 };
    expect(winnersOf(prev).sort()).toEqual([0, 1]);
    expect(losersOf(prev).sort()).toEqual([2, 3]);
  });
  it("农民胜：地主是输家", () => {
    const prev: PrevRoundInfo = { ranks: [2, 3, 0, 1], outcome: "farmerWin", roles, saHolder: 0 };
    expect(winnersOf(prev).sort()).toEqual([2, 3]);
    expect(losersOf(prev).sort()).toEqual([0, 1]);
  });
  it("平局无赢家输家（已确认 Q13/A10：平局无输家 → 无贡牌）", () => {
    const prev: PrevRoundInfo = { ranks: [0, 2, 1, 3], outcome: "draw", roles, saHolder: 0 };
    expect(winnersOf(prev)).toEqual([]);
    expect(losersOf(prev)).toEqual([]);
  });
});

describe("贡牌选牌：除 ♠A/♠3 外最大（若最大牌是关键牌则顺位往下）", () => {
  it("pickTributeCards 排除关键牌并按牌力降序", () => {
    const hand = ["SA", "S3", "D4", "S2", "D2", "C5", "CK", "DQ", "H7"];
    expect(pickTributeCards(hand, 1)).toEqual(["S2"]);
    expect(pickTributeCards(hand, 2)).toEqual(["S2", "D2"]);
    expect(pickTributeCards(hand, 3)).toEqual(["S2", "D2", "CK"]);
    expect(pickTributeCards(hand, 10)).toHaveLength(7);
  });

  it("若最大的牌是 ♠A/♠3 则跳过它取下一张（已确认 A9）", () => {
    // 手牌最大的是 ♠3（也是关键牌）→ 排除后最大的是 ♠2
    expect(pickTributeCards(["S3", "S2", "D4"], 1)).toEqual(["S2"]);
    expect(pickTributeCards(["SA", "D2", "D4"], 1)).toEqual(["D2"]);
    // 三张时关键牌都不参与
    expect(pickTributeCards(["S3", "SA", "S2", "D2", "CK"], 3)).toEqual(["S2", "D2", "CK"]);
    // 手中除了关键牌没有别的牌（极端）→ 返回空数组
    expect(pickTributeCards(["SA", "S3"], 3)).toEqual([]);
  });
});

describe("2v2 贡牌：输家各贡一张入牌池 → 赢家按名次挑（最后一名得剩余）→ 各回一张给原贡牌者", () => {
  const roles = roles2v2(0, 1); // 地主 0,1；农民 2,3

  it("地主胜：输家各贡除关键牌外最大一张入池；赢家第 1 名先挑，第 2 名得剩余", () => {
    const prev: PrevRoundInfo = { ranks: [0, 1, 2, 3], outcome: "landlordWin", roles, saHolder: 0 };
    // 输家 2 持 SA（排除）+ S2；输家 3 持 S3（排除）+ D2；其余牌用低牌填充给输家（避免出现比 D2 更大的牌）
    const hands = buildDeal({ 2: ["SA", "S2"], 3: ["S3", "D2"] }, [0, 1], { safeLowSeats: [2, 3] });
    const plan = buildTributePlan(prev, hands);
    expect(plan.exempt).toBe(false);
    // 输家各一个贡牌任务：各贡除关键牌外最大一张
    expect(plan.giveTasks).toHaveLength(2);
    const g2 = plan.giveTasks.find((t) => t.giver === 2)!;
    const g3 = plan.giveTasks.find((t) => t.giver === 3)!;
    expect(g2.cards).toEqual(["S2"]);
    expect(g3.cards).toEqual(["D2"]);
    // 收贡顺序：赢家按名次（座位 0 第 1 名先挑，座位 1 第 2 名得剩余）
    expect(plan.pickTasks.map((p) => p.seat)).toEqual([0, 1]);
    expect(plan.pickTasks.every((p) => !p.done && p.cards === null)).toBe(true);
    // 回牌任务占位：赢家为回牌者，接收方在挑选后按原贡牌者确定
    expect(plan.returnTasks.map((r) => r.giver)).toEqual([0, 1]);
  });

  it("农民胜（第 1 名农民先挑，第 2 名农民得剩余）", () => {
    // 名次 [2, 3, 0, 1]：2,3 农民胜；0 第 3 名；1 第 4 名
    const prev: PrevRoundInfo = { ranks: [2, 3, 0, 1], outcome: "farmerWin", roles, saHolder: 0 };
    const hands = buildDeal({ 0: ["SA", "S2"], 1: ["S3", "D2"] }, [2, 3], { safeLowSeats: [0, 1] });
    const plan = buildTributePlan(prev, hands);
    expect(plan.giveTasks).toHaveLength(2);
    expect(plan.giveTasks.find((t) => t.giver === 0)?.cards).toEqual(["S2"]);
    expect(plan.giveTasks.find((t) => t.giver === 1)?.cards).toEqual(["D2"]);
    expect(plan.pickTasks.map((p) => p.seat)).toEqual([2, 3]);
  });

  it("pairReturnsByOrigin：赢家回牌给“自己所收贡牌的原贡牌者”", () => {
    const giveTasks = [
      { giver: 2 as Seat, cards: ["S2"], done: true },
      { giver: 3 as Seat, cards: ["D2"], done: true },
    ];
    // 第 1 名座位 0 挑了 D2（来自座位 3）；第 2 名座位 1 得剩余 S2（来自座位 2）
    const returns = pairReturnsByOrigin([0, 1], { 0: ["D2"], 1: ["S2"] }, giveTasks);
    expect(returns.map((r) => [r.giver, r.receiver])).toEqual([
      [0, 3],
      [1, 2],
    ]);
    expect(returns.every((r) => !r.done && r.card === null)).toBe(true);
  });

  it("平局无输家 → 无贡牌（已确认 Q10）", () => {
    const prev: PrevRoundInfo = { ranks: [0, 2, 1, 3], outcome: "draw", roles, saHolder: 0 };
    const plan = buildTributePlan(prev, buildDeal({}, []));
    expect(plan.exempt).toBe(true);
    expect(plan.giveTasks).toEqual([]);
    expect(plan.pickTasks).toEqual([]);
  });

  it("首局（prev=null）免贡", () => {
    const plan = buildTributePlan(null, buildDeal({}, []));
    expect(plan.exempt).toBe(true);
    expect(plan.giveTasks).toEqual([]);
  });
});

describe("独狼相关贡牌", () => {
  const roles = rolesDouble(0); // 0 独狼；1,2,3 农民
  it("独狼输且再摸到双关键牌：仍贡三张，三位赢家按名次挑牌", () => {
    const prev: PrevRoundInfo = { ranks: [3, 2, 1, 0], outcome: "farmerWin", roles, saHolder: 0 };
    const hands = buildDeal({ 0: ["SA", "S3", "S2", "H2", "C2"] }, [1, 2, 3], { safeLowSeats: [0] });
    const plan = buildTributePlan(prev, hands);
    expect(plan.declareSeat).toBeNull();
    expect(plan.exempt).toBe(false);
    expect(plan.giveTasks).toEqual([{ giver: 0, cards: ["S2", "H2", "C2"], done: false }]);
    expect(plan.pickTasks.map(p => p.seat)).toEqual([3, 2, 1]);
    expect(plan.returnTasks.map(t => [t.giver, t.receiver])).toEqual([[3,0],[2,0],[1,0]]);
  });

  it("独狼胜：三人各贡一张，统一按来源回牌", () => {
    const prev: PrevRoundInfo = { ranks: [0, 1, 2, 3], outcome: "doubleLandlordWin", roles, saHolder: 0 };
    const hands = buildDeal(
      { 1: ["S2", "SA"], 2: ["H2"], 3: ["D2"] },
      [0],
      { safeLowSeats: [1, 2, 3] },
    );
    const plan = buildTributePlan(prev, hands);
    expect(plan.exempt).toBe(false);
    // 每个农民各一个贡牌任务（各贡除关键牌外最大一张）
    expect(plan.giveTasks.map((t) => t.giver)).toEqual([1, 2, 3]);
    expect(plan.giveTasks.find((t) => t.giver === 1)?.cards).toEqual(["S2"]);
    expect(plan.giveTasks.find((t) => t.giver === 2)?.cards).toEqual(["H2"]);
    expect(plan.giveTasks.find((t) => t.giver === 3)?.cards).toEqual(["D2"]);
    expect(plan.pickTasks.map(p => p.seat)).toEqual([0]);
    expect(plan.returnTasks.map(t => [t.giver, t.receiver])).toEqual([[0, 1], [0, 2], [0, 3]]);
    expect(plan.returnGiveSeat).toBeNull();
    expect(plan.returnGiveCount).toBe(0);
    expect(plan.returnPickTasks).toEqual([]);
  });
});

describe("双关键牌不影响贡牌", () => {
  const roles = roles2v2(0, 1);
  it("输家摸到双关键牌也不免贡", () => {
    const prev: PrevRoundInfo = { ranks: [0, 1, 2, 3], outcome: "landlordWin", roles, saHolder: 0 };
    const hands = buildDeal({ 3: ["SA", "S3"] }, [0, 1]);
    const plan = buildTributePlan(prev, hands);
    expect(plan.declareSeat).toBeNull();
    expect(plan.exempt).toBe(false);
    expect(plan.giveTasks).toHaveLength(2);
    expect(describeTributePlan(plan)).not.toContain("免贡");
  });

  it("赢家摸到双关键牌不触发免贡声明（仍正常贡牌）", () => {
    const prev: PrevRoundInfo = { ranks: [0, 1, 2, 3], outcome: "landlordWin", roles, saHolder: 0 };
    const hands = buildDeal({ 0: ["SA", "S3"] }, [0, 1]);
    const plan = buildTributePlan(prev, hands);
    expect(plan.declareSeat).toBeNull();
    expect(plan.giveTasks).toHaveLength(2);
  });

  it("平局无输家 → 不触发独狼声明（已确认 Q13/A10）", () => {
    const prev: PrevRoundInfo = { ranks: [0, 2, 1, 3], outcome: "draw", roles, saHolder: 0 };
    const plan = buildTributePlan(prev, buildDeal({ 0: ["SA", "S3"] }, []));
    expect(plan.declareSeat).toBeNull();
    expect(plan.exempt).toBe(true);
  });
});

describe("描述与标签", () => {
  it("outcomeLabel", () => {
    expect(outcomeLabel("landlordWin")).toBe("黑胜");
    expect(outcomeLabel("farmerWin")).toBe("白胜");
    expect(outcomeLabel("doubleLandlordWin")).toBe("独狼胜");
    expect(outcomeLabel("draw")).toBe("平局");
  });
  it("describeTributePlan 描述贡牌与收贡顺序", () => {
    const prev: PrevRoundInfo = { ranks: [0, 1, 2, 3], outcome: "landlordWin", roles: roles2v2(0, 1), saHolder: 0 };
    const plan = buildTributePlan(prev, buildDeal({ 2: ["SA"], 3: ["S3"] }, [0, 1]));
    const s = describeTributePlan(plan);
    expect(s).toContain("贡 1 张");
    expect(s).toContain("收贡顺序");
    expect(
      describeTributePlan({
        exempt: true, declareSeat: null, giveTasks: [], pickTasks: [], returnTasks: [],
        returnGiveSeat: null, returnGiveCount: 0, returnPickTasks: [],
      }),
    ).toBe("本局免贡");
  });
});
