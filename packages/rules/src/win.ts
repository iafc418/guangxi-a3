import type { Outcome, Role, Seat } from "./types.js";

/**
 * 胜负判定 —— 独立于牌局状态机的纯函数。
 *
 * 判定原则（见 docs/rules-ambiguities.md A8）：
 *  - 以“完整名次顺序和身份”判定：从第一名起依次取前缀，命中胜负表即得出结论；
 *  - 一旦能判定（分出胜负或平局）对局立即结束，未完成的名次由调用方按剩余手牌补齐；
 *  - 用户给出的胜负表中重复项（第 3、6 行）合并；“空”表示该名次尚未产生，不参与前缀；
 *  - 独狼第 3/4 名（表中缺项）由前缀 “农民,农民” 判为农民胜，与“独狼第四名农民胜”常理一致；
 *  - 2v2 全部 6 种完赛顺序均被表覆盖（见 WIN_TABLE 注释）。
 */

/** 判定用的身份记号：L=地主，F=农民，D=独狼 */
export type WinToken = "L" | "F" | "D";

export interface WinTableRow {
  /** 从第一名开始的身份前缀 */
  prefix: WinToken[];
  outcome: Outcome;
}

/**
 * 胜负表（配置化）。顺序不敏感：下面每个前缀互不为前缀（除由完整顺序自然推出），
 * 因此任意完赛顺序都恰有一条最早的匹配。
 */
export const WIN_TABLE: readonly WinTableRow[] = [
  // 独狼
  { prefix: ["D"], outcome: "doubleLandlordWin" }, // 独狼 => 独狼胜
  { prefix: ["F", "D"], outcome: "draw" }, // 农民、独狼、空、空 => 平局
  // 2v2 地主胜
  { prefix: ["L", "L"], outcome: "landlordWin" }, // 地主、地主、空、空 => 地主胜
  { prefix: ["L", "F", "L"], outcome: "landlordWin" }, // 地主、农民、地主、空 => 地主胜
  // 2v2 农民胜
  { prefix: ["F", "F"], outcome: "farmerWin" }, // 农民、农民、空、空 => 农民胜（用户表第 3、6 行重复）
  { prefix: ["F", "L", "F"], outcome: "farmerWin" }, // 农民、地主、农民、空 => 农民胜
  // 2v2 平局
  { prefix: ["L", "F", "F"], outcome: "draw" }, // 地主、农民、农民、空 => 平局
  { prefix: ["F", "L", "L"], outcome: "draw" }, // 农民、地主、地主、空 => 平局
];

/** 所有前缀长度 1..4 的穷举检查：2v2 与独狼的任意完赛顺序都能被判定 */
export const WIN_TABLE_PREFIX_LENGTH = 4;

function tokenOf(role: "landlord" | "farmer" | "doubleLandlord"): WinToken {
  return role === "landlord" ? "L" : role === "farmer" ? "F" : "D";
}

export interface WinDecision {
  outcome: Outcome;
  /** 命中的胜负表行 */
  matchedPrefix: WinToken[];
  /** 命中时第 1..k 名对应的座位 */
  decidedSeats: Seat[];
}

/**
 * 按已完赛顺序判定。未判定返回 null。
 * @param finishedRanks 已完赛座位，按第 1 名 → 第 n 名
 * @param roles 完整身份（仅服务端持有）
 */
export function judgeWinPartial(
  finishedRanks: readonly Seat[],
  roles: Record<Seat, "landlord" | "farmer" | "doubleLandlord">,
): WinDecision | null {
  const tokens: WinToken[] = finishedRanks.map((s) => tokenOf(roles[s]));
  for (let len = 1; len <= tokens.length; len++) {
    const prefix = tokens.slice(0, len);
    const row = WIN_TABLE.find((r) => r.prefix.length === len && r.prefix.every((t, i) => t === prefix[i]));
    if (row) {
      return { outcome: row.outcome, matchedPrefix: row.prefix, decidedSeats: finishedRanks.slice(0, len) };
    }
  }
  return null;
}

/** 仅返回胜负结果（前缀判定）；未判定返回 null。用于状态机“一旦可判定立即结算”。 */
export function judgeWinPrefix(
  finishedRanks: readonly Seat[],
  roles: Record<Seat, "landlord" | "farmer" | "doubleLandlord">,
): Outcome | null {
  return judgeWinPartial(finishedRanks, roles)?.outcome ?? null;
}

export interface WinJudgement {
  outcome: Outcome;
  /** 第 1 名 → 第 4 名（未出完玩家按剩余手牌张数升序补位，相同按座位号） */
  ranks: Seat[];
  winnerSeats: Seat[];
  loserSeats: Seat[];
  matchedPrefix: WinToken[];
}

/**
 * 完整判定：给出一手已结束的牌局的名次与阵营胜负。
 * @param finishedRanks 已完赛 (按名次)
 * @param roles 身份表
 * @param remainingHandSizes 未出完玩家的剩余手牌张数（用于补齐第 3/4 名）
 */
export function judgeWin(
  finishedRanks: readonly Seat[],
  roles: Record<Seat, "landlord" | "farmer" | "doubleLandlord">,
  remainingHandSizes?: Partial<Record<Seat, number>>,
): WinJudgement | null {
  const decision = judgeWinPartial(finishedRanks, roles);
  if (!decision) return null;

  const rest: Seat[] = ([0, 1, 2, 3] as Seat[])
    .filter((s) => !finishedRanks.includes(s))
    .sort((a, b) => {
      const ha = remainingHandSizes?.[a] ?? 0;
      const hb = remainingHandSizes?.[b] ?? 0;
      return ha - hb || a - b;
    });
  const ranks: Seat[] = [...finishedRanks, ...rest];

  const { outcome } = decision;
  const landlords: Seat[] = ([0, 1, 2, 3] as Seat[]).filter(
    (s) => roles[s] === "landlord" || roles[s] === "doubleLandlord",
  );
  const farmers: Seat[] = ([0, 1, 2, 3] as Seat[]).filter((s) => roles[s] === "farmer");

  let winnerSeats: Seat[];
  let loserSeats: Seat[];
  if (outcome === "landlordWin" || outcome === "doubleLandlordWin") {
    winnerSeats = landlords;
    loserSeats = farmers;
  } else if (outcome === "farmerWin") {
    winnerSeats = farmers;
    loserSeats = landlords;
  } else {
    winnerSeats = [];
    loserSeats = [];
  }

  return { outcome, ranks, winnerSeats, loserSeats, matchedPrefix: decision.matchedPrefix };
}

/** Display names are independent of the stable role codes used on the wire. */
export const ROLE_LABEL: Record<Role, string> = {
  landlord: "黑",
  farmer: "白",
  doubleLandlord: "独狼",
};

/** 结果中文名（展示用） */
export const OUTCOME_LABEL: Record<Outcome, string> = {
  landlordWin: ROLE_LABEL.landlord + "胜",
  farmerWin: ROLE_LABEL.farmer + "胜",
  doubleLandlordWin: ROLE_LABEL.doubleLandlord + "胜",
  draw: "平局",
};
