import { memo, useLayoutEffect, useRef, type CSSProperties, type PointerEvent } from 'react';
import { isKeyCard, SUIT_LABEL, type CardId, type Suit } from '@gx-a3/rules';
import { direction, nearestSlot, reorder, sweep } from './handGesture.js';
import './hand-strip.css';

type Props = {
  cards: CardId[]; selected: Set<CardId>; first: CardId | null;
  arranging: boolean; canSelect: boolean; canReorder: boolean; dealing: boolean; returning?: boolean;
  onSelect?: (next: Set<CardId>) => void; onOrder: (next: CardId[]) => void; onTap: (id: CardId) => void;
};
type Drag = {
  pointer: number; from: number; x: number; y: number; dx: number;
  intent: ReturnType<typeof direction>; canTap: boolean; canSweep: boolean;
  nodes: HTMLButtonElement[]; xs: number[]; frame: number; root: HTMLDivElement;
};
function clear(d: Drag) {
  cancelAnimationFrame(d.frame);
  for (const node of d.nodes) {
    node.style.removeProperty('transform');
    node.classList.remove('moving', 'preview');
  }
  d.root.classList.remove('tracking');
  if (d.root.hasPointerCapture(d.pointer)) d.root.releasePointerCapture(d.pointer);
}
function slot(d: Drag) { return nearestSlot(d.xs, d.xs[d.from]! + d.dx); }

export const HandStrip = memo(function HandStrip({cards, selected, first, arranging, canSelect, canReorder, dealing, returning, onTap, onOrder, onSelect}: Props) {
  const drag = useRef<Drag | null>(null);
  const enabled = canReorder || canSelect;
  const tappable = (id: CardId) => (canSelect || (arranging && canReorder)) && !(returning && isKeyCard(id));
  const key = cards.join(',');
  const cancel = () => {
    const d = drag.current;
    drag.current = null;
    if (d) clear(d);
  };
  useLayoutEffect(() => {
    window.addEventListener('blur',cancel);
    window.addEventListener('resize',cancel);
    document.addEventListener('visibilitychange',cancel);
    return () => {
      window.removeEventListener('blur',cancel);
      window.removeEventListener('resize',cancel);
      document.removeEventListener('visibilitychange',cancel);
      cancel();
    };
  }, [key, canReorder, arranging]);

  // A turn change must not interrupt local sorting or turn a waiting tap into a selection.
  useLayoutEffect(() => {
    const d = drag.current;
    if (!d || d.intent === 'drag') return;
    if (d.intent === 'sweep' || !canReorder) cancel();
    else { d.canTap = false; d.canSweep = false; }
  }, [canSelect, selected, first]);

  function start(e: PointerEvent<HTMLDivElement>) {
    if (!enabled || !e.isPrimary || e.button !== 0 || drag.current) return;
    const root = e.currentTarget;
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    root.classList.remove('is-dealing');
    const nodes = Array.from(root.querySelectorAll('button'));
    const from = nodes.indexOf(button);
    if (from < 0) return;
    root.setPointerCapture(e.pointerId);
    drag.current = {pointer:e.pointerId, x:e.clientX, y:e.clientY, dx:0, intent:'tap', from, nodes,
      canTap:tappable(cards[from]!), canSweep:canSelect && !!onSelect,
      xs:nodes.map(n=>n.getBoundingClientRect().left), frame:0, root};
  }
  function paint(d: Drag) {
    d.frame = 0;
    const to = slot(d);
    const sorting = d.intent === 'drag';
    const preview = sorting ? selected : sweep(cards,selected,d.from,to);
    d.root.classList.add('tracking');
    d.nodes.forEach((el,i)=>{
      const moving = sorting && i === d.from;
      const raised = moving || (!arranging && preview.has(cards[i]!));
      let offset = 0;
      if (moving) offset = Math.max(d.xs[0]!-d.xs[i]!, Math.min(d.dx,d.xs[d.xs.length-1]!-d.xs[i]!));
      else if (sorting && i>d.from && i<=to) offset=d.xs[i-1]!-d.xs[i]!;
      else if (sorting && i<d.from && i>=to) offset=d.xs[i+1]!-d.xs[i]!;
      el.classList.toggle('moving',moving);
      el.classList.toggle('preview',raised);
      el.style.transform=`translate3d(${offset}px,${raised ? -14 : 0}px,0)`;
    });
  }
  function move(e: PointerEvent<HTMLDivElement>, end=false) {
    const d=drag.current;
    if (!d || d.pointer!==e.pointerId) return;
    d.dx=e.clientX-d.x;
    if (d.intent !== 'drag' && d.intent !== 'sweep') {
      d.intent = direction(d.dx, e.clientY - d.y, d.canSweep);
      if (d.intent === 'cancel' || (d.intent === 'drag' && !canReorder)) return cancel();
    }
    if (end) {
      drag.current = null;
      clear(d);
      const id = cards[d.from]!;
      if (d.intent === 'tap' && d.canTap && tappable(id)) onTap(id);
      else if (d.intent === 'drag' && canReorder && slot(d) !== d.from) onOrder(reorder(cards,d.from,slot(d)));
      else if (d.intent === 'sweep' && canSelect) onSelect?.(sweep(cards,selected,d.from,slot(d)));
    } else if ((d.intent === 'drag' || d.intent === 'sweep') && !d.frame) {
      d.frame = requestAnimationFrame(() => paint(d));
    }
  }
  const abort=(e:PointerEvent)=>{if(drag.current?.pointer===e.pointerId) cancel()};
  return <div data-testid={returning ? 'return-hand' : 'my-hand'} aria-label={returning ? '回牌手牌，左右拖动调序' : '手牌，左右拖动调序，上提后横滑连选'} className={'my-hand hand-strip'+(arranging?' sorting':'')+(dealing?' is-dealing':'')}
    style={{'--gaps':Math.max(1,cards.length-1)} as CSSProperties}
    onPointerDown={start} onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)}
    onPointerCancel={abort} onLostPointerCapture={abort} onContextMenu={e=>e.preventDefault()}>
    {cards.map((id,i)=>{
      const suit=id[0] as Suit;
      const rank=id.slice(1);
      const raised=arranging?first===id:selected.has(id);
      const protectedCard = returning && isKeyCard(id);
      return <button key={id} type="button" className={'playing-card '+('HD'.includes(suit)?'red':'black')}
        style={{'--deal-i':i} as CSSProperties} data-card-id={id} data-suit={SUIT_LABEL[suit]} aria-label={SUIT_LABEL[suit]+rank}
        aria-pressed={raised} aria-disabled={!enabled || !!protectedCard} data-protected={protectedCard || undefined}
        title={protectedCard ? "不能回这张牌，可拖动调序" : canReorder ? "左右拖动调序" : undefined} onClick={e=>{if(tappable(id) && e.detail===0 && !drag.current) onTap(id)}}>
        <span className="rank">{rank}</span><span className="suit">{SUIT_LABEL[suit]}</span>
      </button>;
    })}
  </div>;
});
