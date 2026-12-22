import { SUIT_LABEL, type CardId, type Seat } from "@gx-a3/rules";
import type { PlayerView } from "./types.js";

/** 由当前任务与视图计算操作提示（客户端只读提示，合法性由服务端最终裁决） */
export function taskHint(view: PlayerView): string {
  const r = view.round;
  const t = view.you.task;
  if (!r) return "等待房主开始对局";
  if (r.phase === "settled") return "本局已结束，等待房主开始下一局";
  if (r.phase === "declareDouble") {
    return t.kind === "declareDouble"
      ? "你同时摸到 ♠A 与 ♠3 且是上一局输家：必须声明“独狼”，本局免贡"
      : "等待其他玩家声明独狼…";
  }
  if (r.phase === "tributeGive") {
    if (t.kind === "tribute") {
      const names = t.cards.map((c) => `${SUIT_LABEL[c[0] as "D" | "C" | "H" | "S"] ?? ""}${c.slice(1)}`).join(" ");
      return `请贡出：${names}（投入牌池，由赢家按名次挑选）`;
    }
    return "等待其他玩家贡牌…";
  }
  if (r.phase === "tributePick") {
    if (t.kind === "pick") {
      // 最后一名赢家自动获得剩余牌：此阶段若仍处于“可操作任务”只可能是非最后一名
      return `你是赢家，请从牌池挑选 1 张（还剩 ${r.tribute.pickTasks.filter((p) => !p.done).length} 人待选）`;
    }
    return "等待赢家挑牌…";
  }
  if (r.phase === "tributeReturn") {
    if (t.kind === "return") return `请选择一张手牌回给座位 ${t.receiver + 1}（不能回 ♠A/♠3）`;
    return "等待其他玩家回牌…";
  }
  if (r.phase === "tributeReturnGive") {
    if (t.kind === "returnGive") {
      return `三位「白」已各贡 1 张，请选出 ${t.count} 张手牌作为回牌（不能是 ♠A/♠3）`;
    }
    return "等待独狼选回牌…";
  }
  if (r.phase === "tributeReturnPick") {
    if (t.kind === "returnPick") {
      return `请从独狼的回牌池挑选 1 张（你上一局贡牌越大越先选；牌池 ${t.pool.length} 张）`;
    }
    return "等待「白」按贡牌大小挑选回牌…";
  }
  // playing
  if (t.kind === "play") {
    if (t.leading) {
      return r.mustInclude ? "请你领出，首手必须包含 ♦4" : "轮到你领出";
    }
    return "轮到你出牌";
  }
  if (t.kind === "pass") {
    const lp = r.lastPlay;
    if (!lp) return "轮到你出牌";
    return `上家（座位 ${lp.seat + 1}）出了 ${lp.cards.length} 张，要接还是不要？`;
  }
  if (r.current === null) return "等待中…";
  return `等待座位 ${r.current + 1} 行动…`;
}

/** 座位相对方位：以自己为下、（seat+1）为左、（seat+2）为上、（seat+3）为右（逆时针出牌） */
export function relativeOrder(mySeat: Seat): { bottom: Seat; left: Seat; top: Seat; right: Seat } {
  const s = (d: number) => ((mySeat + d) % 4) as Seat;
  return { bottom: s(0), left: s(1), top: s(2), right: s(3) };
}

export type CardFace = { suit: "D" | "C" | "H" | "S"; rank: string; text: string };

export function cardFace(id: CardId): CardFace {
  const suit = id[0] as CardFace["suit"];
  return { suit, rank: id.slice(1), text: `${SUIT_LABEL[suit] ?? "?"}${id.slice(1)}` };
}
