/** 昵称：大厅输入，供大厅创建/加入房间使用（localStorage 持久化 + 订阅） */
const KEY = "gxa3.name";
let current: string = (() => {
  try {
    return localStorage.getItem(KEY) || "";
  } catch {
    return "";
  }
})();
const listeners = new Set<(value: string) => void>();

export function getNickname(): string {
  return current;
}

export function setNickname(value: string): void {
  current = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* 忽略存储不可用 */
  }
  listeners.forEach((l) => l(current));
}

export function subscribeNickname(listener: (value: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
