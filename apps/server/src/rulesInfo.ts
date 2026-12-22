import { POINTS_BY_RANK } from "./score.js";
import {
  ALLOW_CROSS_KIND,
  CARD_D4,
  MAX_PLAY_CARDS,
  PATTERN_LABEL,
  RANK_ORDER,
  SUIT_ORDER,
  TRIBUTE_CONFIG,
  WIN_TABLE,
  OUTCOME_LABEL,
  STRAIGHT_SEQUENCES,
  STRAIGHT_LENGTH,
} from "@gx-a3/rules";

/** 公开规则摘要（/api/rules）：只暴露规则，不泄露本局状态 */
export function publicRules() {
  return {
    handSize: 13,
    playerCount: 4,
    rankOrder: [...RANK_ORDER],
    suitOrder: [...SUIT_ORDER],
    comparisonRule: "仅五张牌可跨型比较：顺子 < 同花 < 三带二 < 四带一 < 同花顺。不能跨张数压制。",
    loneWolfTributeRule: "仅首局或上局平局免贡。独狼输贡三张，三家按名次各收一张并各回一张；独狼赢，其他三家各贡一张，独狼逐人回牌。",
    pointsByRank: [...POINTS_BY_RANK],
    allowCrossKind: ALLOW_CROSS_KIND,
    allowCrossCount: false,
    maxPlayCards: MAX_PLAY_CARDS,
    patternLabels: PATTERN_LABEL,
    straightLength: STRAIGHT_LENGTH,
    straightSequences: STRAIGHT_SEQUENCES.map((s) => [...s].join("")),
    /** 先出：手内拥有 ♦4 的玩家（每局；不再使用骰子） */
    firstLeaderRule: "holder-of-D4",
    firstHandMustContain: CARD_D4,
    diceEnabled: false,
    winTable: WIN_TABLE.map((r) => ({ prefix: [...r.prefix], outcome: r.outcome })),
    outcomeLabels: OUTCOME_LABEL,
    tribute: TRIBUTE_CONFIG,
    ambiguities: "docs/rules-ambiguities.md",
  };
}
