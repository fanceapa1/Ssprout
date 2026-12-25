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
import { cutTo } from './pavilion-kit';

/** The water's own mixtures, light to dark, and the bed seen through it. */
export const WATER = {
  pale: mix(PIGMENTS.celadon, PIGMENTS.washi, 0.38),
  sky: mix(PIGMENTS.celadon, lighten(PIGMENTS.cerulean, 0.55), 0.4),
  deep: mix(PIGMENTS.celadonDeep, PIGMENTS.olive, 0.42),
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
  const xs = Array.from({ length: Math.ceil((b.w + 40) / 16) + 1 }, (_, i) => b.x - 20 + i * 16);
  L.fill([{ x: b.x - 9, y: b.y - 9 }, { x: b.x + b.w + 9, y: b.y - 9 }, { x: b.x + b.w + 9, y: b.y + b.h + 9 }, { x: b.x - 9, y: b.y + b.h + 9 }], WATER.pale, 0.62);
  // the open sky lying on the middle of the water
  for (let k = 0; k < 9; k++) {
    L.fill(blob(b.x + b.w * 0.5 + rng.range(-20, 20), b.y + b.h * 0.5, b.w * (0.44 - k * 0.035), b.h * (0.27 - k * 0.022), rng, { irregularity: 0.12, points: 48 }), WATER.sky, 0.065);
    yield;
  }
  L.flush();
  yield;
  // the far side mirrors the bank and the woods behind it: deep under the edge, lost forward
  for (let k = 0; k < 18; k++) {
    const d = 9 + 0.34 * k * k;
    L.fill([...back.map((q) => ({ x: q.x, y: q.y - 8 })), ...xs.slice().reverse().map((x) => ({ x, y: lineAt(back, x) + d * (1 + 0.3 * wander(x / 170, k * 0.5)) }))], k < 5 ? WATER.dark : WATER.deep, k < 5 ? 0.11 : 0.075);
    yield;
  }
  L.flush();
  yield;
  // the near side is seen into: the warm bed rises toward the front edge
  for (let k = 0; k < 14; k++) {
    const d = 6 + k * 5.8;
    L.fill([...xs.map((x) => ({ x, y: lineAt(front, x) - d * (1 + 0.4 * wander(x / 70, 9 + k * 0.6)) })), ...front.slice().reverse().map((q) => ({ x: q.x, y: q.y + 10 }))], WATER.bed, 0.06);
    yield;
  }
  // over the pebble beach it thins to nothing
  for (let k = 0; k < 6; k++) {
    const d = 3 + k * 5;
    const beach = xs.filter((x) => beachAt(x) > 0);
    L.lift([...beach.map((x) => ({ x, y: lineAt(front, x) - d * beachAt(x) * (1 + 0.4 * wander(x / 40, 20 + k)) })), ...beach.slice().reverse().map((x) => ({ x, y: lineAt(front, x) + 8 }))], 0.13);
  }
  cutTo(L, waterEdge(pond));
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.95, edge: 0.16, edgeWidth: 3, sharpness: 0.18, centreLift: 0.04, granulation: 0.35, granules: 0.05, flow: 0.32, flowScale: 130 });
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
 * A reflection as the surface shows it: the shape hung from the shore in thin washes, each shorter
 * than the last so it pales with depth, its sides wavering more and more, here and there broken
 * through, and a few level strokes come loose from its edges. `soft`: more washes, narrower as they deepen.
 */
export function mirrorInto(L: WetLayer, rng: Rng, y0: number, y1: number, chord: Chord, pigment: Pigment, alpha: number, soft = false): void {
  const ph = rng.range(0, Math.PI * 2);
  const sway = (y: number, t: number) => Math.sin(y * 0.24 + ph) * (0.2 + 2 * t);
  const washes = soft ? 9 : 3;
  const thin = soft ? 1 - (1 - alpha * 0.45) ** (3 / washes) : alpha * 0.45;
  for (let k = 0; k < washes; k++) {
    const reach = soft ? 1.04 - (k / washes) * 0.86 : [1, 0.74, 0.46][k]!;
    // the deeper a wash hangs, the narrower: no upright side stands in the water
    const slim = soft ? 9 * (1 - k / (washes - 1)) : 0;
    const end = y0 + (y1 - y0) * reach;
    let left: Pt[] = [];
    let right: Pt[] = [];
    const flush = () => {
      if (left.length > 1) L.fill([...left, ...right.reverse()], pigment, thin);
      left = [];
      right = [];
    };
    for (let y = y0; y < end; ) {
      const t = (y - y0) / (y1 - y0);
      const [step, jl, jr, gap] = [rng.range(0.8, 2.2) * (1 + t), rng.range(-1, 1), rng.range(-1, 1), rng.chance(0.13 * t)];
      const c = gap ? null : chord(y);
      if (!c) flush();
      else {
        const j = Math.min(0.4 + 6 * t, (c[1] - c[0]) * 0.3);
        const pull = Math.min(slim * (0.35 + t), (c[1] - c[0]) * 0.2);
        left.push({ x: c[0] + pull + sway(y, t) + jl * j, y });
        right.push({ x: c[1] - pull + sway(y, t) + jr * j, y });
      }
      y += step;
    }
    flush();
  }
  for (let i = 0; i < (y1 - y0) / 5; i++) {
    const t = rng.range(0.25, 1.12);
    const y = y0 + (y1 - y0) * t;
    const [far, w, h] = [rng.chance(0.5), rng.range(5, 22), rng.range(0.8, 1.8)];
    const c = chord(Math.min(y, y1 - (y1 - y0) * 0.12));
    if (!c) continue;
    const m = Math.min(1, (c[1] - c[0]) / 24);
    const x = c[far ? 1 : 0] + sway(y, t) + rng.range(-5, 5) * m;
    L.fill(sliver(x - (w / 2) * m, x + (w / 2) * m, y, h, rng.range(-0.4, 0.4)), pigment, alpha * 0.6);
  }
}

/** The span of a closed outline at height `y`. */
export function spanAt(poly: readonly Pt[], y: number): [number, number] | null {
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

/** Every static reflection, in one wet layer cut to the water, then the level light that breaks it. */
export function* paintReflections(p: Painter, rng: Rng, input: ReflectionInput): Strokes {
  const { scene } = input;
  const b = bounds(scene.pond);
  const { back } = pondEdges(scene.pond);
  const clip = waterEdge(scene.pond);
  const L = p.layer(padRect(b, 6));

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
    const leaf = mix(mix(foliageFor(t.distance).mid, PIGMENTS.olive, 0.3), PIGMENTS.celadonDeep, 0.5);
    // a crown on the water: loose level dabs, thick in the middle of each pad and thinning out of it
    for (const [cx, cy, r] of t.pads) {
      const y = down(cy);
      const ry = r * 0.66 * SQUEEZE.tree;
      for (let i = 0; i < r * 1.7; i++) {
        const [u, v] = [rng.gaussian(0, 0.4), rng.gaussian(0, 0.46)];
        const w = 9 + r * rng.range(0.15, 0.85) * Math.max(0.2, 1 - 0.6 * Math.hypot(u, v));
        const x = cx + u * r + Math.sin(y * 0.2 + v * 4) * 2;
        L.fill(sliver(x - w / 2, x + w / 2, y + v * ry, rng.range(1.2, 4.2), rng.range(-0.8, 0.8)), leaf, rng.range(0.12, 0.27));
      }
    }
    const bark = mix(atmos(PIGMENTS.wood, t.distance), WATER.dark, 0.5);
    for (const [i, line] of [...t.stems, ...t.limbs].entries()) {
      const w = t.width * (i < t.stems.length ? 0.62 : 0.34);
      const ys = line.map((q) => down(q.y));
      mirrorInto(L, rng, Math.max(back[0]!.y - 110, Math.min(...ys)), Math.max(...ys), (y) => {
        const x = climbAt(line, up(y));
        return x === null ? null : [x - w, x + w];
      }, bark, i < t.stems.length ? 0.34 : 0.18, true);
    }
    L.flush();
    yield;
  }

  for (const s of input.shrubs) {
    mirrorInto(L, rng, s.y + 10, s.y + 10 + s.r * 0.9, (y) => {
      const half = s.r * 1.1 * Math.sqrt(Math.max(0, 1 - ((y - s.y - 10) / (s.r * 0.9)) ** 2));
      return [s.x - half, s.x + half];
    }, mix(PIGMENTS.sage, PIGMENTS.celadonDeep, 0.4), 0.4, true);
  }

  // stones: the silhouette turned over at its foot, darker and duller than the stone
  const stone = mix(PIGMENTS.stoneDark, PIGMENTS.celadonDeep, 0.4);
  const hang = (outline: readonly Pt[], foot: number, h: number) => {
    const depth = h * SQUEEZE.stone;
    const at: Chord = (y) => spanAt(outline, foot - Math.max(h * 0.22, (y - foot) / SQUEEZE.stone));
    mirrorInto(L, rng, foot - 11, foot + depth, at, stone, 0.6, true);
    // the side away from the light stays darkest
    mirrorInto(L, rng, foot - 11, foot + depth * 0.62, (y) => {
      const c = at(y);
      return c && [c[0] + (c[1] - c[0]) * 0.55, c[1]];
    }, WATER.dark, 0.26, true);
  };
  // a boulder in front of the water hides its own reflection
  for (const r of scene.rocks) if (r.y < 580) hang(rockOutline(r, input.seed), r.y, r.h);
  EDGE_STONES.forEach((s, i) => hang(edgeStoneOutline(i), s.y, s.h));
  cutTo(L, clip);
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.8, edge: 0.14, edgeWidth: 1.6, sharpness: 0.3, centreLift: 0, granulation: 0.25, flow: 0.45, flowScale: 40 });
  yield;

  // level light breaking the reflections: loose flights of slivers, longer and closer far off
  const lifts = rng.fork('lifts');
  const light = p.layer(padRect(b, 6));
  for (let i = 0; i < 46; i++) {
    const near = lifts.next() ** 1.25;
    const x = lifts.range(b.x, b.x + b.w);
    const y = lineAt(back, x) + 12 + near * (b.h * 0.72);
    const n = lifts.int(2, 6);
    for (let k = 0; k < n; k++) {
      const w = lifts.range(10, 78) * (1.1 - 0.5 * near);
      const at = x + lifts.gaussian(0, 34);
      light.fill(sliver(at - w / 2, at + w / 2, y + lifts.gaussian(0, 4 + 6 * near), lifts.range(0.5, 1.4) * (0.8 + 0.7 * near), lifts.range(-0.8, 0.8)), mix(PAPER_WHITE, WATER.sky, 0.25), lifts.range(0.35, 0.8));
    }
  }
  cutTo(light, clip);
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
  L.flush();
  yield;

  // the bed: flat stones and gravel, clearest over the beach, gone a few paces out
  for (let i = 0; i < 230; i++) {
    const x = rng.chance(0.62) ? rng.range(PEBBLE_BEACH.x0 - 10, PEBBLE_BEACH.x1 + 10) : rng.range(b.x + 90, b.x + b.w - 30);
    const out = rng.next() ** 1.7;
    const y = lineAt(front, x) - 2 - out * 62;
    const r = rng.range(1.3, 6.5) * (1 - 0.35 * out);
    const pig = rng.pick([WATER.bedDark, WATER.bedDark, PIGMENTS.stoneDark, mix(PIGMENTS.stoneWarm, PIGMENTS.wood, 0.4)]);
    L.fill(blob(x, y, r * 1.5, r * 0.52, rng, { points: 14, irregularity: 0.14 }), pig, rng.range(0.2, 0.5) * (1 - 0.8 * out));
  }
  L.flush();
  yield;

  // a breath of wind: short dark ripples in two loose drifts, none ruled
  for (const [cx, cy, rx, ry, n] of [
    [b.x + b.w * 0.63, b.y + b.h * 0.6, 120, 26, 60],
    [b.x + b.w * 0.27, b.y + b.h * 0.5, 80, 18, 30],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const y = cy + rng.gaussian(0, 0.5) * ry;
      const x = cx + rng.gaussian(0, 0.5) * rx + (y - cy) * 1.2;
      const w = rng.range(9, 40);
      L.fill(sliver(x - w / 2, x + w / 2, y, rng.range(0.8, 1.9), rng.range(-1.2, 0.8)), PIGMENTS.celadonMid, rng.range(0.2, 0.45));
    }
  }
  cutTo(L, waterEdge(pond));
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.72, edge: 0.25, edgeWidth: 0.9, sharpness: 0.5, centreLift: 0.12, granulation: 0.35, flow: 0.4, flowScale: 24 });
  yield;
}
