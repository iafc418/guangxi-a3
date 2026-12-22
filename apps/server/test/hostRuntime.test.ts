import { expect, it, vi } from "vitest";
import { startRuntime, type RuntimeSocket } from "../../web/src/hostRuntime.js";

it("手机仅信任本机地址建房，允许远端加入且不泄漏重连令牌", () => {
  const sockets = new Map<string, RuntimeSocket>();
  let connect!: (socket: RuntimeSocket) => void;
  const advertise = vi.fn();
  const runtime = startRuntime({ sockets: { sockets }, on: (_, fn) => { connect = fn; } }, advertise);
  function client(id: string, address: string) {
    const handlers = new Map<string, Parameters<RuntimeSocket["on"]>[1]>();
    const emit = vi.fn();
    const socket: RuntimeSocket = {
      id, handshake: { address }, emit, on: (event, fn) => handlers.set(event, fn),
      join() {}, leave() {}, disconnect() {},
    };
    sockets.set(id, socket);
    connect(socket);
    return { emit, send(event: string, payload: unknown) {
      const ack = vi.fn();
      handlers.get(event)!(payload, ack);
      return ack.mock.calls[0]![0];
    } };
  }
  try {
    const guest = client("guest", "192.168.1.2");
    expect(guest.send("room:create", { name: "客人", address: "local" })).toMatchObject({ ok: false, code: "HOST_ONLY" });
    const host = client("host", "local");
    expect(host.send("room:create", { name: "主机", seed: 1 })).toMatchObject({ code: "SEED_NOT_ALLOWED" });
    const room = host.send("room:create", { name: "主机" });
    expect(room.ok).toBe(true);
    expect(room.roomCode).toMatch(/^\d{4}$/);
    expect(advertise).toHaveBeenCalledWith(room.roomCode);
    const token = host.emit.mock.calls.find(([event]) => event === "session:info")![1].resumeToken;
    expect(token).toMatch(/^[\w-]{24}$/);
    expect(guest.send("room:join", { name: "客人", code: room.roomCode })).toMatchObject({ ok: true });
    expect(JSON.stringify(guest.emit.mock.calls)).not.toContain(token);
    for (let i = 0; i < 2; i++) expect(host.send("room:addBot", {}).ok).toBe(true);
    expect(advertise).toHaveBeenLastCalledWith(room.roomCode); // 真人可以顶替人机
    for (const c of [host, guest]) expect(c.send("room:ready", { ready: true }).ok).toBe(true);
    expect(host.send("room:start", {}).ok).toBe(true);
    expect(advertise).toHaveBeenLastCalledWith("");
    const clock = vi.spyOn(Date, "now").mockReturnValue(12000);
    expect(guest.send("room:interact", { kind: "tomato", target: 0 }).ok).toBe(true);
    expect(host.send("room:interact", { kind: "flower", target: 2 }).ok).toBe(true);
    clock.mockReturnValue(12099);
    expect(host.send("room:interact", { kind: "egg", target: 1 }).code).toBe("RATE_LIMITED");
    clock.mockReturnValue(12100);
    expect(host.send("room:interact", { kind: "egg", target: 1 }).ok).toBe(true);
    clock.mockReturnValue(12200);
    expect(host.send("room:interact", { kind: "slipper", target: 3 }).ok).toBe(true);
    for (const c of [host, guest]) {
      expect(c.emit).toHaveBeenCalledWith("room:interact", { from: 0, target: 1, kind: "egg" });
      expect(c.emit).toHaveBeenCalledWith("room:interact", { from: 0, target: 3, kind: "slipper" });
      expect(c.emit).toHaveBeenCalledWith("room:interact", { from: 1, target: 0, kind: "tomato" });
      expect(c.emit).toHaveBeenCalledWith("room:interact", { from: 0, target: 2, kind: "flower" });
    }
  } finally {
    vi.restoreAllMocks();
    runtime.dispose();
  }
});
