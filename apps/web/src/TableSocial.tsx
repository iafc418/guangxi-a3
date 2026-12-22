import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Seat } from "@gx-a3/rules";
import { ackError, on, request } from "./socket.js";
import type { ChatMessage, PublicPlayer } from "./types.js";
import "./table-social.css";

const items = { flower: "送花", tomato: "丢番茄", egg: "扔鸡蛋", slipper: "扔拖鞋" };
type Kind = keyof typeof items;
const kinds = Object.keys(items) as Kind[];
interface Interaction { from: Seat; target: Seat; kind: Kind }
type ShowError = (message: string) => void;

const quickPhrases = [
  "能不能快点啊，我等的花都谢了",
  "给阿姨倒一杯卡布奇诺",
  "我是你队友啊",
] as const;

export function ChatBar({ showError, open, setOpen }: {
  showError: ShowError; open: boolean; setOpen: (next: boolean) => void;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const quick = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!quick.current?.contains(e.target as Node)) setOpen(false); };
    const back = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      quick.current?.querySelector("button")?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("keydown", back, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("keydown", back, true);
    };
  }, [open, setOpen]);

  async function send(phrase?: string) {
    const text = phrase ?? draft.trim();
    if (sending || !text) return;
    setOpen(false);
    setSending(true);
    const res = await request("room:chat", { text });
    setSending(false);
    if (!res.ok) return showError(ackError(res));
    if (phrase === undefined) {
      setDraft(current => current === draft ? "" : current);
      if (input.current?.value === draft) input.current.blur();
    }
  }
  return <div className="table-composer">
    <div className="quick-chat" ref={quick}>
      <button type="button" className="quick-toggle" aria-label="快捷用语" aria-expanded={open}
        aria-controls={open ? "quick-phrases" : undefined} onClick={() => setOpen(!open)}>
        <svg width="15" height="16" viewBox="0 0 18 20" aria-hidden="true" fill="currentColor">
          <path d="M11.2 1 2.6 11.5h5L6.8 19 16 8.2h-5.8Z"/>
        </svg>快捷
      </button>
      {open && <div className="quick-phrases" id="quick-phrases" role="group" aria-label="点一句直接发送">
        {quickPhrases.map(text => <button type="button" key={text} disabled={sending}
          onClick={() => void send(text)}>{text}</button>)}
      </div>}
    </div>
    <input ref={input} aria-label="牌桌聊天" placeholder="说点什么…" maxLength={200} enterKeyHint="send"
      value={draft} onChange={e => setDraft(e.target.value)}
      onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void send(); }} />
    <button className="btn small" disabled={sending || !draft.trim()} onClick={() => void send()}>发送</button>
  </div>;
}

// Only live messages create bubbles. A state refresh contains chat history too.
export function Speech({ seat }: { seat: Seat | null }) {
  const [message, setMessage] = useState<ChatMessage | null>(null);
  const body = useRef<HTMLSpanElement>(null);
  useEffect(() => on<ChatMessage>("room:chat", m => {
    if (!m.system && m.seat === seat) setMessage(m);
  }), [seat]);
  useLayoutEffect(() => {
    const node = body.current;
    if (!message || !node) return;
    const overflow = Math.max(0, node.scrollHeight - node.clientHeight);
    const duration = overflow * 70;
    // Long messages scroll within two lines so they never cover a hand of cards.
    const scroll = overflow && !matchMedia("(prefers-reduced-motion: reduce)").matches
      ? node.firstElementChild?.animate([{ transform: "translateY(0)" }, { transform: `translateY(-${overflow}px)` }],
          { delay: 1800, duration, fill: "forwards" }) : null;
    const timer = window.setTimeout(() => setMessage(null), 5200 + duration);
    return () => { clearTimeout(timer); scroll?.cancel(); };
  }, [message]);
  if (!message) return null;
  return <div key={message.id} className={seat === null ? "speech audience" : "speech"} role="status">
    <span ref={body}><span>{seat === null && `观众 ${message.name} · `}{message.text}</span></span>
  </div>;
}

function Item({ kind }: { kind: Kind }) {
  return <svg viewBox="0 0 64 64" aria-hidden="true">
    {kind === "egg" ? <g transform="rotate(18 32 32)">
      <path fill="#f0bb82" stroke="#ffe0b4" strokeWidth="2" d="M32 4C18 4 9 28 10 41C12 66 52 66 54 41C55 28 46 4 32 4Z"/>
      <path fill="#fff2d6" d="M30 5C17 7 9 33 13 44C21 60 46 53 47 34Q47 5 30 5Z"/>
      <path d="M18 32Q20 19 27 15" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round"/>
    </g> : kind === "slipper" ? <g transform="rotate(32 32 32)">
      <path d="M14 21C14 -3 53 0 50 23L46 51C44 68 17 65 17 49Z" fill="#1372a2" stroke="#bdeffe" strokeWidth="2"/>
      <path d="M14 18C15 -2 52 -1 50 19L45 48C43 61 19 61 18 48Z" fill="#42cee6"/>
      <path d="M23 44H40M24 49H38" stroke="#0999bd" strokeWidth="3" strokeLinecap="round"/>
      <path d="M12 19Q32 4 52 19L50 36Q32 23 14 36Z" fill="#ffbc45" stroke="#fff7d2" strokeWidth="2"/>
      <path d="M16 25Q32 15 48 25" fill="none" stroke="white" strokeWidth="4"/>
    </g> : kind === "flower" ? <g transform="rotate(18 32 32)">
      <path d="M31 59 Q37 45 31 23" fill="none" stroke="#65c947" strokeWidth="5" strokeLinecap="round"/>
      <path fill="#94e85b" d="M33 52Q14 54 11 38Q29 37 33 52M34 45Q35 30 53 31Q50 44 34 45"/>
      {[0,72,144,216,288].map(a => <g key={a} transform={`rotate(${a} 31 22)`}>
        <ellipse cx="31" cy="11" rx="9" ry="11" fill="#f74a83" stroke="#ffb7c9" strokeWidth="1.5"/>
        <path d="M25 11Q26 3 33 3" stroke="#ffe3f0" strokeWidth="2" fill="none" strokeLinecap="round"/>
      </g>)}
      <circle cx="31" cy="22" r="8" fill="#ffb323" stroke="#ffeb84" strokeWidth="2"/>
      <ellipse cx="29" cy="19" rx="3" ry="2" fill="#fff1a5"/>
    </g> : <g>
      <path d="M32 13 C-1 5 -6 54 27 58 C63 64 73 9 39 12Z" fill="#d42525" stroke="#ff9f74" strokeWidth="2"/>
      <ellipse cx="30" cy="32" rx="24" ry="20" fill="#ff4834"/>
      <path d="M12 33Q12 24 21 21" fill="none" stroke="#ffb69d" strokeWidth="5" strokeLinecap="round"/>
      <path d="M32 13Q30 5 37 3L40 6L36 12Q45 8 51 12L40 15L48 22L34 18L28 25L29 18L16 17L26 13L18 7Z" fill="#7cca39" stroke="#32832e" strokeLinejoin="round" strokeWidth="1.5"/>
    </g>}
  </svg>;
}

export function InteractionMenu({ player, close, showError }: {
  player: PublicPlayer; close: () => void; showError: ShowError;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const last = useRef(-Infinity);
  const timer = useRef(0);
  function extend() {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(close, 4200);
  }
  useEffect(() => {
    const anchor = menu.current?.closest(".player-seat");
    const outside = (e: PointerEvent) => { if (!anchor?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    extend();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  async function send(kind: Kind) {
    const now = performance.now();
    if (now - last.current < 100) return;
    last.current = now;
    extend();
    const res = await request("room:interact", { target: player.seat, kind }, 3000);
    if (!res.ok && res.code !== "RATE_LIMITED") showError(res.code === "ACK_TIMEOUT" ? "互动未响应，请确认房主已更新版本" : ackError(res));
  }
  return <div ref={menu} className="interaction-menu" role="group" aria-label={`与${player.name}互动`}>
    {kinds.map(kind => <button key={kind} aria-label={items[kind]} title={items[kind]} onClick={() => void send(kind)}>
      <Item kind={kind}/>
    </button>)}
  </div>;
}

interface Flight extends Interaction { id: number; style: CSSProperties }

export function InteractionLayer({ players }: { players: (PublicPlayer | null)[] }) {
  const [flights, setFlights] = useState<Flight[]>([]);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timers = new Set<number>();
    let serial = 0;
    const off = on<Interaction>("room:interact", event => {
      const table = layer.current?.closest(".table-page");
      if (!table || !event || document.hidden || !kinds.includes(event.kind)) return;
      const bounds = (seat: Seat) => Number.isInteger(seat)
        ? table.querySelector(`[data-seat="${seat}"] .seat-anchor`)?.getBoundingClientRect() : null;
      const start = bounds(event.from);
      const end = bounds(event.target);
      if (!start || !end) return;
      const x = end.left + end.width / 2, y = end.top + end.height / 2;
      const dx = start.left + start.width / 2 - x, dy = start.top + start.height / 2 - y;
      const lift = Math.min(90, Math.hypot(dx, dy) * .26, y + dy / 2 - 30);
      const style = { left: x, top: y, "--dx": dx+"px", "--dy": dy+"px", "--lift": -lift+"px" } as CSSProperties;
      const id = ++serial;
      setFlights(prev => [...prev.slice(-23), { ...event, id, style }]);
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        setFlights(prev => prev.filter(f => f.id !== id));
      }, 1700);
      timers.add(timer);
    });
    return () => { off(); timers.forEach(timer => clearTimeout(timer)); };
  }, []);
  return <div ref={layer} className="interaction-layer" aria-live="polite">
    {flights.map(f => <div key={f.id} className={`flight ${f.kind}`} style={f.style} role="img"
      aria-label={`${players[f.from]?.name}向${players[f.target]?.name}${items[f.kind]}`}>
      <div className="projectile"><Item kind={f.kind}/></div>
      <div className="impact">
        {f.kind === "flower" || f.kind === "slipper" ? <Item kind={f.kind}/> :
          f.kind === "egg" ? <svg viewBox="0 0 64 64" aria-hidden="true">
            <path d="M16 26C4 7 27 7 32 15Q47 -2 47 20C66 15 62 35 49 37Q58 56 38 48L34 60Q30 64 29 56L27 47Q7 59 12 40Q-2 29 16 26Z" fill="#fffce9" stroke="#ffd9ac" strokeWidth="2"/>
            <circle cx="32" cy="30" r="13" fill="#ffad15" stroke="#f68b10" strokeWidth="2"/>
            <ellipse cx="28" cy="25" rx="5" ry="3" fill="#fff393" transform="rotate(-25 28 25)"/>
          </svg> :
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <path fill="#f53522" stroke="#ff8151" strokeWidth="2" d="M26 17Q31 24 36 8T40 22Q42 27 58 19T48 32Q44 36 56 42T43 43Q39 42 40 56T31 47Q27 40 16 51T19 37Q23 32 7 31T18 25Q22 25 14 11T26 17"/>
            <path d="M24 28Q25 24 30 24M36 37L38 36" fill="none" stroke="#ffbb6d" strokeWidth="3" strokeLinecap="round"/>
          </svg>}
        {Array.from({ length: 10 }, (_, i) => <i key={i} style={{ transform: `rotate(${i * 36}deg)` }}/>)}
      </div>
    </div>)}
  </div>;
}
