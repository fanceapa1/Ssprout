import type { LayoutMode } from '../shell/layout';

/**
 * The pale area behind the timer (docs/systems/ui.md › The timer block): dense under all of the text, then a soft edge.
 * The only place with its shape: `timer.ts` hands it to the stylesheet, `focus-frame.ts` keeps the plant out of it.
 */
export const WASH_DENSE = 0.96;
/** the soft edge: how far out (1: its end), and the share of the density left there */
export const WASH_FADE: readonly (readonly [at: number, share: number])[] = [
  [0, 1],
  [0.2, 0.86],
  [0.4, 0.54],
  [0.6, 0.24],
  [0.8, 0.07],
  [1, 0],
];
export interface Reach {
  /** CSS px from the text to the end of the soft edge; a phone's wash is as wide as the window */
  x: number;
  y: number;
}
const REACH: Record<LayoutMode, Reach> = { desk: { x: 170, y: 140 }, phone: { x: Infinity, y: 72 }, rail: { x: 84, y: 64 } };
/** a break is a large blue corner: the garden is seen whole then */
const BREAK_REACH: Record<LayoutMode, Reach> = { desk: { x: 230, y: 170 }, phone: REACH.phone, rail: { x: 130, y: 100 } };

export const washReach = (mode: LayoutMode, look = 'plain'): Reach => (look === 'break' ? BREAK_REACH : REACH)[mode];

function share(d: number): number {
  for (let i = 1; i < WASH_FADE.length; i++) {
    const [d1, s1] = WASH_FADE[i]!;
    const [d0, s0] = WASH_FADE[i - 1]!;
    if (d <= d1) return s0 + ((s1 - s0) * (Math.max(d, 0) - d0)) / (d1 - d0);
  }
  return 0;
}

/** Opacity `right` px beside and `up` px above the text's top right corner (negative: within the text). */
export function washAt(reach: Reach, right: number, up: number): number {
  return WASH_DENSE * share(right / reach.x) * share(up / reach.y);
}

/** How far from the text, as a share of the reach, the wash is down to `opacity`. */
export function washDown(opacity: number): number {
  const left = opacity / WASH_DENSE;
  const i = WASH_FADE.findIndex(([, s]) => s <= left);
  const [d1, s1] = WASH_FADE[i]!;
  const [d0, s0] = WASH_FADE[i - 1]!;
  return d0 + ((s0 - left) * (d1 - d0)) / (s0 - s1);
}

/** The same as a CSS mask, for a box whose right and top edges are the wash's ends. */
export function washMask({ x, y }: Reach): string {
  const edge = (to: string, px: number): string =>
    `linear-gradient(to ${to}, ${[...WASH_FADE].reverse().map(([d, s]) => `rgb(0 0 0 / ${+(s * WASH_DENSE ** 0.5).toFixed(4)}) ${+((1 - d) * px).toFixed(1)}px`).join(', ')})`;
  return x === Infinity ? `${edge('bottom', y)}, linear-gradient(rgb(0 0 0 / ${+(WASH_DENSE ** 0.5).toFixed(4)}) 0 0)` : `${edge('left', x)}, ${edge('bottom', y)}`;
}
