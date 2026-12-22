import test from "node:test";
import assert from "node:assert/strict";
import { countByRank, createDeck, ROLE_LABEL, OUTCOME_LABEL } from "@gx-a3/rules";
import { counterRanks, remainingCards } from "../src/cardCounter.js";

const own = ["D4","H5","D5","C5","H6","H7","S9","S10","CJ","SQ","HK","SA","S3"];
const remaining = (cards: string[], hand = own) =>
  remainingCards(countByRank(cards), hand, 52 - cards.length);

test("rank order and starting counts exclude only the player's own 13 cards", () => {
  assert.deepEqual(counterRanks, ["3","2","A","K","Q","J","10","9","8","7","6","5","4"]);
  const start = remaining([])!;
  assert.equal(start.total, 39);
  assert.deepEqual(start.counts.map(c => c.count), [3,4,3,3,3,3,3,3,4,3,3,1,3]);
  assert.deepEqual(remaining(["D4"], own.slice(1)), start);
  assert.deepEqual(remaining([], [...own].reverse()), start);
});
test("opponents' plays, depleted ranks, spectator and end of game", () => {
  const result = remaining(["S5","S2","H2","C2","D2"])!;
  assert.equal(result.total, 34);
  assert.deepEqual(result.counts.filter(c => !c.count).map(c => c.rank), ["2","5"]);
  assert.equal(remaining(["D4","H4"], [])?.total, 50);
  assert.equal(remaining(createDeck().filter(id => !own.includes(id)))?.total, 0);
  assert.equal(remaining([], [])?.total, 52);
});
test("incomplete or impossible histories cannot produce a misleading count", () => {
  assert.equal(remainingCards(countByRank([]), own, 51), null);
  assert.equal(remainingCards(countByRank(["C5","D5"]), own, 50), null);
  assert.equal(remainingCards({ ...countByRank([]), K: NaN }, own, 52), null);
});
test("role labels and public results share the same terminology", () => {
  assert.deepEqual(ROLE_LABEL, { landlord:"黑", farmer:"白", doubleLandlord:"独狼" });
  assert.deepEqual(OUTCOME_LABEL, { landlordWin:"黑胜", farmerWin:"白胜", doubleLandlordWin:"独狼胜", draw:"平局" });
});
