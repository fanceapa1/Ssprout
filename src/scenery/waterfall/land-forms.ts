/**
 * The waterfall garden's ground as a solid (PV2): where its wet moss banks rise, how much light falls
 * at a point, where the trail runs. Data and plain functions, lit from the upper right; `paint-land.ts`
 * paints from them. docs/systems/scenery.md › Waterfall › Painting › The ground.
 */
import { createRng } from '../../core/rng';
import { createSimplex2D } from '../../paint';
import type { Mound } from '../../scene/ground-forms';
import type { TuftSpec } from '../../scene/layout';
import { TRAIL } from './geometry';
import { WATERFALL_SLOTS } from './slots';
import { POOL_EDGE, STREAM_EDGE, gravelAt, smooth } from './water-form';

/** Top of the painted ground: the far meadow under the ridge, world y. */
export const LAND_TOP = 436;

/** Far to near. The left bank under the cliff, the tongue between trail and stream, the right bank rising to the far meadow. */
export const BANKS: readonly Mound[] = [
  { x: 1240, y: 462, rx: 260, drop: 8, fall: 24, k: 0.45 },
  { x: 1500, y: 478, rx: 260, drop: 12, fall: 34, k: 0.6 },
  { x: 1150, y: 516, rx: 230, drop: 16, fall: 44, k: 0.75 },
  { x: 1440, y: 546, rx: 280, drop: 20, fall: 56, k: 0.85 },
  { x: 1150, y: 590, rx: 210, drop: 26, fall: 64, k: 0.9 },
  { x: 1470, y: 650, rx: 260, drop: 32, fall: 84, k: 0.85 },
  { x: 1230, y: 686, rx: 220, drop: 32, fall: 76, k: 0.9 },
  { x: 180, y: 676, rx: 340, drop: 12, fall: 50, k: 0.6 },
  { x: 1400, y: 762, rx: 260, drop: 36, fall: 96, k: 0.95 },
  { x: 330, y: 752, rx: 260, drop: 30, fall: 86, k: 0.95 },
  { x: 70, y: 780, rx: 260, drop: 34, fall: 100, k: 0.75 },
  { x: 900, y: 786, rx: 190, drop: 26, fall: 76, k: 0.95 },
  { x: 1530, y: 836, rx: 280, drop: 42, fall: 120, k: 0.8 },
  { x: 440, y: 838, rx: 230, drop: 38, fall: 100, k: 0.9 },
  { x: 950, y: 866, rx: 180, drop: 36, fall: 96, k: 0.9 },
  { x: 1370, y: 888, rx: 220, drop: 44, fall: 110, k: 0.85 },
  { x: 180, y: 890, rx: 330, drop: 48, fall: 130, k: 0.8 },
  { x: 870, y: 940, rx: 190, drop: 40, fall: 110, k: 0.8 },
];

const noise = createSimplex2D(createRng('waterfall-ground'));
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 0 far (under the ridge) … 1 near (the bottom of the sheet). */
export const nearness = (y: number): number => clamp01((y - LAND_TOP) / (980 - LAND_TOP));

/** The ground's upper edge: the far meadow right of the cliff, hidden behind the cliff's foot left of it. */
export const lipAt = (x: number): number => LAND_TOP + 146 * smooth(1012, 930, x) + 6 * noise(x / 210, 3) + 2.4 * noise(x / 50, 9) + noise(x / 13, 5);

/** A bank's crest at world x (hand-cut: it wanders). */
export function crestAt(m: Mound, x: number): number {
  const u = (x - m.x) / m.rx;
  return m.y + m.drop * u * u + (3.4 * noise(x / 46, m.y) + 1.4 * noise(x / 13, m.y + 9)) * (0.5 + nearness(m.y));
}

/** How far a point lies from pool or stream (0 at the edge and in the water, up to 60), read off a coarse grid. */
const CELL = 10;
const GRID = { x: -20, y: 580, w: 166, h: 45 };
let grid: Float32Array | null = null;
function distances(): Float32Array {
  if (grid) return grid;
  const edge = [...POOL_EDGE, ...STREAM_EDGE].filter((_, i) => i % 3 === 0);
  grid = new Float32Array(GRID.w * GRID.h);
  for (let j = 0; j < GRID.h; j++) {
    for (let i = 0; i < GRID.w; i++) {
      const [x, y] = [GRID.x + i * CELL, GRID.y + j * CELL];
      let d = 60;
      for (const q of edge) d = Math.min(d, Math.hypot(q.x - x, (q.y - y) * 1.35));
      grid[j * GRID.w + i] = d;
    }
  }
  return grid;
}
export function waterDist(x: number, y: number): number {
  const [gx, gy] = [(x - GRID.x) / CELL, (y - GRID.y) / CELL];
  const [i, j] = [Math.floor(gx), Math.floor(gy)];
  if (i < 0 || j < 0 || i >= GRID.w - 1 || j >= GRID.h - 1) return 60;
  const g = distances();
  const [u, v, o] = [gx - i, gy - j, j * GRID.w + i];
  return (g[o]! * (1 - u) + g[o + 1]! * u) * (1 - v) + (g[o + GRID.w]! * (1 - u) + g[o + GRID.w + 1]! * u) * v;
}

/** How much light the moss holds at (x, y): 0 in a wet hollow … 1 on a crest turned to the sun. */
export function lightAt(x: number, y: number): number {
  let v = 0.54 + 0.11 * noise(x / 210, y / 80) + 0.06 * noise(x / 60 + 7, y / 24);
  for (const m of BANKS) {
    const u = (x - m.x) / m.rx;
    if (Math.abs(u) >= 1) continue;
    const d = y - crestAt(m, x);
    if (d > m.fall * 1.6 || d < -m.fall) continue;
    // both ends lost, the crest found and lost along its length
    const k = m.k * (1 - u ** 4) ** 2 * (0.72 + 0.5 * noise((x - d * 2.4) / 95, m.y + 67 + d / 60));
    // found in places, lost in others: how soft the edge between sun and hollow is
    const soft = 2.5 + 10 * (0.5 + 0.5 * noise(x / 80, m.y + 31)) * (0.5 + nearness(m.y));
    v += k * smooth(-soft, soft, d) * (0.36 * Math.exp((-Math.max(0, d) / m.fall) * 2.6) - 0.3 * smooth(0.45, 0.95, d / m.fall) * smooth(1.6, 1, d / m.fall) - 0.1 * smooth(0, 0.8, -u));
    v -= k * smooth(soft, -soft, d) * 0.6 * Math.exp((Math.min(0, d) / m.fall) * 3.4);
  }
  // the cliff's foot stands in shade, and the soil is darker where the water keeps it wet
  v -= 0.26 * smooth(700, 640, y) * smooth(520, 440, x);
  v -= 0.24 * smooth(120, 0, Math.hypot(x - 1010, (y - 585) * 1.6));
  v -= 0.16 * smooth(34, 4, waterDist(x, y));
  return clamp01(v);
}

/** 1 where a plant may stand: fewer and softer marks there, so that it reads. */
export function calmAt(x: number, y: number): number {
  let v = 0;
  for (const s of WATERFALL_SLOTS) {
    if (s.y < LAND_TOP || Math.abs(s.x - x) > 90 || Math.abs(s.y - y) > 60) continue;
    v = Math.max(v, 1 - Math.hypot(s.x - x, (s.y - 6 - y) * 1.8) / (58 * s.scale));
  }
  return clamp01(v * 1.6);
}

/** 1 on the trodden trail and the gravel, 0 on the moss, ragged between them. */
export function bareAt(x: number, y: number): number {
  const gravel = 0.62 * gravelAt(x, y);
  if (y < 740) return gravel;
  const s = TRAIL;
  let i = 0;
  while (i < s.length - 2 && s[i + 1]!.y > y) i++;
  const [a, b] = [s[i]!, s[i + 1]!];
  const t = Math.max(-0.6, Math.min(1.6, (y - a.y) / (b.y - a.y)));
  // less swing than the stones themselves
  const cx = 668 + (a.x + (b.x - a.x) * t - 668) * 0.7;
  const w = (a.rx + (b.rx - a.rx) * t) * 1.1 + 5;
  const d = Math.abs(x - cx) + (14 * noise(x / 32, y / 20) + 7 * noise(x / 11, y / 8)) * (0.6 + 0.5 * nearness(y));
  return Math.max(gravel, smooth(w + 8, w - 8, d) * smooth(740, 752, y));
}

/** Grass tufts along the banks, clear of the slots, the trail and the water. */
export const TUFTS: readonly TuftSpec[] = [
  { x: 1090, y: 566, h: 17 }, { x: 1216, y: 600, h: 18 }, { x: 1440, y: 618, h: 21 }, { x: 1120, y: 660, h: 20 }, { x: 1254, y: 648, h: 17 },
  { x: 1452, y: 704, h: 26 }, { x: 1190, y: 716, h: 24 }, { x: 60, y: 716, h: 24 }, { x: 392, y: 702, h: 24 }, { x: 268, y: 758, h: 28 },
  { x: 1310, y: 838, h: 32 }, { x: 434, y: 800, h: 30 }, { x: 222, y: 838, h: 34 }, { x: 1010, y: 862, h: 32 }, { x: 836, y: 826, h: 28 },
  { x: 1440, y: 930, h: 40 }, { x: 378, y: 898, h: 38 }, { x: 60, y: 912, h: 38 }, { x: 990, y: 930, h: 34 }, { x: 1556, y: 884, h: 38 },
];

/** Stones left lying in the moss, mostly buried: base centre and width. */
export const FIELD_STONES: readonly { x: number; y: number; w: number }[] = [
  { x: 1196, y: 566, w: 20 }, { x: 1476, y: 660, w: 34 }, { x: 1448, y: 667, w: 14 }, { x: 1086, y: 622, w: 21 }, { x: 1500, y: 772, w: 26 },
  { x: 1296, y: 950, w: 42 }, { x: 110, y: 712, w: 34 }, { x: 142, y: 720, w: 13 }, { x: 276, y: 812, w: 38 }, { x: 420, y: 950, w: 46 }, { x: 984, y: 888, w: 24 },
];

/** Thickets on the far banks: the middle of the foot, width, height. */
export const THICKETS: readonly { x: number; y: number; w: number; h: number }[] = [
  { x: 1086, y: 500, w: 66, h: 25 }, { x: 1246, y: 506, w: 78, h: 27 }, { x: 1312, y: 514, w: 46, h: 16 }, { x: 1452, y: 526, w: 96, h: 33 }, { x: 1540, y: 520, w: 84, h: 41 }, { x: 1590, y: 600, w: 76, h: 38 },
];
