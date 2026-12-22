import { useEffect, useRef, useState } from "react";

async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    return true;
  } catch {
    // LAN pages served over HTTP may not provide the Clipboard API.
    const field = document.createElement("input");
    field.value = code;
    field.readOnly = true;
    field.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(field);
    try {
      field.select();
      field.setSelectionRange(0, code.length);
      return document.execCommand("copy");
    } catch { return false; }
    finally { field.remove(); }
  }
}

export function RoomCode({ code, compact = false }: { code: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    if (!await copyCode(code)) return void window.prompt("长按复制房间码", code);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1500);
  }
  return <button type="button" className="copy-code" aria-label={`复制房间码 ${code}`} onClick={() => void copy()}>
    <span className="room-code">{code}</span>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      {copied ? <path d="m3 12 6 6L21 5"/> : <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1"/></>}
    </svg>
    {!compact && <span aria-live="polite">{copied ? "已复制" : "复制房间码"}</span>}
  </button>;
}
