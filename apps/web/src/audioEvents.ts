/**
 * 游戏事件 → 音效/语音映射（阶段三）
 * 语音规则：单张报“花色+点数”（方块4）；对子报“对+点数”（对K），不报花色；
 * 其他牌型按牌型名播报。
 */
import { audio, type SoundSlot } from "./audio.js";

const SUIT_CN: Record<string, string> = { D: "方块", C: "梅花", H: "红心", S: "黑桃" };
const KIND_SLOT: Record<string, SoundSlot> = {
  single: "single", pair: "pair", triple: "triple",
  threeWithTwo: "triple_pair", straight: "straight", flush: "flush",
  fourWithOne: "four_one", straightFlush: "straight_flush",
};
const KIND_VOICE: Record<string, string> = {
  triple: "三个", threeWithTwo: "三带二", straight: "顺子", flush: "同花",
  fourWithOne: "四带一", straightFlush: "同花顺",
};

/** 牌 id（如 D4、SK）→ 语音文本 */
function cardVoice(id: string): string {
  const suit = SUIT_CN[id[0] ?? ""] ?? "";
  const rank = id.slice(1);
  return `${suit}${rank}`;
}

/** 生成一次出牌的语音文本与本地语音槽位路径 */
export function playVoice(cards: string[], kind: string): { text: string; slotPath?: string } {
  const rank = cards[0]?.slice(1) ?? "";
  if (kind === "single") {
    const id = cards[0] ?? "";
    const suit = id[0] ?? "D";
    return {
      text: cardVoice(id),
      slotPath: `single/${suit}_${rank}.mp3`,
    };
  }
  if (kind === "pair") {
    return { text: `对${rank}`, slotPath: `pair/${rank}.mp3` };
  }
  const prefix = KIND_VOICE[kind] ?? "";
  return { text: `${prefix}${prefix && kind === "triple" ? rank : ""}`.trim() || "出牌" };
}

/** 当前连接自己的座位（由房间视图更新），用于结算时判断赢/输音效 */
let currentSeat: number | null = null;
export function setCurrentSeat(seat: number | null): void {
  currentSeat = seat;
}

/** 处理一条服务端事件，播放对应音效与语音 */
export function handleGameEvent(ev: Record<string, unknown>): void {
  const type = ev.type as string;
  switch (type) {
    case "play": {
      const cards = ev.cards;
      const kind = ev.cardType ?? ev.kind;
      if (!Array.isArray(cards) || !cards.length || !cards.every(c => typeof c === "string" && /^[DCHS](10|[2-9JQKA])$/.test(c))) return;
      if (typeof kind !== "string" || !Object.hasOwn(KIND_SLOT, kind)) return;
      audio.play(KIND_SLOT[kind] ?? "single");
      const v = playVoice(cards, kind);
      audio.speak(v.text, v.slotPath);
      break;
    }
    case "pass":
      audio.play("pass");
      audio.speak("不要");
      break;
    case "reportedOne":
      audio.play("report");
      audio.speak("报单", undefined, true);
      break;
    case "reportedTwo":
      audio.play("report");
      audio.speak("报双", undefined, true);
      break;
    case "declareDouble":
      audio.play("double_landlord");
      audio.speak("双地");
      break;
    case "borrowWind":
      audio.play("borrow_wind");
      break;
    case "tributeGive":
    case "tributePick":
    case "tributeReturn":
    case "tributeReturnGive":
    case "tributeReturnPick":
    case "tributeCollected":
      audio.play("tribute");
      break;
    case "settle": {
      const outcome = ev.outcome as string;
      if (outcome === "draw") {
        audio.play("draw");
      } else {
        const winners = (ev.winnerSeats as number[] | undefined) ?? [];
        if (currentSeat !== null) audio.play(winners.includes(currentSeat) ? "win" : "lose");
      }
      break;
    }
    case "tributeDone":
      audio.play("tribute");
      break;
    case "turnTimeout":
      if ((ev.action as string) === "pass") audio.play("countdown");
      break;
    default:
      break;
  }
}

/** 大厅试听：直接用示例牌触发对应音效+语音 */
export type PreviewKind =
  | keyof typeof KIND_SLOT
  | "pass" | "report" | "pair2" | "spadeA";

export function preview(kind: PreviewKind): void {
  const examples: Record<string, { cards: string[]; kind: string }> = {
    single: { cards: ["D4"], kind: "single" },
    spadeA: { cards: ["SA"], kind: "single" },
    pair: { cards: ["SK", "HK"], kind: "pair" },
    pair2: { cards: ["S2", "H2"], kind: "pair" },
    triple: { cards: ["S9", "C9", "D9"], kind: "triple" },
    triple_pair: { cards: ["S9", "C9", "D9", "D4", "S4"], kind: "threeWithTwo" },
    straight: { cards: ["D4", "C5", "H6", "S7", "D8"], kind: "straight" },
    flush: { cards: ["S4", "S7", "S9", "SJ", "SK"], kind: "flush" },
    four_one: { cards: ["S9", "C9", "D9", "H9", "D4"], kind: "fourWithOne" },
    straight_flush: { cards: ["S4", "S5", "S6", "S7", "S8"], kind: "straightFlush" },
    pass: { cards: [], kind: "pass" },
    report: { cards: [], kind: "report" },
  };
  const ex = examples[kind] ?? examples.single!;
  if (kind === "pass") { audio.play("pass"); audio.speak("不要"); return; }
  if (kind === "report") { audio.play("report"); audio.speak("报单"); return; }
  const soundKind = kind === "spadeA" ? "single" : kind === "pair2" ? "pair" : ex.kind;
  audio.play(KIND_SLOT[soundKind] ?? "single");
  const v = playVoice(ex.cards, ex.kind);
  audio.speak(v.text, v.slotPath);
}
