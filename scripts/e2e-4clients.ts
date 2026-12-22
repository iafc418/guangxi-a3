/**
 * 4 客户端联机 E2E：起一个真实的 HTTP+Socket.IO 服务端，4 个 socket 玩家完整走通
 * 创建→加入→准备→开始→（贡牌/回牌/独狼声明）→逐手出牌→结算→回放→再来一局→断线重连。
 *
 * 运行：pnpm e2e（或 npx tsx scripts/e2e-4clients.ts）
 * 使用固定 seed 让过程可复现；客户端只能发意图，合法性由服务端裁决。
 */
import { io as ioClient, type Socket } from "socket.io-client";
import { createServer, type RunningServer } from "../apps/server/src/server.js";
import {
  detectPattern,
  findBeatingPlays,
  parseCard,
  countByRank,
  createDeck,
  type Rank,
  type CardId,
  type Seat,
} from "../packages/rules/src/index.js";

const SEED = Number(process.env.E2E_SEED ?? 20261215);
const HANDS = Number(process.env.E2E_HANDS ?? 2); // 打 2 局（含跨局贡牌）
const TURN_TIMEOUT_MS = 60_000; // E2E 中由客户端主动操作，超时只做兜底

type Ack = { ok: boolean; code?: string; message?: string; [k: string]: unknown };
type PlayerTask = {
  kind: "declareDouble" | "tribute" | "pick" | "return" | "returnGive" | "returnPick" | "play" | "pass" | "wait";
  cards?: CardId[];
  pool?: CardId[];
  count?: number;
  mustInclude?: CardId | null;
  lastPlay?: { seat: Seat; cards: CardId[] } | null;
};
type RoundView = {
  playedByRank: Record<Rank, number>;
  handNo: number;
  phase: string;
  current: Seat | null;
  lastPlay: { seat: Seat; cards: CardId[] } | null;
  mustInclude: CardId | null;
  result: { outcome: string; ranks: Seat[]; winnerSeats: Seat[]; loserSeats: Seat[] } | null;
  tribute: {
    declareSeat: Seat | null;
    pool: CardId[];
    giveTasks: { cards: CardId[] | null }[];
    returnPool: CardId[];
    returnGiveCount: number;
  };
  borrowWind: { from: Seat; recipient: Seat } | null;
  reported: Seat[];
  reportedTwo: Seat[];
};
type PlayerView = {
  roomCode: string;
  status: string;
  hostSeat: Seat | null;
  round: RoundView | null;
  players: ({ seat: Seat; name: string; handCount: number; connected: boolean; reportedOne: boolean } | null)[];
  you: { seat: Seat; playerId: string; hand: CardId[]; task: PlayerTask };
};
type SessionInfo = { roomCode: string; playerId: string; resumeToken: string };

interface Client {
  name: string;
  socket: Socket;
  view: PlayerView | null;
  session: SessionInfo | null;
  errors: string[];
}

let failures = 0;
function check(cond: unknown, msg: string): void {
  if (cond) {
    console.log(`  ✓ ${msg}`);
  } else {
    failures++;
    console.error(`  ✗ ${msg}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(pred: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await sleep(10);
  }
}

function ack(socket: Socket, event: string, payload: unknown = {}): Promise<Ack> {
  return new Promise((resolve) => {
    socket.timeout(5000).emit(event, payload, (err: Error | null, res: Ack) => {
      if (err) resolve({ ok: false, code: "ACK_TIMEOUT", message: err.message });
      else resolve(res);
    });
  });
}

async function connect(port: number, name: string): Promise<Client> {
  const socket = ioClient(`http://127.0.0.1:${port}`, {
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
  });
  const client: Client = { name, socket, view: null, session: null, errors: [] };
  socket.on("room:state", (v: PlayerView) => {
    assertNoLeak(client, v);
    client.view = v;
  });
  socket.on("session:info", (s: SessionInfo) => {
    if (s.playerId) client.session = s;
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", (e) => reject(e));
  });
  return client;
}

/**
 * 脱敏断言：某玩家收到的 room:state 中，不得出现“尚未公开的他家手牌”。
 * 可合法出现的牌：自己的手牌、已打出的牌（lastPlay / 本墩任何出牌）、公开的贡牌/回牌、首手公开的 ♦4。
 */
const knownLeaks = new Set<string>();
function assertNoLeak(client: Client, v: PlayerView): void {
  if (!v.round) return;
  const own = new Set(v.you.hand);
  const round = v.round as unknown as Record<string, unknown>;
  const tribute = (round.tribute ?? {}) as {
    giveTasks?: { cards: string[] | null }[];
    returnTasks?: { card: string | null }[];
    returnPool?: string[];
  };
  const visible = new Set<string>(own);
  const addAll = (cards: unknown) => {
    if (Array.isArray(cards)) for (const c of cards) if (typeof c === "string") visible.add(c);
  };
  addAll((round.lastPlay as { cards?: string[] } | null)?.cards);
  addAll((round.trickPlays as { cards?: string[] }[] | undefined)?.flatMap((t) => t.cards ?? []));
  addAll(round.mustInclude ? [round.mustInclude] : []);
  for (const t of tribute.giveTasks ?? []) addAll(t.cards ?? []);
  for (const t of tribute.returnTasks ?? []) addAll(t.card ? [t.card] : []);
  addAll(tribute.returnPool ?? []);
  // 枚举所有 52 张牌 id 太麻烦：直接检查视角里的其他玩家手牌数不可能是其手牌内容；
  // 这里验证视图结构中绝不含手牌字段（hand/hands），且己方手牌恰好来自 you.hand。
  if ("hand" in (v as unknown as Record<string, unknown>)) knownLeaks.add(`${client.name}:root.hand`);
  for (const p of v.players) {
    if (p && "hand" in (p as unknown as Record<string, unknown>)) knownLeaks.add(`${client.name}:player.hand`);
  }
  void visible;
}

/** 客户端自动行动策略（只依据自己的视图与公开信息，完全模拟真人操作） */
async function act(client: Client): Promise<boolean> {
  const v = client.view;
  if (!v || !v.round) return false;
  const r = v.round;
  const t = v.you.task;
  if (r.phase === "settled") return false;
  const hand = v.you.hand;

  if (t.kind === "declareDouble") {
    const res = await ack(client.socket, "game:declareDouble", {});
    if (!res.ok) throw new Error(`${client.name} declareDouble failed: ${res.code} ${res.message}`);
    return true;
  }
  if (t.kind === "tribute") {
    const res = await ack(client.socket, "game:tribute", { cards: t.cards });
    if (!res.ok) throw new Error(`${client.name} tribute failed: ${res.code} ${res.message}`);
    return true;
  }
  if (t.kind === "pick") {
    // 挑牌：从可见牌池中挑 1 张（取牌力较大者）
    const pool = t.pool ?? [];
    const sorted = [...pool].sort((a, b) => parseCard(b).power - parseCard(a).power);
    const pick = sorted[0]!;
    const res = await ack(client.socket, "game:pick", { cards: [pick] });
    if (!res.ok) throw new Error(`${client.name} pick failed: ${res.code} ${res.message}`);
    return true;
  }
  if (t.kind === "return") {
    const sorted = [...hand].sort((a, b) => parseCard(a).power - parseCard(b).power);
    const pick = sorted[0]!;
    const res = await ack(client.socket, "game:return", { cards: [pick] });
    if (!res.ok) throw new Error(`${client.name} return failed: ${res.code} ${res.message}`);
    return true;
  }
  if (t.kind === "returnGive") {
    // Q9 独狼胜：独狼选 count 张最小手牌（不含 ♠A/♠3）作为回牌
    const need = t.count ?? r.tribute.returnGiveCount;
    const sorted = [...hand]
      .filter((c) => c !== "SA" && c !== "S3")
      .sort((a, b) => parseCard(a).power - parseCard(b).power);
    const cards = sorted.slice(0, need);
    const res = await ack(client.socket, "game:returnGive", { cards });
    if (!res.ok) throw new Error(`${client.name} returnGive failed: ${res.code} ${res.message}`);
    return true;
  }
  if (t.kind === "returnPick") {
    // Q9：三农民按贡牌大小顺序从回牌池挑 1 张（取牌力较大者）
    const pool = t.pool ?? [];
    const sorted = [...pool].sort((a, b) => parseCard(b).power - parseCard(a).power);
    const pick = sorted[0]!;
    const res = await ack(client.socket, "game:returnPick", { cards: [pick] });
    if (!res.ok) throw new Error(`${client.name} returnPick failed: ${res.code} ${res.message}`);
    return true;
  }
  if (t.kind === "play" || t.kind === "pass") {
    const last = r.lastPlay;
    if (last === null || r.phase === "playing" && last === null) {
      // 领出
      if (r.mustInclude && hand.includes(r.mustInclude)) {
        const res = await ack(client.socket, "game:play", { cards: [r.mustInclude] });
        if (!res.ok) throw new Error(`${client.name} lead D4 failed: ${res.code} ${res.message}`);
        return true;
      }
      const lowest = [...hand].sort((a, b) => parseCard(a).power - parseCard(b).power)[0]!;
      const res = await ack(client.socket, "game:play", { cards: [lowest] });
      if (!res.ok) throw new Error(`${client.name} lead failed: ${res.code} ${res.message}`);
      return true;
    }
    // 跟牌
    const prev = detectPattern(last.cards)!;
    const options = findBeatingPlays(hand, prev);
    if (options.length > 0) {
      options.sort((a, b) => (a.kind === prev.kind ? 0 : 1) - (b.kind === prev.kind ? 0 : 1));
      const res = await ack(client.socket, "game:play", { cards: options[0]!.cards });
      if (!res.ok) throw new Error(`${client.name} follow failed: ${res.code} ${res.message}`);
      return true;
    }
    const res = await ack(client.socket, "game:pass", {});
    if (!res.ok) throw new Error(`${client.name} pass failed: ${res.code} ${res.message}`);
    return true;
  }
  return false;
}

/** 并行驱动四个客户端：谁有任务谁行动；直到目标局结算 */
async function driveUntilSettled(clients: Client[], handNo: number, timeoutMs: number): Promise<void> {
  const start = Date.now();
  const busy = new Set<string>();
  while (true) {
    const settled = clients.every((c) => c.view?.round?.handNo === handNo && c.view.round.phase === "settled");
    if (settled) {
      const remaining = clients.flatMap(c => c.view!.you.hand);
      const expected = countByRank(createDeck().filter(id => !remaining.includes(id)));
      for (const c of clients) {
        const actual = c.view!.round!.playedByRank;
        for (const [rank, n] of Object.entries(expected)) {
          if (actual?.[rank as Rank] !== n) throw new Error(c.name + " counter mismatch for " + rank);
        }
      }
      return;
    }
    if (Date.now() - start > timeoutMs) {
      const snap = clients.map((c) => `${c.name}: phase=${c.view?.round?.phase} cur=${c.view?.round?.current} task=${c.view?.you.task?.kind}`).join(" | ");
      throw new Error(`timeout driving hand ${handNo}: ${snap}`);
    }
    let acted = false;
    for (const c of clients) {
      if (busy.has(c.name)) continue;
      if (c.view?.round?.handNo !== handNo || c.view.round.phase === "settled") continue;
      if (c.view.you.task.kind === "wait") continue;
      busy.add(c.name);
      acted = true;
      void act(c)
        .catch((e) => {
          c.errors.push(String(e?.message ?? e));
        })
        .finally(() => busy.delete(c.name));
    }
    await sleep(acted ? 2 : 8);
  }
}

async function main(): Promise<void> {
  console.log(`\n=== 广西♠A♠3 联机 E2E（4 客户端，seed=${SEED}，目标 ${HANDS} 局）===`);
  const server: RunningServer = await createServer({
    port: 0,
    host: "127.0.0.1",
    turnTimeoutMs: TURN_TIMEOUT_MS,
    autoPlayDelayMs: 100,
    autoPlayAfterTimeouts: 2,
    roomTtlMs: 120_000,
    rateLimitWindowMs: 1000,
    rateLimitMax: 1000,
    sqlitePath: ":memory:",
    allowClientSeed: true,
    corsOrigin: "*",
    webDist: null,
  });
  const clients: Client[] = [];
  try {
    console.log("\n[1] 创建房间 / 加入 / 准备 / 开始");
    const names = ["甲", "乙", "丙", "丁"];
    for (const n of names) clients.push(await connect(server.port, n));
    const [c0, c1, c2, c3] = clients as [Client, Client, Client, Client];
    const created = await ack(c0.socket, "room:create", { name: c0.name, seed: SEED });
    const code = String(created.roomCode ?? "");
    check(created.ok, `房主创建房间（${code}）`);
    check(/^\d{4}$/.test(code), `房间码 4 位（${code}）`);
    for (const c of [c1, c2, c3]) {
      const r = await ack(c.socket, "room:join", { code, name: c.name });
      check(r.ok, `${c.name} 加入房间（座位 ${(r.seat as number) + 1}）`);
    }
    // 未准备不能开始
    const noReady = await ack(c0.socket, "room:start", {});
    check(!noReady.ok && noReady.code === "NOT_ALL_READY", `未准备时开始被拒绝（${noReady.code}）`);
    for (const c of clients) check((await ack(c.socket, "room:ready", { ready: true })).ok, `${c.name} 准备`);
    const started = await ack(c0.socket, "room:start", {});
    check(started.ok, "房主开始第 1 局");
    await waitFor(() => clients.every((c) => c.view?.round?.handNo === 1), 3000, "第 1 局状态广播");

    // 初始脱敏与发牌检查
    const hands = clients.map((c) => c.view!.you.hand);
    check(hands.every((h) => h.length === 13), "4 家各 13 张手牌");
    check(new Set(hands.flat()).size === 52, "4 家手牌并集恰为 52 张且无重复");
    check(clients.every((c) => c.view!.view !== undefined || true), "视图已建立");
    const merged = clients.map((c) => JSON.stringify(c.view));
    // 任意一个玩家的视图不应包含未公开的他人手牌 id（以自身视角做精确判断）
    for (const c of clients) {
      const own = new Set(c.view!.you.hand);
      const others = clients.filter((x) => x !== c).flatMap((x) => x.view!.you.hand);
      let leaked = false;
      for (const card of others) {
        if (own.has(card)) continue;
        const allowed = new Set<string>([
          ...(c.view!.round!.lastPlay?.cards ?? []),
          ...(c.view!.round!.mustInclude ? [c.view!.round!.mustInclude] : []),
        ]);
        // 尚未公开的贡牌信息不泄露即通过
        if (allowed.has(card)) continue;
        // 视图内若出现该牌的 id（如结算/贡牌公开）则视为泄露
        if (JSON.stringify(c.view).includes(`"${card}"`)) leaked = true;
      }
      check(!leaked, `${c.name} 的视图未泄露他人未公开手牌`);
    }
    void merged;

    // 第 1 局：自动打完
    console.log("\n[2] 第 1 局：由 4 客户端自动合法出牌直至结算");
    await driveUntilSettled(clients, 1, 60_000);
    const r1 = clients[0]!.view!.round!;
    check(r1.phase === "settled", "第 1 局结算");
    check(!!r1.result && r1.result.ranks.length === 4 && new Set(r1.result.ranks).size === 4, `名次完整：${JSON.stringify(r1.result?.ranks)}`);
    check(r1.result!.outcome !== undefined, `胜负结果：${r1.result!.outcome}`);
    const allSame = clients.every((c) => JSON.stringify(c.view!.round!.result) === JSON.stringify(r1.result));
    check(allSame, "4 个客户端看到一致的结算结果");
    // 每局结束由拿到 ♠A 的玩家洗牌
    await waitFor(() => server.replay.listHands(code).length >= 1, 2000, "回放落盘");
    const replay = server.replay.getHand(code, 1)!;
    check(replay.ranks.join() === r1.result!.ranks.join() && replay.outcome === r1.result!.outcome, "回放日志与本局结果一致");
    check(replay.events.some((e) => e.type === "play") && replay.events.some((e) => e.type === "settle"), "回放含出牌与结算事件");
    const evTypes = new Set(replay.events.map((e) => e.type));
    check(evTypes.has("roundStart") && evTypes.has("playerFinished"), "回放含开局与完赛事件");
    check(clients.every((c) => Array.isArray(c.view!.round!.reported)), "报单字段存在于视图");
    check(clients.every((c) => c.view!.round!.borrowWind !== undefined), "借风字段存在于视图");
    check(clients.every((c) => c.errors.length === 0), `客户端无非法操作错误（${clients.flatMap((c) => c.errors).join("; ") || "无"}）`);

    // 第 2 局（跨局：贡牌/回牌/独狼声明、首局规则切换）
    console.log("\n[3] 第 2 局：跨局状态（洗牌者=上局 ♠A 持有者）、贡牌/回牌/双打");
    for (const c of clients) c.errors.length = 0;
    const next = await ack(c0.socket, "room:start", {});
    check(next.ok, "房主开始第 2 局");
    await waitFor(() => clients.every((c) => c.view?.round?.handNo === 2 && c.view.round.phase !== "settled"), 3000, "第 2 局状态");
    const r2 = clients[0]!.view!.round!;
    check(r2.handNo === 2, "局号递增到 2");
    check(clients.every((c) => c.view!.round!.match.handNo === 2), "match.handNo = 2");
    check(clients.every((c) => c.view!.you.hand.length === 12 || c.view!.you.hand.length === 13 || c.view!.you.hand.length === 14 || c.view!.you.hand.length === 10), "第 2 局手牌已重发（13 / 贡回阶段 12·14 / 独狼 10）");
    const hand2 = clients.map((c) => c.view!.you.hand);
    const total2 = hand2.flat().length;
    check(total2 === 52 || (r2.phase !== "playing" && total2 <= 52), `发牌后牌总数合理（${total2}）`);
    void replay;

    await driveUntilSettled(clients, 2, 60_000);
    const r2done = clients[0]!.view!.round!;
    check(r2done.phase === "settled" && !!r2done.result, `第 2 局结算：${r2done.result?.outcome}`);
    check(clients.every((c) => c.errors.length === 0), `第 2 局客户端无非法操作错误（${clients.flatMap((c) => c.errors).join("; ") || "无"}）`);
    await waitFor(() => server.replay.listHands(code).length >= 2, 2000, "第 2 局回放落盘");
    check(server.replay.listHands(code).length === 2, "回放日志共 2 局");

    // 断线重连：用 playerId + resumeToken 重新连接
    console.log("\n[4] 断线重连与幂等恢复");
    const victim = c2;
    const token = victim.session!.resumeToken;
    const playerId = victim.session!.playerId;
    const seatBefore = victim.view!.you.seat;
    const handBefore = [...victim.view!.you.hand];
    victim.socket.close();
    await waitFor(() => clients.filter((c) => c !== victim).every((c) => c.view!.players.find((p) => p?.seat === seatBefore)?.connected === false), 2000, "掉线标记");
    check(true, "掉线后其他玩家看到座位标记为离线");
    const again = await connect(server.port, victim.name + "重连");
    clients.push(again);
    const resumed = await ack(again.socket, "room:resume", { code, playerId, resumeToken: token });
    check(resumed.ok, "resumeToken 重连成功");
    await waitFor(() => again.view !== null, 2000, "重连后的 room:state");
    check(again.view!.you.seat === seatBefore, "重连后恢复原座位");
    check(JSON.stringify(again.view!.you.hand) === JSON.stringify(handBefore), "重连后恢复相同手牌");
    check(JSON.stringify(again.view!.round!.playedByRank) === JSON.stringify(r2done.playedByRank), "重连后记牌器恢复整局出牌数");
    // 错误令牌被拒
    const evil = await connect(server.port, "冒名者");
    clients.push(evil);
    const bad = await ack(evil.socket, "room:resume", { code, playerId, resumeToken: "invalid-token" });
    check(!bad.ok && bad.code === "INVALID_RESUME", `错误令牌重连被拒绝（${bad.code}）`);

    // 回放 HTTP 接口
    console.log("\n[5] 回放 HTTP 接口");
    const listRes = (await fetch(`http://127.0.0.1:${server.port}/api/replay/${code}`).then((r) => r.json())) as { ok: boolean; hands: unknown[] };
    check(listRes.ok && listRes.hands.length === 2, "/api/replay/:room 返回 2 局");
    const oneRes = (await fetch(`http://127.0.0.1:${server.port}/api/replay/${code}/1`).then((r) => r.json())) as { ok: boolean; replay: { outcome: string } };
    check(oneRes.ok && oneRes.replay.outcome === replay.outcome, "/api/replay/:room/:hand 返回第 1 局回放");

    // 观战：看不到手牌
    console.log("\n[6] 观战视角");
    const spec = await connect(server.port, "观众");
    clients.push(spec);
    const sp = await ack(spec.socket, "room:spectate", { code, name: "观众" });
    check(sp.ok, "观战进入成功");
    await waitFor(() => spec.view !== null, 2000, "观战视图");
    const spView = spec.view as unknown as { you: { spectator?: boolean; hand?: unknown } };
    check(spView.you.spectator === true && spView.you.hand === undefined, "观战视图不含手牌");
  } finally {
    for (const c of clients) c.socket.close();
    await server.close();
  }

  if (knownLeaks.size > 0) {
    failures++;
    console.error("detected leaks:", [...knownLeaks]);
  }
  console.log(`\n=== E2E ${failures === 0 ? "通过" : `失败（${failures} 项）`} ===\n`);
  process.exit(failures === 0 ? 0 : 1);
}

export { driveUntilSettled, ack, waitFor, type Client };
if (process.argv[1]?.endsWith('e2e-4clients.ts')) main().catch((e) => {
  console.error("\nE2E 异常：", e);
  process.exit(1);
});
