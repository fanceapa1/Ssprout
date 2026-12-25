/**
 * Where a tip's note goes around its control (ADR 0181), as pure geometry in client (viewport)
 * pixels. No DOM, unit-tested in tip-place.test.ts.
 *
 * A note is only placed when its control is wholly on screen and the note fits inside the
 * viewport on one of the tip's preferred sides; otherwise `placeTip` returns null and the tip waits
 * (it never falls back to a spot off screen or over unrelated content).
 */

export type Side = 'above' | 'below' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface TipSpot extends Box {
  side: Side;
  /** where the note's small pointer stands: on its edge facing the control, level with it */
  point: { x: number; y: number };
}

export const TIP_GAP = 12;
export const TIP_MARGIN = 12;

export const intersects = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The control is wholly inside the viewport (a little slack for hairline overflow). */
export function anchorOnScreen(a: Box, vw: number, vh: number): boolean {
  return a.top >= -1 && a.left >= -1 && a.bottom <= vh + 1 && a.right <= vw + 1 && a.right > a.left && a.bottom > a.top;
}

/**
 * The first preferred side where the note fits on screen and clears `avoid` (other slips, the
 * dock's headings); else null — a note never covers other UI, it waits for room.
 * `container` is the control's slip (the note keeps clear of the whole slip, not only the button).
 */
export function placeTip(
  sides: readonly Side[],
  a: Box,
  container: Box,
  size: { w: number; h: number },
  viewport: { w: number; h: number },
  avoid: readonly Box[] = [],
): TipSpot | null {
  const { w, h } = size;
  const vw = viewport.w;
  const vh = viewport.h;
  if (!anchorOnScreen(a, vw, vh)) return null;
  const cx = (a.left + a.right) / 2;
  const cy = (a.top + a.bottom) / 2;
  const clampX = (x: number) => Math.min(vw - TIP_MARGIN - w, Math.max(TIP_MARGIN, x));
  const clampY = (y: number) => Math.min(vh - TIP_MARGIN - h, Math.max(TIP_MARGIN, y));
  const candidate = (side: Side): Box & { side: Side } => {
    let x = 0;
    let y = 0;
    if (side === 'above') {
      x = clampX(cx - w * 0.7);
      y = Math.min(a.top, container.top) - TIP_GAP - h;
    } else if (side === 'below') {
      x = clampX(cx - w * 0.75);
      y = Math.max(a.bottom, container.bottom) + TIP_GAP;
    } else if (side === 'left') {
      x = Math.min(a.left, container.left) - TIP_GAP * 1.5 - w;
      y = clampY(cy - h / 2);
    } else {
      x = Math.max(a.right, container.right) + TIP_GAP * 1.5;
      y = clampY(cy - h / 2);
    }
    return { side, left: x, top: y, right: x + w, bottom: y + h };
  };
  const fits = (b: Box) =>
    b.left >= TIP_MARGIN - 0.5 && b.top >= TIP_MARGIN - 0.5 && b.right <= vw - TIP_MARGIN + 0.5 && b.bottom <= vh - TIP_MARGIN + 0.5;
  const options = sides.map(candidate);
  const pick = options.find((o) => fits(o) && !avoid.some((r) => intersects(o, r)));
  if (!pick) return null;

  const level = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo + 18), hi - 18);
  const beside = pick.side === 'left' || pick.side === 'right';
  const x = beside ? (pick.side === 'left' ? pick.right : pick.left) : level(cx, pick.left, pick.right);
  const y = beside ? level(cy, pick.top, pick.bottom) : pick.side === 'above' ? pick.bottom : pick.top;
  return { ...pick, point: { x, y } };
}

/**
 * The spots of a message: its row beside the bars, then under them, then above the timer's pale area
 * (`washTop`, which lies over it), then above the timer; in the middle, left, right, at the left edge.
 */
export function placeMessage(size: { w: number; h: number }, viewport: { w: number; h: number }, bars: { top: number; bottom: number }, timerTop: number, avoid: readonly Box[], washTop = timerTop): Box {
  const middle = (viewport.w - size.w) / 2;
  const at = (top: number, left: number): Box => ({ left, top, right: left + size.w, bottom: top + size.h });
  const under = bars.bottom + TIP_MARGIN;
  const rows = [(bars.top + bars.bottom - size.h) / 2, under, Math.min(washTop, timerTop - TIP_MARGIN) - size.h, timerTop - TIP_MARGIN - size.h];
  const spots = rows.flatMap((top) => [middle, viewport.w * 0.25 - size.w / 2, viewport.w * 0.75 - size.w / 2, TIP_MARGIN + 4].map((left) => at(top, left)));
  const fits = (b: Box) => b.left >= TIP_MARGIN && b.right <= viewport.w - TIP_MARGIN && b.top >= 0;
  return spots.find((b) => fits(b) && !avoid.some((a) => intersects(a, b))) ?? at(under, middle);
}
