/** 昵称与聊天文本过滤（输入校验） */

const MAX_NAME_LEN = 12;
const MAX_CHAT_LEN = 200;

/** 敏感词（小写匹配；可按需扩充） */
const FORBIDDEN = ["管理员", "系统消息", "官方", "gm", "admin", "system", "fuck", "shit", "傻逼", "操你"];

export interface NameResult {
  ok: boolean;
  name?: string;
  message?: string;
}

/** 去掉控制字符与零宽字符，压缩空白 */
export function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\ufeff]/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/** 校验昵称：1..12 个字符，不含敏感词/尖括号/控制字符 */
export function validateName(raw: unknown): NameResult {
  if (typeof raw !== "string") return { ok: false, message: "昵称不能为空" };
  if (/[<>]/.test(raw)) return { ok: false, message: "昵称不能包含尖括号" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\u200b-\u200f]/.test(raw)) return { ok: false, message: "昵称包含非法字符" };
  const name = cleanText(raw, MAX_NAME_LEN + 1);
  if (!name) return { ok: false, message: "昵称不能为空" };
  if (name.length > MAX_NAME_LEN) return { ok: false, message: `昵称最多 ${MAX_NAME_LEN} 个字符` };
  const lower = name.toLowerCase();
  if (FORBIDDEN.some((w) => lower.includes(w))) {
    return { ok: false, message: "昵称包含不允许的词语" };
  }
  if (!/^[\p{L}\p{N}_\- .·]+$/u.test(name)) {
    return { ok: false, message: "昵称只能包含文字、数字、下划线、横线、空格与·" };
  }
  return { ok: true, name };
}

export interface ChatResult {
  ok: boolean;
  text?: string;
  message?: string;
}

export function validateChat(raw: unknown): ChatResult {
  const text = cleanText(raw, MAX_CHAT_LEN + 1);
  if (!text) return { ok: false, message: "消息不能为空" };
  if (text.length > MAX_CHAT_LEN) return { ok: false, message: `消息最多 ${MAX_CHAT_LEN} 个字符` };
  const lower = text.toLowerCase();
  if (FORBIDDEN.some((w) => lower.includes(w))) return { ok: false, message: "消息包含不允许的词语" };
  return { ok: true, text };
}

/** 只忽略复制时带入的首尾空白。 */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim();
  return /^\d{4}$/.test(code) ? code : null;
}
