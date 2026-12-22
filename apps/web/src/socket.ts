import { io, type Socket } from "socket.io-client";

export interface AckOk {
  ok: true;
  [key: string]: unknown;
}
export interface AckErr {
  ok: false;
  code: string;
  message: string;
}
export type Ack = AckOk | AckErr;

import { Capacitor } from "@capacitor/core";
import { SERVER_KEY, parseServer, sessionKey, validRoomCode } from "./endpoint.js";

export const isNative = Capacitor.isNativePlatform();
export const allowLan = import.meta.env.VITE_ANDROID_LAN === "1";
// Bind storage and transport to the same immutable origin for this page's lifetime.
import { activeHost, hostOrigin, startHosting } from './hotspot.js';
export let serverOrigin = (() => {
  if (!isNative) return window.location.origin;
  try { return parseServer(localStorage.getItem(SERVER_KEY) ?? "", allowLan); }
  catch { return null; }
})();
const SESSION_KEY = sessionKey(isNative, serverOrigin);
// The host's token belongs only to this in-memory game, never to a future phone reusing its IP.
export async function createHostedRoom(ip: string, name: string) {
  await startHosting(ip);
  if (!activeHost || !hostOrigin) throw Error("房间主机未启动");
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
  lastSessionInfo = null;
  serverOrigin = hostOrigin;
  // Wait for session:info on the local socket before mounting the new router.
  return request<{ roomCode: string }>("room:create", { name });
}

/** Probe a fresh connection without touching the current socket, session or subscriptions. */
export function testServer(input: string, signal: AbortSignal): Promise<boolean> {
  const origin = parseServer(input, allowLan);
  return new Promise(resolve => {
    const probe = io(origin, { forceNew: true, transports: ["websocket"], autoConnect: false, reconnection: false, timeout: 5000 });
    const stop = () => finish(false);
    const timer = window.setTimeout(stop, 6000);
    function finish(ok: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      probe.removeAllListeners();
      probe.close();
      resolve(ok);
    }
    probe.once("connect", () => finish(true));
    probe.once("connect_error", stop);
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    probe.connect();
  });
}

const JOIN_KEY = "gxa3.joinOnce";
// Only an explicit tap on a nearby invitation can arm a one-time join across the WebView reload.
export function takeJoinRequest(code: string): boolean {
  if (!isNative || !serverOrigin || !validRoomCode(code)) return false;
  try {
    const raw = sessionStorage.getItem(JOIN_KEY);
    if (!raw) return false;
    sessionStorage.removeItem(JOIN_KEY);
    const intent = JSON.parse(raw);
    return intent.origin === serverOrigin && intent.code === code && intent.until > Date.now();
  } catch { return false; }
}

export function applyServer(input: string, code?: string, joinOnce = false) {
  if (hostOrigin) throw Error('请先停止手机主机。');
  if (!isNative || (code && !validRoomCode(code))) throw Error("无效的服务器切换请求。");
  const origin = parseServer(input, allowLan);
  localStorage.setItem(SERVER_KEY, origin);
  if (joinOnce && code) sessionStorage.setItem(JOIN_KEY, JSON.stringify({ origin, code, until: Date.now() + 30000 }));
  else sessionStorage.removeItem(JOIN_KEY);
  // Never navigate the WebView to an external origin, even for a scanned invitation.
  window.location.replace(code ? `/room/${code}` : "/");
}

export interface StoredSession {
  roomCode: string;
  playerId: string;
  resumeToken: string;
  name?: string;
}

/** 最近一次通过本人 socket 认证得到的会话凭证（用于保存到 localStorage） */
let lastSessionInfo: StoredSession | null = null;

export function getLastSessionInfo(): StoredSession | null {
  return lastSessionInfo;
}

export function loadSession(): StoredSession | null {
  try {
    if (hostOrigin) return lastSessionInfo;
    if (!SESSION_KEY) return null;
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredSession;
    if (typeof s.roomCode === "string" && validRoomCode(s.roomCode) && s.playerId && s.resumeToken) return s;
    return null;
  } catch {
    return null;
  }
}

export function saveSession(s: StoredSession | null): void {
  if (hostOrigin) { lastSessionInfo = s; return; }
  if (!SESSION_KEY) return;
  lastSessionInfo = s;
  try {
    if (!s) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* 隐私模式下忽略 */
  }
}

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    // No native endpoint yet: keep subscriptions inert until a confirmed full-page switch.
    const client = hostOrigin && activeHost ? activeHost.local as unknown as Socket : io(serverOrigin ?? "https://unconfigured.invalid", {
      transports: isNative ? ["websocket"] : ["websocket", "polling"],
      tryAllTransports: !isNative,
      reconnection: !!serverOrigin,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
      autoConnect: !!serverOrigin,
    });
    socket = client;
    const reconnect = () => {
      if (client === socket && serverOrigin && !client.connected) client.connect();
    };
    window.addEventListener("gx:resume", reconnect);
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reconnect(); });
    // 服务端在认证成功后推送会话凭证：统一持久化，供刷新/断线后恢复
    socket.on("session:info", (info: { roomCode?: string; playerId?: string; resumeToken?: string }) => {
      if (info && info.roomCode && info.playerId && info.resumeToken) {
        lastSessionInfo = { roomCode: info.roomCode, playerId: info.playerId, resumeToken: info.resumeToken };
        saveSession(lastSessionInfo);
      }
    });
  }
  return socket;
}

/** 发送带 ack 的事件；超时或断开返回 ack 错误 */
export function request<T = Record<string, unknown>>(event: string, payload?: unknown, timeoutMs = 6000): Promise<Ack & T> {
  const s = getSocket();
  return new Promise((resolve) => {
    if (!s.connected) {
      resolve({ ok: false, code: "OFFLINE", message: "与服务器断开连接，正在重连…" } as Ack & T);
      return;
    }
    s.timeout(timeoutMs).emit(event, payload ?? {}, (err: Error | null, res: Ack & T) => {
      if (err) resolve({ ok: false, code: "ACK_TIMEOUT", message: "服务器响应超时，请重试" } as Ack & T);
      else resolve(res);
    });
  });
}

/** 订阅事件，返回取消函数 */
export function on<T = unknown>(event: string, handler: (data: T) => void): () => void {
  const s = getSocket();
  s.on(event, handler as (...args: unknown[]) => void);
  return () => {
    s.off(event, handler as (...args: unknown[]) => void);
  };
}

export function ackError(res: Ack): string {
  return res.ok ? "" : res.message || res.code;
}
