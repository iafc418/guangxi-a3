import { expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { ReplayStore } from "../src/replay.js";
import { RoomManager } from "../src/roomManager.js";
import { playerView, spectatorView } from "../src/roomViews.js";
import { scoreDeltas } from "../src/score.js";

it("按完赛顺序分配分数并按座位返回", () => {
  expect(scoreDeltas([2, 0, 3, 1])).toEqual([1, -3, 3, -1]);
});

it("同一局只计一次，断线期间仍计分，跨局累计且和局也按名次计分", () => {
  const manager = new RoomManager({ cfg: loadConfig(), replay: new ReplayStore(null), notify: () => {} });
  try {
    const created = manager.createRoom("房主", "socket", 42);
    if (!created.ok) throw Error(created.message);
    const { room, player } = created;
    const joined = manager.joinRoom(room.code, "玩家", "other");
    if (!joined.ok) throw Error(joined.message);
    manager.addBot(room.code);
    manager.addBot(room.code);
    for (const p of [player, joined.player]) manager.setReady(room.code, p.id, true);
    const start = () => expect(manager.startGame(room.code, player.id).ok).toBe(true);
    start();
    const session = room.session!;
    const ctx = () => ({ room, match: session.match, deadline: null, autoPlay: session.autoPlay, connectedSeats: new Set<0>([0]) });
    const scores = () => spectatorView(ctx()).players.map(p => p?.score);
    expect(scores()).toEqual([0, 0, 0, 0]);
    manager.markDisconnected("socket");
    session.round.phase = "settled";
    session.round.result = { outcome: "draw", ranks: [2, 0, 3, 1], winnerSeats: [], loserSeats: [] };
    session.sync();
    session.sync();
    expect(scores()).toEqual([1, -3, 3, -1]);
    expect(manager.resume(room.code, player.id, player.resumeToken, "new").ok).toBe(true);
    const view = playerView(ctx(), player);
    expect(view.players[0]?.score).toBe(1);
    expect(view.round?.result?.deltas).toEqual([1, -3, 3, -1]);
    start();
    expect(spectatorView(ctx()).round?.result).toBeNull();
    expect(scores()).toEqual([1, -3, 3, -1]);
    session.round.phase = "settled";
    session.round.result = { outcome: "doubleLandlordWin", ranks: [0, 1, 2, 3], winnerSeats: [0], loserSeats: [1, 2, 3] };
    session.sync();
    expect(spectatorView(ctx()).round?.result?.deltas).toEqual([3, 1, -1, -3]);
    expect(scores()).toEqual([4, -2, 2, -4]);
  } finally {
    manager.dispose();
  }
});
