import type { WidgetPhase, WidgetTimeline } from './contract';

/**
 * The tab's icon (docs/research/ui-revamp.md §11): one shape per state, so the states stay apart at
 * 16 px without colour. A disc that fills like a clock (focus), a drop (break), two bars (paused),
 * a sprout on a disc (done), a ring (a planned session is due), the sprout alone (idle).
 */

/** the grid the shapes are drawn on */
export const FAVICON_SIZE = 32;
/** Pixels of the PNG a tab gets: the grid at 2×, sharp on a 2× screen and scaled down for 16 px tabs. */
export const FAVICON_RENDER_PX = 64;
/** Steps of the clock: one redraw per step at most. */
export const FAVICON_STEPS = 48;

export type FaviconModel = { kind: 'focus'; step: number } | { kind: 'break' | 'paused' | 'done' | 'due' | 'idle' };

export interface FaviconInput {
  phase: WidgetPhase;
  timeline: Pick<WidgetTimeline, 'progress'> | null;
  /** a session finished and nobody has looked yet */
  done?: boolean;
  /** a planned session's time has come */
  due?: boolean;
}

export function faviconModel(input: FaviconInput): FaviconModel {
  if (input.phase === 'focus') {
    const raw = input.timeline?.progress ?? 0;
    const p = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
    return { kind: 'focus', step: Math.floor(p * FAVICON_STEPS) };
  }
  if (input.phase !== 'idle') return { kind: input.phase };
  return { kind: input.done ? 'done' : input.due ? 'due' : 'idle' };
}

/** Stable identity of a model (redraw only when it changes). */
export const faviconKey = (m: FaviconModel): string => (m.kind === 'focus' ? `focus${m.step}` : m.kind);

/** The theme's day colours: a tab strip does not follow the garden's light. */
export const FAVICON_COLOURS = { leaf: '#2e6143', pale: '#82ab83', water: '#1c5f73', stone: '#5c645e', white: '#ffffff' } as const;

type Ctx = CanvasRenderingContext2D;
type P = readonly [x: number, y: number];

const cubic = ([p0, p1, p2, p3]: readonly [P, P, P, P], n = 10): P[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    const at = (k: 0 | 1) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k];
    return [at(0), at(1)] as const;
  });

/** Points on a circle, clockwise from `from` to `to` in turns (0 = twelve o'clock). */
const arc = (cx: number, cy: number, r: number, from = 0, to = 1): P[] => {
  const n = Math.max(2, Math.ceil(48 * (to - from)));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (from + ((to - from) * i) / n) * Math.PI * 2;
    return [cx + Math.sin(a) * r, cy - Math.cos(a) * r] as const;
  });
};

const box = (x: number, y: number, w: number, h: number): P[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** A point over the top of a circle (the arc runs the long way round, below). */
const DROP: P[] = [
  ...cubic([[16, 6], [18.6, 9.6], [21.2, 13], [22, 16.4]]),
  ...arc(16, 18.4, 6.3, 0.2, 0.8),
  ...cubic([[10, 16.4], [10.8, 13], [13.4, 9.6], [16, 6]]),
];

/** The line icon's leaves, filled, about the sprout's own middle (16 units wide, 16.5 high with the stem). */
const LEAVES: P[][] = [
  [...cubic([[0, 0.4], [0, -4.2], [-3.5, -6.8], [-8, -6.8]]), ...cubic([[-8, -6.8], [-8, -2.2], [-5, 0.4], [0, 0.4]])],
  [...cubic([[0, -1.6], [0, -5.7], [3, -8.2], [8, -8.2]]), ...cubic([[8, -8.2], [8, -3.7], [4.5, -1.6], [0, -1.6]])],
];

/** Paint the icon into a `size` × `size` area at the context's origin. */
export function drawFavicon(ctx: Ctx, m: FaviconModel, size = FAVICON_SIZE): void {
  const C = FAVICON_COLOURS;
  const trace = (pts: readonly P[]) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  const fill = (pts: readonly P[], colour: string) => {
    trace(pts);
    ctx.fillStyle = colour;
    ctx.fill();
  };
  const disc = (r: number, colour: string) => fill(arc(16, 16, r), colour);
  const sprout = (k: number, colour: string, rim = 0) => {
    // the stem is two whole pixels of a 16 px tab at any scale
    const parts = [...LEAVES, box(-2 / k, -2.4, 4 / k, 10.7)].map((part) => part.map(([x, y]) => [16 + x * k, 16 + y * k] as const));
    if (rim > 0) {
      ctx.strokeStyle = C.white;
      ctx.lineWidth = rim * 2;
      for (const part of parts) {
        trace(part);
        ctx.stroke();
      }
    }
    for (const part of parts) fill(part, colour);
  };

  ctx.save();
  ctx.scale(size / FAVICON_SIZE, size / FAVICON_SIZE);
  ctx.lineJoin = 'round';
  if (m.kind === 'idle') {
    sprout(1.6, C.leaf, 2);
    ctx.restore();
    return;
  }
  disc(16, C.white); // the two-pixel rim, for dark tab strips
  switch (m.kind) {
    case 'focus': {
      disc(14, C.pale);
      // never empty: from the first second it reads as a clock's hand
      const part = Math.max(1 / 24, Math.min(1, m.step / FAVICON_STEPS));
      fill(part >= 1 ? arc(16, 16, 14) : [[16, 16], ...arc(16, 16, 14, 0, part)], C.leaf);
      break;
    }
    case 'break':
      disc(14, C.water);
      fill(DROP, C.white);
      break;
    case 'paused':
      disc(14, C.stone);
      fill(box(10, 9, 4, 14), C.white);
      fill(box(18, 9, 4, 14), C.white);
      break;
    case 'done':
      disc(14, C.leaf);
      sprout(1.1, C.white);
      break;
    case 'due':
      disc(14, C.leaf);
      disc(8.5, C.white);
  }
  ctx.restore();
}

/** Render a model to a PNG data URL (needs a DOM canvas). */
export function faviconDataUrl(doc: Document, m: FaviconModel, size = FAVICON_RENDER_PX): string {
  const canvas = doc.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  // read back at once: a CPU canvas does not wait for the garden's GPU work
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  drawFavicon(ctx, m, size);
  return canvas.toDataURL('image/png');
}
