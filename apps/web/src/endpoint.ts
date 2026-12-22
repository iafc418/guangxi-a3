/** Only canonical origins are ever used as Socket.IO destinations or credential namespaces. */
export const SERVER_KEY = "gxa3.server.v1";
export const validRoomCode = (code: string) => /^\d{4}$/.test(code);

export function isLanIPv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some(p => !/^(0|[1-9]\d{0,2})$/.test(p) || Number(p) > 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function parseServer(input: string, allowLan: boolean): string {
  // Reject credentials, paths, encoded hosts, URL normalization tricks and ambiguous IPv4 notation.
  const raw = input.trim().replace(/^wss:\/\//i, "https://");
  const match = /^(https?):\/\/([a-z0-9.-]+)(?::([1-9]\d{0,4}))?\/?$/i.exec(raw);
  if (!match || raw.length > 280 || Number(match[3]) > 65535) throw Error("请输入完整的 HTTP(S) 服务器地址，不含路径、账号或参数。");
  const host = match[2].toLowerCase();
  if (!host.includes(".") || host.endsWith(".localhost") || host.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw Error("请填写服务器域名或 IPv4 地址，不可使用本机地址。");
  }
  let url: URL;
  try { url = new URL(raw); } catch { throw Error("服务器地址或端口无效。"); }
  if (url.hostname !== host || /^(?:127|0|169\.254)\./.test(host)) throw Error("请使用规范、可访问的服务器地址。");
  if (url.protocol === "http:" && !(allowLan && isLanIPv4(host))) {
    throw Error(allowLan ? "仅局域网私有 IPv4 可用 HTTP；公网请用 HTTPS。" : "此版本只允许 HTTPS 服务器。");
  }
  return url.origin;
}

export function parseInvite(text: string, allowLan: boolean) {
  const match = /^(https?:\/\/[^/]+)\/room\/(\d{4})\/?$/i.exec(text.trim());
  if (!match) throw Error("不是有效的房间二维码，请扫描包含 /room/四位数字房间码 的链接。");
  return { origin: parseServer(match[1], allowLan), code: match[2] };
}

export function sessionKey(native: boolean, origin: string | null): string | null {
  // The Web storage origin is already isolated. Keep existing browser sessions compatible.
  return native ? (origin ? `gxa3.session.v2:${origin}` : null) : "gxa3.session.v1";
}
