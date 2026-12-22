import { isNative, serverOrigin } from "./socket.js";
import { isLanIPv4 } from "./endpoint.js";

/** 局域网地址（来自本地服务端 /api/network，无外部请求） */
export interface NetworkAddress {
  ip: string;
  family: "IPv4";
  iface: string;
  url: string;
}

export function shareOrigin(addresses: NetworkAddress[]): string | null {
  if (isNative) return serverOrigin;
  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname)) return addresses[0]?.url ?? null;
  return serverOrigin;
}

/** 供房主展示：优先常见的私有网段，去重 */
export async function fetchNetwork(): Promise<NetworkAddress[]> {
  try {
    // Native clients must not query the embedded asset server or mix in private URLs from a public server.
    if (isNative) return [];
    const res = await fetch("/api/network");
    if (!res.ok) return [];
    const data = (await res.json()) as { ok: boolean; addresses?: NetworkAddress[] };
    const seen = new Set<string>();
    return (data.addresses ?? []).filter((a) => {
      if (!a?.ip || !isLanIPv4(a.ip) || seen.has(a.url)) return false;
      const url = new URL(a.url);
      if (url.hostname !== a.ip || url.origin !== a.url || !/^https?:$/.test(url.protocol)) return false;
      seen.add(a.url);
      return true;
    }).sort((a, b) => Number(/wlan|wi-fi|无线/i.test(b.iface)) - Number(/wlan|wi-fi|无线/i.test(a.iface)));
  } catch {
    return [];
  }
}
