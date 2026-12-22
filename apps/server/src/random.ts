import { mulberry32, type Rng } from "@gx-a3/rules";

function randomBytes(size: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(size));
}

function randomId(size: number): string {
  return btoa(String.fromCharCode(...randomBytes(size)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 生产随机源（密码学随机） */
export const cryptoRng: Rng = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

/** 测试/E2E 用：以 seed 构造确定性随机源 */
export function seededRng(seed: number): Rng {
  return mulberry32(seed);
}

/** 房间码按文本传输，保留前导零。 */
export function randomRoomCode(): string {
  return String(Math.floor(cryptoRng() * 10000)).padStart(4, "0");
}

/** 重连令牌 */
export function randomToken(): string {
  return randomId(18);
}

/** 对局内不透明玩家 id */
export function randomPlayerId(): string {
  return randomId(9);
}
