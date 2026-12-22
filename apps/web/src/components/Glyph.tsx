/** Simple line icons shared by the lobby, waiting room and table. */
const paths = {
  book: "M12 6C9 4 5.5 4 2 5v14c3.5-1 7-1 10 1 3-2 6.5-2 10-1V5c-3.5-1-7-1-10 1Zm0 0v14M6 9h2.5M6 13h2.5m7-4H18m-2.5 4H18",
  sound: "M3 9h4l5-5v16l-5-5H3ZM16 8a5 5 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
  wifi: "M2 8a15 15 0 0 1 20 0M5.5 12A10 10 0 0 1 18.5 12M9 16a5 5 0 0 1 6 0m-3 4h.01",
  scan: "M3 8V4a1 1 0 0 1 1-1h4m8 0h4a1 1 0 0 1 1 1v4m0 8v4a1 1 0 0 1-1 1h-4m-8 0H4a1 1 0 0 1-1-1v-4M2 12h20M7 7h2m6 10h2",
  add: "M12 3a9 9 0 1 0 .01 0ZM12 8v8M8 12h8",
  join: "M13 4h6a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-6M3 12h12m-5-5 5 5-5 5",
  person: "M12 3a4 4 0 1 0 .01 0ZM4 21c0-4.5 3.3-7 8-7s8 2.5 8 7Z",
  edit: "m4 16 12-12c2.6-2.6 6.6 1.4 4 4L8 20l-5 1ZM14 6l4 4m-5 11h8",
  close: "m6 6 12 12M6 18 18 6",
  back: "M20 12H4m7-7-7 7 7 7",
  bot: "M12 3v4m-1-4h2M6 7h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM1 12v3m22-3v3M9 12v1m6-1v1m-5 3h4",
  check: "m4 12 5 5L20 6",
  clock: "M12 3a9 9 0 1 0 .01 0Zm0 4v5l3 2",
  sort: "M4 8h16l-4-4M20 16H4l4 4",
  cards: "M9 3h10a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm-5 3L2 7l4 14 7-1m1-13-2.5 3.5L14 14l2.5-3.5Z",
};

export function Glyph({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg className="glyph" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
    stroke="currentColor" fill="none" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}

export function Avatar({ name, bot, seat }: { name: string; bot?: boolean; seat: number }) {
  return <span className={'player-avatar color-' + seat} aria-hidden="true">
    {bot ? <Glyph name="bot" /> : Array.from(name.trim())[0] || <Glyph name="person"/>}
  </span>;
}
