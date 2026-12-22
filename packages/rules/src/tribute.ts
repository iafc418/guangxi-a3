import { CARD_D4, TRIBUTE_CONFIG, type TributeConfig } from "./config.js";
import { OUTCOME_LABEL } from "./win.js";
import { sortCardsDesc } from "./cards.js";
import type {
  CardId,
  GiveTask,
  Outcome,
  PickTask,
  PrevRoundInfo,
  ReturnPickTask,
  ReturnTask,
  Role,
  Seat,
} from "./types.js";

export interface TributePlan {
  /** 首局或平局免贡 */
  exempt: boolean;
  /** 保留旧协议字段，不再声明免贡 */
  declareSeat: Seat | null;
  giveTasks: GiveTask[];
  /** 收贡顺序：赢家按名次依次从牌池挑选，最后一名获得剩余牌 */
  pickTasks: PickTask[];
  /** 挑选后按实际收牌来源确定回牌对象 */
  returnTasks: ReturnTask[];
  /** 旧回牌池协议字段，始终为 null / 0 / [] */
  returnGiveSeat: Seat | null;
  returnGiveCount: number;
  returnPickTasks: ReturnPickTask[];
}

const SEATS: readonly Seat[] = [0, 1, 2, 3];

function rankPos(ranks: readonly Seat[], seat: Seat): number {
  const i = ranks.indexOf(seat);
  return i < 0 ? ranks.length : i;
}

export function isLandlordSide(role: Role): boolean {
  return role === "landlord" || role === "doubleLandlord";
}

/** 上一局的输家（平局无输家） */
export function losersOf(prev: Pick<PrevRoundInfo, "outcome" | "roles">): Seat[] {
  switch (prev.outcome) {
    case "landlordWin":
    case "doubleLandlordWin":
      return SEATS.filter((s) => prev.roles[s] === "farmer");
    case "farmerWin":
      return SEATS.filter((s) => isLandlordSide(prev.roles[s]));
    case "draw":
      return [];
  }
}

/** 上一局的赢家（平局无赢家） */
export function winnersOf(prev: Pick<PrevRoundInfo, "outcome" | "roles">): Seat[] {
  switch (prev.outcome) {
    case "landlordWin":
    case "doubleLandlordWin":
      return SEATS.filter((s) => isLandlordSide(prev.roles[s]));
    case "farmerWin":
      return SEATS.filter((s) => prev.roles[s] === "farmer");
    case "draw":
      return [];
  }
}

/**
 * 选出可贡出的最大牌：按单牌牌力降序、排除 ♠A/♠3。
 * 若最大牌是 ♠A 或 ♠3，则顺位往下寻找（即排除后取剩余最大）。
 */
export function pickTributeCards(
  hand: readonly CardId[],
  count: number,
  excluded: readonly CardId[] = TRIBUTE_CONFIG.excludedFromTribute,
): CardId[] {
  return sortCardsDesc(hand.filter((id) => !excluded.includes(id))).slice(0, count);
}

/** 独狼输贡三张，其余输家各贡一张；赢家按名次挑选，最后一人收余牌。 */
export function buildTributePlan(
  prev: PrevRoundInfo | null,
  newHands: Record<Seat, CardId[]>,
  cfg: TributeConfig = TRIBUTE_CONFIG,
): TributePlan {
  const empty: TributePlan = {
    exempt: true,
    declareSeat: null,
    giveTasks: [],
    pickTasks: [],
    returnTasks: [],
    returnGiveSeat: null,
    returnGiveCount: 0,
    returnPickTasks: [],
  };
  if (!prev) return empty;
  if (prev.outcome === "draw" && cfg.drawExempt) return empty;

  const winners = winnersOf(prev).sort(
    (a, b) => rankPos(prev.ranks, a) - rankPos(prev.ranks, b),
  );
  const losers = losersOf(prev).sort(
    (a, b) => rankPos(prev.ranks, a) - rankPos(prev.ranks, b),
  );
  if (winners.length === 0 || losers.length === 0) return empty;

  const giveTasks: GiveTask[] = losers.map((loser) => ({
    giver: loser,
    cards: pickTributeCards(newHands[loser],
      prev.roles[loser] === 'doubleLandlord' ? cfg.doubleLandlordGiveCount : cfg.pairGiveCount,
      cfg.excludedFromTribute),
    done: false,
  }));
  const pickTasks: PickTask[] = winners.map((seat) => ({ seat, done: false, cards: null }));
  // 每张贡牌对应一次回牌；挑选完成后按实际来源重建。
  const sources = giveTasks.flatMap(t => t.cards.map(() => t.giver));
  const returnTasks: ReturnTask[] = sources.map((receiver, index) => ({
    giver: winners[Math.min(index, winners.length - 1)]!,
    receiver,
    done: false,
    card: null,
  }));
  return {
    exempt: false,
    declareSeat: null,
    giveTasks,
    pickTasks,
    returnTasks,
    returnGiveSeat: null,
    returnGiveCount: 0,
    returnPickTasks: [],
  };
}

/**
 * 根据“每个赢家收到的贡牌”生成回牌任务：
 * 每个赢家回到“自己所收贡牌的原贡牌者”；若一个赢家从多名输家各收了牌（如独狼胜收三张），
 * 则每个原贡牌者各对应一个回牌任务（各回一张）。
 *
 * @param winnersOrdered 赢家座位，按名次顺序（= 收贡顺序）
 * @param assignments 赢家座位 → 收到的牌
 * @param giveTasks 已完成的贡牌任务（原贡牌者信息）
 */
export function pairReturnsByOrigin(
  winnersOrdered: readonly Seat[],
  assignments: Partial<Record<Seat, CardId[]>>,
  giveTasks: readonly GiveTask[],
): ReturnTask[] {
  const tasks: ReturnTask[] = [];
  for (const winner of winnersOrdered) {
    const got = assignments[winner] ?? [];
    // 按原贡牌任务顺序（名次/座位顺序）为每个来源生成一个回牌任务
    for (const t of giveTasks) {
      const receivedFromThis = t.cards.filter((id) => got.includes(id));
      if (receivedFromThis.length === 0) continue;
      // 同一来源可能收到多张（正常情况下每人一张）；每个来源回一张
      for (let i = 0; i < receivedFromThis.length; i++) {
        tasks.push({ giver: winner, receiver: t.giver, done: false, card: null });
      }
    }
  }
  return tasks;
}

/** 一句话描述上一局到本局的贡牌关系（结算/日志展示用） */
export function describeTributePlan(plan: TributePlan): string {
  if (plan.giveTasks.length === 0) return "本局免贡";
  const base = `${plan.giveTasks
    .map((t) => `座位${t.giver + 1} 贡 ${t.cards.length} 张`)
    .join("；")}`;
  return `${base}；收贡顺序：${plan.pickTasks.map((p) => `座位${p.seat + 1}`).join("→")}`;
}

export function outcomeLabel(outcome: Outcome): string {
  return OUTCOME_LABEL[outcome];
}

export { CARD_D4 };
