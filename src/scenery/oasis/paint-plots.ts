/**
 * The oasis's worked plots (AO1): the terraces', the field below them, the near plots and the beds
 * behind the basin, each split by low earth ridges into small basins that are flooded one by one,
 * and each at its own moment (wet, in green shoots, in stubble, tilled, crusted dry). A group of
 * plots dries as three layers: earth, darks, then lights and crops. docs/systems/scenery.md › Oasis › Land.
 */
import type { Rng } from '../../core/rng';
import { blob, createSimplex2D, jitter, lighten, mix, smoothPath, type Painter, type Pigment } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { perspectiveScale } from '../../scene/slots';
import { areaOf, broken, clod, DRY, LAND, layMarks, patch, rough, strip, tick, tuft, type Mark } from './paint-kit';
import { BACK_BEDS, BACK_RUNNEL, BLUFF, BUNDS, copingAt, LIFT, NEAR_PLOTS, WALLS } from './layout';

type State = 'wet' | 'shoots' | 'stubble' | 'tilled' | 'dry';

/** Worked ground between a back line and a front line: `f` runs left to right, `v` back to front. */
interface Field {
  at: (f: number, v: number) => Pt;
  /** the ridges between plots: rows from back to front, each cut across at its own places */
  rows: readonly { v0: number; v1: number; cuts: readonly number[]; states: readonly State[] }[];
  /** the terrace's lift, for the marks' size (ADR 0300) */
  lift?: number;
  /** its ridges' half width at scale 1, and how strongly the whole field is painted */
  ridge: number;
  strength?: number;
}

const SOIL: Record<State, { body: Pigment; alpha: number }> = {
  wet: { body: mix(LAND.soilDamp, LAND.soilDark, 0.4), alpha: 0.78 },
  shoots: { body: mix(LAND.soilDamp, '#bd9058', 0.68), alpha: 0.54 },
  stubble: { body: mix(LAND.soil, LAND.straw, 0.6), alpha: 0.44 },
  tilled: { body: mix('#bd8a58', LAND.soilDamp, 0.32), alpha: 0.6 },
  dry: { body: mix(LAND.soil, LAND.sand, 0.5), alpha: 0.38 },
};
const RIDGE: Pigment = mix(LAND.soil, LAND.sand, 0.55);
const RIDGE_LIT: Pigment = lighten(LAND.sandLight, 0.15);
const TROUGH: Pigment = mix(LAND.soilDark, LAND.soilDamp, 0.3);

interface Layers {
  soil: Mark[];
  dark: Mark[];
  lit: Mark[];
}

/** The line at `f`, from `v0` to `v1`, in `n` steps. */
const alongV = (F: Field, f: number, v0: number, v1: number, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => F.at(f, v0 + ((v1 - v0) * i) / n));
const alongF = (F: Field, v: number, f0: number, f1: number, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => F.at(f0 + ((f1 - f0) * i) / n, v));

/** One plot between its ridges: its earth, then what stands or lies on it. */
function plotMarks(F: Field, [f0, f1]: readonly [number, number], [v0, v1]: readonly [number, number], state: State, L: Layers, rng: Rng): void {
  const noise = createSimplex2D(rng.fork('growth'));
  const k = F.strength ?? 1;
  const { body, alpha } = SOIL[state];
  const cell = [...alongF(F, v0, f0, f1, 10), ...alongF(F, v1, f0, f1, 10).reverse()];
  L.soil.push({ poly: rough(cell, rng, 1.6), pigment: jitter(body, rng, 0.03), alpha: alpha * k });
  const left = F.at(f0, (v0 + v1) / 2);
  const right = F.at(f1, (v0 + v1) / 2);
  const [back, front] = [F.at((f0 + f1) / 2, v0).y, F.at((f0 + f1) / 2, v1).y];
  const w = right.x - left.x;
  const s0 = perspectiveScale((back + front) / 2 + (F.lift ?? 0));
  // earth is never one tone: damper toward the back ridge's shade, a drier drift or two
  for (const d of [0.1, 0.18, 0.27, 0.38]) L.soil.push({ poly: rough([...alongF(F, v0, f0, f1, 8), ...alongF(F, v0 + (v1 - v0) * d, f0, f1, 8).reverse()], rng.fork(`damp-${d}`), 3), pigment: mix(body, TROUGH, 0.5), alpha: 0.12 * k });
  for (let i = 0; i < 4; i++) L.soil.push(...patch(left.x + w * rng.range(0.24, 0.76), back + (front - back) * rng.range(0.25, 0.8), w * rng.range(0.12, 0.22), (front - back) * rng.range(0.12, 0.2), i % 2 ? mix(body, TROUGH, 0.4) : lighten(body, 0.3), 0.5 * k, rng));
  if (state === 'shoots') for (let i = 0; i < 5; i++) L.soil.push(...patch(left.x + w * rng.range(0.24, 0.76), back + (front - back) * rng.range(0.22, 0.8), w * rng.range(0.14, 0.23), (front - back) * rng.range(0.12, 0.2), mix(LAND.sprout, LAND.soilDamp, 0.15), 0.6 * k, rng));
  const gap = { wet: 13, shoots: 9, stubble: 7.5, tilled: 11, dry: 15 }[state] * s0;
  const rows = Math.max(3, Math.round(w / gap));
  const depth = front - back;
  if (state === 'dry') {
    crust(F, [f0, f1], [v0, v1], rows, Math.max(2, Math.round(depth / (8 * s0))), L, rng);
    return;
  }
  for (let r = 0; r < rows; r++) {
    const f = f0 + ((f1 - f0) * (r + 0.5 + rng.range(-0.14, 0.14))) / rows;
    const line = alongV(F, f, v0 + (v1 - v0) * 0.07, v1 - (v1 - v0) * 0.07, Math.max(4, Math.round(depth / (7 * s0)))).map((q) => ({ x: q.x + rng.range(-0.3, 0.3) * s0, y: q.y }));
    const scale = (q: Pt) => perspectiveScale(q.y + (F.lift ?? 0));
    if (state === 'wet' || state === 'tilled') {
      for (const seg of broken(line, 6, 16, 1, rng)) L.dark.push({ poly: strip(seg, (i) => (state === 'wet' ? 3.6 : 3) * scale(seg[i]!), rng), pigment: TROUGH, alpha: rng.range(0.2, state === 'wet' ? 0.5 : 0.42) * k });
      const ridge = line.map((q) => ({ x: q.x + 4 * scale(q), y: q.y }));
      if (state === 'tilled') {
        for (const seg of broken(ridge, 2, 6, 2, rng)) L.lit.push({ poly: strip(seg, (i) => 2.2 * scale(seg[i]!), rng), pigment: jitter(mix(LAND.sandLight, LAND.soil, 0.35), rng, 0.03), alpha: rng.range(0.35, 0.6) * k });
        for (const q of ridge) if (rng.chance(0.42)) clod({ x: q.x + rng.range(-3, 3) * s0, y: q.y + rng.range(-2, 2) * s0 }, rng.range(1, 2.1) * scale(q), rng, L.dark, L.lit, TROUGH, mix(LAND.soil, LAND.sandLight, 0.5));
      } else {
        for (const seg of broken(ridge, 1, 3, 4, rng)) L.lit.push({ poly: strip(seg, (i) => 1.5 * scale(seg[i]!), rng), pigment: mix(LAND.soil, LAND.sandWet, 0.4), alpha: 0.4 * k });
      }
    } else if (state === 'stubble') {
      for (const seg of broken(line, 2, 6, 2, rng)) L.dark.push({ poly: strip(seg, (i) => 1.9 * scale(seg[i]!), rng), pigment: mix(LAND.soilDamp, LAND.strawDark, 0.5), alpha: rng.range(0.16, 0.34) * k });
      for (let i = 0; i < line.length * 2.2; i++) {
        const q = F.at(f, v0 + (v1 - v0) * rng.range(0.05, 0.95));
        if (noise(q.x / 55, q.y / 28) < -0.35) continue;
        const s = scale(q);
        const from = { x: q.x + rng.gaussian(0, 1.5) * s, y: q.y };
        L.lit.push({ poly: tick(from, { x: from.x + rng.gaussian(0.4, 1.2) * s, y: from.y - rng.range(2.6, 6) * s }, 1 * s), pigment: rng.chance(0.35) ? mix(LAND.strawDark, LAND.soilDamp, rng.range(0, 0.4)) : lighten(LAND.straw, rng.range(0.05, 0.4)), alpha: rng.range(0.55, 0.9) * k });
      }
    } else {
      for (const seg of broken(line, 1, 4, 2, rng)) L.dark.push({ poly: strip(seg, (i) => 2.2 * scale(seg[i]!), rng), pigment: mix(LAND.sproutDeep, LAND.soilDamp, 0.6), alpha: rng.range(0.15, 0.32) * k });
      for (let i = 0; i < line.length * 5; i++) {
        const q = F.at(f, v0 + (v1 - v0) * rng.range(0.04, 0.96));
        // the crop comes up in drifts, thin where the water did not reach
        if (rng.next() > 0.5 + 0.75 * noise(q.x / 80, q.y / 36)) continue;
        const s = scale(q);
        const a = -Math.PI / 2 + rng.gaussian(0, 0.5);
        const len = rng.range(2.4, 5.8) * s;
        const from = { x: q.x + rng.gaussian(0, 1.3) * s, y: q.y };
        L.lit.push({ poly: tick(from, { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }, rng.range(0.9, 1.6) * s, rng.range(-0.25, 0.25)), pigment: jitter(mix(LAND.sproutDeep, LAND.sprout, rng.range(0.1, 1)), rng, 0.03), alpha: rng.range(0.5, 0.8) * k });
      }
    }
  }
  if (state === 'wet') {
    // water standing in the furrows, the sky lying in it: thin level glints, more toward the inlet
    for (let i = Math.round((w * depth) / (190 * s0 * s0)); i > 0; i--) {
      const u = rng.next();
      const f = f0 + (f1 - f0) * (0.05 + 0.9 * u);
      const v = v0 + (v1 - v0) * rng.range(0.14, 0.9);
      if (rng.next() < Math.abs(noise(f * 9, v * 4)) * 0.7) continue;
      const q = F.at(f, v);
      const s = perspectiveScale(q.y + (F.lift ?? 0));
      L.lit.push({ poly: blob(q.x, q.y, rng.range(3, 11) * s, rng.range(0.6, 1.5) * s, rng, { points: 9, irregularity: 0.35 }), pigment: mix(LAND.skyWater, LAND.sandLight, rng.range(0, 0.4)), alpha: rng.range(0.4, 0.72) * k });
    }
  }
}

/** Dried mud: a crust cracked into plates, the joints dark, a plate's edge curling into the light. */
function crust(F: Field, [f0, f1]: readonly [number, number], [v0, v1]: readonly [number, number], nf: number, nv: number, L: Layers, rng: Rng): void {
  const grid = Array.from({ length: nv + 1 }, (_, j) =>
    Array.from({ length: nf + 1 }, (_, i) => F.at(f0 + ((f1 - f0) * (i + (i > 0 && i < nf ? rng.range(-0.38, 0.38) : 0))) / nf, v0 + ((v1 - v0) * (j + (j > 0 && j < nv ? rng.range(-0.38, 0.38) : 0))) / nv)),
  );
  const crack = (a: Pt, b: Pt) => {
    if (rng.chance(0.42)) return;
    const s = perspectiveScale(a.y + (F.lift ?? 0));
    const m = { x: (a.x + b.x) / 2 + rng.range(-1.6, 1.6) * s, y: (a.y + b.y) / 2 + rng.range(-1, 1) * s };
    L.dark.push({ poly: strip([a, m, b], () => 0.95 * s, rng), pigment: TROUGH, alpha: rng.range(0.14, 0.36) });
    if (rng.chance(0.4)) L.lit.push({ poly: strip([a, m, b].map((q) => ({ x: q.x - 0.4 * s, y: q.y + 1.2 * s })), () => 1 * s, rng), pigment: RIDGE_LIT, alpha: 0.55 });
  };
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nf; i++) {
      if (i < nf && j > 0 && j < nv) crack(grid[j]![i]!, grid[j]![i + 1]!);
      if (j < nv && i > 0 && i < nf) crack(grid[j]![i]!, grid[j + 1]![i]!);
    }
  }
}

/** A low earth ridge along `line`: pale trodden earth, its shade on the left and below, its lit crest. */
export function ridgeMarks(line: readonly Pt[], half: number, lift: number, L: Layers, rng: Rng, k = 1): void {
  const s = (i: number) => perspectiveScale(line[i]!.y + lift);
  const poly = strip(line, (i) => 2 * half * s(i), rng);
  L.soil.push({ poly, pigment: RIDGE, alpha: 0.72, lift: true }, { poly, pigment: jitter(RIDGE, rng, 0.03), alpha: 0.5 * k });
  // its shade: a thin film all along, deeper where the ridge stands higher
  const shade = line.map((q, i) => ({ x: q.x - half * 0.7 * s(i), y: q.y + half * 0.75 * s(i) }));
  L.dark.push({ poly: strip(shade, (i) => half * 0.9 * s(i), rng), pigment: TROUGH, alpha: 0.26 * k });
  for (const seg of broken(shade, 3, 9, 3, rng)) L.dark.push({ poly: strip(seg, () => half * 0.5 * s(0), rng), pigment: TROUGH, alpha: rng.range(0.2, 0.4) * k });
  const crest = line.map((q, i) => ({ x: q.x + half * 0.25 * s(i), y: q.y - half * 0.4 * s(i) }));
  for (const seg of broken(crest, 1, 4, 4, rng)) L.lit.push({ poly: strip(seg, () => half * 0.7 * s(0), rng), pigment: jitter(RIDGE_LIT, rng, 0.02), alpha: rng.range(0.25, 0.65) * k });
  for (const [i, q] of line.entries()) if (rng.chance(0.35)) clod({ x: q.x + rng.range(-1.2, 1) * half * s(i), y: q.y + rng.range(0, 1) * half * s(i) }, rng.range(0.9, 2) * s(i), rng, L.dark, L.lit, TROUGH, RIDGE);
}

/** `F` walked by feet, not ruled: its lines wander a few units, and its marks with them. */
function wandering(F: Field, rng: Rng): Field {
  const noise = createSimplex2D(rng.fork('wander'));
  return {
    ...F,
    at: (f, v) => {
      const q = F.at(f, v);
      const s = perspectiveScale(q.y + (F.lift ?? 0));
      return { x: q.x + (noise(q.x / 120, q.y / 80) * 4.5 + noise(q.x / 40, q.y / 60 + 9) * 0.8) * s, y: q.y + noise(q.x / 70, q.y / 60 + 30) * 2.2 * s * Math.min(1, 4 * v * (1 - v) + 0.25) };
    },
  };
}

/** A field's plots and the ridges between them, opened by a gap where the water goes through. */
function* fieldMarks(ruled: Field, L: Layers, rng: Rng): Strokes {
  const F = wandering(ruled, rng);
  for (const [r, row] of F.rows.entries()) {
    const cuts = [0, ...row.cuts, 1];
    for (let c = 0; c < cuts.length - 1; c++) {
      plotMarks(F, [cuts[c]!, cuts[c + 1]!], [row.v0, row.v1], row.states[c]!, L, rng.fork(`plot-${r}-${c}`));
      yield;
    }
  }
  // its sides are lost here and there where sand has blown over them
  const e = rng.fork('edges');
  for (let i = F.at(1, 0).x - F.at(0, 0).x > 150 ? 9 : 3; i > 0; i--) {
    const side = e.chance(0.55);
    const q = side ? F.at(e.pick([0, 1]), e.range(0.05, 1)) : F.at(e.next(), e.pick([0, 1]));
    const s = perspectiveScale(q.y + (F.lift ?? 0));
    for (const m of patch(q.x, q.y, e.range(14, 34) * s, e.range(5, 11) * s, LAND.sand, 1, e)) L.soil.push({ ...m, lift: true, alpha: 0.16 });
  }
  const rr = rng.fork('ridges');
  const lift = F.lift ?? 0;
  for (const [r, row] of F.rows.entries()) {
    for (const f of row.cuts) {
      const wob = rr.range(-0.006, 0.006);
      ridgeMarks(alongV(F, f, row.v0, row.v1, 10).map((q) => ({ x: q.x + wob * 100, y: q.y })), F.ridge, lift, L, rr, F.strength);
    }
    if (r === 0) continue;
    const open = rr.range(0.3, 0.8);
    for (const [a, b] of [[0, open - 0.025], [open + 0.025, 1]] as const) ridgeMarks(alongF(F, row.v0, a, b, Math.max(4, Math.round((b - a) * 26))).map((q) => ({ x: q.x, y: q.y + rr.range(-0.7, 0.7) })), F.ridge, lift, L, rr, F.strength);
  }
}

function* layField(p: Painter, L: Layers): Strokes {
  const area = areaOf([...L.soil, ...L.dark, ...L.lit]);
  yield* layMarks(p, area, L.soil, DRY.body);
  yield* layMarks(p, area, L.dark, DRY.dark);
  yield* layMarks(p, area, L.lit, DRY.lit);
}

const empty = (): Layers => ({ soil: [], dark: [], lit: [] });

/** y on a line of points sorted by x, held flat past its ends. */
function yOn(line: readonly Pt[], x: number): number {
  if (x <= line[0]!.x) return line[0]!.y;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    if (b.x >= x) return a.y + ((b.y - a.y) * (x - a.x)) / Math.max(1e-6, b.x - a.x);
  }
  return line[line.length - 1]!.y;
}

/** Ground between two lines, each walked left to right by its own x. */
const between = (back: readonly Pt[], front: readonly Pt[]) => {
  const at = (l: readonly Pt[], f: number): Pt => {
    const x = l[0]!.x + (l[l.length - 1]!.x - l[0]!.x) * f;
    return { x, y: yOn(l, x) };
  };
  return (f: number, v: number): Pt => {
    const a = at(back, f);
    const b = at(front, f);
    return { x: a.x + (b.x - a.x) * v, y: a.y + (b.y - a.y) * v };
  };
};

const BLUFF_FOOT = BLUFF.slice(BLUFF.findIndex((q) => q.y === 478) + 1).reverse();
const line = (x0: number, x1: number, y: (x: number) => number): Pt[] => Array.from({ length: 13 }, (_, i) => x0 + ((x1 - x0) * i) / 12).map((x) => ({ x, y: y(x) }));
const coping = (i: number, x: number) => copingAt(WALLS[i]!, Math.max(-20, Math.min(WALLS[i]!.edge[WALLS[i]!.edge.length - 1]!.x, x)))!;

/** The terraces' two strips and the field below the lower wall, each before the wall that holds it. */
const TERRACES: readonly Field[] = [
  {
    at: between(line(-30, 372, (x) => Math.max(yOn(BLUFF_FOOT, x) + 4, x > 280 ? 462 + (x - 300) * 0.24 : 0)), line(-30, 436, (x) => coping(1, x) + 3)),
    rows: [{ v0: 0, v1: 1, cuts: [0.4, 0.72], states: ['stubble', 'tilled', 'shoots'] }],
    lift: LIFT.high,
    ridge: 2.4,
  },
  {
    at: between(line(-30, 446, (x) => coping(1, x) + WALLS[1]!.h + 9), line(-30, 488, (x) => coping(2, x) + 3)),
    rows: [{ v0: 0, v1: 1, cuts: [0.33, 0.62, 0.85], states: ['shoots', 'stubble', 'wet', 'shoots'] }],
    lift: LIFT.middle,
    ridge: 2.6,
  },
];

/** The terraces under the bluff: small plots along the contour, green where the seguia reaches them. */
export function* paintTerraces(p: Painter, rng: Rng): Strokes {
  const L = empty();
  for (const [i, F] of TERRACES.entries()) yield* fieldMarks(F, L, rng.fork(`terrace-${i}`));
  yield* layField(p, L);
}

/** The field left fallow under the lower wall, quieter than the near plots. */
const FALLOW: Field = {
  at: between([{ x: -30, y: 666 }, { x: 200, y: 658 }, { x: 446, y: 650 }], [{ x: -30, y: 750 }, { x: 200, y: 738 }, { x: 364, y: 748 }]),
  rows: [
    { v0: 0, v1: 1, cuts: [0.31, 0.7], states: ['stubble', 'dry', 'tilled'] },
  ],
  ridge: 2.4,
  strength: 0.72,
};

const [WEST, MID, EAST] = NEAR_PLOTS as readonly [readonly Pt[], readonly Pt[], readonly Pt[]];
/** The near plots: their back edge is the layout's, their sides run down to its lowest corners. */
const NEAR: readonly Field[] = [
  {
    at: between(WEST.slice(0, 4), [{ x: -20, y: 1000 }, { x: 196, y: 1000 }]),
    rows: [
      { v0: 0.02, v1: 0.4, cuts: [0.58], states: ['shoots', 'wet'] },
      { v0: 0.4, v1: 1, cuts: [0.42], states: ['tilled', 'shoots'] },
    ],
    ridge: 3,
  },
  {
    at: between(MID.slice(0, 3), [{ x: 330, y: 1000 }, { x: 762, y: 1000 }]),
    rows: [
      { v0: 0.02, v1: 0.34, cuts: [0.38], states: ['wet', 'shoots'] },
      { v0: 0.34, v1: 1, cuts: [0.6], states: ['tilled', 'stubble'] },
    ],
    ridge: 3,
  },
  {
    at: between(EAST.slice(0, 3), [{ x: 952, y: 1000 }, { x: 1192, y: 1000 }]),
    rows: [
      { v0: 0.02, v1: 0.44, cuts: [0.62], states: ['stubble', 'tilled'] },
      { v0: 0.44, v1: 1, cuts: [0.4], states: ['shoots', 'stubble'] },
    ],
    ridge: 3,
  },
];

/** Dry grass left standing on the near plots' ridges: x, y, height, by plot. */
const TUFTS: readonly (readonly (readonly [number, number, number])[])[] = [
  [[30, 770, 40], [236, 764, 32], [60, 960, 60], [270, 1000, 54], [120, 660, 18], [402, 700, 20]],
  [[470, 802, 28], [700, 790, 30], [610, 1004, 48]],
  [[1000, 768, 28], [1180, 772, 34], [1010, 1006, 52]],
];

/** The near plots with the fallow field, then the beds behind the basin. */
export function* paintPlots(p: Painter, rng: Rng): Strokes {
  for (const [i, F] of NEAR.entries()) {
    const r = rng.fork(`near-${i}`);
    const W = wandering(F, r);
    const L = empty();
    if (i === 0) yield* fieldMarks(FALLOW, L, r.fork('fallow'));
    yield* fieldMarks(F, L, r);
    // the bund along the plots' back, higher than the ridges between them, and their two sides
    const bund = smoothPath(BUNDS[i]!.map((q) => ({ x: q.x, y: q.y + 5 })), 9).filter((q) => q.x > W.at(0, 0).x - 4 && q.x < W.at(1, 0).x + 5);
    for (const f of [0, 1]) if (i || f) ridgeMarks(alongV(W, f, 0, 1, 24), 3.6, 0, L, r);
    ridgeMarks(bund.map((q) => ({ x: q.x, y: q.y + r.range(-0.8, 0.8) })), 5, 0, L, r);
    for (const [x, y, h] of TUFTS[i]!) tuft({ x, y }, h, r, L.dark, L.lit);
    yield* layField(p, L);
  }
  yield* paintBackBeds(p, rng.fork('back-beds'));
}

const BED_STATES: readonly State[] = ['wet', 'shoots', 'tilled', 'shoots'];
/** Water in the head ditch: a sky-teal glint, low. */
const DITCH_WATER = mix('#7fb3ad', LAND.sandWet, 0.25);

/** The irrigated beds behind the basin (O12) inside their bunds, fed by a head ditch from the first fall's pool. */
function* paintBackBeds(p: Painter, rng: Rng): Strokes {
  const L = empty();
  // the worked ground at the bluff's foot, behind the ditch: a shade darker, lost at its ends
  for (const x of [600, 760, 910]) L.soil.push(...patch(x, 497, 120, 9, mix(LAND.soil, LAND.sand, 0.4), 0.4, rng));
  const ditch = smoothPath(BACK_RUNNEL.map((q) => ({ x: q.x, y: q.y })), 6);
  const s = (q: Pt) => perspectiveScale(q.y);
  L.soil.push({ poly: strip(ditch, (i) => 6.4 * s(ditch[i]!), rng), pigment: mix(LAND.soilDamp, LAND.soilDark, 0.45), alpha: 0.75 });
  for (const seg of broken(ditch, 3, 9, 2, rng)) L.lit.push({ poly: strip(seg, () => 2.4 * s(seg[0]!), rng), pigment: DITCH_WATER, alpha: 0.75 });
  for (const seg of broken(ditch.map((q) => ({ x: q.x, y: q.y - 3.6 * s(q) })), 2, 7, 2, rng)) L.lit.push({ poly: strip(seg, () => 1.8, rng), pigment: LAND.piseLit, alpha: 0.7 });
  for (const [i, bed] of BACK_BEDS.entries()) {
    const [fl, fr, br, bl] = bed as [Pt, Pt, Pt, Pt];
    const F: Field = { at: between([bl, br], [fl, fr]), rows: [{ v0: 0, v1: 1, cuts: i % 3 === 0 ? [] : [0.5], states: [BED_STATES[i]!, i === 2 ? 'stubble' : 'shoots'] }], ridge: 2.4 };
    const r = rng.fork(`bed-${i}`);
    yield* fieldMarks(F, L, r);
    for (const l of [alongF(F, 0, 0, 1, 12), alongV(F, 0, 0, 1, 7), alongV(F, 1, 0, 1, 7), alongF(F, 1, 0, 1, 16)]) ridgeMarks(l.map((q) => ({ x: q.x, y: q.y + r.range(-0.4, 0.4) })), 2.7, 0, L, r);
  }
  yield* layField(p, L);
}
