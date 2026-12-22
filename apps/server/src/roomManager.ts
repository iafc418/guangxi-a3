import {
  initialMatch,
  nextShuffler,
  startNextRound,
  type MatchState,
  type Rng,
  type RoundState,
  type Seat,
} from "@gx-a3/rules";
import { unrefTimer, type RuntimeConfig } from "./runtimeConfig.js";
import { scoreDeltas } from "./score.js";
import { GameSession } from "./gameSession.js";
import { randomPlayerId, randomRoomCode, randomToken } from "./random.js";
import type { ReplayRecord } from "./runtimeConfig.js";
import { validateChat, validateName, normalizeRoomCode } from "./text.js";
import type { Room, Spectator, Player } from "./roomViews.js";
import type { ChatMessageView } from "./roomViews.js";

import type { RoundEvent } from "@gx-a3/rules";

export type RoomEvent =
  | { type: "roomUpdate"; room: Room }
  | { type: "chat"; room: Room; message: ChatMessageView }
  | { type: "system"; room: Room; text: string }
  | { type: "gameEvents"; room: Room; handNo: number; events: RoundEvent[] };

export interface RoomManagerOptions {
  cfg: RuntimeConfig;
  replay?: { saveHand(record: ReplayRecord): void };
  /** 随机源工厂：默认 cryptoRng；测试注入 seed 随机源 */
  rngFactory?: () => Rng;
  /** 房间变化通知（socket 层广播） */
  notify: (event: RoomEvent) => void;
}

export type Result<T> = { ok: true } & T | { ok: false; code: string; message: string };

export class RoomManager {
  private rooms = new Map<string, Room>();
  private rngFactory: () => Rng;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly opts: RoomManagerOptions) {
    this.rngFactory = opts.rngFactory ?? (() => Math.random);
    this.cleanupTimer = setInterval(() => this.cleanup(), 30_000);
    unrefTimer(this.cleanupTimer);
  }

  dispose(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    for (const room of this.rooms.values()) {
      room.session?.dispose();
    }
    this.rooms.clear();
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  get size(): number {
    return this.rooms.size;
  }

  private touch(room: Room): void {
    room.lastActivityAt = Date.now();
  }

  private notifyRoom(room: Room, text?: string): void {
    if (text) {
      this.addSystemChat(room, text);
      this.opts.notify({ type: "chat", room, message: room.chat[room.chat.length - 1]! });
    }
    this.opts.notify({ type: "roomUpdate", room });
  }

  private addSystemChat(room: Room, text: string): void {
    const msg: ChatMessageView = {
      id: randomPlayerId(),
      seat: null,
      name: "系统",
      text,
      at: Date.now(),
      system: true,
    };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat.splice(0, room.chat.length - 100);
  }

  /** 创建房间：房主占座位 0 */
  createRoom(rawName: unknown, socketId: string, seed?: number): Result<{ room: Room; player: Player }> {
    const checked = validateName(rawName);
    if (!checked.ok) return { ok: false, code: "INVALID_NAME", message: checked.message! };
    if (this.rooms.size >= 10000) return { ok: false, code: "ROOM_CODE_EXHAUSTED", message: "房间已满，请稍后再试" };
    let code = randomRoomCode();
    while (this.rooms.has(code)) code = String((Number(code) + 1) % 10000).padStart(4, "0");

    const player: Player = {
      seat: 0,
      id: randomPlayerId(),
      name: checked.name!,
      score: 0,
      resumeToken: randomToken(),
      connected: true,
      ready: false,
      socketId,
    };
    const room: Room = {
      code,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      hostSeat: 0,
      players: [player, null, null, null],
      spectators: [],
      status: "waiting",
      session: null,
      chat: [],
      seatedPlayers: [null, null, null, null],
      emptySince: null,
      lastRoundView: null,
    };
    this.rooms.set(code, room);
    if (seed !== undefined) room.pendingSeed = seed;
    this.addSystemChat(room, `${player.name} 创建了房间 ${code}`);
    this.opts.notify({ type: "roomUpdate", room });
    return { ok: true, room, player };
  }

  /** 加入房间：按座位 0..3 顺延 */
  joinRoom(rawCode: unknown, rawName: unknown, socketId: string): Result<{ room: Room; player: Player }> {
    const code = normalizeRoomCode(rawCode);
    if (!code) return { ok: false, code: "INVALID_CODE", message: "房间码格式不正确（4 位数字）" };
    const room = this.rooms.get(code);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在或已过期" };
    const checked = validateName(rawName);
    if (!checked.ok) return { ok: false, code: "INVALID_NAME", message: checked.message! };
    if (room.status !== "waiting") return { ok: false, code: "ROOM_IN_PROGRESS", message: "对局已开始，只能观战或等待下一局" };
    // 真人加入：优先顶替一个 bot 座位；否则找空位；都无则满员
    let seat = this.replaceBotIfAny(room);
    if (seat === null) {
      if (room.players.every((p) => p !== null)) return { ok: false, code: "ROOM_FULL", message: "房间已满（4 人）" };
      seat = room.players.findIndex((p) => p === null) as Seat;
    }
    if (room.players.some((p) => p && !p.isBot && p.name === checked.name)) {
      return { ok: false, code: "NAME_TAKEN", message: "房间内已有同名玩家" };
    }
    const player: Player = {
      seat,
      id: randomPlayerId(),
      name: checked.name!,
      score: 0,
      resumeToken: randomToken(),
      connected: true,
      ready: false,
      socketId,
    };
    room.players[seat] = player;
    room.emptySince = null;
    this.touch(room);
    this.notifyRoom(room, `${player.name} 加入了房间（座位 ${seat + 1}）`);
    return { ok: true, room, player };
  }

  /** 断线重连：按 playerId + resumeToken 恢复座位与手牌 */
  resume(rawCode: unknown, playerId: unknown, resumeToken: unknown, socketId: string): Result<{ room: Room; player: Player }> {
    const code = normalizeRoomCode(rawCode);
    if (!code) return { ok: false, code: "INVALID_CODE", message: "房间码格式不正确" };
    const room = this.rooms.get(code);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在或已过期" };
    const player = room.players.find((p) => p && p.id === playerId);
    if (!player || typeof resumeToken !== "string" || player.resumeToken !== resumeToken) {
      return { ok: false, code: "INVALID_RESUME", message: "重连凭证无效" };
    }
    // 顶掉同一玩家的旧连接
    player.connected = true;
    player.socketId = socketId;
    room.emptySince = null;
    this.touch(room);
    this.notifyRoom(room);
    return { ok: true, room, player };
  }

  /** 观战 */
  spectate(rawCode: unknown, rawName: unknown, socketId: string): Result<{ room: Room; spectator: Spectator }> {
    const code = normalizeRoomCode(rawCode);
    if (!code) return { ok: false, code: "INVALID_CODE", message: "房间码格式不正确" };
    const room = this.rooms.get(code);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在或已过期" };
    const name = validateName(rawName);
    const spectator: Spectator = {
      id: randomPlayerId(),
      name: name.ok ? name.name! : "观战者",
      socketId,
    };
    room.spectators.push(spectator);
    if (room.spectators.length > 20) room.spectators.shift();
    this.touch(room);
    this.notifyRoom(room);
    return { ok: true, room, spectator };
  }

  /**
   * 添加人机：把空座位填成 bot（无 socket、已准备），用于人数不足时开赛。
   * 返回被放置的座位；房间满员时返回 ROOM_FULL。仅等待阶段可用。
   */
  addBot(roomCode: string, rawName?: unknown): Result<{ seat: Seat; name: string }> {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在" };
    if (room.status !== "waiting") return { ok: false, code: "ROOM_IN_PROGRESS", message: "对局进行中，无法添加人机" };
    const seat = room.players.findIndex((p) => p === null) as Seat;
    if (seat < 0) return { ok: false, code: "ROOM_FULL", message: "房间已满（4 人）" };
    const botNames = ["人机·阿福", "人机·小雀", "人机·阿宝", "人机·老K"];
    const used = new Set(room.players.filter(Boolean).map((p) => p!.name));
    let name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : botNames[seat]!;
    if (used.has(name)) name = `${name}${seat + 1}`;
    const bot: Player = {
      seat,
      id: randomPlayerId(),
      name,
      score: 0,
      resumeToken: randomToken(),
      connected: true,
      ready: true,
      socketId: null,
      isBot: true,
    };
    room.players[seat] = bot;
    room.emptySince = null;
    this.touch(room);
    this.notifyRoom(room, `${name} 加入了房间（座位 ${seat + 1}，人机）`);
    return { ok: true, seat, name };
  }

  /**
   * 移除人机（仅等待阶段）：清空一个 bot 座位。
   */
  removeBot(roomCode: string, seat: Seat): Result<{}> {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在" };
    if (room.status !== "waiting") return { ok: false, code: "ROOM_IN_PROGRESS", message: "对局进行中，无法移除人机" };
    const p = room.players[seat];
    if (!p?.isBot) return { ok: false, code: "NOT_A_BOT", message: "该座位不是人机" };
    const name = p.name;
    room.players[seat] = null;
    if (room.hostSeat === seat) room.hostSeat = (room.players.findIndex((x) => x !== null) >= 0 ? room.players.findIndex((x) => x !== null) : null) as Seat | null;
    this.touch(room);
    this.notifyRoom(room, `${name} 已离开房间`);
    return { ok: true };
  }

  /** 真人加入时：优先顶替一个 bot 座位（这样房间无需先清空人机） */
  private replaceBotIfAny(room: Room): Seat | null {
    const idx = room.players.findIndex((p) => p?.isBot);
    if (idx < 0) return null;
    room.players[idx] = null;
    return idx as Seat;
  }

  /** 准备/取消准备（仅等待阶段） */
  setReady(roomCode: string, playerId: string, ready: boolean): Result<{}> {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在" };
    if (room.status !== "waiting") return { ok: false, code: "ROOM_IN_PROGRESS", message: "对局进行中，无法更改准备状态" };
    const player = room.players.find((p) => p && p.id === playerId);
    if (!player) return { ok: false, code: "NOT_IN_ROOM", message: "你不在该房间" };
    player.ready = !!ready;
    this.touch(room);
    this.notifyRoom(room);
    return { ok: true };
  }

  /** 房主开始对局：4 人满且全部准备。结算后（settled）也可调用以开始下一局。 */
  startGame(roomCode: string, playerId: string, seedOverride?: number): Result<{}> {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在" };
    const player = room.players.find((p) => p && p.id === playerId);
    if (!player) return { ok: false, code: "NOT_IN_ROOM", message: "你不在该房间" };
    if (room.hostSeat !== player.seat) return { ok: false, code: "NOT_HOST", message: "只有房主可以开始对局" };

    if (room.status === "playing") return { ok: false, code: "ALREADY_PLAYING", message: "对局正在进行中" };
    if (room.status === "waiting") {
      const count = room.players.filter(Boolean).length;
      if (count < 4) return { ok: false, code: "NOT_ENOUGH_PLAYERS", message: `需要 4 名玩家，当前 ${count} 名` };
      if (!room.players.every((p) => p && p.ready)) {
        return { ok: false, code: "NOT_ALL_READY", message: "仍有玩家未准备" };
      }
      const seed = seedOverride ?? room.pendingSeed;
      room.pendingSeed = undefined;
      const rng = seed !== undefined ? seeded(seed) : this.rngFactory();
      const session = new GameSession(this.opts.cfg, rng, {
        broadcast: () => this.opts.notify({ type: "roomUpdate", room }),
        persistRound: (round) => this.persistRound(room, round),
        onEvents: (handNo, events) => this.opts.notify({ type: "gameEvents", room, handNo, events }),
      });
      // 人机座位交给 GameSession 自动代打
      session.setBots(room.players.flatMap((p, s) => (p?.isBot ? [s as Seat] : [])));
      room.session = session;
      room.status = "playing";
      room.seatedPlayers = room.players.map((p) => p);
      this.touch(room);
      session.start(); // 启动回合计时器并广播
      this.notifyRoom(room, `第 ${session.round.handNo} 局开始！`);
      return { ok: true };
    }

    // settled：开始下一局
    if (room.session) {
      room.status = "playing";
      const res = room.session.beginNextHand();
      if (!res.ok) {
        room.status = "settled";
        return { ok: false, code: res.code, message: res.message };
      }
      room.seatedPlayers = room.players.map((p) => p);
      this.touch(room);
      this.notifyRoom(room, `第 ${room.session.round.handNo} 局开始！`);
      return { ok: true };
    }
    return { ok: false, code: "NO_SESSION", message: "对局不存在" };
  }

  private persistRound(room: Room, round: RoundState): void {
    if (!round.result) return;
    const r = round.result;
    // GameSession.sync 每 handNo 仅调用一次；离线玩家仍在本局座位快照中。
    const deltas = scoreDeltas(r.ranks);
    for (const player of room.seatedPlayers) {
      if (player) player.score += deltas[player.seat]!;
    }
    this.opts.replay?.saveHand({
      roomCode: room.code,
      handNo: round.handNo,
      outcome: r.outcome,
      ranks: r.ranks,
      events: round.events,
      finishedAt: new Date().toISOString(),
    });
    room.status = "settled";
    room.lastRoundView = null;
    this.addSystemChat(room, `第 ${round.handNo} 局结束：${r.outcome}`);
  }

  /** 玩家主动离开（对局中不允许，避免破坏 4 人局；对局中只能断线等待重连） */
  leaveRoom(roomCode: string, playerId: string): Result<{}> {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在" };
    if (room.status === "playing") return { ok: false, code: "ROOM_IN_PROGRESS", message: "对局进行中，不能离开房间" };
    const idx = room.players.findIndex((p) => p && p.id === playerId);
    if (idx < 0) return { ok: false, code: "NOT_IN_ROOM", message: "你不在该房间" };
    const name = room.players[idx]!.name;
    room.players[idx] = null;
    if (room.hostSeat === idx) {
      const nextHost = room.players.findIndex((p) => p !== null);
      room.hostSeat = nextHost >= 0 ? (nextHost as Seat) : null;
    }
    this.touch(room);
    if (room.players.every((p) => p === null) && room.spectators.length === 0) {
      this.deleteRoom(roomCode);
    } else {
      this.notifyRoom(room, `${name} 离开了房间`);
    }
    return { ok: true };
  }

  /** 断线：标记玩家离线但保留座位与手牌（对局中等待重连/超时托管） */
  markDisconnected(socketId: string): { room: Room; player: Player | null; spectatorId: string | null } | null {
    for (const room of this.rooms.values()) {
      const player = room.players.find((p) => p && p.socketId === socketId) ?? null;
      if (player) {
        this.touch(room);
        player.connected = false;
        player.socketId = null;
        if (room.players.every((p) => !p || !p.connected)) room.emptySince = Date.now();
        this.notifyRoom(room);
        return { room, player, spectatorId: null };
      }
      const si = room.spectators.findIndex((s) => s.socketId === socketId);
      if (si >= 0) {
        const [sp] = room.spectators.splice(si, 1);
        this.touch(room);
        if (room.players.every((p) => !p || !p.connected) && room.spectators.length === 0) {
          room.emptySince = room.emptySince ?? Date.now();
        }
        this.notifyRoom(room);
        return { room, player: null, spectatorId: sp?.id ?? null };
      }
    }
    return null;
  }

  /** 聊天：仅房间内已认证的玩家/观战者可通过 socket 层调用 */
  chat(roomCode: string, from: { seat: Seat | null; name: string }, rawText: unknown): Result<{}> {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, code: "ROOM_NOT_FOUND", message: "房间不存在" };
    const checked = validateChat(rawText);
    if (!checked.ok) return { ok: false, code: "INVALID_CHAT", message: checked.message! };
    const msg: ChatMessageView = {
      id: randomPlayerId(),
      seat: from.seat,
      name: from.name,
      text: checked.text!,
      at: Date.now(),
    };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat.splice(0, room.chat.length - 100);
    this.touch(room);
    this.opts.notify({ type: "chat", room, message: msg });
    return { ok: true };
  }

  /** 由 socket 层在认证后调用：取玩家（按 socketId 或 id） */
  findPlayerBySocket(socketId: string): { room: Room; player: Player } | null {
    for (const room of this.rooms.values()) {
      const player = room.players.find((p) => p && p.socketId === socketId);
      if (player) return { room, player };
    }
    return null;
  }

  findSpectatorBySocket(socketId: string): { room: Room; spectator: Spectator } | null {
    for (const room of this.rooms.values()) {
      const spectator = room.spectators.find((s) => s.socketId === socketId);
      if (spectator) return { room, spectator };
    }
    return null;
  }

  deleteRoom(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.session?.dispose();
    this.rooms.delete(code);
  }

  /** 定期清理：空房间超过 TTL 或空置等候超时 */
  cleanup(now = Date.now()): void {
    for (const [code, room] of this.rooms) {
      const empty = room.players.every((p) => !p || !p.connected) && room.spectators.length === 0;
      if (empty && room.emptySince !== null && now - room.emptySince > this.opts.cfg.roomTtlMs) {
        this.deleteRoom(code);
      } else if (room.status === "waiting" && room.players.every((p) => p === null)) {
        this.deleteRoom(code);
      }
    }
  }

  /** 测试/工具：列出房间 */
  listRoomCodes(): string[] {
    return [...this.rooms.keys()];
  }
}

function seeded(seed: number): Rng {
  // mulberry32 内联（与 rules 包一致）
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 类型扩展：Room 上可选的测试种子（由 createRoom 写入）
declare module "./roomViews.js" {
  interface Room {
    pendingSeed?: number;
  }
}

export { initialMatch, nextShuffler, startNextRound };
export type { GameSession };
