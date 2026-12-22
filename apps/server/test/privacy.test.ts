import { describe, expect, it } from "vitest";
import { createDeck, startRound, applyAutoAction, pass, playCards, submitTribute, countByRank, type PrevRoundInfo, type RoundState, type Seat } from "@gx-a3/rules";
import { buildRoundView, computeTask } from "../src/views.js";

const prev: PrevRoundInfo = {
  ranks: [0, 1, 2, 3], outcome: "doubleLandlordWin", saHolder: 0,
  roles: { 0: "doubleLandlord", 1: "farmer", 2: "farmer", 3: "farmer" },
};
function deal(double: boolean) {
  const deck = createDeck();
  for (const [card, index] of [["SA", 1], ["S3", double ? 5 : 2], ["D4", 3]] as const) {
    const old = deck.indexOf(card);
    deck[old] = deck[index]!;
    deck[index] = card;
  }
  return startRound({ handNo: 2, firstRound: false, shufflerSeat: 0, deck, rng: Math.random, prev });
}
function snapshot(round: RoundState, viewerSeat: Seat | null = null) {
  return buildRoundView(round, {
    viewerSeat, deadline: null, autoPlay: [false, false, false, false],
    match: { handNo: 2, shufflerSeat: 0, prevOutcome: prev.outcome, prevRanks: prev.ranks },
  });
}

describe("公共快照脱敏", () => {
  it("持双关键牌不触发声明，贡牌时不暴露独狼身份", () => {
    const round = deal(true);
    expect(round.current).toBe(1);
    for (const viewer of [null, 0, 1, 2, 3] as const) {
      expect(snapshot(round, viewer)).toMatchObject({
        phase: "tributeGive", current: 1, revealed: [],
        tribute: { declareSeat: null },
      });
      if (viewer !== null) expect(computeTask(round, viewer).kind).toBe(viewer === 1 ? "tribute" : "wait");
    }
    expect(round.roles[1]).toBe("doubleLandlord");
  });

  it("仅公开已贡牌面，逐人回牌不启用回牌池", () => {
    const round = deal(false);
    expect(round.returnPickTasks).toEqual([]);
    const submitted: string[] = [];
    for (const task of round.giveTasks) {
      const view = snapshot(round);
      expect(view.tribute.returnPickTasks).toEqual([]);
      expect(view.tribute.pool).toEqual(submitted);
      expect(view.tribute.giveTasks.filter(t => !t.done).every(t => t.cards === null)).toBe(true);
      for (const pending of round.giveTasks.filter(t => !t.done)) {
        for (const card of pending.cards) expect(JSON.stringify(view)).not.toContain(JSON.stringify(card));
      }
      expect(computeTask(round, task.giver)).toEqual({ kind: "tribute", cards: task.cards });
      expect(submitTribute(round, task.giver, task.cards).ok).toBe(true);
      submitted.push(...task.cards);
    }
    for (const receiver of [1, 2, 3] as const) {
      expect(snapshot(round)).toMatchObject({ phase: "tributeReturn", current: 0,
        tribute: { returnPool: [], returnPickTasks: [] } });
      expect(computeTask(round, 0)).toEqual({ kind: "return", receiver });
      expect(computeTask(round, receiver).kind).toBe("wait");
      expect(applyAutoAction(round, 0).ok).toBe(true);
    }
    expect(snapshot(round)).toMatchObject({ phase: "playing", current: 3, revealed: [] });
  });
});

describe("公开出牌计数", () => {
  it("跳过贡牌、回牌和无效出牌，换墩或重连以后一致", () => {
    const round = deal(false);
    for (let i = 0; i < 20 && round.phase !== "playing"; i++) {
      expect(snapshot(round).playedByRank).toEqual(countByRank([]));
      expect(applyAutoAction(round, round.current!).ok).toBe(true);
    }
    expect(round.phase).toBe("playing");
    const leader = round.current!;
    expect(playCards(round, leader, ["D4", "D4"]).ok).toBe(false);
    expect(snapshot(round).playedByRank).toEqual(countByRank([]));
    expect(playCards(round, leader, ["D4"]).ok).toBe(true);
    for (let i = 0; i < 3; i++) expect(pass(round, round.current!).ok).toBe(true);
    expect(round.trickPlays).toHaveLength(0);
    for (const seat of [0, 1, 2, 3, null] as const) {
      expect(snapshot(round, seat).playedByRank).toEqual(countByRank(["D4"]));
    }
    expect(snapshot(deal(false)).playedByRank).toEqual(countByRank([]));
  });

  it("整局托管到结算，亮身份和重复获取快照不会多扣牌", () => {
    const round = deal(true);
    for (let i = 0; i < 400 && round.phase !== "settled"; i++) {
      const seat = round.phase === "declareDouble" ? round.declareSeat! : round.current!;
      expect(applyAutoAction(round, seat).ok).toBe(true);
      if (!["playing", "settled"].includes(round.phase)) continue;
      const left = Object.values(round.hands).flat();
      const expected = countByRank(createDeck().filter(id => !left.includes(id)));
      expect(snapshot(round, 1).playedByRank).toEqual(expected);
      expect(snapshot(round).playedByRank).toEqual(expected);
    }
    expect(round.phase).toBe("settled");
    expect(round.revealedSeats.length).toBeGreaterThan(0);
  });
});
