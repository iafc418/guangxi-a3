import { describe, expect, it } from "vitest";
import {
  FULL_DECK,
  createDeck,
  cardLabel,
  cardName,
  isValidCardId,
  parseCard,
  sortCardsDesc,
  DECK_SET,
} from "../src/cards.js";
import { CARD_D4, CARD_SA, CARD_S3, RANK_ORDER, SUIT_ORDER, nextSeat } from "../src/config.js";

describe("cards", () => {
  it("牌库为 52 张且无重复、无大小王", () => {
    expect(FULL_DECK).toHaveLength(52);
    expect(new Set(FULL_DECK).size).toBe(52);
    expect(createDeck()).toEqual([...FULL_DECK]);
    expect(FULL_DECK.some((c) => /W|JOKER/i.test(c))).toBe(false);
    expect(FULL_DECK).toContain("SA");
    expect(FULL_DECK).toContain("S3");
    expect(FULL_DECK).toContain("D4");
  });

  it("点数牌力 4<5<...<A<2<3，花色 方块<梅花<红心<黑桃", () => {
    for (let i = 0; i < RANK_ORDER.length - 1; i++) {
      expect(parseCard(`D${RANK_ORDER[i + 1]}`).power).toBeGreaterThan(parseCard(`D${RANK_ORDER[i]}`).power);
    }
    for (let i = 0; i < SUIT_ORDER.length - 1; i++) {
      expect(parseCard(`${SUIT_ORDER[i + 1]}5`).power).toBeGreaterThan(parseCard(`${SUIT_ORDER[i]}5`).power);
    }
    expect(parseCard("S5").power).toBeGreaterThan(parseCard("H5").power);
    expect(parseCard("C5").power).toBeGreaterThan(parseCard("D5").power);
    // 点数优先于花色
    expect(parseCard("D6").power).toBeGreaterThan(parseCard("S5").power);
    expect(parseCard("D2").power).toBeGreaterThan(parseCard("SA").power);
    expect(parseCard("D3").power).toBeGreaterThan(parseCard("S2").power);
  });

  it("牌 id 校验与显示", () => {
    expect(isValidCardId("SA")).toBe(true);
    expect(isValidCardId("D10")).toBe(true);
    expect(isValidCardId("X4")).toBe(false);
    expect(isValidCardId("S1")).toBe(false);
    expect(isValidCardId("")).toBe(false);
    expect(isValidCardId(null)).toBe(false);
    expect(cardLabel("SA")).toBe("♠A");
    expect(cardLabel("D10")).toBe("♦10");
    expect(cardName("SA")).toBe("黑桃A");
    expect(DECK_SET.has("S3")).toBe(true);
    expect(() => parseCard("ZZ")).toThrow();
  });

  it("排序：牌力降序", () => {
    expect(sortCardsDesc(["D4", "S3", "SA", "D3"])).toEqual(["S3", "D3", "SA", "D4"]);
  });

  it("逆时针座位计算（不再有骰子打色）", () => {
    expect(nextSeat(3)).toBe(0);
    expect(nextSeat(0, 2)).toBe(2);
    expect(nextSeat(2, 3)).toBe(1);
    expect(CARD_D4).toBe("D4");
    expect(CARD_SA).toBe("SA");
    expect(CARD_S3).toBe("S3");
  });
});
