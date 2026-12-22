import type { Seat } from "@gx-a3/rules";

export const POINTS_BY_RANK = [3, 1, -1, -3] as const;

/** 名次表按完赛顺序排列，积分变动按座位排列。 */
export function scoreDeltas(ranks: readonly Seat[]): number[] {
  const deltas = [0, 0, 0, 0];
  ranks.forEach((seat, index) => { deltas[seat] = POINTS_BY_RANK[index]!; });
  return deltas;
}
