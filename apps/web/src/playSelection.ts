import { canBeat, detectPattern, MAX_PLAY_CARDS, PATTERN_LABEL, STRAIGHT_SEQUENCES, type CardId } from "@gx-a3/rules";
import type { RoundView } from "./types.js";

const maxStraight = STRAIGHT_SEQUENCES[STRAIGHT_SEQUENCES.length - 1]!.join("");
const invalid = (hint: string) => ({ allowed: false, hint });

/** Preview only the selected cards. The host still validates every play. */
export function previewPlay(
  round: Pick<RoundView, "phase" | "lastPlay" | "mustInclude"> | null,
  hand: readonly CardId[],
  selected: readonly CardId[],
) {
  if (!round || round.phase !== "playing" || !selected.length) return invalid("");
  if (selected.length > MAX_PLAY_CARDS) return invalid(`每次最多出 ${MAX_PLAY_CARDS} 张牌`);
  if (!selected.every(id => hand.includes(id))) return invalid("手牌已更新，请重新选牌");
  const pattern = detectPattern(selected);
  if (!pattern) {
    const ranks = new Set(selected.map(id => id.slice(1)));
    if (ranks.size === 5 && (ranks.has("2") || ranks.has("3"))) {
      return invalid(`顺子最大 ${maxStraight}，不能带 2 或 3`);
    }
    return invalid(`已选 ${selected.length} 张 · 不成牌型`);
  }
  if (!round.lastPlay) {
    if (round.mustInclude && !selected.includes(round.mustInclude)) return invalid("首手必须包含 ♦4");
  } else {
    const prev = detectPattern(round.lastPlay.cards);
    if (!prev) return invalid("房主的规则与本机不同，请同步更新");
    if (selected.length !== prev.cards.length) return invalid(`请跟 ${prev.cards.length} 张牌`);
    if (!canBeat(prev, pattern)) return invalid("所选的牌压不过上家");
  }
  return { allowed: true, hint: `${PATTERN_LABEL[pattern.kind]} · 可以出牌` };
}
