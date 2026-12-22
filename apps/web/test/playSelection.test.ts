import test from "node:test";
import assert from "node:assert/strict";
import { previewPlay } from "../src/playSelection.js";

const high = ["D10", "CJ", "HQ", "SK", "DA"];
const low = ["D9", "C10", "HJ", "SQ", "DK"];
const lead = { phase: "playing", lastPlay: null, mustInclude: null } as const;
const follow = { ...lead, lastPlay: { seat: 1 as const, cards: low, kind: "straight" as const } };

test("10JQKA allows a lead or a response and accepts reverse selection order", () => {
  assert.equal(previewPlay(lead, high, high).allowed, true);
  assert.equal(previewPlay(follow, high, [...high].reverse()).allowed, true);
  assert.equal(previewPlay({ ...follow, lastPlay: { ...follow.lastPlay, cards: high } }, low, low).allowed, false);
});

test("the play button explains the straight limit and disallows mixed JQKA2 and QKA23", () => {
  for (const cards of [["DJ", "CQ", "HK", "SA", "D2"], ["DQ", "CK", "HA", "S2", "D3"]]) {
    for (const round of [lead, follow]) {
      const preview = previewPlay(round, cards, cards);
      assert.equal(preview.allowed, false);
      assert.match(preview.hint, /10JQKA/);
    }
  }
});

test("a same-suit QKA23 can beat a straight as a flush, never as a straight flush", () => {
  const cards = ["HQ", "HK", "HA", "H2", "H3"];
  const preview = previewPlay(follow, cards, cards);
  assert.equal(preview.allowed, true);
  assert.match(preview.hint, /^同花 ·/);
  const higher = { ...follow, lastPlay: { seat: 2 as const, cards: ["S4","S5","S6","S7","S8"], kind: "straightFlush" as const } };
  assert.equal(previewPlay(higher, cards, cards).allowed, false);
});

test("a legal pattern still requires ownership, a matching count and the opening diamond four", () => {
  assert.equal(previewPlay(lead, [], high).allowed, false);
  assert.equal(previewPlay(lead, high, []).allowed, false);
  assert.equal(previewPlay(follow, high, ["CJ"]).allowed, false);
  assert.equal(previewPlay({ ...lead, mustInclude: "D4" }, [...high, "D4"], high).allowed, false);
  assert.equal(previewPlay({ ...lead, mustInclude: "D4" }, ["D4"], ["D4"]).allowed, true);
});
