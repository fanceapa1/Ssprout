/**
 * Where the waterfall garden's water meets the land (PV2): the hand-cut edges of pool and stream, the
 * gravel, the shore stones and the sedge. Data and plain functions, fixed by name; the painters
 * (`paint-pool.ts`, `paint-land.ts`) read them. docs/systems/scenery.md › Waterfall › Painting › Water.
 */
import { createRng } from '../../core/rng';
import { area, createSimplex2D, pointInPolygon, smoothPolygon, stoneShape } from '../../paint';
import type { Pt } from '../../render/viewport';
import { lineAt, pondEdges, waterEdge } from '../../scene/paint-pond';
import { POOL, ROCKS, STREAM, STREAM_LINE } from './geometry';
import { WATERFALL_SLOTS } from './slots';

const noise = createSimplex2D(createRng('waterfall-shore-noise'));
export const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const POOL_EDGE: readonly Pt[] = waterEdge(POOL);
export const STREAM_EDGE: readonly Pt[] = waterEdge(smoothPolygon(STREAM, 2));
const { back, front } = pondEdges(POOL);
/** y of the pool's far edge (the cliff's foot) and of its near edge, at x. */
export const poolBack = (x: number): number => lineAt(back, x);
export const poolFront = (x: number): number => lineAt(front, x);
export const inWater = (q: Pt): boolean => (q.y < 1010 && pointInPolygon(q, POOL_EDGE)) || pointInPolygon(q, STREAM_EDGE);

/** A point of the shore with its outward direction. */
export interface ShorePoint extends Pt {
  nx: number;
  ny: number;
}

/** Whether the cliff itself stands in the water here: no bank, no stones. */
const atCliff = (q: Pt): boolean => q.x > 466 && q.x < 916 && q.y < 660;

function shoreOf(edge: readonly Pt[], other: readonly Pt[]): ShorePoint[] {
  const n = edge.length;
  const sign = area(edge) > 0 ? 1 : -1;
  return edge.flatMap((q, i) => {
    const a = edge[(i + n - 4) % n]!;
    const b = edge[(i + 4) % n]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    if (q.y > 1012 || atCliff(q) || pointInPolygon(q, other)) return [];
    return [{ x: q.x, y: q.y, nx: ((b.y - a.y) / l) * sign, ny: (-(b.x - a.x) / l) * sign }];
  });
}
export const POOL_SHORE: readonly ShorePoint[] = shoreOf(POOL_EDGE, STREAM_EDGE);
export const STREAM_SHORE: readonly ShorePoint[] = shoreOf(STREAM_EDGE, POOL_EDGE);

/** Gravel thrown up by the water: where the trail arrives, and inside the stream's bend. */
export const GRAVEL: readonly (readonly [cx: number, cy: number, rx: number, ry: number])[] = [
  [664, 754, 124, 26],
  [1118, 868, 46, 34],
  [1146, 1004, 34, 30],
];
export function gravelAt(x: number, y: number): number {
  let v = 0;
  for (const [cx, cy, rx, ry] of GRAVEL) {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry) + 0.24 * noise(x / 24, y / 14);
    v = Math.max(v, smooth(1.1, 0.62, d));
  }
  return v;
}

/** A stone at the water's edge: base centre, like `ROCKS`. */
export interface ShoreStone {
  x: number;
  y: number;
  w: number;
  h: number;
  outline: readonly Pt[];
  /** 1 stands in the water, 0 on the bank */
  wet: number;
}

const clearOf = (x: number, y: number, w: number): boolean =>
  WATERFALL_SLOTS.every((s) => Math.hypot(s.x - x, (s.y - y) * 1.5) > 13 + w * 0.7) &&
  ROCKS.every((r) => Math.abs(r.x - x) > r.w * 0.47 + w * 0.3 || y < r.y - r.h * 0.9 || y > r.y + r.h * 0.2 + w * 0.3);

/** The stones along one shore, in clusters of uneven size, far to near. */
function stonesAlong(shore: readonly ShorePoint[], name: string): ShoreStone[] {
  const rng = createRng(`waterfall-stones-${name}`);
  const out: ShoreStone[] = [];
  for (let i = 0; i < shore.length; i++) {
    const q = shore[i]!;
    const cluster = noise(q.x / 52, q.y / 38 + 5);
    const [chance, size, off, turn] = [rng.next(), rng.next(), rng.range(-0.55, 1), rng.range(0.42, 0.62)];
    if (chance > 0.24 + 0.42 * cluster) continue;
    const near = 0.7 + 0.75 * smooth(610, 960, q.y);
    const w = (7 + 27 * size ** 2.4) * near;
    const reach = off * w * 0.45;
    const x = q.x + q.nx * reach;
    const y = q.y + q.ny * reach + w * 0.12;
    if (!clearOf(x, y, w) || out.some((o) => Math.abs(o.x - x) < (o.w + w) * 0.36 && Math.abs(o.y - y) < (o.h + w * turn) * 0.45)) continue;
    out.push({ x, y, w, h: w * turn, outline: stoneShape(x, y, w, w * turn, rng.fork(`s${i}`)), wet: smooth(0.5, -0.2, off) });
  }
  return out.sort((a, b) => a.y - b.y);
}
export const POOL_STONES: readonly ShoreStone[] = stonesAlong(POOL_SHORE, 'pool');
export const STREAM_STONES: readonly ShoreStone[] = stonesAlong(STREAM_SHORE, 'stream');

/** Sedge at the water's edge, clear of the slots: foot and height. */
export const POOL_SEDGE: readonly { x: number; y: number; h: number }[] = [
  { x: 962, y: 640, h: 17 }, { x: 1008, y: 676, h: 18 }, { x: 478, y: 726, h: 22 }, { x: 560, y: 738, h: 19 },
  { x: 800, y: 757, h: 22 }, { x: 830, y: 756, h: 16 }, { x: 928, y: 744, h: 21 },
];
export const STREAM_SEDGE: readonly { x: number; y: number; h: number }[] = [
  { x: 1078, y: 737, h: 20 }, { x: 1066, y: 786, h: 21 }, { x: 1150, y: 768, h: 22 }, { x: 1230, y: 836, h: 26 },
  { x: 1140, y: 836, h: 22 }, { x: 1212, y: 900, h: 25 }, { x: 1056, y: 932, h: 28 }, { x: 1036, y: 964, h: 24 }, { x: 1150, y: 978, h: 27 },
];

/** A point of the stream: `s` along its centre line (0 at the pool … 8), `side` across it (-1 left bank … 1 right). */
export function streamAt(s: number, side: number): Pt {
  const last = STREAM_LINE.length - 1;
  const held = Math.max(0, Math.min(last - 1e-6, s));
  const i = Math.floor(held);
  const f = held - i;
  const at = (k: number) => STREAM_LINE[Math.max(0, Math.min(last, k))]!;
  // a curve through the points, so the flow has no corners
  const cubic = (p0: number, p1: number, p2: number, p3: number) => p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
  const slope = (p0: number, p1: number, p2: number, p3: number) => 0.5 * (p2 - p0) + f * (2 * p0 - 5 * p1 + 4 * p2 - p3) + 1.5 * f * f * (3 * (p1 - p2) + p3 - p0);
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const [dx, dy] = [slope(a.x, b.x, c.x, d.x), slope(a.y, b.y, c.y, d.y)];
  const l = Math.hypot(dx, dy) || 1;
  const half = b.half + (c.half - b.half) * f;
  return { x: cubic(a.x, b.x, c.x, d.x) + (dy / l) * side * -half, y: cubic(a.y, b.y, c.y, d.y) + (dx / l) * side * half };
}
