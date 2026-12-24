/**
 * The pond's water: dark and green under the far bank, sky-pale in the middle, the bed showing
 * through near the front edge; then the static reflections (the far bank, trees, boulders and edge
 * stones) and the surface. Its shore is `paint-shore-garden.ts`. docs/systems/scene.md › Pond.
 */
import { createRng, type Rng } from '../core/rng';
import {
  PAPER_WHITE,
  PIGMENTS,
  blob,
  bounds,
  closedResample,
  createSimplex2D,
  lighten,
  mix,
  padRect,
  smoothPolygon,
  stoneShape,
  type DryOptions,
  type Painter,
  type Pigment,
  type WetLayer,
} from '../paint';
import type { Pt } from '../render/viewport';
import type { Rock, SceneGeometry } from './geometry';
import type { ShrubSpec, TreeSpec } from './layout';
import { foliageFor } from './paint-trees';
import { atmos, type Strokes } from './paint-land';

/** The water's own mixtures, light to dark, and the bed seen through it. */
export const WATER = {
  pale: mix(PIGMENTS.celadon, PIGMENTS.washi, 0.3),
  sky: mix(PIGMENTS.celadon, lighten(PIGMENTS.cerulean, 0.4), 0.45),
  deep: mix(PIGMENTS.celadonDeep, PIGMENTS.olive, 0.3),
  dark: mix(mix(PIGMENTS.celadonDeep, PIGMENTS.olive, 0.5), PIGMENTS.sumi, 0.4),
  bed: mix(PIGMENTS.stoneWarm, PIGMENTS.sap, 0.4),
  bedDark: mix(PIGMENTS.stoneDark, PIGMENTS.olive, 0.35),
} satisfies Record<string, Pigment>;

/** The pebble beach (suhama) on the near shore, where the path arrives: its ends in x. */
export const PEBBLE_BEACH = { x0: 736, x1: 996 } as const;

/** Low stones set along the water's edge between the boulders: base centre, like `ROCKS`. */
export const EDGE_STONES: readonly Pick<Rock, 'x' | 'y' | 'w' | 'h'>[] = [
  { x: 757, y: 460, w: 27, h: 11 },
  { x: 832, y: 460, w: 31, h: 12 },
  { x: 855, y: 461, w: 17, h: 7 },
  { x: 927, y: 463, w: 24, h: 10 },
  { x: 1158, y: 493, w: 25, h: 11 },
  { x: 1222, y: 529, w: 20, h: 9 },
  { x: 1259, y: 588, w: 26, h: 13 },
  { x: 1251, y: 610, w: 17, h: 9 },
  { x: 528, y: 477, w: 25, h: 12 },
  { x: 471, y: 531, w: 22, h: 12 },
];

/** How much of the pebble beach there is at x: 1 along its middle, 0 past its ends. */
export function beachAt(x: number): number {
  const t = Math.min(x - PEBBLE_BEACH.x0, PEBBLE_BEACH.x1 - x) / 46;
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

/** The pond's far and near edges, each running left to right. */
export function pondEdges(pond: readonly Pt[]): { back: Pt[]; front: Pt[] } {
  let l = 0;
  let r = 0;
  pond.forEach((q, i) => {
    if (q.x < pond[l]!.x) l = i;
    if (q.x > pond[r]!.x) r = i;
  });
  const walk = (from: number, to: number) => {
    const out: Pt[] = [];
    for (let i = from; ; i = (i + 1) % pond.length) {
      out.push(pond[i]!);
      if (i === to) return out;
    }
  };
  return { back: walk(l, r), front: walk(r, l).reverse() };
}

/** y on a polyline sorted by x, held flat past its ends. */
export function lineAt(line: readonly Pt[], x: number): number {
  if (x <= line[0]!.x) return line[0]!.y;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const c = line[i]!;
    if (c.x >= x) return c.x === a.x ? a.y : a.y + ((c.y - a.y) * (x - a.x)) / (c.x - a.x);
  }
  return line[line.length - 1]!.y;
}

/** The hand-cut waterline the water and the shore share: resampled and nudged by noise, never ruled. */
export function waterEdge(pond: readonly Pt[]): Pt[] {
  const noise = createSimplex2D(createRng('garden-waterline'));
  return closedResample(smoothPolygon(pond, 1), 5).map((q) => ({ x: q.x + noise(q.x / 12, q.y / 12) * 1.7, y: q.y + noise(q.y / 12 + 40, q.x / 12) * 1.7 }));
}

/** Rock silhouettes are seeded per rock id so the sprite and its reflection agree. */
export function rockOutline(r: Rock, seed: number): Pt[] {
  return stoneShape(r.x, r.y, r.w, r.h, createRng(`${seed}:${r.id}`));
}

/** An edge stone's silhouette (its shape and its reflection agree). */
export function edgeStoneOutline(i: number): Pt[] {
  const s = EDGE_STONES[i]!;
  return stoneShape(s.x, s.y, s.w, s.h, createRng(`edge-stone:${i}`));
}

/** A level sliver of light or shade on the water: pointed ends, a slight bow. */
export function sliver(x0: number, x1: number, y: number, h: number, bow = 0): Pt[] {
  const up: Pt[] = [];
  const down: Pt[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const s = Math.sin(Math.PI * t);
    const cy = y + bow * s;
    up.push({ x: x0 + (x1 - x0) * t, y: cy - (h / 2) * s ** 0.7 });
    down.push({ x: x0 + (x1 - x0) * t, y: cy + (h / 2) * s ** 0.7 });
  }
  return [...up, ...down.reverse()];
}

/** Paper laid back over the paint, dried in one layer. */
const LIFT: DryOptions = { edge: 0.08, sharpness: 0.4, centreLift: 0, granulation: 0.1, flow: 0.4, flowScale: 30, darken: 0, blend: 'source-over' };

/** The body: one wet layer, dark under the far bank, pale in the middle, the warm bed toward the viewer. */
export function* paintWater(p: Painter, rng: Rng, pond: readonly Pt[]): Strokes {
  const b = bounds(pond);
  const { back, front } = pondEdges(pond);
  const wander = createSimplex2D(rng.fork('wander'));
  const L = p.layer(padRect(b, 6));
  L.ctx.save();
  L.clip(waterEdge(pond));
  const xs = Array.from({ length: Math.ceil((b.w + 40) / 16) + 1 }, (_, i) => b.x - 20 + i * 16);
  L.fill([{ x: b.x - 9, y: b.y - 9 }, { x: b.x + b.w + 9, y: b.y - 9 }, { x: b.x + b.w + 9, y: b.y + b.h + 9 }, { x: b.x - 9, y: b.y + b.h + 9 }], WATER.pale, 0.72);
  // the open sky lying on the middle of the water
  for (let k = 0; k < 4; k++) L.fill(blob(b.x + b.w * 0.5 + rng.range(-20, 20), b.y + b.h * 0.5, b.w * (0.42 - k * 0.07), b.h * (0.25 - k * 0.04), rng, { irregularity: 0.25, points: 26 }), WATER.sky, 0.14);
  yield;
  // the far side mirrors the bank and the woods behind it: deep under the edge, lost forward
  for (let k = 0; k < 10; k++) {
    const d = 12 + 1.45 * k * k;
    L.fill([...back.map((q) => ({ x: q.x, y: q.y - 8 })), ...xs.slice().reverse().map((x) => ({ x, y: lineAt(back, x) + d * (1 + 0.45 * wander(x / 90, k * 0.7)) }))], k < 3 ? WATER.dark : WATER.deep, k < 3 ? 0.13 : 0.12);
  }
  yield;
  // the near side is seen into: the warm bed rises toward the front edge
  for (let k = 0; k < 8; k++) {
    const d = 8 + k * 10;
    L.fill([...xs.map((x) => ({ x, y: lineAt(front, x) - d * (1 + 0.4 * wander(x / 70, 9 + k * 0.6)) })), ...front.slice().reverse().map((q) => ({ x: q.x, y: q.y + 10 }))], WATER.bed, 0.1);
  }
  // over the pebble beach it thins to nothing
  for (let k = 0; k < 6; k++) {
    const d = 3 + k * 5;
    const beach = xs.filter((x) => beachAt(x) > 0);
    L.lift([...beach.map((x) => ({ x, y: lineAt(front, x) - d * beachAt(x) * (1 + 0.4 * wander(x / 40, 20 + k)) })), ...beach.slice().reverse().map((x) => ({ x, y: lineAt(front, x) + 8 }))], 0.13);
  }
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.95, edge: 0.16, edgeWidth: 3, sharpness: 0.3, centreLift: 0.04, granulation: 0.35, granules: 0.07, flow: 0.42, flowScale: 110 });
  yield;
}

export interface ReflectionInput {
  scene: SceneGeometry;
  trees: readonly TreeSpec[];
  shrubs: readonly ShrubSpec[];
  /** scene seed (rock silhouettes) */
  seed: number;
}

/** The mirrored thing's width at a water height: its left and right, or null where there is none. */
type Chord = (y: number) => readonly [number, number] | null;

/**
 * A reflection as the surface shows it: level strokes stacked down from the shore, close and true at
 * first, then swaying, ragged and gapped the further they lie from it.
 */
function mirrorInto(L: WetLayer, rng: Rng, y0: number, y1: number, chord: Chord, pigment: Pigment, alpha: number): void {
  const ph = rng.range(0, Math.PI * 2);
  for (let y = y0; y < y1; ) {
    const t = (y - y0) / (y1 - y0);
    const h = 1.5 + 1.8 * t;
    const c = chord(y);
    const skip = rng.chance(0.02 + 0.26 * t);
    const sway = Math.sin(y * 0.33 + ph) * (0.2 + 1.8 * t);
    const [jl, jr] = [rng.range(-1, 1), rng.range(-1, 1)];
    if (c && !skip) {
      const j = 0.5 + 4.5 * t;
      const x0 = c[0] + sway + jl * j;
      const x1 = c[1] + sway + jr * j;
      const e = Math.min((x1 - x0) * 0.3, 3 + 5 * t);
      if (x1 - x0 > 0.8) {
        const [u, d] = [y - h * 0.62, y + h * 0.62];
        L.fill([{ x: x0, y }, { x: x0 + e, y: u }, { x: x1 - e, y: u }, { x: x1, y }, { x: x1 - e, y: d }, { x: x0 + e, y: d }], pigment, alpha * (1 - 0.45 * t));
      }
    }
    y += h;
  }
}

/** The span of a closed outline at height `y`. */
function spanAt(poly: readonly Pt[], y: number): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const c = poly[i]!;
    if (a.y > y === c.y > y) continue;
    const x = a.x + ((y - a.y) / (c.y - a.y)) * (c.x - a.x);
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  return lo < hi ? [lo, hi] : null;
}

/** x of a line that climbs from its first point, at height `y`. */
function climbAt(line: readonly Pt[], y: number): number | null {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const c = line[i]!;
    if ((a.y >= y && c.y <= y) || (a.y <= y && c.y >= y)) return a.y === c.y ? c.x : a.x + ((y - a.y) / (c.y - a.y)) * (c.x - a.x);
  }
  return null;
}

/** We look down on the water, so what stands beyond it is mirrored shorter than it is. */
const SQUEEZE = { tree: 0.62, stone: 0.78 };

/** Every static reflection, in one clipped wet layer, then the level light that breaks it. */
export function* paintReflections(p: Painter, rng: Rng, input: ReflectionInput): Strokes {
  const { scene } = input;
  const b = bounds(scene.pond);
  const { back } = pondEdges(scene.pond);
  const clip = waterEdge(scene.pond);
  const L = p.layer(padRect(b, 6));
  L.ctx.save();
  L.clip(clip);

  // the far bank and the line of trees behind it: green, solid at the edge, broken up forward
  const bank = mix(PIGMENTS.sage, PIGMENTS.celadonMid, 0.45);
  for (let d = 0; d < 74; d += 1.6 + d * 0.025) {
    const t = d / 74;
    for (let x = b.x - rng.range(0, 60); x < b.x + b.w; ) {
      const w = rng.range(26, 120) * (1 - 0.5 * t);
      if (rng.chance(0.95 - 0.85 * t)) L.fill(sliver(x, x + w, lineAt(back, x + w / 2) + d + rng.range(-1, 1), 2.6 + 1.6 * t, rng.range(-0.6, 0.6)), bank, 0.22 - 0.08 * t);
      x += w * rng.range(0.5, 0.95);
    }
  }
  L.flush();
  yield;

  for (const t of input.trees) {
    if (t.reflectAbout === undefined) continue;
    const about = t.reflectAbout;
    const down = (y: number) => about + (about - y) * SQUEEZE.tree;
    const up = (y: number) => about - (y - about) / SQUEEZE.tree;
    const leaf = mix(mix(foliageFor(t.distance).mid, PIGMENTS.olive, 0.35), PIGMENTS.celadonDeep, 0.35);
    for (const [cx, cy, r] of t.pads) {
      const ry = r * 0.62 * SQUEEZE.tree;
      const y = down(cy);
      const chord: Chord = (yy) => {
        const v = (yy - y) / ry;
        if (Math.abs(v) >= 1) return null;
        const half = r * Math.sqrt(1 - v * v) * (0.82 + 0.25 * Math.sin(yy * 0.9 + cx));
        return [cx - half, cx + half];
      };
      mirrorInto(L, rng, y - ry, y + ry, chord, leaf, 0.42);
    }
    const bark = mix(atmos(PIGMENTS.wood, t.distance), WATER.dark, 0.5);
    for (const [i, line] of [...t.stems, ...t.limbs].entries()) {
      const w = t.width * (i < t.stems.length ? 0.62 : 0.34);
      const ys = line.map((q) => down(q.y));
      mirrorInto(L, rng, Math.max(back[0]!.y - 110, Math.min(...ys)), Math.max(...ys), (y) => {
        const x = climbAt(line, up(y));
        return x === null ? null : [x - w, x + w];
      }, bark, 0.5);
    }
    L.flush();
    yield;
  }

  for (const s of input.shrubs) {
    mirrorInto(L, rng, s.y + 10, s.y + 10 + s.r * 0.9, (y) => {
      const half = s.r * 1.1 * Math.sqrt(Math.max(0, 1 - ((y - s.y - 10) / (s.r * 0.9)) ** 2));
      return [s.x - half, s.x + half];
    }, mix(PIGMENTS.sage, PIGMENTS.celadonDeep, 0.4), 0.4);
  }

  // stones: the silhouette turned over at its foot, darker and duller than the stone
  const stone = mix(PIGMENTS.stoneDark, PIGMENTS.celadonDeep, 0.4);
  const stoneRows = (outline: readonly Pt[], foot: number, h: number) => {
    const depth = h * SQUEEZE.stone;
    mirrorInto(L, rng, foot - 3, foot + depth, (y) => spanAt(outline, foot - 1.5 - Math.max(0, y - foot) / SQUEEZE.stone), stone, 0.62);
    // the side away from the light stays darkest
    mirrorInto(L, rng, foot - 1, foot + depth * 0.7, (y) => {
      const c = spanAt(outline, foot - 1.5 - Math.max(0, y - foot) / SQUEEZE.stone);
      return c && [c[0] + (c[1] - c[0]) * 0.5, c[1]];
    }, WATER.dark, 0.3);
  };
  // a boulder in front of the water hides its own reflection
  for (const r of scene.rocks) if (r.y < 580) stoneRows(rockOutline(r, input.seed), r.y, r.h);
  EDGE_STONES.forEach((s, i) => stoneRows(edgeStoneOutline(i), s.y, s.h));
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.8, edge: 0.14, edgeWidth: 1.6, sharpness: 0.3, centreLift: 0, granulation: 0.25, flow: 0.45, flowScale: 40 });
  yield;

  // level light breaking the reflections: loose flights of slivers, longer and closer far off
  const lifts = rng.fork('lifts');
  const light = p.layer(padRect(b, 6));
  light.ctx.save();
  light.clip(clip);
  for (let i = 0; i < 46; i++) {
    const near = lifts.next() ** 1.25;
    const x = lifts.range(b.x, b.x + b.w);
    const y = lineAt(back, x) + 12 + near * (b.h * 0.72);
    const n = lifts.int(2, 6);
    for (let k = 0; k < n; k++) {
      const w = lifts.range(8, 62) * (1.1 - 0.5 * near);
      const at = x + lifts.gaussian(0, 34);
      light.fill(sliver(at - w / 2, at + w / 2, y + lifts.gaussian(0, 4 + 6 * near), lifts.range(0.7, 1.9) * (0.8 + 0.7 * near), lifts.range(-0.8, 0.8)), mix(PAPER_WHITE, WATER.sky, 0.25), lifts.range(0.35, 0.8));
    }
  }
  light.ctx.restore();
  light.flush();
  yield;
  yield* light.dryParts({ ...LIFT, opacity: 0.5 });
  yield;
}

/**
 * The surface and what lies close to it, wet in one layer: the shadow under the far bank's lip, the
 * stones of the bed near the front, a breath of wind on the open water.
 */
export function* paintWaterDetail(p: Painter, rng: Rng, pond: readonly Pt[]): Strokes {
  const b = bounds(pond);
  const { back, front } = pondEdges(pond);
  const L = p.layer(padRect(b, 6));
  L.ctx.save();
  L.clip(waterEdge(pond));

  // the bank stands a hand above the water: a dark, uneven line under it, open here and there
  const deep = createSimplex2D(rng.fork('recess'));
  for (const [reach, alpha] of [[9, 0.2], [5.5, 0.34], [3.2, 0.55]] as const) {
    for (let x = b.x - 4; x < b.x + b.w; ) {
      const w = rng.range(50, 150);
      const xs = Array.from({ length: 10 }, (_, i) => x + (w * i) / 9);
      L.fill([
        ...xs.map((q) => ({ x: q, y: lineAt(back, q) - 4 })),
        ...xs.slice().reverse().map((q, i) => ({ x: q, y: lineAt(back, q) + reach * (0.75 + 0.6 * deep(q / 22, reach)) * Math.sin(Math.PI * ((i + 0.6) / 10.2)) ** 0.4 })),
      ], WATER.dark, alpha);
      x += w + rng.range(-8, 14);
    }
  }
  yield;

  // the bed: flat stones and gravel, clearest over the beach, gone a few paces out
  for (let i = 0; i < 230; i++) {
    const x = rng.chance(0.62) ? rng.range(PEBBLE_BEACH.x0 - 10, PEBBLE_BEACH.x1 + 10) : rng.range(b.x + 90, b.x + b.w - 30);
    const out = rng.next() ** 1.7;
    const y = lineAt(front, x) - 2 - out * 62;
    const r = rng.range(1.3, 6.5) * (1 - 0.35 * out);
    const pig = rng.pick([WATER.bedDark, WATER.bedDark, PIGMENTS.stoneDark, mix(PIGMENTS.stoneWarm, PIGMENTS.wood, 0.4)]);
    L.fill(blob(x, y, r * 1.5, r * 0.52, rng, { points: 10, irregularity: 0.25 }), pig, rng.range(0.2, 0.5) * (1 - 0.8 * out));
  }
  yield;

  // a breath of wind: short dark ripples in two loose drifts, none ruled
  for (const [cx, cy, rx, ry, n] of [
    [b.x + b.w * 0.63, b.y + b.h * 0.6, 105, 24, 46],
    [b.x + b.w * 0.27, b.y + b.h * 0.5, 70, 16, 24],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const y = cy + rng.gaussian(0, 0.5) * ry;
      const x = cx + rng.gaussian(0, 0.5) * rx + (y - cy) * 1.2;
      const w = rng.range(5, 24);
      L.fill(sliver(x - w / 2, x + w / 2, y, rng.range(0.7, 1.5), rng.range(-1.4, 0.3)), WATER.deep, rng.range(0.3, 0.6));
    }
  }
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.72, edge: 0.25, edgeWidth: 0.9, sharpness: 0.5, centreLift: 0.12, granulation: 0.35, flow: 0.4, flowScale: 24 });
  yield;
}
