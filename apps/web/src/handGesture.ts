// Lock the first deliberate direction. A horizontal drag always moves a card;
// only an upward start can enter range selection on a playable hand.
export function direction(dx: number, dy: number, canSweep = true) {
  if (Math.hypot(dx, dy) < 8) return 'tap';
  if (Math.abs(dx) >= 8 && (!canSweep || -dy <= Math.abs(dx) * 1.4)) return 'drag';
  if (canSweep && dy <= -14) return 'sweep';
  if (dy >= 8) return 'cancel';
  return 'pending';
}

// The slot positions are frozen at pointerdown, even when neighbours move visually.
export function nearestSlot(xs: number[], x: number) {
  return xs.reduce((best, pos, i) => Math.abs(pos - x) < Math.abs(xs[best]! - x) ? i : best, 0);
}
export function reorder<T>(cards: T[], from: number, to: number) {
  const next = cards.slice();
  next.splice(to, 0, next.splice(from, 1)[0]!);
  return next;
}
export function sweep<T>(cards: T[], selected: Set<T>, from: number, to: number) {
  const next = new Set(selected);
  const remove = selected.has(cards[from]!);
  for (let i = Math.min(from,to); i <= Math.max(from,to); i++) {
    if (remove) next.delete(cards[i]!); else next.add(cards[i]!);
  }
  return next;
}
