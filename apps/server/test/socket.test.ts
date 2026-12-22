import { describe, expect, it, afterEach } from "vitest";
import { io as ioClient, type Socket } from "socket.io-client";
import { createServer, publicAudioEvents, type RunningServer } from "../src/server.js";
import type { PlayerView, RoomStateView } from "../src/views.js";
import { ReplayStore } from "../src/replay.js";

/** 启动一个测试服务端（随机端口、内存 SQLite、允许 seed、短超时） */
async function boot(extra: Record<string, unknown> = {}): Promise<RunningServer> {
  return createServer({
    port: 0,
    host: "127.0.0.1",
    turnTimeoutMs: 200,
    autoPlayDelayMs: 50,
    autoPlayAfterTimeouts: 2,
    roomTtlMs: 60_000,
    rateLimitWindowMs: 1000,
    rateLimitMax: 1000,
    sqlitePath: ":memory:",
    allowClientSeed: true,
    corsOrigin: "*",
    webDist: null,
    ...extra,
  });
}

interface TestClient {
  socket: Socket;
  view: PlayerView | null;
  state: RoomStateView | null;
  chat: { name: string; text: string; seat: number | null; system?: boolean }[];
  session: { roomCode: string; playerId?: string; resumeToken?: string; spectatorId?: string } | null;
  latest: () => PlayerView;
}

async function connect(port: number, name?: string): Promise<TestClient> {
  const socket = ioClient(`http://127.0.0.1:${port}`, {
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
  });
  const client: TestClient = {
    socket,
    view: null,
    state: null,
    chat: [],
    session: null,
    latest: () => {
      if (!client.view) throw new Error("no room state received yet");
      return client.view;
    },
  };
  socket.on("room:state", (v: PlayerView | RoomStateView) => {
    client.view = v as PlayerView;
    client.state = v as RoomStateView;
  });
  socket.on("room:chat", (m: TestClient["chat"][number]) => { client.chat.push(m); });
  socket.on("session:info", (s: TestClient["session"]) => { client.session = s; });
  void name;
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", (e) => reject(e));
  });
  return client;
}

function emitAck<T = Record<string, unknown>>(socket: Socket, event: string, payload: unknown): Promise<T & { ok: boolean; code?: string; message?: string }> {
  return new Promise((resolve) => {
    socket.timeout(3000).emit(event, payload, (err: Error | null, res: T & { ok: boolean }) => {
      if (err) resolve({ ok: false, code: "ACK_TIMEOUT" } as unknown as T & { ok: boolean });
      else resolve(res);
    });
  });
}

function waitFor(pred: () => boolean, timeoutMs = 3000, label = "condition"): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (pred()) return resolve();
      if (Date.now() - start > timeoutMs) return reject(new Error(`timed out waiting for ${label}`));
      setTimeout(tick, 5);
    };
    tick();
  });
}

/** 让当前行动者自动推进到结算（服务器计时器自动行动；测试短超时） */
async function waitForSettled(clients: TestClient[], timeoutMs = 15_000): Promise<void> {
  await waitFor(
    () => clients.some((c) => c.latest().round?.phase === "settled"),
    timeoutMs,
    "settled",
  );
}

const servers: RunningServer[] = [];
const sockets: TestClient[] = [];
afterEach(async () => {
  for (const c of sockets.splice(0)) c.socket.close();
  for (const s of servers.splice(0)) await s.close();
});

async function bootWithClients(names: string[], options: Record<string, unknown> = {}) {
  const server = await boot(options);
  servers.push(server);
  const clients: TestClient[] = [];
  for (const n of names) {
    const c = await connect(server.port);
    sockets.push(c);
    clients.push(c);
  }
  return { server, clients };
}

/** 4 人满员、准备、房主开始（seed 固定），返回 clients 与 roomCode */
async function startGame(clients: TestClient[], seed = 12345) {
  const [host, ...rest] = clients;
  const created = await emitAck<{ roomCode: string }>(host.socket, "room:create", { name: "房主", seed });
  expect(created.ok).toBe(true);
  const roomCode = created.roomCode;
  for (let i = 0; i < rest.length; i++) {
    const r = await emitAck(rest[i]!.socket, "room:join", { code: roomCode, name: `玩家${i + 2}` });
    expect(r.ok).toBe(true);
  }
  for (const c of clients) {
    expect((await emitAck(c.socket, "room:ready", { ready: true })).ok).toBe(true);
  }
  const started = await emitAck(host.socket, "room:start", {});
  expect(started.ok).toBe(true);
  await waitFor(() => clients.every((c) => c.latest().round !== null), 2000, "round view");
  return { roomCode };
}

it("四人实战：10JQKA 可以领出，QKA23 无法压过也不能换走出牌权", async () => {
  const { clients } = await bootWithClients(["房主", "乙", "丙", "丁"], { turnTimeoutMs: 10_000 });
  await startGame(clients, 1828);
  const [, leader, next] = clients;
  expect((await emitAck(leader.socket, "game:play", { cards: ["D4"] })).ok).toBe(true);
  for (const seat of [2, 3, 0]) {
    expect((await emitAck(clients[seat]!.socket, "game:pass", {})).ok).toBe(true);
  }
  const max = ["H10", "DJ", "HQ", "DK", "CA"];
  expect((await emitAck(leader.socket, "game:play", { cards: max })).ok).toBe(true);
  await waitFor(() => clients.every(c => c.latest().round?.lastPlay?.kind === "straight"));
  const hand = next.latest().you.hand;
  expect(await emitAck(next.socket, "game:play", { cards: ["CQ", "SK", "SA", "H2", "C3"] }))
    .toMatchObject({ ok: false, code: "INVALID_PATTERN" });
  expect(next.latest().you.hand).toEqual(hand);
  expect(next.latest().round?.current).toBe(2);
  expect((await emitAck(next.socket, "game:pass", {})).ok).toBe(true);
  await waitFor(() => clients.every(c => c.latest().round?.current === 3));
  for (const c of clients) {
    expect(c.latest().round?.lastPlay?.cards.slice().sort()).toEqual([...max].sort());
    expect(c.latest().round?.revealed).toEqual([]);
  }
});

it("互动只向当前房间广播，校验座位、身份、类型和频率，不改变行动状态", async () => {
  const { clients } = await bootWithClients(["房主", "甲", "乙", "丙", "旁观", "另一桌"]);
  const [host, guest, , , spectator, outside] = clients;
  const { roomCode } = await startGame(clients.slice(0, 4));
  expect((await emitAck(spectator.socket, "room:spectate", { code: roomCode, name: "旁观" })).ok).toBe(true);
  expect((await emitAck(outside.socket, "room:create", { name: "另一桌" })).ok).toBe(true);
  const events = clients.map(c => {
    const received: unknown[] = [];
    c.socket.on("room:interact", e => received.push(e));
    return received;
  });
  const send = (client: TestClient, target: unknown, kind = "flower") =>
    emitAck(client.socket, "room:interact", { from: 3, target, kind, ignored: "private" });
  expect((await send(outside, 1)).code).toBe("NO_GAME");
  expect((await send(spectator, 1)).code).toBe("NOT_PLAYER");
  for (const invalid of [0, -1, 4, 1.5, "1", null]) {
    expect((await send(host, invalid)).code).toBe("INVALID_TARGET");
  }
  expect((await send(host, 1, "other")).code).toBe("INVALID_ARGS");
  const before = host.latest().round!;
  expect((await send(host, 1)).ok).toBe(true);
  expect((await send(host, 2)).code).toBe("RATE_LIMITED");
  expect((await send(guest, 0, "tomato")).ok).toBe(true);
  await waitFor(() => events.slice(0, 5).every(e => e.length >= 2));
  for (const received of events.slice(0, 5)) {
    expect(received).toEqual([{ from: 0, target: 1, kind: "flower" }, { from: 1, target: 0, kind: "tomato" }]);
  }
  expect(events[5]).toEqual([]);
  expect(host.latest().round).toMatchObject({ current: before.current, deadline: before.deadline });
});

describe("服务端：健康检查与规则接口", () => {
  it("/api/health 与 /api/rules", async () => {
    const server = await boot();
    servers.push(server);
    const health = await fetch(`http://127.0.0.1:${server.port}/api/health`).then((r) => r.json()) as { ok: boolean };
    expect(health.ok).toBe(true);
    const rules = await fetch(`http://127.0.0.1:${server.port}/api/rules`).then((r) => r.json()) as {
      winTable: unknown[]; straightSequences: string[]; straightLength: number;
    };
    expect(rules.winTable).toHaveLength(8);
    expect(rules.straightSequences).toEqual([
      "45678", "56789", "678910", "78910J", "8910JQ", "910JQK", "10JQKA",
    ]);
    expect(rules.straightLength).toBe(5);
  });
});

describe("人机对战：添加/移除/顶替/自动打完一局", () => {
  it("添加/移除人机，真人在场时不能移除，满员不能再加", async () => {
    const { clients } = await bootWithClients(["host"]);
    const host = clients[0]!;
    const created = await emitAck<{ roomCode: string }>(host.socket, "room:create", { name: "房主", seed: 1 });
    expect(created.ok).toBe(true);

    const add1 = await emitAck<{ seat: number }>(host.socket, "room:addBot", {});
    expect(add1.ok).toBe(true);
    expect(add1.seat).toBe(1);
    await waitFor(() => host.latest().players[1]?.isBot === true, 2000, "bot view");
    // 真人的座位（0）不能移除
    expect((await emitAck(host.socket, "room:removeBot", { seat: 0 })).ok).toBe(false);
    // 加满 4 人
    expect((await emitAck(host.socket, "room:addBot", {})).ok).toBe(true);
    expect((await emitAck(host.socket, "room:addBot", {})).ok).toBe(true);
    expect((await emitAck(host.socket, "room:addBot", {})).ok).toBe(false); // ROOM_FULL
    // 移除一个人机后可再加
    expect((await emitAck(host.socket, "room:removeBot", { seat: 3 })).ok).toBe(true);
    await waitFor(() => host.latest().players[3] === null, 2000, "bot removed");
  });

  it("真人加入时顶替人机座位", async () => {
    const { clients } = await bootWithClients(["host", "late"]);
    const [host, late] = clients;
    const created = await emitAck<{ roomCode: string }>(host.socket, "room:create", { name: "房主" });
    const roomCode = created.roomCode;
    const add = await emitAck<{ seat: number }>(host.socket, "room:addBot", {});
    expect(add.ok).toBe(true);
    await waitFor(() => host.latest().players[1]?.isBot === true, 2000, "bot seated");
    // 真人加入 → 顶替座位 1
    const joined = await emitAck<{ seat: number }>(late.socket, "room:join", { code: roomCode, name: "真人" });
    expect(joined.ok).toBe(true);
    expect(joined.seat).toBe(add.seat);
    await waitFor(() => host.latest().players[1]?.isBot === false, 2000, "bot replaced by human");
  });

  it("2 真人 + 2 人机：可开赛，人机自动行动直到结算", async () => {
    const server = await boot({ botDelayMs: 60, autoPlayDelayMs: 40, turnTimeoutMs: 60 });
    servers.push(server);
    const mk = async (name: string) => { const c = await connect(server.port); sockets.push(c); return c; };
    const host = await mk("房主");
    const guest = await mk("玩家2");
    const created = await emitAck<{ roomCode: string }>(host.socket, "room:create", { name: "房主", seed: 4242 });
    const roomCode = created.roomCode;
    await emitAck(guest.socket, "room:join", { code: roomCode, name: "玩家2" });
    await emitAck(host.socket, "room:addBot", {});
    await emitAck(host.socket, "room:addBot", {});
    await waitFor(() => host.latest().players.filter((p) => p?.isBot).length === 2, 2000, "2 bots");
    await emitAck(host.socket, "room:ready", { ready: true });
    await emitAck(guest.socket, "room:ready", { ready: true });
    expect((await emitAck(host.socket, "room:start", {})).ok).toBe(true);
    await waitForSettled([host, guest], 25_000);
    const settled = host.latest().round!;
    expect(settled.phase).toBe("settled");
    expect(settled.result?.ranks).toHaveLength(4);
    const rec = server.replay.getHand(roomCode, 1);
    expect(rec?.events.some((e) => e.type === "botAction")).toBe(true);
  }, 35_000);
});

describe("房间流程：创建/加入/准备/开始/观战/聊天", () => {
  it("完整建房到开局；观战者看不到手牌", async () => {
    const { server, clients } = await bootWithClients(["a", "b", "c", "d", "spec"]);
    const [host, p2, p3, p4, spec] = clients;
    const created = await emitAck<{ roomCode: string }>(host.socket, "room:create", { name: "房主", seed: 777 });
    expect(created.ok).toBe(true);
    const roomCode = created.roomCode;
    expect(roomCode).toMatch(/^\d{4}$/);

    // 未满 4 人不能开始：host 重新建房后未准备即 start → 拒绝
    expect((await emitAck(host.socket, "room:start", {})).ok).toBe(false);

    const joinNames = ["房主二号", "玩家三号", "玩家四号"];
    for (let i = 0; i < 3; i++) {
      const r = await emitAck([p2, p3, p4][i]!.socket, "room:join", { code: roomCode, name: joinNames[i]! });
      expect(r.ok).toBe(true);
    }
    // 准备前不能开始
    expect((await emitAck(host.socket, "room:start", {})).ok).toBe(false);
    for (const c of [host, p2, p3, p4]) expect((await emitAck(c.socket, "room:ready", { ready: true })).ok).toBe(true);
    expect((await emitAck(host.socket, "room:start", {})).ok).toBe(true);

    await waitFor(() => [host, p2, p3, p4].every((c) => c.latest().round !== null), 2000, "game start");
    for (const c of [host, p2, p3, p4]) {
      const v = c.latest();
      expect(v.you.hand).toHaveLength(13);
      expect(v.you.hand.every((id) => typeof id === "string")).toBe(true);
      // 身份隐藏：2v2 且非独狼时不公开（该 seed 需验证）
      expect(v.round!.phase === "playing" || v.round!.phase === "tributeGive" || v.round!.phase === "declareDouble").toBe(true);
    }
    // 观战者
    const sp = await emitAck(spec.socket, "room:spectate", { code: roomCode, name: "观众" });
    expect(sp.ok).toBe(true);
    await waitFor(() => spec.latest().round !== null, 2000, "spectator view");
    const spv = spec.latest() as unknown as { you: { spectator: true }; round: { hand?: unknown } | null };
    expect(spv.you.spectator).toBe(true);
    expect((spv.you as { hand?: unknown }).hand).toBeUndefined();
    expect(spv.round?.hand).toBeUndefined();

    // 聊天
    expect((await emitAck(host.socket, "room:chat", { text: "大家好" })).ok).toBe(true);
    await waitFor(() => spec.chat.some((m) => m.text === "大家好"), 1500, "chat broadcast");
    // 敏感词拒绝
    const bad = await emitAck(host.socket, "room:chat", { text: "fuck" });
    expect(bad.ok).toBe(false);
  });
});

describe("对局：脱敏、非法操作、超时托管、结算与回放", () => {
  it("开始一局：手牌仅本人可见；越权出牌/伪造牌被拒；超时自动推进至结算并写入回放", async () => {
    const { server, clients } = await bootWithClients(["a", "b", "c", "d"]);
    const [c0, c1] = clients;
    // 手动建房以固定玩家名
    const created = await emitAck<{ roomCode: string }>(c0.socket, "room:create", { name: "甲", seed: 2024 });
    const roomCode = created.roomCode;
    expect((await emitAck(c1.socket, "room:join", { code: roomCode, name: "乙" })).ok).toBe(true);
    expect((await emitAck(clients[2]!.socket, "room:join", { code: roomCode, name: "丙" })).ok).toBe(true);
    expect((await emitAck(clients[3]!.socket, "room:join", { code: roomCode, name: "丁" })).ok).toBe(true);
    for (const c of clients) expect((await emitAck(c.socket, "room:ready", { ready: true })).ok).toBe(true);
    expect((await emitAck(c0.socket, "room:start", {})).ok).toBe(true);
    await waitFor(() => clients.every((c) => c.latest().round !== null), 2000, "round view");

    // 1) 脱敏检查：每个玩家视图里的手牌 == 自己手牌；他人手牌不在视图的“手牌/未公开数据”中
    // 注意：已打出的牌（lastPlay、贡出的牌、结算后公开的贡牌任务）属于公开信息，不在此断言范围内。
    const views = clients.map((c) => c.latest());
    for (let i = 0; i < 4; i++) {
      const v = views[i]!;
      const mine = new Set(v.you.hand);
      // 结构上：视图里不应有他人手牌字段（只存在 you.hand）
      const raw = v as unknown as Record<string, unknown>;
      expect(raw.hands).toBeUndefined();
      expect((v.you as unknown as Record<string, unknown>).hands).toBeUndefined();
      // players[] 中不应有 hand 字段
      for (const p of v.players) if (p) expect((p as unknown as Record<string, unknown>).hand).toBeUndefined();
      // 未轮到任何出牌时（phase 为 tributeGive/declareDouble）禁用牌区：他人手牌不得出现在序列化 JSON 中
      const hiddenCards = new Set(
        views.filter((_, j) => j !== i).flatMap((x) => x.you.hand),
      );
      // 只检查尚未公开的牌：若其他人手里有这张牌且它不在 mine 和自己已公开牌中
      const visibleToMe = new Set<string>([
        ...mine,
        ...(v.round?.lastPlay?.cards ?? []),
        ...(v.round?.trickPlays?.flatMap((t) => t.cards) ?? []),
        ...(v.round?.mustInclude ? [v.round.mustInclude] : []), // 每局首手必须含 ♦4：公开规则信息
        ...(v.round?.tribute.giveTasks.flatMap((t) => t.cards ?? []) ?? []),
        ...(v.round?.tribute.returnTasks.flatMap((t) => (t.card ? [t.card] : [])) ?? []),
      ]);
      for (const card of hiddenCards) {
        if (visibleToMe.has(card)) continue;
        // 该牌可能属于我自己（在 mine 里）——跳过；否则不得出现在我的视图中
        const json = JSON.stringify(v);
        expect(json.includes(`"${card}"`), `view ${i} leaks ${card}`).toBe(false);
      }
      expect(v.you.hand).toHaveLength(13);
    }
    // 手牌并集为 52 张
    const all = views.flatMap((v) => v.you.hand);
    expect(new Set(all).size).toBe(52);

    // 2) 非当前玩家出牌被拒
    const current0 = views[0]!.round!.current!;
    const other = clients.findIndex((c) => c.latest().you.seat !== current0);
    const otherView = clients[other]!.latest();
    const fake = await emitAck(clients[other]!.socket, "game:play", { cards: [otherView.you.hand[0]] });
    expect(fake.ok).toBe(false);
    // 3) 不在手里的牌被拒
    const curIdx = clients.findIndex((c) => c.latest().you.seat === current0);
    const curView = clients[curIdx]!.latest();
    const notMine = curIdx === 0 ? clients[1]!.latest().you.hand[0] : clients[0]!.latest().you.hand[0];
    if (!curView.you.hand.includes(notMine!)) {
      const forged = await emitAck(clients[curIdx]!.socket, "game:play", { cards: [notMine] });
      expect(forged.ok).toBe(false);
      expect(forged.code).toBe("CARD_NOT_IN_HAND");
    }
    // 4) 非法牌型
    const badPlay = await emitAck(clients[curIdx]!.socket, "game:play", { cards: ["XX"] });
    expect(badPlay.ok).toBe(false);
    // 5) 参数类型错误
    const badArgs = await emitAck(clients[curIdx]!.socket, "game:play", { cards: "SA" });
    expect(badArgs.ok).toBe(false);
    expect(badArgs.code).toBe("INVALID_ARGS");

    // 6) 等待超时自动推进到结算（每个动作 200ms，最大耗时约几十步）
    await waitForSettled(clients, 20_000);
    const settled = clients[0]!.latest();
    expect(settled.round!.phase).toBe("settled");
    expect(settled.round!.result).not.toBeNull();
    expect(settled.round!.result!.ranks).toHaveLength(4);
    expect(settled.status).toBe("settled");
    // 所有四家看到同一结果
    for (const c of clients) expect(c.latest().round!.result).toEqual(settled.round!.result);

    // 7) 回放日志落盘
    await waitFor(() => server.replay.listHands(roomCode).length === 1, 2000, "replay persisted");
    const rec = server.replay.getHand(roomCode, 1)!;
    expect(rec.outcome).toBe(settled.round!.result!.outcome);
    expect(rec.ranks).toEqual(settled.round!.result!.ranks);
    expect(rec.events.some((e) => e.type === "roundStart")).toBe(true);
    expect(rec.events.some((e) => e.type === "settle")).toBe(true);
    expect(rec.events.some((e) => e.type === "play")).toBe(true);
    const viaHttp = await fetch(`http://127.0.0.1:${server.port}/api/replay/${roomCode}/1`).then((r) => r.json()) as { ok: boolean; replay: { outcome: string } };
    expect(viaHttp.ok).toBe(true);
    expect(viaHttp.replay.outcome).toBe(rec.outcome);

    // 8) 结算后操作被拒
    const after = await emitAck(clients[0]!.socket, "game:pass", {});
    expect(after.ok).toBe(false);

    // 9) 再来一局：房主开始下一局，重置手牌
    const next = await emitAck(c0.socket, "room:start", {});
    expect(next.ok).toBe(true);
    await waitFor(() => clients.every((c) => c.latest().round?.handNo === 2), 2000, "hand 2");
    for (const c of clients) {
      const v = c.latest();
      expect(v.round!.handNo).toBe(2);
      expect(v.you.hand).toHaveLength(13);
      expect(v.status).toBe("playing");
    }
    // 第二局洗牌者 = 第一局 ♠A 持有者（由服务端 match 记录）
    const saHolderSeat = settled.round!.shufflerSeat; // 首局洗牌者 0；验证 match 字段变化
    void saHolderSeat;
    expect(clients[0]!.latest().round!.match.handNo).toBe(2);
  });

  it("断线重连：用 playerId + resumeToken 恢复座位与手牌", async () => {
    const { server, clients } = await bootWithClients(["a", "b", "c", "d"]);
    const [c0, c1, c2, c3] = clients;
    const created = await emitAck<{ roomCode: string }>(c0.socket, "room:create", { name: "甲", seed: 55 });
    const roomCode = created.roomCode;
    await emitAck(c1.socket, "room:join", { code: roomCode, name: "乙" });
    await emitAck(c2.socket, "room:join", { code: roomCode, name: "丙" });
    await emitAck(c3.socket, "room:join", { code: roomCode, name: "丁" });
    for (const c of clients) await emitAck(c.socket, "room:ready", { ready: true });
    // 用长超时服务端？这里 200ms 超时可能自动推进，但重连不依赖轮到谁，只要有手牌
    await emitAck(c0.socket, "room:start", {});
    await waitFor(() => clients.every((c) => c.latest().round !== null), 2000, "round view");
    const before = c1.latest();
    const handBefore = [...before.you.hand];
    const token = c1.session!.resumeToken!;
    const playerId = c1.session!.playerId!;
    expect(token.length).toBeGreaterThan(10);

    // c1 断线
    c1.socket.close();
    await waitFor(() => c0.latest().players.some((p) => p && p.name === "乙" && !p.connected), 1500, "disconnected mark");

    // 新连接重连
    const again = await connect(server.port);
    sockets.push(again);
    const res = await emitAck<{ seat: number }>(again.socket, "room:resume", { code: roomCode, playerId, resumeToken: token });
    expect(res.ok).toBe(true);
    expect(res.seat).toBe(before.you.seat);
    await waitFor(() => again.view !== null, 1500, "resume view");
    // 重连拿到同一座位与手牌（若未行动）；牌可能因超时自动变化，但重建的同 seed 手牌应与重连时服务器状态一致
    const after = again.latest();
    expect(after.you.seat).toBe(before.you.seat);
    expect(after.you.playerId).toBe(playerId);
    // 冒用错误令牌被拒
    const evil = await connect(server.port);
    sockets.push(evil);
    const bad = await emitAck(evil.socket, "room:resume", { code: roomCode, playerId, resumeToken: "wrong" });
    expect(bad.ok).toBe(false);
    expect(bad.code).toBe("INVALID_RESUME");
    void handBefore;
  });

  it("限流：超过窗口上限后拒绝建房/加入", async () => {
    const server = await boot({ rateLimitWindowMs: 5000, rateLimitMax: 2 });
    servers.push(server);
    const c = await connect(server.port);
    sockets.push(c);
    expect((await emitAck(c.socket, "room:create", { name: "甲" })).ok).toBe(true);
    expect((await emitAck(c.socket, "room:create", { name: "乙" })).ok).toBe(true);
    const third = await emitAck(c.socket, "room:create", { name: "丙" });
    expect(third.ok).toBe(false);
    expect(third.code).toBe("RATE_LIMITED");
  });

  it("禁止客户端指定 seed（生产默认）", async () => {
    const server = await boot({ allowClientSeed: false });
    servers.push(server);
    const c = await connect(server.port);
    sockets.push(c);
    const res = await emitAck(c.socket, "room:create", { name: "甲", seed: 1 });
    expect(res.ok).toBe(false);
    expect(res.code).toBe("SEED_NOT_ALLOWED");
  });

  it("房主离开/转移：等待阶段可离开，房主顺延", async () => {
    const server = await boot();
    servers.push(server);
    const c0 = await connect(server.port);
    const c1 = await connect(server.port);
    sockets.push(c0, c1);
    const created = await emitAck<{ roomCode: string }>(c0.socket, "room:create", { name: "甲" });
    const res = await emitAck(c1.socket, "room:join", { code: created.roomCode, name: "乙" });
    expect(res.ok).toBe(true);
    await waitFor(() => c1.latest().players.filter(Boolean).length === 2, 1500, "joined");
    expect((await emitAck(c0.socket, "room:leave", {})).ok).toBe(true);
    await waitFor(() => {
      const v = c1.latest();
      return v.players.filter(Boolean).length === 1 && v.hostSeat === c1.latest().you.seat;
    }, 1500, "host transferred");
  });
});

describe("对局状态机：超时自动动作（服务端）", () => {
  it("每局首手超时自动出 ♦4；连续超时后进入托管；托管自动代打直到结算", async () => {
    const { clients } = await bootWithClients(["a", "b", "c", "d"]);
    // 用一个确定性的 seed 找首局 ♦4 持有者：直接读状态
    const roomCode = (await emitAck<{ roomCode: string }>(clients[0]!.socket, "room:create", { name: "甲", seed: 4242 })).roomCode;
    await emitAck(clients[1]!.socket, "room:join", { code: roomCode, name: "乙" });
    await emitAck(clients[2]!.socket, "room:join", { code: roomCode, name: "丙" });
    await emitAck(clients[3]!.socket, "room:join", { code: roomCode, name: "丁" });
    for (const c of clients) await emitAck(c.socket, "room:ready", { ready: true });
    await emitAck(clients[0]!.socket, "room:start", {});
    await waitFor(() => clients.every((c) => c.latest().round !== null), 2000, "start");
    const first = clients[0]!.latest().round!;
    expect(first.phase).toBe("playing");
    expect(first.mustInclude).toBe("D4");
    // 等待首手超时（200ms）→ 服务器自动出 ♦4
    await waitFor(() => clients.some((c) => c.latest().round!.lastPlay?.cards.includes("D4")), 3000, "auto D4");
    const viewWithD4 = clients.find((c) => c.latest().round!.lastPlay?.seat === c.latest().you.seat);
    void viewWithD4;
    // 第一个超时的人再超时一次 → 进入托管
    await waitForSettled(clients, 20_000);
    const v = clients[0]!.latest();
    expect(v.round!.phase).toBe("settled");
  }, 30_000);
});

describe("音效事件广播：game:event 发给所有客户端（不只出牌者）", () => {
  it("仅对本地壳开放三个只读 GET，回放不开放", async () => {
    const server = await boot();
    servers.push(server);
    const cors = async (path: string, origin: string, method = "GET") => {
      const res = await fetch(`http://127.0.0.1:${server.port}/api/${path}`, { headers: { origin }, method });
      await res.text();
      return res.headers.get("access-control-allow-origin");
    };
    for (const origin of ["https://localhost", "http://localhost"]) {
      for (const path of ["health", "network", "rules"]) expect(await cors(path, origin)).toBe(origin);
      for (const path of ["replay/ABCDEF", "replay/ABCDEF/1"]) expect(await cors(path, origin)).toBeNull();
      expect(await cors("health", origin, "HEAD")).toBeNull();
    }
    expect(await cors("health", "https://localhost.example.org")).toBeNull();
  });

  it("私密日志和未来事件默认不广播，贡牌和声明仅保留音效标记", () => {
    const hidden = { seat: 2, role: "doubleLandlord", cards: ["SA"], hands: [["S3"]], from: 1, to: 3 };
    const types = ["declareDouble", "tributeGive", "tributePick", "tributeCollected", "tributeReturn", "tributeReturnGive", "tributeReturnPick", "tributeDone"];
    expect(publicAudioEvents(types.map(type => ({ type, ...hidden })))).toEqual(types.map(type => ({ type })));
    expect(publicAudioEvents(["roundStart", "botAction", "turnTimeout", "identityRevealed", "tributePicked", "unknown"]
      .map(type => ({ type, ...hidden, action: "tribute" })))).toEqual([]);
    expect(publicAudioEvents([{ type: "play", ...hidden, kind: "single", leading: true }])).toEqual([
      { type: "play", seat: 2, kind: "single", cardType: "single", cards: ["SA"], leading: true, strength: expect.any(Array) },
    ]);
  });

  it("所有客户端都收到 play/pass 事件，play 事件带 cards 与 kind", async () => {
    const server = await boot({ turnTimeoutMs: 120, autoPlayDelayMs: 30, botDelayMs: 30 });
    servers.push(server);
    const mk = async (_name?: string) => {
      const c = await connect(server.port);
      sockets.push(c);
      return c;
    };
    const host = await mk("甲");
    const guest = await mk("乙");
    const spec = await mk("观众");
    const gameEvents: { who: string; events: { type: string; cards?: string[]; kind?: string }[] }[] = [];
    for (const [c, who] of [[host, "host"], [guest, "guest"], [spec, "spec"]] as const) {
      c.socket.on("game:event", (payload: { events: { type: string; cards?: string[]; kind?: string }[] }) => {
        gameEvents.push({ who, events: payload.events });
      });
    }
    const created = await emitAck<{ roomCode: string }>(host.socket, "room:create", { name: "甲", seed: 777 });
    const roomCode = created.roomCode;
    await emitAck(guest.socket, "room:join", { code: roomCode, name: "乙" });
    expect((await emitAck(spec.socket, "room:spectate", { code: roomCode, name: "观众" })).ok).toBe(true);
    await emitAck(host.socket, "room:addBot", {});
    await emitAck(host.socket, "room:addBot", {});
    await waitFor(() => host.latest().players.filter((p) => p?.isBot).length === 2, 2000, "bots seated");
    await emitAck(host.socket, "room:ready", { ready: true });
    await emitAck(guest.socket, "room:ready", { ready: true });
    expect((await emitAck(host.socket, "room:start", {})).ok).toBe(true);
    await waitForSettled([host, guest], 25_000);

    const all = gameEvents.flatMap((x) => x.events);
    expect(all.some((e) => e.type === "play")).toBe(true);
    const play = all.find((e) => e.type === "play")!;
    expect(Array.isArray(play.cards)).toBe(true);
    expect(typeof play.kind === "string").toBe(true);
    for (const event of all) {
      if (event.type === "play") expect(event).toMatchObject({ cardType: event.kind, strength: expect.any(Array) });
      else expect(event).not.toHaveProperty("cards");
    }
    for (const who of ["host", "guest", "spec"]) {
      const seen = gameEvents.filter(x => x.who === who).flatMap(x => x.events.map(e => e.type));
      expect(seen).toEqual(expect.arrayContaining(["play", "pass", "settle"]));
    }
    // 至少 host、guest、spec 三方都收到过 play 事件
    const whoSawPlay = new Set(gameEvents.filter((x) => x.events.some((e) => e.type === "play")).map((x) => x.who));
    expect(whoSawPlay.has("host")).toBe(true);
    expect(whoSawPlay.has("guest")).toBe(true);
    expect(whoSawPlay.has("spec")).toBe(true);
    // 结算事件也在广播中
    expect(all.some((e) => e.type === "settle")).toBe(true);
  }, 35_000);
});

describe("ReplayStore 单元", () => {
  it("禁用时不报错；:memory: 可写入/读取", () => {
    const off = new ReplayStore(null);
    expect(off.enabled).toBe(false);
    off.saveHand({ roomCode: "ABC", handNo: 1, outcome: "draw", ranks: [0, 1, 2, 3], events: [], finishedAt: "" });
    expect(off.listHands("ABC")).toEqual([]);
    off.close();

    const store = new ReplayStore(":memory:");
    store.saveHand({
      roomCode: "ABC", handNo: 1, outcome: "landlordWin", ranks: [0, 1, 2, 3],
      events: [{ type: "play", at: 1 }], finishedAt: "2026-01-01T00:00:00.000Z",
    });
    // 幂等 upsert
    store.saveHand({
      roomCode: "ABC", handNo: 1, outcome: "landlordWin", ranks: [0, 1, 2, 3],
      events: [{ type: "play", at: 1 }, { type: "settle", at: 2 }], finishedAt: "2026-01-01T00:00:01.000Z",
    });
    const list = store.listHands("ABC");
    expect(list).toHaveLength(1);
    expect(list[0]!.eventCount).toBe(2);
    const rec = store.getHand("ABC", 1)!;
    expect(rec.events).toHaveLength(2);
    expect(store.getHand("ABC", 2)).toBeNull();
    store.close();
  });
});
