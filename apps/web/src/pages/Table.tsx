import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Glyph } from "../components/Glyph.js";
import { Wordmark } from "../components/Wordmark.js";
import { previewPlay } from "../playSelection.js";
import { RoomCode } from "../RoomCode.js";
import { CardCounterPanel, useCardCounter } from "../CardCounterPanel.js";
import { HandStrip } from '../HandStrip.js';
import "../table-mobile.css";
import { PortraitHint } from '../PortraitHint.js';
import { ChatBar, InteractionLayer, InteractionMenu, Speech } from "../TableSocial.js";
import { useNavigate } from "react-router-dom";
import {
  RANK_POWER, ROLE_LABEL, OUTCOME_LABEL,
  SUIT_LABEL,
  detectPattern,
  type CardId,
  type Seat,
  type Suit,
} from "@gx-a3/rules";
import { ackError, on, request } from "../socket.js";
import type { AnyView, ChatMessage, PlayerTask, PlayerView, RoundView } from "../types.js";
import { isPlayerView } from "../types.js";
import { relativeOrder, taskHint } from "../gameUtils.js";

const PATTERN: Record<string, string> = {
  single: "单张", pair: "对子", triple: "三张", straight: "顺子", flush: "同花",
  threeWithTwo: "三带二", fourWithOne: "四带一", straightFlush: "同花顺",
};

interface TableProps {
  view: AnyView;
  setView: (v: AnyView) => void;
  toast: string | null;
  setToast: (v: string | null) => void;
  connected: boolean;
}

function privateRole(player: PlayerView, round: RoundView): string {
  const { seat, hand } = player.you;
  if (round.phase === "dealing" || !Array.isArray(hand)) return "待定";
  const shown = round.revealed.find(r => r.seat === seat)?.role;
  const held = hand.filter(c => c === "SA" || c === "S3").length;
  const played = shown === "doubleLandlord" ? 2 : shown === "landlord" ? 1 : 0;
  if (held + played === 2) return ROLE_LABEL.doubleLandlord;
  if (held + played === 1) return ROLE_LABEL.landlord;
  if (held + played > 2 || (!hand.length && !round.finished.includes(seat))) return "待定";
  return ROLE_LABEL.farmer;
}

function cardFace(id: CardId): { suit: Suit; rank: string; text: string } {
  const suit = id[0] as Suit;
  return { suit, rank: id.slice(1), text: `${SUIT_LABEL[suit] ?? "?"}${id.slice(1)}` };
}

/** 牌型名称：用于各座位旁“最近出牌”和中央提示（仅展示，合法性由服务端裁决） */
function patternLabel(cards: CardId[]): string {
  const p = detectPattern(cards);
  return p ? (PATTERN[p.kind] ?? p.kind) : "出牌";
}

function sortHand(hand: CardId[]): CardId[] {
  return [...hand].sort((a, b) => {
    const pa = cardPower(a);
    const pb = cardPower(b);
    return pb - pa || a.localeCompare(b);
  });
}
function cardPower(id: CardId): number {
  const suit = id[0] as Suit;
  const rank = id.slice(1);
  const rp = (RANK_POWER as Record<string, number>)[rank] ?? 0;
  const sp = suit === "S" ? 3 : suit === "H" ? 2 : suit === "C" ? 1 : 0;
  return rp * 10 + sp;
}

function Clock({deadline,serverTime}:{deadline?:number|null;serverTime:number}) {
  const [seconds,setSeconds]=useState(0);
  useLayoutEffect(()=>{
    if(deadline==null) return;
    const offset=Number.isFinite(serverTime)?serverTime-Date.now():0;
    let timer:number;
    const tick=()=>{
      clearTimeout(timer);
      const left=Math.max(0,deadline-Date.now()-offset);
      setSeconds(Math.ceil(left/1000));
      if(left) timer=window.setTimeout(tick,left%1000||1000);
    };
    tick();document.addEventListener('visibilitychange',tick);
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',tick)};
  },[deadline,serverTime]);
  return deadline==null?null:<span role="timer" aria-label="本次行动剩余时间" className={seconds<=5?'countdown low':'countdown'}><Glyph name="clock" size={15}/>{seconds}秒</span>;
}

export function Table({ view, setView: _setView, toast, setToast, connected }: TableProps) {
  const navigate = useNavigate();
  const playerView = isPlayerView(view) ? view : null;
  const round = view.round;
  const [selected, setSelected] = useState<Set<CardId>>(new Set());
  const history = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<Seat | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>(view.chat ?? []);
  const [busy, setBusy] = useState(false);
  const counter = useCardCounter();


  useEffect(() => setChat(view.chat ?? []), [view.chat]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2000);
    return () => window.clearTimeout(timer);
  }, [toast, setToast]);

  useEffect(() => {
    const off = on<ChatMessage>("room:chat", (m) => {
      setChat((prev) => {
        if (prev.some((x) => x.id === m.id)) return prev;
        const next = [...prev, m];
        return next.length > 100 ? next.slice(next.length - 100) : next;
      });
    });
    return off;
  }, []);


  // 阶段或当前行动者变化时清空已选牌
  const recipient = playerView?.you.task.kind === 'return' ? playerView.you.task.receiver : null;
  const actorKey = `${recipient}:${round?.handNo}:${round?.phase}:${round?.current}:${round?.trickPlays.length}:${round?.lastPlay?.seat}:${round?.lastPlay?.cards.join(",")}:${round?.tribute.pool.join(",")}:${round?.tribute.returnPool.join(",")}`;
  useLayoutEffect(() => {
    setSelected(new Set());
  }, [actorKey]);

  const hand = playerView?.you.hand ?? [];
  const task: PlayerTask = playerView?.you.task ?? { kind: "wait" };
  const mySeat = playerView?.you.seat ?? null;
  const handKey = `${view.roomCode}:${round?.handNo}:${mySeat}`;
  const [order, setOrder] = useState<CardId[]>([]);
  const [arranging, setArranging] = useState(false);
  const [first, setFirst] = useState<CardId | null>(null);
  const displayHand = useMemo(() => [
    ...order.filter(id => hand.includes(id)),
    ...sortHand(hand.filter(id => !order.includes(id))),
  ], [hand, order]);
  const finishOrder = () => { setArranging(false); setFirst(null); };
  useLayoutEffect(() => {
    setOrder([]);
    finishOrder();
  }, [handKey]);
  useLayoutEffect(() => {
    if (hand.length < 2 || round?.phase === 'settled' || playerView?.you && round?.autoPlay[playerView.you.seat]) finishOrder();
    else if (first && !hand.includes(first)) setFirst(null);
  }, [hand, first, round?.phase, round?.autoPlay, playerView]);
  const swapCard = useCallback((id: CardId) => {
    if (!first) return setFirst(id);
    if (first !== id) setOrder(displayHand.map(c => c === first ? id : c === id ? first : c));
    setFirst(null);
  }, [first,displayHand]);
  const commitOrder=useCallback((next:CardId[])=>{setFirst(null);setOrder(next)},[]);
  // 每局开局短动画：不阻塞出牌，不改服务端计时；reduce-motion 时 CSS 会关闭动画。
  const [dealing, setDealing] = useState(false);
  useLayoutEffect(() => {
    setDealing(true);
    const timer = window.setTimeout(() => setDealing(false), 950);
    return () => window.clearTimeout(timer);
  }, [handKey]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [drawer,setDrawer]=useState<'chat'|'more'|'exit'|null>(null);
  useLayoutEffect(() => {
    if (drawer === "chat" && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [drawer, chat.at(-1)?.id]);
  useLayoutEffect(() => { setTarget(null); }, [drawer, handKey, round?.phase, connected]);
  const [collapsed, setCollapsed] = useState(false);
  const hasTask = task.kind !== "wait" && task.kind !== "play" && task.kind !== "pass";
  const hasResult = round?.phase === "settled" && !!round.result;
  const hasSheet = hasTask || hasResult;
  const sheetOpen = hasSheet && !collapsed && !drawer;
  useLayoutEffect(() => { if (drawer || sheetOpen || target !== null) setQuickOpen(false); }, [drawer, sheetOpen, target]);
  useLayoutEffect(() => {
    setCollapsed(false);
    if (hasSheet) setDrawer(old => old === "chat" ? null : old);
  }, [round?.handNo, round?.phase, task.kind, hasSheet, recipient]);

  useLayoutEffect(() => {
    const app = document.querySelector(".app");
    app?.classList.add("is-playing");
    window.dispatchEvent(new Event("gx:table-enter"));
    return () => { app?.classList.remove("is-playing"); };
  }, []);

  useLayoutEffect(() => {
    const back = (e: Event) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (quickOpen) setQuickOpen(false);
      else if (target !== null) setTarget(null);
      else if (drawer) setDrawer(null);
      else if (sheetOpen) setCollapsed(true);
      else if (arranging) finishOrder();
      else setDrawer("exit");
    };
    window.addEventListener("gx:back", back);
    return () => window.removeEventListener("gx:back", back);
  }, [drawer, sheetOpen, arranging, target, quickOpen]);

  const selectedCards = useMemo(() => [...selected], [selected]);
  const selection = useMemo(() => previewPlay(round, hand, selectedCards), [round, hand, selectedCards]);

  const toggleCard = useCallback((id: CardId) => {
    if (!round || mySeat===null) return;
    if (round.phase === 'playing') {
      if (round.current !== mySeat) return;
    } else if (
      round.phase !== "tributePick" &&
      round.phase !== "tributeReturn" &&
      round.phase !== "tributeGive" &&
      round.phase !== "tributeReturnGive" &&
      round.phase !== "tributeReturnPick" &&
      round.phase !== "declareDouble"
    ) {
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, [round?.phase, round?.current, mySeat]);

  const run = useCallback(async (event: string, payload: unknown, okText?: string) => {
    if (busy) return false;
    setBusy(true);
    setToast(null);
    const res = await request(event, payload);
    setBusy(false);
    if (!res.ok) {
      setToast(ackError(res));
      return false;
    }
    if (okText) setToast(okText);
    return true;
  }, [busy, setToast]);

  if (!round) {
    return (
      <div className="card panel center">
        <p>等待对局状态…</p>
      </div>
    );
  }

  const seats = relativeOrder(mySeat ?? 0);
  const isSpectator = !playerView;
  const counterPanel = <CardCounterPanel key={'counter:' + handKey} open={counter.open} round={round}
    hand={playerView ? hand : null} allHands={view.players.reduce((sum, p) => sum + (p?.handCount ?? 0), 0)}/>;

  const play = round.phase === 'playing' ? round.lastPlay : null;
  const seatView = (seat: Seat | undefined, pos: string) => {
    if (seat===undefined) return null;
    const p=view.players[seat];
    const active = round.phase === 'playing' && round.current === seat;
    const canInteract = !!p && !isSpectator && seat !== mySeat && connected && view.status === "playing";
    return <div key={seat} data-seat={seat} className={'player-seat '+pos+(active?' turn':'')+(seat===mySeat?' me':'')}>
      <Speech seat={seat}/>
      {active && <svg className="turn-arrow" viewBox="0 0 40 40" role="img" aria-label={`轮到${seat===mySeat?'我':p?.name}出牌`}>
        <path d="M3 26 20 7 37 26 35 32 20 23 5 32Z" fill="#ffca66" stroke="#fff0ba" strokeWidth="2" strokeLinejoin="round"/>
      </svg>}
      {seat===mySeat && playerView ? <>
        <div className="player-info">
          <span className="seat-anchor"><b>{privateRole(playerView,round)}</b> · {hand.length}张{active?' · 轮到我':''}</span>
          {round.autoPlay[seat] && task.kind !== 'wait' && <button className="btn ghost small" disabled={busy} onClick={() => void run('game:cancelAuto', {})}>取消托管</button>}
          <div className="hand-tools">
            {counter.button}
            {hand.length > 1 && round.phase !== 'settled' && !round.autoPlay[seat] && <>
              <button className="btn ghost swap-toggle" aria-pressed={arranging} title="依次点两张牌换位"
                onClick={() => arranging ? finishOrder() : setArranging(true)}>
                <Glyph name={arranging ? 'check' : 'sort'} size={15}/>{arranging ? '完成' : '换位'}
              </button>
              <button className="btn ghost sort-hand" aria-label="一键整理" onClick={() => { setOrder([]); finishOrder(); }}>
                <Glyph name="cards" size={15}/><span><span className="sort-prefix">一键</span>整理</span>
              </button>
            </>}
          </div>
        </div>
        {counterPanel}
        <HandStrip key={handKey} cards={displayHand} selected={selected} first={first} arranging={arranging}
          canSelect={!busy && !arranging && active && round.phase==='playing' && !drawer && !sheetOpen}
          canReorder={hand.length > 1 && !drawer && !sheetOpen}
          dealing={dealing} onSelect={setSelected} onOrder={commitOrder} onTap={arranging?swapCard:toggleCard}/>
      </> : <div className="player-info seat-anchor">
        {canInteract && <button className="seat-interact" aria-label={`与${p.name}互动`} title="送花、丢番茄、扔鸡蛋或拖鞋"
          aria-expanded={target === seat} onClick={() => setTarget(old => old === seat ? null : seat)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C1 9 5-3 12 9C19-3 23 9 12 9Z"/>
          </svg>
        </button>}
        {canInteract && target === seat && !sheetOpen &&
          <InteractionMenu player={p} close={() => setTarget(null)} showError={setToast}/>}
        {p && <Avatar seat={seat} name={p.name} bot={p.isBot}/>}
        <div className="player-name"><span className="seat-title" title={p?.name}>{p?.name || '座位 '+(seat+1)}</span></div>
        <div className="player-meta"><span className="tag">{p?.handCount??0}张</span>
          <span>{!p?.connected && !p?.isBot?'掉线':p?.rank?'第'+p.rank+'名':round.autoPlay[seat]?'托管':round.reported.includes(seat)?'报单':round.reportedTwo.includes(seat)?'报双':round.passed.includes(seat)?'过':''}</span>
        </div>
      </div>}
    </div>;
  };
  const currentPlayer = round.current !== null ? view.players[round.current] : null;

  // 各阶段 UI 弹窗
  const showTributeModal =
    playerView &&
    (task.kind === "tribute" ||
      task.kind === "pick" ||
      task.kind === "return" ||
      task.kind === "returnGive" ||
      task.kind === "returnPick" ||
      task.kind === "declareDouble") &&
    (round.phase === "tributeGive" ||
      round.phase === "tributePick" ||
      round.phase === "tributeReturn" ||
      round.phase === "tributeReturnGive" ||
      round.phase === "tributeReturnPick" ||
      round.phase === "declareDouble");

  const onPlay = async () => {
    if (!selection.allowed || !connected) return;
    const ok = await run("game:play", { cards: selectedCards });
    if (ok) setSelected(new Set());
  };
  const onPass = () => run("game:pass", {});
  const onReadyNext = () => run("room:start", {}, "下一局开始！");

  const leave = () => setDrawer("exit");
  const closeSheet = () => setCollapsed(true);

  const isHost = playerView && view.hostSeat === playerView.you.seat;
  const notice = toast && (
    <div className="table-toast" role="status">{toast}</div>
  );

  return (
    <div className="table-page">
      <div className="table-top">
        <div className="room-meta">
          <div className="table-room-line">
            <RoomCode code={view.roomCode} compact/>
            <span>第{round.handNo}局</span>

            <span className={`table-link-state ${connected ? "ok" : "bad"}`}><i/>{connected ? "在线" : "重连中"}</span>
          </div>
          <div className="table-status-line">
            {!playerView && <span>观战</span>}
            {round.phase==='settled'? <span>已结算</span>:<Clock deadline={round.deadline} serverTime={view.serverTime}/>} 
          </div>
        </div>
        <ChatBar showError={setToast} open={quickOpen} setOpen={setQuickOpen}/>
        <div className="top-actions">
          <button className="btn ghost small table-chat" aria-label="聊天记录" onClick={() => setDrawer('chat')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 4h18v13H9l-6 4zM7 9h10m-10 4h6"/></svg></button>
          <button className="btn ghost small" aria-label="更多" onClick={()=>setDrawer('more')}>•••</button>
        </div>
      </div>

      <div className="table-layout">
        <div className="table-area">
          <div className="table-field">
          <PortraitHint />
          {/* 对家/两侧 */}
          {isSpectator && (
            <div className="spectator-banner">
              正在观战 · 当前行动者 {currentPlayer?.name ?? "—"} {counter.button}</div>
          )}
          <div className="seats-ring">
            <div className="ring-top">{seatView(seats.top, "top")}</div>
            <div className="ring-left">{seatView(seats.left, "left")}</div>
            <div className="ring-right">{seatView(seats.right, "right")}</div>
          

          {/* 中央牌区 */}
          <div className="center-area">
            <div className="last-play-area">
              {dealing ? <div className="deal-center">发牌中…</div> : play ? (
                <div className="last-play" key={play.cards.join("-")}>
                  <div className="last-play-label"><span>{play.seat===mySeat?'我':view.players[play.seat]?.name}</span><b>{patternLabel(play.cards)}</b></div>
                  <div className="played-cards">{play.cards.map(id=>{
                    const f=cardFace(id);
                    return <span key={id} className={'playing-card static '+('HD'.includes(f.suit)?'red':'black')}><span className="rank">{f.rank}</span><span className="suit">{SUIT_LABEL[f.suit]}</span></span>;
                  })}</div>
                </div>
              ) : <div className="lead-mark">
                <Wordmark/>
                <div className="last-play-label">{round.phase === 'settled' ? '本局结束' : round.phase !== 'playing' ? '准备中' :
                  currentPlayer && currentPlayer.seat === mySeat ? '轮到你领出' : <><span>{currentPlayer?.name ?? '等待'}</span>领出</>}</div>
              </div>}
            </div>
            {round.borrowWind && (
              <div className="borrow-wind">
                借风 · {view.players[round.borrowWind.recipient]?.name ?? `座位 ${round.borrowWind.recipient + 1}`} 领出</div>
            )}

          </div>

          </div></div>
          {/* 我方（观战时为底家座位，仅显示牌背） */}
          <div className="my-seat-area">
            {isSpectator && counterPanel}
            {seatView(seats.bottom, "bottom")}
            {hasSheet && collapsed && (
              <button className="btn primary" onClick={() => setCollapsed(false)}>
                {hasResult ? "查看结算" : "继续操作"}
              </button>
            )}
            {playerView && (
                <div className="action-bar mobile-action-bar">

                    <div className={`hint-text${!arranging && selection.hint && !selection.allowed ? " invalid" : ""}`} role="status">
                      {arranging ? (first ? '再点一张换位' : '点两张牌交换位置 · 也可直接拖动') : selection.hint || (task.kind === 'pass' && round.lastPlay
                        ? '上家打出' + patternLabel(round.lastPlay.cards) + ' · 请选择跟牌或过牌'
                        : task.kind==='play' ? (round.mustInclude ? '首手须含 ♦4 · 轻点选牌，上提横滑连选' : '轻点选牌 · 左右拖动调序 · 上提横滑连选') : round.phase === "playing" && currentPlayer ? `等待 ${currentPlayer.name} 出牌${hand.length > 1 ? " · 可直接拖动调序" : ""}` : taskHint(playerView))}</div>

                  {!arranging && <div className="actions">
                    {task.kind === "play" && (
                      <>
                        <button className="btn primary" disabled={busy || !connected || !selection.allowed} onClick={() => void onPlay()}>出牌</button>
                        <button className="btn ghost" disabled={busy || !selected.size} onClick={() => setSelected(new Set())}>取消选择</button>
                      </>
                    )}
                    {task.kind === "pass" && (
                      <>
                        <button className="btn primary" disabled={busy || !connected || !selection.allowed} onClick={() => void onPlay()}>出牌</button>
                        <button className="btn ghost" disabled={busy || !connected} onClick={() => void onPass()}>过牌</button>
                      </>
                    )}
                    {task.kind === "wait" && round.autoPlay[playerView.you.seat] && (
                      <button className="btn ghost" disabled={busy} onClick={() => void run("game:cancelAuto", {})}>取消托管</button>
                    )}
                  </div>}
                </div>
              )}
          </div>
        </div>

        {/* 仅回看记录和身份信息，实时聊天直接显示在牌桌。 */}
        <aside className={`side-panel${drawer === "chat" ? " chat-open modal-backdrop bottom-sheet" : ""}`}>
          <div className={drawer === "chat" ? "modal card side-content" : "side-content"}>
          {drawer === "chat" && <button className="btn ghost" onClick={() => setDrawer(null)}>收起聊天</button>}
          <div className="panel-block chat-panel">
            <h3>聊天记录</h3>
            <div className="chat-list" ref={history}>
              {chat.slice(-60).map((m) => (
                <div key={m.id} className={`chat-msg ${m.system ? "system" : ""}`}>
                  <span className="chat-name">{m.name}{m.seat !== null ? `(座位${m.seat + 1})` : ""}：</span>
                  <span className="chat-text">{m.text}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="panel-block info-panel">
            <h3>身份公开情况</h3>
            {round.revealed.length === 0 ? (
              <p className="muted">还没有人打出 ♠A 或 ♠3。</p>
            ) : (
              <ul>
                {round.revealed.map((r) => (
                  <li key={r.seat}>{view.players[r.seat]?.name ?? `座位 ${r.seat + 1}`}：{ROLE_LABEL[r.role]}</li>
                ))}
              </ul>
            )}
            <p className="muted">五张牌从小到大为顺子、同花、三带二、四带一、同花顺。</p>
          </div>
          </div>
        </aside>
      </div>

      <Speech seat={null}/>
      <InteractionLayer key={handKey} players={view.players}/>
      {drawer === 'more' && (
        <div className="modal-backdrop bottom-sheet">
          <div className="modal card" role="dialog" aria-modal="true" aria-label="牌桌详情">
            <h3>第{round.handNo}局 · 积分</h3>
            {view.players.map((p,i)=>p && <p key={i}>{p.name} · {p.score} 分 {p.isBot && '人机'} {view.hostSeat===i && '房主'} {round.revealed.filter(r=>r.seat===i).map(r=>ROLE_LABEL[r.role])}</p>)}
            <div className="btn-row center"><button autoFocus className="btn ghost" onClick={()=>setDrawer(null)}>继续对局</button><button className="btn ghost" onClick={leave}>返回大厅</button></div>
          </div>
        </div>
      )}
      {drawer === "exit" && (
        <div className="modal-backdrop bottom-sheet">
          <div className="modal card" role="alertdialog" aria-modal="true" aria-labelledby="exit-title">
            <h3 id="exit-title">暂离牌桌，返回大厅？</h3>
            <p>房间 {view.roomCode} 不会因此解散。{playerView ? "保留座位，超时按规则托管。房间有效期间可从大厅恢复。" : "可用房间码重新观战。"}</p>
            <div className="btn-row center">
              <button className="btn ghost" autoFocus onClick={() => setDrawer(null)}>留在牌桌</button>
              <button className="btn primary" onClick={() => navigate("/", { replace: true })}>确认返回大厅</button>
            </div>
          </div>
        </div>
      )}
      {/* 贡牌/回牌/独狼声明弹窗 */}
      {sheetOpen && showTributeModal && playerView && (
        <TributeModal cards={displayHand} onOrder={commitOrder} onCollapse={closeSheet} view={playerView} task={task} busy={busy} run={run} selected={selected} toggle={toggleCard} selectedCards={selectedCards} round={round} />
      )}

      {/* 结算面板 */}
      {sheetOpen && hasResult && (
        <SettlementPanel
          onCollapse={closeSheet}
          view={view}
          round={round}
          isHost={!!isHost}
          busy={busy}
          onNext={onReadyNext}
          onLeave={() => void leave()}
        />
      )}

      {notice}
    </div>
  );
}

function TributeModal(props: {
  cards: CardId[];
  onOrder: (next: CardId[]) => void;
  view: PlayerView;
  task: PlayerTask;
  busy: boolean;
  run: (event: string, payload: unknown, okText?: string) => Promise<boolean>;
  selected: Set<CardId>;
  toggle: (id: CardId) => void;
  selectedCards: CardId[];
  round: RoundView;
  onCollapse: () => void;
}) {
  const { view, task, busy, run, selected, toggle, selectedCards, round } = props;
  const returnHand = <HandStrip returning cards={props.cards} selected={selected} first={null}
    arranging={false} dealing={false} canSelect={!busy} canReorder={props.cards.length > 1}
    onOrder={props.onOrder} onTap={toggle}/>;

  if (task.kind === "declareDouble") {
    return (
      <div className="modal-backdrop bottom-sheet">
        <div className="modal card">
          <button className="btn ghost collapse-sheet" onClick={props.onCollapse}>收起</button>
          <h3>声明独狼</h3>
          <p>你是上一局的输家，且本局同时摸到了 <strong>♠A</strong> 和 <strong>♠3</strong>。</p>
          <p className="muted">按规则必须声明“独狼”，本局免贡，由手内拥有 ♦4 的玩家先出。</p>
          <div className="btn-row center">
            <button className="btn primary" disabled={busy} onClick={() => void run("game:declareDouble", {}, "已声明独狼，本局免贡")}>
              声明独狼（免贡）
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (task.kind === "tribute") {
    return (
      <div className="modal-backdrop bottom-sheet">
        <div className="modal card">
          <button className="btn ghost collapse-sheet" onClick={props.onCollapse}>收起</button>
          <h3>贡牌</h3>
          <p>
            请贡出除 <strong>♠A</strong>、<strong>♠3</strong> 外最大的 {task.cards.length} 张牌，投入牌池，由赢家按名次依次挑选：
          </p>
          <div className="played-cards">
            {task.cards.map((c) => {
              const f = cardFace(c);
              return <span key={c} className={`playing-card static ${f.suit === "H" || f.suit === "D" ? "red" : "black"}`}><span className="rank">{f.rank}</span><span className="suit">{SUIT_LABEL[f.suit]}</span></span>;
            })}
          </div>
          <div className="btn-row center">
            <button className="btn primary" disabled={busy} onClick={() => void run("game:tribute", { cards: task.cards }, "已贡牌")}>
              确认贡出
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (task.kind === "pick") {
    const pool = task.pool;
    return (
      <div className="modal-backdrop bottom-sheet">
        <div className="modal card">
          <button className="btn ghost collapse-sheet" onClick={props.onCollapse}>收起</button>
          <h3>收贡挑牌</h3>
          <p>
            你是赢家，按名次依次从牌池挑选 1 张牌（最后一名赢家自动获得剩余牌）：
          </p>
          <div className="played-cards">
            {pool.map((c) => {
              const f = cardFace(c);
              return (
                <button
                  key={c}
                  className={`playing-card ${f.suit === "H" || f.suit === "D" ? "red" : "black"} ${selected.has(c) ? "selected" : ""} clickable`}
                  onClick={() => toggle(c)}
                >
                  <span className="rank">{f.rank}</span><span className="suit">{SUIT_LABEL[f.suit]}</span>
                </button>
              );
            })}
          </div>
          <div className="btn-row center">
            <button
              className="btn primary"
              disabled={busy || selectedCards.length !== 1}
              onClick={() => void run("game:pick", { cards: selectedCards }, "已挑牌")}
            >
              确认挑选（{selectedCards.length}/1）</button>
          </div>
        </div>
      </div>
    );
  }

  if (task.kind === "returnPick") {
    const pool = task.pool;
    return (
      <div className="modal-backdrop bottom-sheet">
        <div className="modal card">
          <button className="btn ghost collapse-sheet" onClick={props.onCollapse}>收起</button>
          <h3>挑选回牌</h3>
          <p>
            赢家已选出 {round.tribute.returnGiveCount} 张回牌，按贡牌大小依次挑选（当前牌池 {pool.length} 张）。</p>
          <div className="played-cards">
            {pool.map((c) => {
              const f = cardFace(c);
              return (
                <button
                  key={c}
                  className={`playing-card ${f.suit === "H" || f.suit === "D" ? "red" : "black"} ${selected.has(c) ? "selected" : ""} clickable`}
                  onClick={() => toggle(c)}
                >
                  <span className="rank">{f.rank}</span><span className="suit">{SUIT_LABEL[f.suit]}</span>
                </button>
              );
            })}
          </div>
          <div className="btn-row center">
            <button
              className="btn primary"
              disabled={busy || selectedCards.length !== 1}
              onClick={() => void run("game:returnPick", { cards: selectedCards }, "已挑选回牌")}
            >
              确认挑选（{selectedCards.length}/1）</button>
          </div>
        </div>
      </div>
    );
  }

  if (task.kind === "returnGive") {
    return (
      <div className="modal-backdrop bottom-sheet">
        <div className="modal card">
          <button className="btn ghost collapse-sheet" onClick={props.onCollapse}>收起</button>
          <h3>选回牌</h3>
          <p>
            请从手牌中选出 <strong>{task.count}</strong> 张作为回牌（不能是 ♠A、♠3）。随后贡牌者按各自贡牌大小依次挑选：
          </p>
          {returnHand}
          <div className="btn-row center">
            <button
              className="btn primary"
              disabled={busy || selectedCards.length !== task.count}
              onClick={() => void run("game:returnGive", { cards: selectedCards }, "已选出回牌")}
            >
              确认选回牌（{selectedCards.length}/{task.count}）</button>
          </div>
        </div>
      </div>
    );
  }

  if (task.kind === "return") {
    return (
      <div className="modal-backdrop bottom-sheet">
        <div className="modal card">
          <button className="btn ghost collapse-sheet" onClick={props.onCollapse}>收起</button>
          <h3>回牌</h3>
          <p>
            你收到了 <strong>{view.players[task.receiver]?.name ?? `座位 ${task.receiver + 1}`}</strong> 的贡牌，请选一张回给对方，不能回 ♠A 或 ♠3。
          </p>
          {returnHand}
          <div className="btn-row center">
            <button
              className="btn primary"
              disabled={busy || selectedCards.length !== 1}
              onClick={() => void run("game:return", { cards: selectedCards }, "已回牌")}
            >
              确认回牌（{selectedCards.length}/1）</button>
          </div>
        </div>
      </div>
    );
  }
  void round;
  return null;
}

function signedScore(value?: number) {
  return value == null ? "—" : value > 0 ? `+${value}` : String(value);
}

function SettlementPanel(props: {
  view: AnyView;
  round: RoundView;
  onCollapse: () => void;
  isHost: boolean;
  busy: boolean;
  onNext: () => Promise<boolean>;
  onLeave: () => void;
}) {
  const { view, round, isHost, busy, onNext, onLeave } = props;
  const r = round.result!;
  const pv = isPlayerView(view) ? view : null;
  const revealed = new Map(round.revealed.map(x => [x.seat, ROLE_LABEL[x.role]]));
  const iWin = pv ? r.winnerSeats.includes(pv.you.seat) : false;
  return (
    <div className="modal-backdrop bottom-sheet">
      <div className="modal card settlement">
        <button className="btn ghost collapse-sheet" onClick={props.onCollapse}>收起</button>
        <h2 className={`outcome ${r.outcome}`}>{OUTCOME_LABEL[r.outcome]}</h2>
        <p className="muted">
          {pv ? (r.outcome === "draw" ? "本局平局" : iWin ? "你方获胜！" : "你方失利") : "观战结算"}
        </p>
        <table className="ranks-table">
          <thead><tr><th>名次</th><th>玩家</th><th>身份</th><th>本局</th><th>累计</th></tr></thead>
          <tbody>
            {r.ranks.map((seat, i) => (
              <tr key={seat} className={r.winnerSeats.includes(seat) ? "win" : ""}>
                <td>第 {i + 1} 名</td>
                <td>{view.players[seat]?.name ?? `座位 ${seat + 1}`}</td>
                <td>{revealed.get(seat) ?? "—"}</td>
                <td>{signedScore(r.deltas?.[seat])}</td>
                <td>{view.players[seat]?.score ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          下一局由本局拿到 ♠A 的玩家洗牌，持有 ♦4 的玩家先出。</p>
        <div className="btn-row center">
          {isHost ? (
            <button className="btn primary" disabled={busy} onClick={() => void onNext()}>再来一局</button>
          ) : (
            <span className="muted">等待房主开始下一局…</span>
          )}
          <button className="btn ghost" disabled={busy} onClick={onLeave}>返回大厅</button>
        </div>
      </div>
    </div>
  );
}
