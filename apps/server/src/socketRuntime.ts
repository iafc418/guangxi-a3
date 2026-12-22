import type { RuntimeConfig } from "./runtimeConfig.js";
import { RateLimiter } from "./rateLimit.js";
import { RoomManager, type RoomManagerOptions } from "./roomManager.js";
import { normalizeRoomCode } from "./text.js";
import { playerView, spectatorView } from "./roomViews.js";
import type { Room, Player, Spectator } from "./roomViews.js";
import { cryptoRng } from "./random.js";
import { detectPattern, type RoundEvent } from "@gx-a3/rules";

// 回放日志包含私密数据。只投影已公开的动作；未知事件默认丢弃，不透传原对象。
export function publicAudioEvents(events: readonly RoundEvent[]): RoundEvent[] {
  const result: RoundEvent[] = [];
  for (const e of events) {
    const { type, seat } = e;
    switch (type) {
      case "play": {
        const cards = e.cards;
        if (!Array.isArray(cards) || !cards.every(c => typeof c === "string")) break;
        const pattern = detectPattern(cards);
        if (!pattern || pattern.kind !== e.kind) break;
        result.push({ type, seat, cards, kind: pattern.kind, cardType: pattern.kind, strength: pattern.key, leading: e.leading });
        break;
      }
      case "pass": case "reportedOne": case "reportedTwo":
        result.push({ type, seat });
        break;
      case "borrowWind":
        result.push({ type, from: e.from, recipient: e.recipient });
        break;
      case "declareDouble": // 不广播声明者座位
      case "tributeGive": case "tributePick": case "tributeReturn":
      case "tributeCollected": case "tributeReturnGive": case "tributeReturnPick": case "tributeDone":
        result.push({ type });
        break;
      case "turnTimeout":
        if (e.action === "pass") result.push({ type, action: "pass" });
        break;
      case "settle":
        result.push({ type, outcome: e.outcome, ranks: e.ranks, winnerSeats: e.winnerSeats, loserSeats: e.loserSeats });
        break;
    }
  }
  return result;
}

interface SocketIdentity {
  kind: "player" | "spectator";
  roomCode: string;
  playerId?: string;
  spectatorId?: string;
}

export interface RuntimeSocket {
  id: string;
  handshake: { address: string };
  join(room: string): void;
  leave(room: string): void;
  emit(event: string, data: unknown): void;
  on(event: string, listener: (payload: unknown, ack?: (result: unknown) => void) => void): void;
  disconnect(close: boolean): void;
}

export interface RuntimeIO {
  sockets: { sockets: ReadonlyMap<string, RuntimeSocket> };
  on(event: "connection", listener: (socket: RuntimeSocket) => void): void;
}

export function attachRuntime(io: RuntimeIO, cfg: RuntimeConfig, options: {
  replay?: RoomManagerOptions["replay"];
  localCreateOnly: boolean;
  advertise?: (code: string) => void;
}): RoomManager {
  const rateWindow = new RateLimiter(cfg.rateLimitWindowMs, cfg.rateLimitMax);
  // socketId → 身份
  const identities = new Map<string, SocketIdentity>();
  const lastInteraction = new WeakMap<Player, number>();
  const emitToRoom = (room: Room, event: string, data: unknown) => {
    for (const s of io.sockets.sockets.values()) {
      const ident = identities.get(s.id);
      if (!ident || ident.roomCode !== room.code) continue;
      const active = ident.kind === "player"
        ? room.players.some(p => p?.socketId === s.id && p.id === ident.playerId)
        : room.spectators.some(p => p.socketId === s.id && p.id === ident.spectatorId);
      if (active) s.emit(event, data);
    }
  };
  // 房间广播：每个 socket 只拿自己的脱敏视图
  let advertised = "";
  function updateInvitation(room: Room) {
    if (!options.advertise) return;
    const code = room.status === "waiting" && room.players.some(p => p?.socketId && io.sockets.sockets.get(p.socketId)?.handshake.address === "local") &&
      room.players.some(p => !p || p.isBot) ? room.code : "";
    if (code === advertised || (!code && advertised !== room.code)) return;
    advertised = code;
    options.advertise(code);
  }
  const broadcastRoom = (room: Room) => {
    updateInvitation(room);
    const ctx = {
      room,
      match: room.session?.match ?? null,
      deadline: room.session?.turnDeadline ?? null,
      autoPlay: room.session?.autoPlay ?? [false, false, false, false],
      // Compute once before the first emit so all recipients see the same online seats.
      connectedSeats: new Set(room.players.flatMap(p => p && (p.isBot || (p.socketId && io.sockets.sockets.has(p.socketId))) ? [p.seat] : [])),
    };
    for (const s of io.sockets.sockets.values()) {
      const ident = identities.get(s.id);
      if (!ident || ident.roomCode !== room.code) continue;
      if (ident.kind === "player") {
        const player = room.players.find((p) => p && p.id === ident.playerId);
        if (!player || player.socketId !== s.id) continue;
        ctx.connectedSeats.add(player.seat);
        s.emit("room:state", playerView(ctx, player));
      } else {
        s.emit("room:state", spectatorView(ctx));
      }
    }
  };

  const manager = new RoomManager({
    cfg,
    replay: options.replay,
    rngFactory: () => cryptoRng,
    notify: (event) => {
      if (event.type === "roomUpdate") broadcastRoom(event.room);
      else if (event.type === "gameEvents") {
        const events = publicAudioEvents(event.events);
        if (!events.length) return;
        emitToRoom(event.room, "game:event", { handNo: event.handNo, events });
      } else if (event.type === "chat") {
        // 聊天：发给房间内所有连接（观战者也能看到）
        emitToRoom(event.room, "room:chat", event.message);
      }
    },
  });

  // ---------------- Socket.IO ----------------
  type Ack = (res: unknown) => void;
  const ackOk = <T extends object>(ack: Ack | undefined, payload: T) => ack?.({ ok: true, ...payload });
  const ackErr = (ack: Ack | undefined, code: string, message: string) => ack?.({ ok: false, code, message });

  const requirePlayer = (socketId: string): { room: Room; player: Player } | null => {
    const found = manager.findPlayerBySocket(socketId);
    return found;
  };

  io.on("connection", (socket) => {
    const ip = socket.handshake.address || "unknown";

    /** 建立身份后：给客户端发送带令牌的初始化视图 */
    const enterAsPlayer = (room: Room, player: Player) => {
      identities.set(socket.id, { kind: "player", roomCode: room.code, playerId: player.id });
      socket.join(room.code);
      const view = playerView(
        {
          room,
          match: room.session?.match ?? null,
          deadline: room.session?.turnDeadline ?? null,
          autoPlay: room.session?.autoPlay ?? [false, false, false, false],
          connectedSeats: new Set(room.players.filter((p) => p?.connected).map((p) => p!.seat)) as Set<0 | 1 | 2 | 3>,
        },
        player,
      );
      socket.emit("room:state", view);
      socket.emit("session:info", {
        roomCode: room.code,
        playerId: player.id,
        resumeToken: player.resumeToken,
      });
    };

    const enterAsSpectator = (room: Room, spectator: Spectator) => {
      identities.set(socket.id, { kind: "spectator", roomCode: room.code, spectatorId: spectator.id });
      socket.join(room.code);
      socket.emit(
        "room:state",
        spectatorView({
          room,
          match: room.session?.match ?? null,
          deadline: room.session?.turnDeadline ?? null,
          autoPlay: room.session?.autoPlay ?? [false, false, false, false],
          connectedSeats: new Set(room.players.filter((p) => p?.connected).map((p) => p!.seat)) as Set<0 | 1 | 2 | 3>,
        }),
      );
      socket.emit("session:info", { roomCode: room.code, spectatorId: spectator.id });
    };

    // 房间码/创建/加入 限流
    const limit = (key: string): boolean => rateWindow.allow(`${ip}:${key}`);

    socket.on("room:create", (payload: unknown, ack?: Ack) => {
      if (options.localCreateOnly && ip !== "local") return ackErr(ack, "HOST_ONLY", "仅主机可以创建房间");
      if (!limit("create")) return ackErr(ack, "RATE_LIMITED", "操作过于频繁，请稍后再试");
      const p = (payload ?? {}) as { name?: unknown; seed?: unknown };
      let seed: number | undefined;
      if (p.seed !== undefined) {
        if (!cfg.allowClientSeed) return ackErr(ack, "SEED_NOT_ALLOWED", "服务端未允许客户端指定随机种子");
        const n = Number(p.seed);
        if (!Number.isFinite(n)) return ackErr(ack, "INVALID_SEED", "种子必须是数字");
        seed = n;
      }
      const res = manager.createRoom(p.name, socket.id, seed);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      enterAsPlayer(res.room, res.player);
      ackOk(ack, { roomCode: res.room.code });
      broadcastRoom(res.room);
    });

    socket.on("room:join", (payload: unknown, ack?: Ack) => {
      if (!limit("join")) return ackErr(ack, "RATE_LIMITED", "操作过于频繁，请稍后再试");
      const p = (payload ?? {}) as { code?: unknown; name?: unknown };
      const res = manager.joinRoom(p.code, p.name, socket.id);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      enterAsPlayer(res.room, res.player);
      ackOk(ack, { roomCode: res.room.code, seat: res.player.seat });
      broadcastRoom(res.room);
    });

    socket.on("room:spectate", (payload: unknown, ack?: Ack) => {
      if (!limit("spectate")) return ackErr(ack, "RATE_LIMITED", "操作过于频繁，请稍后再试");
      const p = (payload ?? {}) as { code?: unknown; name?: unknown };
      const res = manager.spectate(p.code, p.name, socket.id);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      enterAsSpectator(res.room, res.spectator);
      ackOk(ack, { roomCode: res.room.code });
      broadcastRoom(res.room);
    });

    socket.on("room:resume", (payload: unknown, ack?: Ack) => {
      if (!limit("resume")) return ackErr(ack, "RATE_LIMITED", "操作过于频繁，请稍后再试");
      const p = (payload ?? {}) as { code?: unknown; playerId?: unknown; resumeToken?: unknown };
      // 先确认凭证正确再顶号（防止用错误令牌把原玩家踢下线）
      const code = normalizeRoomCode(p.code);
      const room = code ? manager.getRoom(code) : undefined;
      const target = room?.players.find((pl) => pl && pl.id === p.playerId);
      if (
        room && target && target.socketId && target.socketId !== socket.id &&
        typeof p.resumeToken === "string" && target.resumeToken === p.resumeToken
      ) {
        const old = io.sockets.sockets.get(target.socketId);
        old?.disconnect(true);
      }
      const res = manager.resume(p.code, p.playerId, p.resumeToken, socket.id);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      enterAsPlayer(res.room, res.player);
      ackOk(ack, { roomCode: res.room.code, seat: res.player.seat });
      broadcastRoom(res.room);
    });

    socket.on("room:leave", (_payload: unknown, ack?: Ack) => {
      const found = requirePlayer(socket.id);
      if (!found) return ackErr(ack, "NOT_IN_ROOM", "你不在任何房间");
      const res = manager.leaveRoom(found.room.code, found.player.id);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      updateInvitation(found.room);
      identities.delete(socket.id);
      socket.leave(found.room.code);
      ackOk(ack, {});
    });

    socket.on("room:addBot", (_payload: unknown, ack?: Ack) => {
      const found = requirePlayer(socket.id);
      if (!found) return ackErr(ack, "NOT_IN_ROOM", "你不在任何房间");
      const res = manager.addBot(found.room.code);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      ackOk(ack, { seat: res.seat, name: res.name });
      broadcastRoom(found.room);
    });

    socket.on("room:removeBot", (payload: unknown, ack?: Ack) => {
      const found = requirePlayer(socket.id);
      if (!found) return ackErr(ack, "NOT_IN_ROOM", "你不在任何房间");
      const seat = Number((payload as { seat?: unknown })?.seat);
      if (!Number.isInteger(seat) || seat < 0 || seat > 3) return ackErr(ack, "INVALID_ARGS", "座位不合法");
      const res = manager.removeBot(found.room.code, seat as 0 | 1 | 2 | 3);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      ackOk(ack, {});
      broadcastRoom(found.room);
    });

    socket.on("room:ready", (payload: unknown, ack?: Ack) => {
      const found = requirePlayer(socket.id);
      if (!found) return ackErr(ack, "NOT_IN_ROOM", "你不在任何房间");
      const ready = !!(payload as { ready?: unknown })?.ready;
      const res = manager.setReady(found.room.code, found.player.id, ready);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      ackOk(ack, {});
      broadcastRoom(found.room);
    });

    socket.on("room:start", (payload: unknown, ack?: Ack) => {
      const found = requirePlayer(socket.id);
      if (!found) return ackErr(ack, "NOT_IN_ROOM", "你不在任何房间");
      const p = (payload ?? {}) as { seed?: unknown };
      let seed: number | undefined;
      if (p.seed !== undefined) {
        if (!cfg.allowClientSeed) return ackErr(ack, "SEED_NOT_ALLOWED", "服务端未允许客户端指定随机种子");
        const n = Number(p.seed);
        if (Number.isFinite(n)) seed = n;
      }
      const res = manager.startGame(found.room.code, found.player.id, seed);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      ackOk(ack, {});
      // startGame -> notify -> broadcast 已触发；这里补一次确保 ack 后状态已到
      broadcastRoom(found.room);
    });

    // ---- 游戏意图 ----
    const gameAction = (
      ack: Ack | undefined,
      fn: (found: { room: Room; player: Player }) => { ok: true } | { ok: false; code: string; message: string },
    ) => {
      const found = requirePlayer(socket.id);
      if (!found) return ackErr(ack, "NOT_IN_ROOM", "你不在任何房间");
      const session = found.room.session;
      if (!session) return ackErr(ack, "NO_GAME", "对局尚未开始");
      const res = fn(found);
      if (!res.ok) return ackErr(ack, res.code, res.message);
      ackOk(ack, {});
      broadcastRoom(found.room);
    };

    socket.on("game:play", (payload: unknown, ack?: Ack) => {
      const cards = (payload as { cards?: unknown })?.cards;
      if (!Array.isArray(cards) || !cards.every((c) => typeof c === "string") || cards.length === 0 || cards.length > 13) {
        return ackErr(ack, "INVALID_ARGS", "出牌参数不合法");
      }
      gameAction(ack, ({ room, player }) => room.session!.play(player.seat, cards as string[]));
    });

    socket.on("game:pass", (_payload: unknown, ack?: Ack) => {
      gameAction(ack, ({ room, player }) => room.session!.pass(player.seat));
    });

    socket.on("game:tribute", (payload: unknown, ack?: Ack) => {
      const cards = (payload as { cards?: unknown })?.cards;
      if (!Array.isArray(cards) || !cards.every((c) => typeof c === "string") || cards.length === 0 || cards.length > 4) {
        return ackErr(ack, "INVALID_ARGS", "贡牌参数不合法");
      }
      gameAction(ack, ({ room, player }) => room.session!.tribute(player.seat, cards as string[]));
    });

    socket.on("game:pick", (payload: unknown, ack?: Ack) => {
      const cards = (payload as { cards?: unknown })?.cards;
      if (!Array.isArray(cards) || !cards.every((c) => typeof c === "string") || cards.length !== 1) {
        return ackErr(ack, "INVALID_ARGS", "挑牌参数不合法（每次挑 1 张）");
      }
      gameAction(ack, ({ room, player }) => room.session!.pick(player.seat, cards as string[]));
    });

    socket.on("game:return", (payload: unknown, ack?: Ack) => {
      const cards = (payload as { cards?: unknown })?.cards;
      if (!Array.isArray(cards) || !cards.every((c) => typeof c === "string") || cards.length !== 1) {
        return ackErr(ack, "INVALID_ARGS", "回牌参数不合法（只能回一张）");
      }
      gameAction(ack, ({ room, player }) => room.session!.returnCards(player.seat, cards as string[]));
    });

    // Q9 独狼胜：独狼选回牌（3 张）放入回牌池 → 三农民按各自贡牌大小依次挑选
    socket.on("game:returnGive", (payload: unknown, ack?: Ack) => {
      const cards = (payload as { cards?: unknown })?.cards;
      if (!Array.isArray(cards) || !cards.every((c) => typeof c === "string") || cards.length === 0 || cards.length > 4) {
        return ackErr(ack, "INVALID_ARGS", "回牌选择参数不合法");
      }
      gameAction(ack, ({ room, player }) => room.session!.returnGive(player.seat, cards as string[]));
    });

    socket.on("game:returnPick", (payload: unknown, ack?: Ack) => {
      const cards = (payload as { cards?: unknown })?.cards;
      if (!Array.isArray(cards) || !cards.every((c) => typeof c === "string") || cards.length !== 1) {
        return ackErr(ack, "INVALID_ARGS", "回牌挑选参数不合法（每次挑 1 张）");
      }
      gameAction(ack, ({ room, player }) => room.session!.returnPick(player.seat, cards as string[]));
    });

    socket.on("game:declareDouble", (_payload: unknown, ack?: Ack) => {
      gameAction(ack, ({ room, player }) => room.session!.declareDouble(player.seat));
    });

    socket.on("game:cancelAuto", (_payload: unknown, ack?: Ack) => {
      gameAction(ack, ({ room, player }) => {
        room.session!.cancelAuto(player.seat);
        return { ok: true };
      });
    });

    // 短暂的牌桌动画不写入对局、聊天或回放，重连时也不补发。
    socket.on("room:interact", (payload: unknown, ack?: Ack) => {
      const ident = identities.get(socket.id);
      const room = ident?.kind === "player" ? manager.getRoom(ident.roomCode) : undefined;
      const player = room?.players.find(p => p?.socketId === socket.id && p.id === ident?.playerId);
      if (!room || !player) return ackErr(ack, "NOT_PLAYER", "只有入座玩家可以发起互动");
      if (!room.session || room.status !== "playing") return ackErr(ack, "NO_GAME", "请在对局中互动");
      const { target, kind } = (payload ?? {}) as { target?: unknown; kind?: unknown };
      if (kind !== "flower" && kind !== "tomato" && kind !== "egg" && kind !== "slipper") return ackErr(ack, "INVALID_ARGS", "不支持的互动");
      if (typeof target !== "number" || !Number.isInteger(target) || !room.players[target] || target === player.seat) {
        return ackErr(ack, "INVALID_TARGET", "请选择同桌的其他玩家");
      }
      const now = Date.now();
      if (now - (lastInteraction.get(player) ?? -Infinity) < 100) {
        return ackErr(ack, "RATE_LIMITED", "互动太快了，稍等一下");
      }
      lastInteraction.set(player, now);
      emitToRoom(room, "room:interact", { from: player.seat, target, kind });
      ackOk(ack, {});
    });

    socket.on("room:chat", (payload: unknown, ack?: Ack) => {
      const found = manager.findPlayerBySocket(socket.id);
      if (found) {
        const res = manager.chat(found.room.code, { seat: found.player.seat, name: found.player.name }, (payload as { text?: unknown })?.text);
        if (!res.ok) return ackErr(ack, res.code, res.message);
        return ackOk(ack, {});
      }
      const sp = manager.findSpectatorBySocket(socket.id);
      if (sp) {
        const res = manager.chat(sp.room.code, { seat: null, name: sp.spectator.name }, (payload as { text?: unknown })?.text);
        if (!res.ok) return ackErr(ack, res.code, res.message);
        return ackOk(ack, {});
      }
      ackErr(ack, "NOT_IN_ROOM", "你不在任何房间");
    });

    socket.on("disconnect", () => {
      identities.delete(socket.id);
      manager.markDisconnected(socket.id);
    });
  });

  return manager;
}
