import http from "node:http";
import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import express from "express";
import { Server as SocketServer } from "socket.io";
import type { ServerConfig } from "./config.js";
import { ReplayStore } from "./replay.js";
import { publicRules } from "./rulesInfo.js";
import type { RoomManager } from "./roomManager.js";
import { normalizeRoomCode } from "./text.js";
import { attachRuntime } from "./socketRuntime.js";
export { publicAudioEvents } from "./socketRuntime.js";

export interface RunningServer {
  httpServer: http.Server;
  io: SocketServer;
  manager: RoomManager;
  replay: ReplayStore;
  cfg: ServerConfig;
  port: number;
  close(): Promise<void>;
}

/**
 * 创建并启动服务端（HTTP + Socket.IO）。测试可传 port:0 由系统分配端口。
 */
export async function createServer(overrides: Partial<ServerConfig> = {}): Promise<RunningServer> {
  const cfg: ServerConfig = { ...(await import("./config.js")).loadConfig(), ...overrides };
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));

  const replay = new ReplayStore(cfg.sqlitePath);

  const httpServer = http.createServer(app);
  const io = new SocketServer(httpServer, {
    cors: { origin: cfg.corsOrigin === "*" ? true : cfg.corsOrigin.split(",") },
    maxHttpBufferSize: 64 * 1024,
  });

  const manager = attachRuntime(io, cfg, { replay, localCreateOnly: false });

  // ---------------- HTTP API ----------------
  // Capacitor 的简单 GET；不能复用 Socket.IO 的宽松跨域设置，也不能覆盖回放接口。
  app.get(["/api/health", "/api/network", "/api/rules"], (req, res, next) => {
    const origin = req.get("Origin");
    res.vary("Origin");
    if (req.method === "GET" && (origin === "https://localhost" || origin === "http://localhost")) {
      res.set("Access-Control-Allow-Origin", origin);
    }
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "gx-a3-server", time: new Date().toISOString(), rooms: manager.size });
  });

  app.get("/api/rules", (_req, res) => {
    res.json(publicRules());
  });

  /** 本机可访问地址（供热点/局域网联机展示，二维码由前端本地生成） */
  app.get("/api/network", (_req, res) => {
    const ifaces = os.networkInterfaces();
    const addresses: { ip: string; family: "IPv4"; iface: string; url: string }[] = [];
    for (const [iface, list] of Object.entries(ifaces)) {
      for (const addr of list ?? []) {
        if (addr.family === "IPv4" && !addr.internal) {
          addresses.push({ ip: addr.address, family: "IPv4", iface, url: `http://${addr.address}:${cfg.port}` });
        }
      }
    }
    res.json({ ok: true, port: cfg.port, addresses });
  });

  // 回放日志（调试）
  app.get("/api/replay/:room", (req, res) => {
    const code = normalizeRoomCode(req.params.room);
    if (!code) {
      res.status(400).json({ ok: false, code: "INVALID_CODE" });
      return;
    }
    res.json({ ok: true, hands: replay.listHands(code) });
  });
  app.get("/api/replay/:room/:handNo", (req, res) => {
    const code = normalizeRoomCode(req.params.room);
    const handNo = Number(req.params.handNo);
    if (!code || !Number.isInteger(handNo) || handNo < 1) {
      res.status(400).json({ ok: false, code: "INVALID_ARGS" });
      return;
    }
    const rec = replay.getHand(code, handNo);
    if (!rec) {
      res.status(404).json({ ok: false, code: "REPLAY_NOT_FOUND" });
      return;
    }
    res.json({ ok: true, replay: rec });
  });

  // 生产环境：托管前端构建产物
  if (cfg.webDist && existsSync(cfg.webDist)) {
    const dist = path.resolve(cfg.webDist);
    app.use(express.static(dist));
    app.get(/^\/(?!api\/|socket\.io\/).*/, (_req, res) => {
      res.sendFile(path.join(dist, "index.html"));
    });
  }

  // 全局错误兜底
  io.engine.on("connection_error", () => {
    /* 忽略连接噪声 */
  });

  const port = await new Promise<number>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(cfg.port, cfg.host, () => {
      const addr = httpServer.address();
      resolve(typeof addr === "object" && addr ? addr.port : cfg.port);
    });
  });

  return {
    httpServer,
    io,
    manager,
    replay,
    cfg,
    port,
    async close() {
      manager.dispose();
      replay.close();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await new Promise<void>((resolve) => {
        if (httpServer.listening) httpServer.close(() => resolve());
        else resolve();
      });
    },
  };
}
