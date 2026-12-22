/** 可注入随机源：返回 [0,1) 的浮点 */
export type Rng = () => number;

/** mulberry32 —— 仅用于可复现测试/E2E（生产用 crypto 随机种子 + Math.random 链） */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 1..6 骰子 */
export function rollDice(rng: Rng): number {
  return 1 + Math.floor(rng() * 6);
}

/** Fisher–Yates 洗牌（不修改原数组） */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}
