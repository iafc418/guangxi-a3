import { runtimeDefaults, type RuntimeConfig } from "./runtimeConfig.js";

/** 服务端配置（从环境变量读取，可被测试覆盖） */
export interface ServerConfig extends RuntimeConfig {
  port: number;
  host: string;
  /** SQLite 路径；null 表示禁用持久化 */
  sqlitePath: string | null;
  corsOrigin: string;
  /** 生产静态站点目录（apps/web/dist），可为空 */
  webDist: string | null;
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const env = process.env;
  const sqliteRaw = env.SQLITE_PATH;
  const base: ServerConfig = {
    port: num("PORT", 8787),
    host: env.HOST || "0.0.0.0",
    turnTimeoutMs: num("TURN_TIMEOUT_MS", runtimeDefaults.turnTimeoutMs),
    autoPlayDelayMs: num("AUTO_PLAY_DELAY_MS", runtimeDefaults.autoPlayDelayMs),
    botDelayMs: num("BOT_DELAY_MS", runtimeDefaults.botDelayMs),
    autoPlayAfterTimeouts: num("AUTO_PLAY_AFTER_TIMEOUTS", runtimeDefaults.autoPlayAfterTimeouts),
    roomTtlMs: num("ROOM_TTL_MS", runtimeDefaults.roomTtlMs),
    rateLimitWindowMs: num("RATE_LIMIT_WINDOW_MS", runtimeDefaults.rateLimitWindowMs),
    rateLimitMax: num("RATE_LIMIT_MAX", runtimeDefaults.rateLimitMax),
    sqlitePath: sqliteRaw === undefined ? "data/gx-a3.sqlite" : sqliteRaw === "" ? null : sqliteRaw,
    allowClientSeed: env.GX_A3_ALLOW_CLIENT_SEED === "1",
    corsOrigin: env.CORS_ORIGIN || "*",
    webDist: env.WEB_DIST || null,
  };
  return { ...base, ...overrides };
}
