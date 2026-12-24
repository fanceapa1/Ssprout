/**
 * The waterfall cliff's form (AW1): jointed volcanic rock as columns of blocks. Joints run down the
 * face, beds cross it (three each side are the ledges) and every block stands out or sits back by
 * its own depth; the painter shades from that. Fixed by name. docs/systems/scenery.md › Waterfall › Painting.
 */
import { createRng } from '../../core/rng';
import { createSimplex2D } from '../../paint';
import type { Pt } from '../../render/viewport';
import { CLIFF, LEDGES, skylineAt, type Ledge } from './layout';

/** The face's noise, fixed by name. */
export const ROCK_NOISE = createSimplex2D(createRng('waterfall-cliff-noise'));
/** The same, 0..1. */
export const noise01 = (x: number, y: number): number => 0.5 + 0.5 * ROCK_NOISE(x, y);

/** Broken-rock noise, 0..1: straight runs between uneven knots one unit apart, where `noise01` would undulate. */
export function facet(t: number, seed: number): number {
  const i = Math.floor(t);
  const knot = (k: number) => noise01(k * 1.73, seed * 3.1 + 11);
  const u = Math.min(1, (t - i) * (1 + 2 * knot(i + 500)));
  return knot(i) + (knot(i + 1) - knot(i)) * u;
}

/** The gorge glimpse's lower edge (the rock in front of it): down to the lip and up the buttress. */
export const GORGE_FLOOR: readonly Pt[] = [
  { x: 540, y: 268 },
  { x: 566, y: 296 },
  { x: 612, y: 291 },
  { x: 658, y: 296 },
  { x: 690, y: 258 },
];

/** The cliff's face with the notch cut down to the lip, so the gorge shows through it. */
export function cliffBody(): Pt[] {
  const inNotch = (q: Pt) => q.x > 530 && q.x < 700 && q.y < 300;
  const first = CLIFF.findIndex(inNotch);
  return CLIFF.flatMap((q, i) => (i === first ? [...GORGE_FLOOR] : inNotch(q) ? [] : [q]));
}

/** The buttress right of the falls, skyline to foot. */
export function buttressShape(): Pt[] {
  const end = CLIFF.findIndex((c) => c.x === 1010) + 1;
  const top = CLIFF.slice(0, end).filter((q) => q.x >= 700);
  const foot = CLIFF.slice(end).filter((q) => q.x >= 690);
  return [{ x: 690, y: 258 }, ...top, ...foot, { x: 690, y: 600 }, { x: 676, y: 420 }];
}

/** The rock's top edge at x: the skyline, or the notch's floor. */
export function rimAt(x: number): number {
  const f = GORGE_FLOOR;
  if (x <= f[0]!.x || x >= f[4]!.x) return skylineAt(x);
  const i = f.findIndex((q) => q.x >= x);
  const [a, b] = [f[i - 1]!, f[i]!];
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

/** The cliff's foot line, right end → left end. */
const FOOT: readonly Pt[] = CLIFF.slice(CLIFF.findIndex((q) => q.x === 1010) + 1).filter((q) => q.y > 440);

/** The rock's foot at x (the flank's right edge past its foot). */
export function footAt(x: number): number {
  for (let i = 1; i < FOOT.length; i++) {
    const [a, b] = [FOOT[i - 1]!, FOOT[i]!];
    if (x <= a.x && x >= b.x) return b.x === a.x ? b.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return x > 1000 ? 460 : 644;
}

/** A ledge's line at x, run on past its ends. */
export function ledgeLine(l: Ledge, x: number): number {
  const [a, b] = l.edge;
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

export interface Joint {
  x: number;
  lean: number;
  seed: number;
  /** 0 a hairline … 1 a cleft that splits the face */
  weight: number;
  /** offsets every `KINK` units down from `RIM_TOP`: rock breaks in straight runs, not in waves */
  kinks: readonly number[];
}

const RIM_TOP = 190;
const KINK = 23;

/** A joint's x at height y: nearly plumb, in straight runs that change direction. */
export function jointAt(j: Joint, y: number): number {
  const t = Math.max(0, (y - RIM_TOP) / KINK);
  const i = Math.min(j.kinks.length - 2, Math.floor(t));
  const k = j.kinks[i]! + (j.kinks[i + 1]! - j.kinks[i]!) * Math.min(1, t - i);
  return j.x + j.lean * (y - 430) + k + ROCK_NOISE(y / 5, j.seed) * 0.35;
}

/** A bed's top line; `ledge` when it carries one (exact along it), `thick` its slab's height there. */
export interface Bed {
  at: (x: number) => number;
  ledge?: Ledge;
}

export interface Row {
  y0: (x: number) => number;
  y1: (x: number) => number;
  /** how far the block stands out of the face, 0..1 */
  depth: number;
  /** a ledge's hard slab */
  slab: boolean;
  /** the stone's own tone, 0 warm … 1 cool */
  tone: number;
}

export interface Column {
  a: Joint;
  b: Joint;
  rows: Row[];
}

export interface Face {
  joints: Joint[];
  columns: Column[];
}

const near = (x: number, l: Ledge): number => Math.min(1, Math.max(0, l.edge[0].x - x, x - l.edge[1].x) / 46);

/** A bed through a ledge, wandering only past the ledge's ends; or a plain bed of its own. */
function bedOf(l: Ledge | null, y = 0, slope = 0, seed = y): Bed {
  if (!l) return { at: (x) => y + slope * (x - (x > 620 ? 760 : 380)) + ROCK_NOISE(x / 60, seed) * 5 + ROCK_NOISE(x / 15, seed + 3) * 1.2 };
  return { ledge: l, at: (x) => ledgeLine(l, x) + near(x, l) * (ROCK_NOISE(x / 70, l.edge[0].y) * 8 + ROCK_NOISE(x / 14, l.edge[0].y + 3) * 1.4) };
}

function face(name: string, xs: readonly number[], beds: readonly Bed[]): Face {
  const rng = createRng(`waterfall-face-${name}`);
  const joints = xs.map((x) => {
    // it holds its line for a while, then steps aside
    let at = 0;
    const kinks = Array.from({ length: 22 }, () => (at = rng.chance(0.45) ? at + rng.range(-0.6, 0.6) : Math.max(-4.5, Math.min(4.5, at + rng.range(-4, 4)))));
    return { x, lean: rng.range(-0.05, 0.05), seed: rng.range(0, 100), weight: rng.chance(0.3) ? rng.range(0.8, 1) : rng.range(0.1, 0.55), kinks };
  });
  const columns: Column[] = [];
  for (let i = 0; i + 1 < joints.length; i++) {
    const [a, b] = [joints[i]!, joints[i + 1]!];
    const m = (a.x + b.x) / 2;
    const cuts: { at: (x: number) => number; slab: boolean }[] = [];
    for (const bed of beds) {
      const l = bed.ledge;
      if (l && m > l.edge[0].x - 4 && m < l.edge[1].x + 4) {
        cuts.push({ at: bed.at, slab: true }, { at: (x) => bed.at(x) + 15 * l.scale, slab: false });
        continue;
      }
      if (rng.chance(l ? 0.45 : 0.5)) continue;
      const jog = rng.range(-16, 16);
      const y = bed.at(m) + jog;
      const last = cuts.at(-1);
      if (y < rimAt(m) + 16 || y > footAt(m) - 14 || (last && y - last.at(m) < 14)) continue;
      cuts.push({ at: (x) => bed.at(x) + jog, slab: false });
    }
    const rows: Row[] = [];
    // depths go in broad masses, so blocks gather into buttresses and recesses
    const mass = (y: number) => 0.46 + 0.42 * ROCK_NOISE(m / 95, y / 150) + 0.12 * ROCK_NOISE(m / 40, 7);
    const add = (y0: Row['y0'], y1: Row['y1'], slab: boolean) =>
      rows.push({ y0, y1, slab, depth: slab ? 0.95 : Math.min(0.88, Math.max(0.06, mass((y0(m) + y1(m)) / 2) + rng.range(-0.16, 0.16))), tone: rng.next() });
    let from: Row['y0'] = (x) => rimAt(x) - 12;
    let slab = false;
    for (const c of cuts) {
      add(from, c.at, slab);
      from = c.at;
      slab = c.slab;
    }
    add(from, (x) => footAt(x) + 14, slab);
    columns.push({ a, b, rows });
  }
  return { joints, columns };
}

const ledge = (id: string): Ledge => LEDGES.find((l) => l.id === id)!;

/** The broad cliff left of the falls, and the alcove behind them. Joints at uneven spacing. */
export const LEFT_FACE: Face = face(
  'left',
  [-92, -34, 8, 66, 98, 154, 176, 234, 288, 316, 372, 408, 456, 482, 524, 552, 604, 652, 704],
  [bedOf(null, 284, -0.05), bedOf(ledge('left-high')), bedOf(null, 382, -0.06), bedOf(ledge('left-mid')), bedOf(null, 470, -0.03), bedOf(null, 498, 0.02), bedOf(ledge('left-low')), bedOf(null, 592, 0.02)],
);

/** The buttress. Its joints drop from the risers of the stepped skyline. */
export const BUTTRESS_FACE: Face = face(
  'buttress',
  [656, 694, 727, 762, 810, 850, 886, 929, 962, 1002, 1064],
  [bedOf(null, 262, 0.03), bedOf(null, 304, 0.05), bedOf(ledge('right-high')), bedOf(null, 396, 0.04), bedOf(ledge('right-mid')), bedOf(null, 500, 0.05), bedOf(ledge('right-low')), bedOf(null, 590, 0)],
);

/** How far the block of a column at height y stands out. */
export function depthAt(c: Column, x: number, y: number): number {
  return (c.rows.find((r) => y < r.y1(x)) ?? c.rows.at(-1)!).depth;
}

/** How wet the rock is, 0..1: the spray's reach beside the falls, wider toward the foot. */
export function wetAt(x: number, y: number): number {
  const t = Math.min(1, Math.max(0, (y - 296) / 310));
  const d = x < 612 ? 560 - 16 * t - x : x - (662 + 26 * t);
  if (d <= 0) return 1;
  return Math.exp(-((d / (28 + 46 * t)) ** 1.3)) * (0.75 + 0.25 * noise01(x / 30, y / 60));
}
