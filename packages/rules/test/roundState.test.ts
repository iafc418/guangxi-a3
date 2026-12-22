import { describe, expect, it } from "vitest";
import { mulberry32 } from "../src/rng.js";
import { FULL_DECK } from "../src/cards.js";
import {
  startRound,
  playCards,
  pass,
  declareDouble,
  submitTribute,
  submitPick,
  submitReturn,
  submitReturnGive,
  autoActionFor,
  applyAutoAction,
  advanceMatch,
  initialMatch,
  startNextRound,
  toPrevRoundInfo,
  giveDue,
  returnDue,
  nextShuffler,
} from "../src/roundState.js";
import type {
  CardId,
  PrevRoundInfo,
  Role,
  RoundState,
  Seat,
} from "../src/types.js";
import { buildDeal, deckFromHands, roles2v2 } from "./helpers.js";

/** 直接构造一个进入出牌阶段的确定性状态（用于单元测试转移逻辑） */
function craft(hands: Record<Seat, CardId[]>, roles: Record<Seat, Role>, leader: Seat): RoundState {
  return {
    handNo: 1,
    firstRound: false,
    shufflerSeat: 0,
    saHolder: 0,
    hands: { 0: [...hands[0]], 1: [...hands[1]], 2: [...hands[2]], 3: [...hands[3]] },
    roles: { ...roles },
    phase: "playing",
    declareSeat: null,
    exemptionApplied: true,
    giveTasks: [],
    tributePool: [],
    pickTasks: [],
    returnTasks: [],
    returnGiveSeat: null,
    returnGiveCount: 0,
    returnPool: [],
    returnPickTasks: [],
    leader,
    current: leader,
    lastPlay: null,
    trickPlays: [],
    passed: [],
    finished: [],
    reported: [],
    reportedTwo: [],
    revealedSeats: [],
    revealedRoles: {},
    playedKeyCards: {},
    initialLeadPending: false,
    mustInclude: null,
    borrowWind: null,
    result: null,
    events: [],
  };
}

// ---------- 开局与发牌 ----------

describe("startRound：发牌、身份、先出（已确认 Q5/Q16：无骰子，方块4持有者先出）", () => {
  it("52 张牌全部发出，每人 13 张、无重复；从座位 0 起逆时针逐张发", () => {
    const state = startRound({ handNo: 1, firstRound: true, shufflerSeat: 0, rng: mulberry32(7) });
    const all = ([0, 1, 2, 3] as Seat[]).flatMap((s) => state.hands[s]);
    expect(all).toHaveLength(52);
    expect(new Set(all).size).toBe(52);
    expect(all.sort()).toEqual([...FULL_DECK].sort());
    for (const s of [0, 1, 2, 3] as Seat[]) expect(state.hands[s]).toHaveLength(13);
    // 已确认 Q16：不再有骰子/打色字段
    expect("dice" in state).toBe(false);
    expect("dealStartSeat" in state).toBe(false);
  });

  it("同牌序下牌按座位 0,1,2,3 逐轮锚定（无骰子起始位移）", () => {
    const full = buildDeal({}, []);
    const deck = deckFromHands(full);
    const a = startRound({ handNo: 1, firstRound: true, shufflerSeat: 0, rng: mulberry32(1), deck });
    for (const s of [0, 1, 2, 3] as Seat[]) {
      expect(a.hands[s].slice().sort()).toEqual([...full[s]].sort());
    }
  });

  it("身份：♠A 与 ♠3 持有者为两个地主；同一玩家则为独狼", () => {
    const hands = buildDeal({ 0: ["SA"], 2: ["S3"], 1: ["D4"] }, []);
    const state = startRound({
      handNo: 1, firstRound: true, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands),
    });
    expect(state.roles[0]).toBe("landlord");
    expect(state.roles[2]).toBe("landlord");
    expect(state.roles[1]).toBe("farmer");
    expect(state.roles[3]).toBe("farmer");
    expect(state.revealedSeats).toEqual([]); // 2v2 不公开
    expect(state.saHolder).toBe(0);
    // Q5：♦4 持有者先出（座位 1）
    expect(state.phase).toBe("playing");
    expect(state.leader).toBe(1);
    expect(state.current).toBe(1);
    expect(state.mustInclude).toBe("D4");
    expect(state.initialLeadPending).toBe(true);

    const doubleHands = buildDeal({ 3: ["SA", "S3"], 0: ["D4"] }, []);
    const dl = startRound({
      handNo: 1, firstRound: true, shufflerSeat: 2, rng: mulberry32(1), deck: deckFromHands(doubleHands),
    });
    expect(dl.roles[3]).toBe("doubleLandlord");
    expect(dl.roles[0]).toBe("farmer");
    // 已确认（第三轮 Q6）：独狼身份也不公开；只有打出 ♠A/♠3 后才公开
    expect(dl.revealedSeats).toEqual([]);
    expect(dl.revealedRoles).toEqual({});
    expect(dl.current).toBe(0); // D4 持有者先出
  });

  it("首局首手必须包含 ♦4；不含则拒绝，含则接受并转给下家", () => {
    const hands = buildDeal({ 0: ["D4", "C9"], 1: ["SA"], 3: ["S3"] }, []);
    const state = startRound({
      handNo: 1, firstRound: true, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands),
    });
    expect(state.current).toBe(0);
    expect(playCards(state, 1, [state.hands[1][0]!]).ok).toBe(false);
    const bad = playCards(state, 0, ["C9"]);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe("MUST_INCLUDE_CARD");
    const ok = playCards(state, 0, ["D4"]);
    expect(ok.ok).toBe(true);
    expect(state.mustInclude).toBeNull();
    expect(state.initialLeadPending).toBe(false);
    expect(state.hands[0]).not.toContain("D4");
    expect(state.lastPlay).toEqual({ seat: 0, cards: ["D4"] });
    expect(state.current).toBe(1);
  });

  it("Q5：后续局同样由方块4持有者先出——与上一局名次/贡牌/输赢无关", () => {
    // 上一局名次让座位 2 是第 1 名；但本局 ♦4 在座位 3 手里 → 座位 3 先出
    const prev: PrevRoundInfo = { ranks: [2, 0, 1, 3], outcome: "draw", roles: roles2v2(0, 1), saHolder: 0 };
    const hands = buildDeal({ 2: ["SA"], 0: ["S3"], 3: ["D4"] }, []);
    const state = startRound({
      handNo: 2, firstRound: false, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands), prev,
    });
    expect(state.phase).toBe("playing"); // 平局免贡
    expect(state.leader).toBe(3); // ♦4 持有者先出，而不是上一局第 1 名座位 2
    expect(state.current).toBe(3);
    // 已确认（第三轮）：每局第一次领出都必须包含 ♦4（不只首局）
    expect(state.mustInclude).toBe("D4");
    expect(state.initialLeadPending).toBe(true);
    // 出不含 ♦4 的牌被拒
    const otherCard = state.hands[3].find((c) => c !== "D4")!;
    const badLead = playCards(state, 3, [otherCard]);
    expect(badLead.ok).toBe(false);
    if (!badLead.ok) expect(badLead.code).toBe("MUST_INCLUDE_CARD");
    // 出 ♦4 合法
    expect(playCards(state, 3, ["D4"]).ok).toBe(true);
    expect(state.mustInclude).toBeNull();
  });

  it("★每条新确认：每局首手必须包含 ♦4（后续局同样受限，出完后该局不再要求）", () => {
    const prev: PrevRoundInfo = { ranks: [2, 0, 1, 3], outcome: "draw", roles: roles2v2(0, 1), saHolder: 0 };
    const hands = buildDeal({ 2: ["SA"], 0: ["S3"], 3: ["D4", "C7"] }, []);
    const state = startRound({
      handNo: 3, firstRound: false, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands), prev,
    });
    expect(state.mustInclude).toBe("D4");
    expect(playCards(state, 3, ["C7"]).ok).toBe(false);
    expect(playCards(state, 3, ["D4"]).ok).toBe(true);
    // 首次领出成功后，本轮及之后不再要求 ♦4
    expect(state.mustInclude).toBeNull();
    expect(state.initialLeadPending).toBe(false);
    // 下家跟牌后（任意单张可压）...
    expect(pass(state, 0).ok).toBe(true);
    expect(pass(state, 1).ok).toBe(true);
    expect(pass(state, 2).ok).toBe(true);
    // 回到 seat 3 领出：可出任意单张
    expect(state.current).toBe(3);
    expect(state.mustInclude).toBeNull();
    const anyCard = state.hands[3][0]!;
    expect(playCards(state, 3, [anyCard]).ok).toBe(true);
  });

  it("★独狼身份公开：打出第一张关键牌显示为地主，打出第二张才公开为独狼", () => {
    // 座位 0 同时持 SA 与 S3（独狼）；不公开直到打出关键牌
    const hands = buildDeal({ 0: ["SA", "S3"], 1: ["D4"], 2: ["D5"], 3: ["D6"] }, []);
    const state = startRound({
      handNo: 1, firstRound: true, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands),
    });
    expect(state.roles[0]).toBe("doubleLandlord");
    expect(state.revealedSeats).toEqual([]);
    // seat 1 先出 ♦4；其余过 → seat 1 重新领出；seat 2、3 过 → seat 0 可出牌
    expect(playCards(state, 1, ["D4"]).ok).toBe(true);
    expect(pass(state, 2).ok).toBe(true);
    expect(pass(state, 3).ok).toBe(true);
    expect(pass(state, 0).ok).toBe(true);
    expect(state.current).toBe(1);
    // 需要让 0 获得领出：seat 1 出 D6？不，先让 1 出任意，2 压、3 过、0 过... 直接构造测试状态更简单
    const st = craft({ 0: ["SA", "S3"], 1: ["D5"], 2: ["D6"], 3: ["D7"] }, {
      0: "doubleLandlord", 1: "farmer", 2: "farmer", 3: "farmer",
    }, 0);
    // 0 先出 SA（第一张关键牌）→ 公开为“地主”（此时尚未公开独狼身份）
    expect(playCards(st, 0, ["SA"]).ok).toBe(true);
    expect(st.revealedSeats).toEqual([0]);
    expect(st.revealedRoles[0]).toBe("landlord");
    // 其他人过 → 0 重新领出
    expect(pass(st, 1).ok).toBe(true);
    expect(pass(st, 2).ok).toBe(true);
    expect(pass(st, 3).ok).toBe(true);
    expect(st.current).toBe(0);
    // 0 出 S3（第二张关键牌）→ 现在公开为独狼
    expect(playCards(st, 0, ["S3"]).ok).toBe(true);
    expect(st.revealedRoles[0]).toBe("doubleLandlord");
    expect(st.events.filter((e) => e.type === "identityRevealed" && e.seat === 0).length).toBe(2);
    void hands;
  });
});

// ---------- 出牌 / 过牌 / 报单报双 ----------

describe("出牌与过牌流转（车轮战）", () => {
  it("领出单张 → 下家可压 → 都过则最后出牌者重新领出", () => {
    const hands: Record<Seat, CardId[]> = {
      0: ["D5", "C7"], 1: ["D6", "C8"], 2: ["D9", "C10"], 3: ["D8", "CJ"],
    };
    const state = craft(hands, roles2v2(0, 1), 0);
    expect(playCards(state, 1, ["D6"]).ok).toBe(false);
    expect(playCards(state, 0, ["D5"]).ok).toBe(true);
    expect(state.current).toBe(1);
    expect(playCards(state, 1, ["D6"]).ok).toBe(true);
    expect(state.current).toBe(2);
    expect(pass(state, 2).ok).toBe(true);
    expect(state.current).toBe(3);
    expect(pass(state, 3).ok).toBe(true);
    expect(state.current).toBe(0);
    expect(pass(state, 0).ok).toBe(true);
    expect(state.leader).toBe(1);
    expect(state.current).toBe(1);
    expect(state.lastPlay).toBeNull();
    expect(state.trickPlays).toEqual([]);
    expect(state.passed).toEqual([]);
  });

  it("压过的牌重置过牌记录；压不过被拒；过牌到最大牌者重新领出", () => {
    const hands: Record<Seat, CardId[]> = {
      0: ["D5", "C5", "S5", "D8", "C6"], 1: ["D6", "C7"], 2: ["D9", "C10"], 3: ["D4", "CJ"],
    };
    const state = craft(hands, roles2v2(0, 1), 0);
    expect(playCards(state, 0, ["D5"]).ok).toBe(true);
    expect(playCards(state, 1, ["D6"]).ok).toBe(true);
    expect(pass(state, 2).ok).toBe(true);
    // 3 用更小的牌 D4 压 D6 → 打不过
    const wrong = playCards(state, 3, ["D4"]);
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.code).toBe("CANNOT_BEAT");
    // 3 过牌后轮到 0（本墩压牌后 0 尚未表态）
    expect(pass(state, 3).ok).toBe(true);
    expect(state.current).toBe(0);
    expect(state.lastPlay?.seat).toBe(1);
    // 0 也过 → 本墩结束，最大牌者 1 重新领出
    expect(pass(state, 0).ok).toBe(true);
    expect(state.leader).toBe(1);
    expect(state.current).toBe(1);
    expect(state.lastPlay).toBeNull();
    expect(state.passed).toEqual([]);
  });

  it("跟牌必须严格大于上家：同牌型同张数（Q2/Q3）", () => {
    const hands: Record<Seat, CardId[]> = {
      0: ["D8", "H8"], 1: ["D8", "C8"], 2: ["D4", "C5", "H6", "S7", "C8"], 3: ["S9", "H4", "C4", "D4", "S4"],
    };
    const state = craft(hands, roles2v2(0, 1), 0);
    // 0 领对子 D8 H8（最大花色 H）
    expect(playCards(state, 0, ["D8", "H8"]).ok).toBe(true);
    // 1 出 D8 C8：最大花色 ♣ < ♥ → 打不过
    const r1 = playCards(state, 1, ["D8", "C8"]);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.code).toBe("CANNOT_BEAT");
    // 1 过；2 出五张（张数不符）→ 拒绝
    expect(pass(state, 1).ok).toBe(true);
    const r2 = playCards(state, 2, ["D4", "C5", "H6", "S7", "C8"]);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.code).toBe("INVALID_PATTERN");
    expect(pass(state, 2).ok).toBe(true);
    // 3 用四带一跨类压对子 → 张数/牌型不同，拒绝
    const r3 = playCards(state, 3, ["S9", "H4", "C4", "D4", "S4"]);
    expect(r3.ok).toBe(false);
  });

  it("非法操作：不是自己的牌、重复牌、空牌、垃圾组合、越权出牌、超 5 张均拒绝", () => {
    const hands: Record<Seat, CardId[]> = {
      0: ["D4", "C5", "H6", "S7", "D9", "CJ", "HQ"], 1: ["D6", "C7"], 2: ["D8", "C10"], 3: ["DJ", "CQ"],
    };
    const state = craft(hands, roles2v2(0, 1), 0);
    expect(playCards(state, 0, []).ok).toBe(false);
    expect(playCards(state, 0, ["D4", "D4"]).ok).toBe(false);
    const notMine = playCards(state, 0, ["D6"]);
    expect(notMine.ok).toBe(false);
    if (!notMine.ok) expect(notMine.code).toBe("CARD_NOT_IN_HAND");
    const invalid = playCards(state, 0, ["D4", "C5", "H6", "S7", "D9"]);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.code).toBe("INVALID_PATTERN");
    // 6 张任何组合都超过牌型上限（Q4）
    const tooMany = playCards(state, 0, ["D4", "C5", "H6", "S7", "D9", "CJ"]);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.code).toBe("INVALID_PATTERN");
    const unknown = playCards(state, 0, ["X9"]);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.code).toBe("INVALID_CARD");
    const mustLead = pass(state, 0);
    expect(mustLead.ok).toBe(false);
    if (!mustLead.ok) expect(mustLead.code).toBe("MUST_LEAD");
  });

  it("五张跨型：四带一能压顺子", () => {
    const hands: Record<Seat, CardId[]> = {
      0: ["D4", "C5", "H6", "S7", "C8", "SA"],
      1: ["D9", "C9", "H9", "S9", "D2", "S2", "H2", "C2"],
      2: ["D3", "C3"],
      3: ["S3", "H3"],
    };
    // 0 领顺子
    const state = craft(hands, roles2v2(1, 2), 0);
    expect(playCards(state, 0, ["D4", "C5", "H6", "S7", "C8"]).ok).toBe(true);
    expect(playCards(state, 1, ["D9", "C9", "H9", "S9", "D2"]).ok).toBe(true);
    expect(state.lastPlay?.seat).toBe(1);
  });
});

describe("报单（剩 1 张）与报双（剩 2 张）—— 必须自动报", () => {
  it("出牌后剩 2 张 → 自动报双；剩 1 张 → 自动报单；出完从报单/报双移除", () => {
    const hands: Record<Seat, CardId[]> = {
      0: ["D6", "D7", "D8"], 1: ["D9", "D10", "DJ"], 2: ["DQ", "DK", "DA"], 3: ["D2", "D3", "C3"],
    };
    const state = craft(hands, roles2v2(0, 1), 0);
    expect(state.reported).toEqual([]);
    expect(state.reportedTwo).toEqual([]);
    // 0 出 D6 → 剩 2 张：报双
    expect(playCards(state, 0, ["D6"]).ok).toBe(true);
    expect(state.reportedTwo).toEqual([0]);
    expect(state.reported).toEqual([]);
    expect(state.events.some((e) => e.type === "reportedTwo" && e.seat === 0)).toBe(true);
    // 其余人过 → 0 重新领出
    expect(pass(state, 1).ok).toBe(true);
    expect(pass(state, 2).ok).toBe(true);
    expect(pass(state, 3).ok).toBe(true);
    expect(state.current).toBe(0);
    // 0 出 D7 → 剩 1 张：报单；不再报双
    expect(playCards(state, 0, ["D7"]).ok).toBe(true);
    expect(state.reported).toEqual([0]);
    expect(state.reportedTwo).toEqual([]);
    expect(state.events.some((e) => e.type === "reportedOne" && e.seat === 0)).toBe(true);
    // 都过 → 0 重新领出
    expect(pass(state, 1).ok).toBe(true);
    expect(pass(state, 2).ok).toBe(true);
    expect(pass(state, 3).ok).toBe(true);
    // 0 出完最后一张：完赛，报单/报双均移除
    expect(playCards(state, 0, ["D8"]).ok).toBe(true);
    expect(state.finished).toEqual([0]);
    expect(state.reported).toEqual([]);
    expect(state.reportedTwo).toEqual([]);
    expect(state.result).toBeNull(); // 仅一人完赛不足以判定
    expect(state.current).toBe(1);
  });
});

// ---------- 借风（Q13） ----------

describe("借风（Q13）：出完者无人接手 → 下家获得出牌权；有人接手则继续", () => {
  it("出完最后一手且其余三家都要不起（全部过牌）→ 逆时针下家领出（不看身份/关键牌）", () => {
    const state = craft({ 0: ["SA"], 1: ["D4"], 2: ["D5"], 3: ["S3"] }, roles2v2(0, 3), 0);
    expect(playCards(state, 0, ["SA"]).ok).toBe(true);
    expect(state.revealedSeats).toContain(0); // 打出 ♠A → 公开身份
    expect(state.finished).toEqual([0]);
    expect(state.borrowWind).toBeNull(); // 其余玩家尚未全部表态
    expect(state.current).toBe(1);
    expect(pass(state, 1).ok).toBe(true);
    expect(state.current).toBe(2);
    expect(pass(state, 2).ok).toBe(true);
    expect(state.current).toBe(3);
    expect(pass(state, 3).ok).toBe(true);
    // 三家都要不起 → 出完者 0 的下家 1 获得出牌权（不是同阵营地主 3）
    expect(state.borrowWind).toEqual({ from: 0, recipient: 1 });
    expect(state.phase).toBe("playing");
    expect(state.leader).toBe(1);
    expect(state.current).toBe(1);
    expect(state.lastPlay).toBeNull();
    expect(state.events.some((e) => e.type === "borrowWind" && e.recipient === 1)).toBe(true);
  });

  it("出完者下家已完赛 → 顺延到下家之后最近的有牌玩家", () => {
    // 0 出完；1 已完赛（不在场）；2、3 有牌且都要不起 → 下家应为 2
    const state = craft({ 0: ["SA"], 1: [], 2: ["D5"], 3: ["S3"] }, roles2v2(0, 3), 0);
    state.finished = [1];
    expect(playCards(state, 0, ["SA"]).ok).toBe(true);
    // 未结算：0 第 2 名（1 已第 1 名）；直接看下家归属
    expect(pass(state, 2).ok).toBe(true);
    expect(pass(state, 3).ok).toBe(true);
    expect(state.borrowWind).toEqual({ from: 0, recipient: 2 });
    expect(state.leader).toBe(2);
  });

  it("有人压过 → 不能借风，由压牌者继续这一轮", () => {
    const state = craft({ 0: ["D4"], 1: ["D5", "C7"], 2: ["D6", "C8"], 3: ["SA", "S3"] }, roles2v2(0, 3), 0);
    expect(playCards(state, 0, ["D4"]).ok).toBe(true);
    expect(state.finished).toEqual([0]);
    // 1 出 D5 压过（合法接手）→ 不借风，继续当前轮
    expect(playCards(state, 1, ["D5"]).ok).toBe(true);
    expect(state.borrowWind).toBeNull();
    expect(state.current).toBe(2);
    // 2 出 D6 压过；3 过；1 也过 → 最大牌者 2 仍在场 → 2 重新领出（不借风）
    expect(playCards(state, 2, ["D6"]).ok).toBe(true);
    expect(state.current).toBe(3);
    expect(pass(state, 3).ok).toBe(true);
    expect(state.borrowWind).toBeNull();
    expect(state.current).toBe(1);
    expect(pass(state, 1).ok).toBe(true);
    expect(state.borrowWind).toBeNull();
    expect(state.current).toBe(2);
    expect(state.leader).toBe(2);
    expect(state.lastPlay).toBeNull();
    expect(state.passed).toEqual([]);
  });

  it("身份未公开、农民、独狼出完：结果一致，只看下家（不再区分同阵营）", () => {
    const state = craft({ 0: ["D9"], 1: ["D4"], 2: ["D5"], 3: ["SA", "S3"] }, roles2v2(0, 1), 0);
    expect(playCards(state, 0, ["D9"]).ok).toBe(true);
    expect(state.revealedSeats).not.toContain(0);
    expect(pass(state, 1).ok).toBe(true);
    expect(pass(state, 2).ok).toBe(true);
    expect(pass(state, 3).ok).toBe(true);
    expect(state.borrowWind).toEqual({ from: 0, recipient: 1 });
    expect(state.leader).toBe(1);
  });

  it("独狼出完且结算未定（第 2 名）→ 同样按无人接手给下家", () => {
    // 独狼座位 0；名次：先让 2 完赛（第 1 名），0 出完为第 2 名 → 前缀 F,D → 平局，直接结算不借风
    const state = craft({ 0: ["D4"], 1: ["D5"], 2: ["D6"], 3: ["D7"] }, {
      0: "doubleLandlord", 1: "farmer", 2: "farmer", 3: "farmer",
    }, 0);
    state.finished = [2];
    state.revealedSeats = [0];
    expect(playCards(state, 0, ["D4"]).ok).toBe(true);
    expect(state.phase).toBe("settled");
    expect(state.result?.outcome).toBe("draw");
    expect(state.borrowWind).toBeNull();
  });
});

// ---------- 独狼声明 / 贡牌 / 挑牌 / 回牌 ----------

describe("独狼身份不免贡", () => {
  it("输家摸到双关键牌仍走完整普通流程", () => {
    const prev: PrevRoundInfo = {
      ranks: [0, 1, 2, 3], outcome: "landlordWin", roles: roles2v2(0, 1), saHolder: 0,
    };
    const hands = buildDeal({ 3: ["SA", "S3"], 2: ["D4"] }, [0, 1]);
    const state = startRound({
      handNo: 2, firstRound: false, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands), prev,
    });
    expect(state.roles[3]).toBe("doubleLandlord");
    expect(state.declareSeat).toBeNull();
    expect(state.exemptionApplied).toBe(false);
    expect(declareDouble(state, 3).ok).toBe(false);
    for (const seat of [2, 3, 0, 0, 1] as const) expect(applyAutoAction(state, seat).ok).toBe(true);
    expect(state.phase).toBe("playing");
    expect(state.current).toBe(2);
  });
});

describe("贡牌 → 挑牌 → 回牌（2v2）", () => {
  function makeTributeState(): RoundState {
    const prev: PrevRoundInfo = {
      ranks: [0, 1, 2, 3], outcome: "landlordWin", roles: roles2v2(0, 1), saHolder: 0,
    };
    // 输家 2 持 SA（排除）+ S2；输家 3 持 S3（排除）+ D2；♦4 在座位 1（用于验证 Q5 先出）
    const hands = buildDeal({ 0: ["SA"], 3: ["S3", "D2"], 2: ["S2"], 1: ["D4"] }, [0, 1]);
    return startRound({
      handNo: 2, firstRound: false, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands), prev,
    });
  }

  it("阶段流转：贡牌入池（不直接给赢家）→ 第 1 名赢家挑 → 第 2 名自动得剩余 → 各回一张给原贡牌者 → ♦4 持有者先出", () => {
    const state = makeTributeState();
    expect(state.phase).toBe("tributeGive");
    expect(state.giveTasks).toHaveLength(2);
    // 贡牌任务：输家 2 贡 S2；输家 3 贡 D2
    expect(state.giveTasks.find((t) => t.giver === 2)?.cards).toEqual(["S2"]);
    expect(state.giveTasks.find((t) => t.giver === 3)?.cards).toEqual(["D2"]);
    // 贡牌前牌池为空；贡牌者还没有把牌给任何赢家
    expect(state.tributePool).toEqual([]);
    expect(state.current).toBe(2); // 任务顺序（按输方座位/名次）
    expect(giveDue(state, 2)?.cards).toEqual(["S2"]);
    expect(giveDue(state, 3)).toBeNull();

    // 错误：贡错牌、没轮到的玩家贡牌
    const other = state.hands[2].find((c) => c !== "S2")!;
    const wrong = submitTribute(state, 2, [other]);
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.code).toBe("TRIBUTE_MISMATCH");
    const notTurn = submitTribute(state, 3, ["D2"]);
    expect(notTurn.ok).toBe(false);
    if (!notTurn.ok) expect(notTurn.code).toBe("NOT_YOUR_TRIBUTE");

    // 贡牌：牌进入牌池（不是直接给赢家）
    expect(submitTribute(state, 2, ["S2"]).ok).toBe(true);
    expect(state.hands[2]).not.toContain("S2");
    expect(state.hands[2]).toHaveLength(12);
    expect(state.tributePool).toEqual(["S2"]);
    expect(state.hands[0]).toHaveLength(13); // 尚未分给赢家
    expect(state.hands[1]).toContain("D4");
    expect(state.current).toBe(3);
    expect(submitTribute(state, 3, ["D2"]).ok).toBe(true);
    // 两张贡牌全部入池 → 进入挑牌阶段
    expect(state.tributePool.sort()).toEqual(["D2", "S2"]);
    expect(state.phase).toBe("tributePick");
    // 赢家按名次：第 1 名座位 0 先挑
    expect(state.current).toBe(0);
    // 错误：第 2 名座位 1 此时不能挑
    const notPicker = submitPick(state, 1, ["S2"]);
    expect(notPicker.ok).toBe(false);
    if (!notPicker.ok) expect(notPicker.code).toBe("NOT_YOUR_PICK");
    // 第 1 名挑 D2（示例：挑 D2 而不是 S2，以验证回牌接收方随“原贡牌者”变化）
    expect(submitPick(state, 0, ["D2"]).ok).toBe(true);
    expect(state.hands[0]).toContain("D2");
    expect(state.hands[0]).toHaveLength(14);
    // 只剩最后一名 → 座位 1 自动获得剩余 S2；进入回牌
    expect(state.hands[1]).toContain("S2");
    expect(state.hands[1]).toHaveLength(14);
    expect(state.tributePool).toEqual([]);
    expect(state.phase).toBe("tributeReturn");
    // 回牌顺序：按收贡名次（座位 0 先）。座位 0 收到 D2（来自座位 3）→ 回给座位 3
    expect(state.current).toBe(0);
    expect(returnDue(state, 0)?.receiver).toBe(3);
    const returnCard0 = state.hands[0].find((c) => c === "D2")!; // 回刚收到的贡牌也允许（配置）
    expect(submitReturn(state, 0, [returnCard0]).ok).toBe(true);
    expect(state.hands[3]).toContain(returnCard0);
    // 座位 1 收到 S2（来自座位 2）→ 回给座位 2
    expect(state.current).toBe(1);
    expect(returnDue(state, 1)?.receiver).toBe(2);
    const returnCard1 = state.hands[1].find((c) => c === "D4")!;
    expect(submitReturn(state, 1, [returnCard1]).ok).toBe(true);
    expect(state.hands[2]).toContain("D4");
    // 回牌结束 → 谁手里有 ♦4 谁先出（现在 ♦4 在座位 2 手里，虽然座位 2 是输家，仍先出）
    expect(state.phase).toBe("playing");
    expect(state.leader).toBe(2);
    expect(state.current).toBe(2);
    expect(state.lastPlay).toBeNull();
    expect(state.mustInclude).toBe("D4"); // 每局首手必须包含 ♦4
    for (const s of [0, 1, 2, 3] as Seat[]) expect(state.hands[s]).toHaveLength(13);
    expect(state.events.some((e) => e.type === "tributeDone" && e.leader === 2)).toBe(true);
  });

  it("若第 1 名挑走 S2，则座位 1 得 D2：回牌接收方分别为原贡牌者", () => {
    const state = makeTributeState();
    expect(submitTribute(state, 2, ["S2"]).ok).toBe(true);
    expect(submitTribute(state, 3, ["D2"]).ok).toBe(true);
    expect(state.phase).toBe("tributePick");
    expect(submitPick(state, 0, ["S2"]).ok).toBe(true);
    // 第 1 名座位 0 收到 S2（来自座位 2）→ 回给座位 2
    expect(returnDue(state, 0)?.receiver).toBe(2);
    // 座位 1 自动得 D2（来自座位 3）
    expect(state.hands[1]).toContain("D2");
    expect(state.hands[1]).toHaveLength(14);
    expect(state.hands[1]).toContain("D4");
  });

  it("超时自动贡牌 / 挑牌（最小） / 回牌（最小）", () => {
    const state = makeTributeState();
    expect(autoActionFor(state, 2)).toEqual({ kind: "tribute", cardIds: ["S2"] });
    expect(applyAutoAction(state, 2).ok).toBe(true);
    expect(applyAutoAction(state, 3).ok).toBe(true);
    expect(state.phase).toBe("tributePick");
    // 自动挑牌：牌池 D2/S2 中较小牌力 D2
    expect(autoActionFor(state, 0)).toEqual({ kind: "pick", cardIds: ["D2"] });
    expect(applyAutoAction(state, 0).ok).toBe(true);
    expect(state.phase).toBe("tributeReturn");
    expect(state.current).toBe(0);
    const act = autoActionFor(state, 0);
    expect(act.kind).toBe("return");
    if (act.kind === "return") expect(act.cardIds).toHaveLength(1);
    expect(applyAutoAction(state, 0).ok).toBe(true);
    expect(applyAutoAction(state, 1).ok).toBe(true);
    expect(state.phase).toBe("playing");
    expect(state.current).toBe(1); // ♦4 在座位 1（未被自动回出）→ 座位 1 先出
    expect(state.mustInclude).toBe("D4"); // 每局首手必须含 ♦4（已确认第三轮）
  });
});

describe("贡牌 → 挑牌 → 回牌（独狼输给三农民）", () => {
  it("必须贡三张，按名次收贡，三家各回一张", () => {
    const prev: PrevRoundInfo = { ranks: [2, 1, 3, 0], outcome: "farmerWin", saHolder: 0,
      roles: { 0: "doubleLandlord", 1: "farmer", 2: "farmer", 3: "farmer" } };
    const hands = buildDeal({ 0: ["SA", "S3", "S2", "H2", "C2"], 2: ["D4"] }, [1, 2, 3], { safeLowSeats: [0] });
    const state = startRound({ handNo: 2, firstRound: false, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands), prev });
    expect(submitTribute(state, 0, ["S2"]).ok).toBe(false);
    expect(submitTribute(state, 0, ["S2", "H2", "C2"]).ok).toBe(true);
    expect(state.events.filter(e => e.type === 'tributeGive')).toMatchObject([{from:0,cards:['S2','H2','C2']}]);
    expect(submitPick(state, 2, ['S2']).ok).toBe(true);
    expect(submitPick(state, 1, ['C2']).ok).toBe(true);
    expect(state.hands[3]).toContain('H2');
    expect(returnDue(state, 2)).toEqual({ taskIndex: 0, receiver: 0 });
    expect(submitReturn(state, 2, ['D4']).ok).toBe(true);
    expect(submitReturn(state, 1, ['C2']).ok).toBe(true);
    expect(submitReturn(state, 3, ['H2']).ok).toBe(true);
    expect(new Set(Object.values(state.hands).flat()).size).toBe(52);
    expect(state.phase).toBe("playing");
    expect(state.current).toBe(0);
    expect(Object.values(state.hands).map(h => h.length)).toEqual([13, 13, 13, 13]);
  });
});

describe("顺子上限", () => {
  it("能出 10JQKA，QKA23 不能接牌，拒绝后手牌和出牌权不变，托管自动过", () => {
    const high = ["D10", "CJ", "HQ", "SK", "DA"];
    const tooHigh = ["DQ", "CK", "HA", "S2", "D3"];
    const state = craft({ 0: [...high, "D6"], 1: tooHigh, 2: ["SA"], 3: ["S3"] }, roles2v2(2, 3), 0);
    expect(playCards(state, 0, high).ok).toBe(true);
    const before = JSON.stringify(state);
    expect(playCards(state, 1, tooHigh)).toMatchObject({ ok: false, code: "INVALID_PATTERN" });
    expect(JSON.stringify(state)).toEqual(before);
    expect(autoActionFor(state, 1)).toEqual({ kind: "pass" });
  });
});

describe("超时自动动作（autoActionFor）", () => {
  it("领出：出最小单张；首局首手自动出 ♦4", () => {
    const hands = buildDeal({ 0: ["D4"], 1: ["SA"], 3: ["S3"] }, []);
    const state = startRound({
      handNo: 1, firstRound: true, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands),
    });
    expect(autoActionFor(state, 0)).toEqual({ kind: "play", cardIds: ["D4"] });
    expect(applyAutoAction(state, 0).ok).toBe(true);
    expect(state.lastPlay?.cards).toEqual(["D4"]);

    const st = craft({ 0: ["D9", "D5", "D7"], 1: ["C6"], 2: ["C7"], 3: ["C8"] }, roles2v2(0, 1), 0);
    expect(autoActionFor(st, 0)).toEqual({ kind: "play", cardIds: ["D5"] });
  });

  it("跟牌：同牌型同张数的最小可压牌；否则过", () => {
    const st = craft({ 0: ["D8"], 1: ["D9", "DJ", "HQ", "S4"], 2: ["C6"], 3: ["C7"] }, roles2v2(0, 1), 0);
    expect(playCards(st, 0, ["D8"]).ok).toBe(true);
    expect(autoActionFor(st, 1)).toEqual({ kind: "play", cardIds: ["D9"] });
    // 压不过 → pass
    const st2 = craft({ 0: ["S3"], 1: ["D4"], 2: ["C6"], 3: ["C7"] }, roles2v2(0, 1), 0);
    expect(playCards(st2, 0, ["S3"]).ok).toBe(true);
    expect(autoActionFor(st2, 1)).toEqual({ kind: "pass" });
    // 只有不同牌型可压（如用四带一压单张）→ 不允许 → pass
    const st4 = craft(
      { 0: ["D4"], 1: ["D5", "D5".replace("D5", "C5"), "H5", "S5", "C6"], 2: ["C6"], 3: ["C7"] },
      roles2v2(0, 1), 0,
    );
    // 1 手里只有 A? 简化：1 的两张牌 D7,C8 无同牌型可压 → 过
    const st5 = craft({ 0: ["D9"], 1: ["D8", "C8"], 2: ["C6"], 3: ["C7"] }, roles2v2(0, 1), 0);
    expect(playCards(st5, 0, ["D9"]).ok).toBe(true);
    expect(autoActionFor(st5, 1)).toEqual({ kind: "pass" });
    void st4;
  });

  it("非当前玩家或非该阶段时返回 none", () => {
    const st = craft({ 0: ["D5"], 1: ["D6"], 2: ["D7"], 3: ["D8"] }, roles2v2(0, 1), 0);
    expect(autoActionFor(st, 1)).toEqual({ kind: "none" });
    const res = applyAutoAction(st, 1);
    expect(res.ok).toBe(false);
  });
});

describe("独狼胜：收贡后逐人回牌", () => {
  function makeWinnerState(): RoundState {
    const roles: Record<Seat, Role> = { 0: "doubleLandlord", 1: "farmer", 2: "farmer", 3: "farmer" };
    const prev: PrevRoundInfo = { ranks: [0, 1, 2, 3], outcome: "doubleLandlordWin", roles, saHolder: 0 };
    // 三个农民各持一张不同大小的贡牌：座位1 贡 S2，座位2 贡 H2，座位3 贡 D2；♦4 在座位2；
    // 独狼座位 0 持有 ♠A/♠3（验证“不能回关键牌”），同时也是上局独狼胜的赢家
    const hands = buildDeal(
      { 0: ["SA", "S3"], 1: ["S2"], 2: ["H2", "D4"], 3: ["D2"] },
      [0],
      { safeLowSeats: [1, 2, 3] },
    );
    return startRound({
      handNo: 2, firstRound: false, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands), prev,
    });
  }

  it("只允许逐张回给原贡牌者，回完才开局", () => {
    const state = makeWinnerState();
    for (const seat of [1, 2, 3] as const) expect(applyAutoAction(state, seat).ok).toBe(true);
    expect(state.hands[0]).toHaveLength(16);
    expect(state.tributePool).toEqual([]);
    expect(submitReturnGive(state, 0, ["S2", "H2", "D2"]).ok).toBe(false);
    expect(submitReturn(state, 0, ["SA"]).ok).toBe(false);
    for (const receiver of [1, 2, 3] as const) {
      expect(state.phase).toBe("tributeReturn");
      expect(state.current).toBe(0);
      expect(returnDue(state, 0)?.receiver).toBe(receiver);
      const card = state.hands[0].find(c => !["SA", "S3", "S2", "H2", "D2"].includes(c))!;
      expect(submitReturn(state, 0, [card]).ok).toBe(true);
      expect(state.hands[receiver]).toContain(card);
      expect(state.returnPool).toEqual([]);
    }
    expect(state.phase).toBe("playing");
    expect(state.current).toBe(2);
    expect(Object.values(state.hands).map(h => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(Object.values(state.hands).flat()).size).toBe(52);
  });

  it("超时自动完成三贡三回，无需挑选回牌", () => {
    const state = makeWinnerState();
    for (const seat of [1, 2, 3, 0, 0, 0] as const) {
      expect(autoActionFor(state, seat).kind).toBe(seat === 0 ? "return" : "tribute");
      expect(applyAutoAction(state, seat).ok).toBe(true);
    }
    expect(state.phase).toBe("playing");
    expect(state.current).toBe(2);
  });
});

describe("跨局状态：MatchState 与下一局", () => {
  it("下一局洗牌者为本局拿到 ♠A 的玩家；名次/身份写入上一局信息", () => {
    const hands = buildDeal({ 2: ["SA"], 3: ["D4"], 0: ["S3"] }, []);
    const s1 = startRound({
      handNo: 1, firstRound: true, shufflerSeat: 0, rng: mulberry32(1), deck: deckFromHands(hands),
    });
    expect(s1.saHolder).toBe(2);
    expect(s1.leader).toBe(3); // D4 持有者先出

    s1.result = {
      outcome: "landlordWin",
      ranks: [0, 2, 1, 3],
      winnerSeats: [0, 2],
      loserSeats: [1, 3],
    };
    s1.phase = "settled";
    const prev = toPrevRoundInfo(s1);
    expect(prev).toEqual({
      ranks: [0, 2, 1, 3], outcome: "landlordWin", roles: { ...s1.roles }, saHolder: 2,
    });
    expect(nextShuffler(s1)).toBe(2);

    const match0 = initialMatch(0);
    expect(match0).toEqual({ handNo: 1, prev: null, shufflerSeat: 0 });
    const match1 = advanceMatch(s1, match0);
    expect(match1.handNo).toBe(2);
    expect(match1.shufflerSeat).toBe(2);
    expect(match1.prev).toEqual(prev);

    // 第 2 局无骰子：直接从座位 0 起发牌
    const s2 = startNextRound(match1, mulberry32(99));
    expect(s2.handNo).toBe(2);
    expect(s2.firstRound).toBe(false);
    expect(s2.shufflerSeat).toBe(2);
    expect(s2.initialLeadPending).toBe(true);
    const all = ([0, 1, 2, 3] as Seat[]).flatMap((s) => s2.hands[s]);
    expect(new Set(all).size).toBe(52);
  });
});
