import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { createServer } from "./server.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultWebDist = path.resolve(here, "../../web/dist");
const cfg = loadConfig({
  webDist: process.env.WEB_DIST || (existsSync(defaultWebDist) ? defaultWebDist : null),
});
const running = await createServer(cfg);

console.log(`[gx-a3] server listening on http://${cfg.host}:${running.port}`);
// 启动时枚举本机非回环 IPv4：热点/局域网联机地址（前端大厅/房间也会展示）
const lanUrls: string[] = [];
for (const list of Object.values(os.networkInterfaces())) {
  for (const a of list ?? []) {
    if (a.family === "IPv4" && !a.internal) lanUrls.push(`http://${a.address}:${running.port}`);
  }
}
if (lanUrls.length > 0) {
  console.log(`[gx-a3] 局域网/热点地址（手机连同一 WiFi 或热点后访问）:`);
  for (const u of lanUrls) console.log(`         ${u}`);
} else {
  console.log(`[gx-a3] 未检测到局域网 IPv4 地址（可能是虚拟机或未联网）`);
}
console.log(
  `[gx-a3] turnTimeoutMs=${cfg.turnTimeoutMs} roomTtlMs=${cfg.roomTtlMs} sqlite=${cfg.sqlitePath ?? "disabled"} webDist=${cfg.webDist ?? "none"}`,
);

const shutdown = async (signal: string) => {
  console.log(`[gx-a3] ${signal} received, shutting down...`);
  try {
    await running.close();
  } finally {
    process.exit(0);
  }
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
