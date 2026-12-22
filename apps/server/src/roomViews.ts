import type { CardId, MatchState, Role, Seat } from "@gx-a3/rules";
import { GameSession } from "./gameSession.js";
import {
  buildPublicPlayers,
  buildRoundView,
  computeTask,
  type ChatMessageView,
  type PlayerView,
  type PublicPlayerView,
  type RoomStateView,
  type RoundView,
  type SpectatorView,
  type PlayerPrivateView,
} from "./views.js";

export interface Player {
  seat: Seat;
  score: number;
  id: string;
  name: string;
  /** 重连令牌（仅玩家本人可见） */
  resumeToken: string;
  connected: boolean;
  ready: boolean;
  socketId: string | null;
  /** 人机：服务端虚拟玩家，无 socket，由 GameSession 自动驱动 */
  isBot?: boolean;
}

export interface Spectator {
  id: string;
  name: string;
  socketId: string;
}

export interface Room {
  code: string;
  createdAt: number;
  lastActivityAt: number;
  hostSeat: Seat | null;
  players: (Player | null)[];
  spectators: Spectator[];
  status: "waiting" | "playing" | "settled";
  session: GameSession | null;
  chat: ChatMessageView[];
  /** 当前局开始时的座位→玩家快照（对局中不允许换人/离开后按座位归属） */
  seatedPlayers: (Player | null)[];
  /** 已连接玩家座位（对局视图用） */
  emptySince: number | null;
  /** 已结算但尚未开始下一局时保留的上局历史 */
  lastRoundView: RoundView | null;
}

/** 房间内的脱敏视图构建（供 socket 层向每个连接广播） */
export interface ViewContext {
  room: Room;
  match: MatchState | null;
  deadline: number | null;
  autoPlay: boolean[];
  connectedSeats: Set<Seat>;
}

export function publicRoomState(ctx: ViewContext): RoomStateView {
  const { room } = ctx;
  const round = room.session?.round ?? null;
  return {
    roomCode: room.code,
    status: room.status,
    hostSeat: room.hostSeat,
    viewers: [...ctx.connectedSeats].length + room.spectators.length,
    players: buildPublicPlayers(room.players, {
      hostSeat: room.hostSeat,
      round,
      autoPlay: ctx.autoPlay,
      connectedSockets: ctx.connectedSeats,
    }),
    spectators: room.spectators.length,
    round:
      round && ctx.match
        ? buildRoundView(round, {
            viewerSeat: null,
            match: {
              handNo: ctx.match.handNo,
              shufflerSeat: ctx.match.shufflerSeat,
              prevOutcome: ctx.match.prev?.outcome ?? null,
              prevRanks: ctx.match.prev ? [...ctx.match.prev.ranks] : null,
            },
            deadline: ctx.deadline,
            autoPlay: ctx.autoPlay,
          })
        : null,
    chat: room.chat.slice(-50),
    serverTime: Date.now(),
  };
}

export function playerView(ctx: ViewContext, player: Player): PlayerView {
  const base = publicRoomState(ctx);
  const round = ctx.room.session?.round ?? null;
  const task: PlayerPrivateView["task"] = round ? computeTask(round, player.seat) : { kind: "wait" };
  return {
    ...base,
    you: {
      seat: player.seat,
      playerId: player.id,
      hand: round ? [...round.hands[player.seat]] : [],
      task,
    },
  };
}

export function spectatorView(ctx: ViewContext): SpectatorView {
  return { ...publicRoomState(ctx), you: { spectator: true } };
}

export { buildRoundView };
export type { PublicPlayerView, ChatMessageView };
