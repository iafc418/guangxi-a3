import { describe, expect, it } from "vitest";
import {
  detectPattern,
  canBeat,
  compareKeys,
  comparePatterns,
  findBeatingPlays,
  findFiveCardPatterns,
  combinations,
} from "../src/patterns.js";
import { RANK_ORDER, STRAIGHT_SEQUENCES } from "../src/config.js";
import type { PatternKind } from "../src/types.js";

function pat(cards: string[]) {
  const p = detectPattern(cards);
  if (!p) throw new Error(`expected legal pattern: ${cards.join(",")}`);
  return p;
}

function kind(cards: string[]): PatternKind | null {
  return detectPattern(cards)?.kind ?? null;
}

describe("牌型识别：单张 / 一对 / 三个不带", () => {
  it("单张", () => {
    expect(kind(["SA"])).toBe("single");
    expect(kind(["D3"])).toBe("single");
    expect(kind([])).toBeNull();
    expect(kind(["SA", "SA"])).toBeNull(); // 重复牌
  });

  it("一对：同点数两张", () => {
    expect(kind(["D5", "S5"])).toBe("pair");
    expect(kind(["D5", "C5"])).toBe("pair");
    expect(kind(["D5", "S6"])).toBeNull();
    expect(kind(["D5"])).toBe("single");
  });

  it("三个不带：同点数三张", () => {
    expect(kind(["D7", "C7", "S7"])).toBe("triple");
    expect(kind(["D7", "C7", "S8"])).toBeNull();
    expect(kind(["D7", "C7", "S7", "H7"])).toBeNull(); // 4 张不是三个不带
  });

  it("牌型上限 5 张：6 张及以上任何组合都非法（Q4）", () => {
    expect(kind(["D4", "D5", "D6", "D7", "D8", "D9"])).toBeNull();
    expect(kind(["D4", "C5", "H6", "S7", "C8", "D9"])).toBeNull();
    expect(kind(["D4", "D5", "D6", "D7", "D8", "D9", "D10"])).toBeNull();
  });
});

describe("牌型识别：五张牌型", () => {
  it("顺子从 45678 到 10JQKA，只有七组", () => {
    expect(STRAIGHT_SEQUENCES.map((s) => s.join(""))).toEqual([
      "45678", "56789", "678910", "78910J", "8910JQ", "910JQK", "10JQKA",
    ]);
    const seqs: string[][] = [
      ["D4", "C5", "H6", "S7", "D8"],
      ["D5", "C6", "H7", "S8", "D9"],
      ["D6", "C7", "H8", "S9", "D10"],
      ["D7", "C8", "H9", "S10", "DJ"],
      ["D8", "C9", "H10", "SJ", "DQ"],
      ["D9", "C10", "HJ", "SQ", "DK"],
      ["D10", "CJ", "HQ", "SK", "DA"],
    ];
    expect(seqs).toHaveLength(7);
    for (const seq of seqs) {
      // 混合花色顺子断言（避免同花回退影响）
      expect(new Set(seq.map((c) => c[0])).size).toBeGreaterThan(1);
      const p = pat(seq);
      expect(p.kind).toBe("straight");
      // 最大牌是点数最大者（同点数取最大花色）
      const top = [...seq].sort((a, b) => {
        const pa = detectPattern([a])!.key[0]! * 10 + detectPattern([a])!.key[1]!;
        const pb = detectPattern([b])!.key[0]! * 10 + detectPattern([b])!.key[1]!;
        return pb - pa;
      })[0]!;
      expect(p.cards[0]).toBe(top);
      expect(p.key.length).toBe(10);
    }
    // 不连续且不同花 → 不是顺子/同花
    expect(kind(["S4", "H5", "C6", "S7", "H9"])).toBeNull();
    // 超过 A 的序列不能成顺。同花仍然独立成立。
    expect(kind(["DJ", "CQ", "HK", "SA", "D2"])).toBeNull();
    expect(kind(["DQ", "CK", "HA", "S2", "D3"])).toBeNull();
    expect(kind(["DJ", "DQ", "DK", "DA", "D2"])).toBe("flush");
    expect(kind(["SQ", "SK", "SA", "S2", "S3"])).toBe("flush");
    // 张数不对
    expect(kind(["D4", "D5", "D6", "D7"])).toBeNull();
    expect(kind(["D4", "D5", "D6", "D7", "D8", "D9"])).toBeNull();
    // 已确认 Q1：不允许 A2345；顺子只能从 4 开始，45678 是最小顺子
    expect(kind(["SA", "D2", "C3", "H4", "S5"])).toBeNull();
    expect(kind(["S2", "D3", "C4", "H5", "S6"])).toBeNull();
    expect(kind(["S3", "D4", "C5", "H6", "S7"])).toBeNull();
    expect(kind(["D4", "C5", "H6", "S7", "D8"])).toBe("straight"); // 45678 合法
    // 最小顺子 45678 只能被更大的同类顺子压（56789 起）
    expect(canBeat(pat(["D4", "C5", "H6", "S7", "D8"]), pat(["C5", "D6", "S7", "H8", "D9"]))).toBe(true);
  });

  it("穷举所有五个不同点数的组合，顺子和同花顺的上限相同", () => {
    const ranks = combinations(RANK_ORDER, 5);
    expect(ranks).toHaveLength(1287);
    for (const row of ranks) {
      const valid = !row.includes("2") && !row.includes("3")
        && RANK_ORDER.indexOf(row[4]!) - RANK_ORDER.indexOf(row[0]!) === 4;
      const mixed = row.map((r, i) => (i % 2 ? "H" : "S") + r).reverse();
      expect(kind(mixed)).toBe(valid ? "straight" : null);
      expect(kind(row.map(r => "S" + r))).toBe(valid ? "straightFlush" : "flush");
    }
  });

  it("提示和五张组合枚举都不会给出超过 10JQKA 的顺子", () => {
    const hand = ["D10", "CJ", "HQ", "SK", "DA", "C2", "H3"];
    const high = pat(hand.slice(0, 5));
    const lower = pat(["H9", "C10", "HJ", "SQ", "DK"]);
    expect(findFiveCardPatterns(hand)).toEqual([high]);
    expect(findBeatingPlays(hand, lower)).toEqual([high]);
    expect(findBeatingPlays(hand, high)).toEqual([]);
    expect(findBeatingPlays(["SQ", "SK", "SA", "S2", "S3"], pat(["D10", "DJ", "DQ", "DK", "DA"]))).toEqual([]);
  });

  it("同花：同花色五张不连续", () => {
    const p = pat(["S4", "S7", "S9", "SJ", "SK"]);
    expect(p.kind).toBe("flush");
    const max = pat(["SK"]);
    expect(p.key[0]).toBe(max.key[1]);
    expect(p.key[1]).toBe(max.key[0]);
    // 同花顺优先于同花
    expect(kind(["S4", "S5", "S6", "S7", "S8"])).toBe("straightFlush");
  });

  it.each([['D','C'], ['C','H'], ['H','S']])('同花先比花色：%s 的 3 也压不过 %s 的 9', (low, high) => {
    const a = pat(['10','J','Q','2','3'].map(r => low + r));
    const b = pat(['4','5','6','7','9'].map(r => high + r));
    expect(canBeat(a,b)).toBe(true);
    expect(canBeat(b,a)).toBe(false);
    expect(findBeatingPlays(b.cards,a)).toContainEqual(b);
  });

  it('同花色逐张比较；同花顺仍优先比点数', () => {
    expect(canBeat(pat(['H4','H6','H8','HJ','HA']), pat(['H5','H6','H8','HJ','HA']))).toBe(true);
    expect(canBeat(pat(['S4','S5','S6','S7','S8']), pat(['D5','D6','D7','D8','D9']))).toBe(true);
  });

  it("三带二：三张 + 一对，只比较三张", () => {
    const p = pat(["D9", "C9", "S9", "D4", "S4"]);
    expect(p.kind).toBe("threeWithTwo");
    expect(p.key).toEqual([pat(["S9"]).key[0], ...pat(["S9", "C9", "D9"]).key.slice(1)]);
    expect(kind(["D9", "C9", "S9", "D4", "S5"])).toBeNull();
  });

  it("四带一：四张 + 一张，比较四张", () => {
    const p = pat(["D9", "C9", "S9", "H9", "D4"]);
    expect(p.kind).toBe("fourWithOne");
    expect(p.key[0]).toBe(pat(["S9"]).key[0]);
    expect(kind(["D9", "C9", "S9", "H9"])).toBeNull();
  });

  it("同花顺：同花色顺子", () => {
    const p = pat(["S10", "SJ", "SQ", "SK", "SA"]);
    expect(p.kind).toBe("straightFlush");
    expect(p.key[0]).toBe(pat(["SA"]).key[0]);
    expect(p.key[1]).toBe(pat(["SA"]).key[1]);
    expect(compareKeys(pat(["S4", "S5", "S6", "S7", "S8"]).key, pat(["H4", "H5", "H6", "H7", "H8"]).key)).toBeGreaterThan(0);
    expect(compareKeys(pat(["S5", "S6", "S7", "S8", "S9"]).key, pat(["S4", "S5", "S6", "S7", "S8"]).key)).toBeGreaterThan(0);
  });
});

describe("比较器：同类点数与花色", () => {
  it("单张：点数优先，花色次之", () => {
    expect(canBeat(pat(["D9"]), pat(["S9"]))).toBe(true);
    expect(canBeat(pat(["S9"]), pat(["D9"]))).toBe(false);
    expect(canBeat(pat(["SA"]), pat(["D2"]))).toBe(true);
    expect(canBeat(pat(["S2"]), pat(["D3"]))).toBe(true); // 3 最大
    expect(canBeat(pat(["D3"]), pat(["S3"]))).toBe(true); // 同点大花色
    expect(canBeat(pat(["S3"]), pat(["D3"]))).toBe(false);
    expect(canBeat(null, pat(["D4"]))).toBe(true);
  });

  it("一对：以最大花色为准", () => {
    expect(canBeat(pat(["D8", "S8"]), pat(["D8", "H8"]))).toBe(false);
    expect(canBeat(pat(["D8", "H8"]), pat(["C8", "S8"]))).toBe(true);
    expect(canBeat(pat(["D7", "S7"]), pat(["D8", "C8"]))).toBe(true);
    expect(canBeat(pat(["D8", "C8"]), pat(["D7", "C7"]))).toBe(false);
  });

  it("三个不带：只比较三张", () => {
    expect(canBeat(pat(["D7", "C7", "S7"]), pat(["D7", "C7", "H7"]))).toBe(false);
    expect(canBeat(pat(["D7", "C7", "H7"]), pat(["D7", "C7", "S7"]))).toBe(true);
    expect(canBeat(pat(["D7", "C7", "H7"]), pat(["D8", "C8", "H8"]))).toBe(true);
    expect(canBeat(pat(["D8", "C8", "H8"]), pat(["D7", "C7", "H7"]))).toBe(false);
  });

  it("五张同类比较最大牌点数及花色", () => {
    expect(canBeat(pat(["D4", "S5", "C6", "H7", "S8"]), pat(["C5", "D6", "S7", "H8", "D9"]))).toBe(true);
    expect(canBeat(pat(["H5", "H8", "HJ", "HQ", "HK"]), pat(["S5", "S8", "SJ", "SQ", "SK"]))).toBe(true);
    expect(canBeat(pat(["H9", "C9", "D9", "D4", "S4"]), pat(["D9", "C9", "S9", "H2", "C2"]))).toBe(true);
    expect(canBeat(pat(["D9", "C9", "S9", "H2", "C2"]), pat(["H9", "C9", "D9", "D4", "S4"]))).toBe(false);
    expect(canBeat(pat(["D9", "C9", "S9", "H9", "S3"]), pat(["D10", "C10", "S10", "H10", "D4"]))).toBe(true);
    expect(canBeat(pat(["D10", "C10", "S10", "H10", "D4"]), pat(["D9", "C9", "S9", "H9", "S3"]))).toBe(false);
    expect(canBeat(pat(["D10", "DJ", "DQ", "DK", "DA"]), pat(["S10", "SJ", "SQ", "SK", "SA"]))).toBe(true);
    expect(canBeat(pat(["S10", "SJ", "SQ", "SK", "SA"]), pat(["H10", "HJ", "HQ", "HK", "HA"]))).toBe(false);
    expect(canBeat(pat(["S10", "SJ", "SQ", "SK", "SA"]), pat(["S10", "SJ", "SQ", "SK", "SA"]))).toBe(false);
  });
});

describe("比较器：五张跨型，禁止跨张数", () => {
  const straight = pat(["D4", "C5", "H6", "S7", "D8"]);
  const flush = pat(["D4", "D6", "D8", "D10", "DQ"]);
  const threeWithTwo = pat(["D4", "C4", "S4", "D5", "S5"]);
  const fourWithOne = pat(["D4", "C4", "S4", "H4", "D5"]);
  const straightFlush = pat(["D4", "D5", "D6", "D7", "D8"]);

  it("五种牌型双向比较，不能压自己", () => {
    const all = [straight, flush, threeWithTwo, fourWithOne, straightFlush];
    all.forEach((a, i) => all.forEach((b, j) => expect(canBeat(a, b), `${a.kind} -> ${b.kind}`).toBe(j > i)));
  });

  it("三带二只比主体，不让对子3压过三张K", () => {
    expect(canBeat(pat(['D4','H4','C4','D3','H3']), pat(['DK','HK','SK','D5','S5']))).toBe(true);
  });

  it("小同花压大顺子", () => {
    const bigStraight = pat(["S10", "DJ", "CQ", "HK", "SA"]); // 10JQKA 顺子
    const smallFlush = pat(["D4", "D5", "D7", "D9", "DJ"]); // 同花小牌
    expect(canBeat(bigStraight, smallFlush)).toBe(true);
    expect(canBeat(smallFlush, bigStraight)).toBe(false);
  });

  it("不同张数不能互压：1 张 vs 对子 vs 三张 vs 五张", () => {
    const single = pat(["S9"]);
    const pair = pat(["D4", "S4"]);
    const triple = pat(["D4", "C4", "H4"]);
    const five = straight;
    const all = [single, pair, triple, five];
    for (const a of all) {
      for (const b of all) {
        if (a === b) continue;
        expect(canBeat(a, b), `${a.kind}(${a.cards.length}) -> ${b.kind}(${b.cards.length})`).toBe(false);
      }
    }
  });

  it("findBeatingPlays 按牌力升序返回同张数可压牌", () => {
    const hand = ["D4", "D5", "D6", "D7", "D8", "C8", "S8", "H9", "S9", "D10", "C10", "SJ", "SQ"];
    // 压 D7 单张：只能单张，且点数 > 7
    const singles = findBeatingPlays(hand, pat(["D7"]));
    expect(singles.every((p) => p.kind === "single" && p.key[0] > pat(["D7"]).key[0])).toBe(true);
    expect(singles.length).toBe(9);
    // 压 88 对子：只能对子
    const pairs = findBeatingPlays(hand, pat(["D8", "C8"]));
    expect(pairs.every((p) => p.kind === "pair")).toBe(true);
    expect(pairs.some((p) => p.cards.includes("S8") && p.cards.includes("C8"))).toBe(true);
    const options = findBeatingPlays(hand, straight);
    expect(options.every(p => p.cards.length === 5 && canBeat(straight, p))).toBe(true);
    expect(options[0]?.kind).toBe('straight');
    expect(options.at(-1)?.kind).toBe('straightFlush');
    expect(options.some(p => p.kind === 'flush')).toBe(true);
    // 没有任何能压的选择时为空
    expect(findBeatingPlays(["D4", "D5"], pat(["S3"]))).toHaveLength(0);
    // 领出时返回所有单张
    expect(findBeatingPlays(hand, null).length).toBe(hand.length);
  });

  it("findFiveCardPatterns 枚举所有合法五张牌型（按牌力升序）", () => {
    const out = findFiveCardPatterns(["D4", "D5", "D6", "D7", "D8", "C5", "H6"]);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((p) => p.cards.length === 5)).toBe(true);
    for (let i = 1; i < out.length; i++) {
      expect(comparePatterns(out[i - 1]!, out[i]!)).toBeLessThanOrEqual(0);
    }
  });
});
