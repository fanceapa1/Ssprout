/**
 * The Japanese garden's borrowed scenery (AJ6): three ridges stepping from blue to green, mist left
 * as paper between them, cedars and round crowns on the nearer slopes and a temple roof half in the
 * trees. Always paler than the garden. docs/systems/scene.md › Borrowed scenery.
 */
import type { Rng } from '../core/rng';
import { createSimplex2D, mix, smoothPath, type DryOptions, type Painter, type Pigment, type WetLayer } from '../paint';
import { WORLD_W, type Pt } from '../render/viewport';
import { smooth } from './ground-forms';
import { HILLS } from './layout';
import type { Strokes } from './paint-land';
import { fieldInto } from './paint-garden-ground';
import { band, box } from './pavilion-kit';

type Line = (x: number) => number;

/** Light and yellow: the hour's sky is multiplied over all of it. */
const FAR = { body: '#b0c4d4', shade: '#8fa9c2', lit: '#d9e3e6' } satisfies Record<string, Pigment>;
const MID: readonly Pigment[] = ['#93adae', '#a3bab6', '#b7c9bb'];
const NEAR: readonly Pigment[] = ['#7f9c8a', '#93ac93', '#abbe9d', '#c3cfa6'];
const WOODS: readonly Pigment[] = ['#6d8a74', '#829c7a', '#9bb07f', '#b8c48e', '#d2d7a5'];
const TEMPLE = { roof: '#a0a2a2', shade: '#83878c', wall: '#f0e7d3', post: '#ab957e' } satisfies Record<string, Pigment>;

const FAR_DRY: DryOptions = { opacity: 0.85, edge: 0, edgeWidth: 1.6, sharpness: 0.12, centreLift: 0, granulation: 0.3, flow: 0.4, flowScale: 70 };
const WOOD_DRY: DryOptions = { opacity: 0.92, edge: 0.18, edgeWidth: 0.8, sharpness: 0.35, centreLift: 0.03, granulation: 0.3, granules: 0.05, flow: 0.4, flowScale: 30, darken: 0.15, blend: 'source-over' };

/** A ridge line as a function of world x. */
function ridgeLine(ridge: readonly Pt[]): Line {
  const line = smoothPath([...ridge], 8);
  return (x) => {
    const i = Math.max(1, line.findIndex((q) => q.x >= x));
    const [a, b] = [line[i - 1]!, line[i]!];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
  };
}

/** The ridge between the two of the layout: blue-green, higher at the sides. */
const MIDDLE: readonly Pt[] = [
  { x: -60, y: 356 }, { x: 90, y: 349 }, { x: 260, y: 362 }, { x: 430, y: 352 }, { x: 610, y: 360 }, { x: 800, y: 366 },
  { x: 960, y: 356 }, { x: 1110, y: 344 }, { x: 1270, y: 351 }, { x: 1420, y: 343 }, { x: 1660, y: 358 },
];

/** Where the wood behind the meadow stands thick (1) and where the valley opens (0). */
const woodAt: Line = (x) => Math.max(smooth(330, 60, x), smooth(380, 470, x) * smooth(660, 570, x), 0.8 * smooth(690, 730, x) * smooth(850, 800, x), smooth(960, 1060, x));

/** A cedar: a narrow cone with a few drooping, uneven tiers. */
function cedar(x: number, y: number, h: number, w: number, rng: Rng): Pt[] {
  const n = 5;
  const side = (s: number): Pt[] =>
    Array.from({ length: n * 2 }, (_, i) => {
      const t = Math.ceil((i + 1) / 2) / n;
      const reach = (w / 2) * t ** 0.8 * (i % 2 ? 0.62 : rng.range(0.85, 1.2));
      return { x: x + s * reach, y: y - h * (1 - t) + (i % 2 ? h * 0.02 : 0) };
    });
  return [{ x, y: y - h }, ...side(1), ...side(-1).reverse()];
}

/** A round crown seen far off: bumpy above, flat below. */
function crown(x: number, y: number, w: number, h: number, rng: Rng): Pt[] {
  const ph = rng.range(0, 6);
  // a near crown is seen leaf by leaf at its rim
  const n = w > 9 ? 26 : 12;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + 0.14 * Math.sin(a * 3 + ph) + (n > 12 ? 0.07 * Math.sin(a * 7 + ph * 2) : 0) + rng.range(-0.08, 0.08);
    return { x: x + Math.cos(a) * w * 0.5 * k, y: y - h * 0.45 + Math.sin(a) * h * (Math.sin(a) > 0 ? 0.35 : 0.55) * k };
  });
}

/** Mist eating a layer from below: many thin lifts one under another, so no front shows. */
function mist(L: WetLayer, from: Line, depth: number, rng: Rng, low: number): void {
  const noise = createSimplex2D(rng);
  for (let q = 0; q < 22; q++) {
    const t = q / 21;
    L.lift(band(-20, WORLD_W + 20, (x) => from(x) + depth * (1.2 * t + 0.35 * noise(x / 120, t * 0.6)) + 0.8 * noise(x / 17, t * 2), () => low, 9), 0.04 + 0.4 * t * t);
  }
}

/** The blue mountains: loaded at the crest, spurs with one side turned from the light, their feet lost in mist. */
function* farRidge(p: Painter, rng: Rng): Strokes {
  const line = ridgeLine(HILLS[0]!.ridge);
  const crest = createSimplex2D(rng.fork('crest'));
  const spurs = createSimplex2D(rng.fork('spurs'));
  const top: Line = (x) => line(x) - 0.8 * (1 + crest(x / 70, 1)) - 0.5 * (1 + crest(x / 19, 4)) - 0.25 * (1 + crest(x / 6, 7));
  const L = p.layer({ x: -20, y: 292, w: WORLD_W + 40, h: 108 });
  if (!L.empty) {
    const tones = [FAR.lit, FAR.body, FAR.shade].map((c) => parseInt(c.slice(1), 16));
    yield* fieldInto(L, (x, y, out, o) => {
      const d = y - top(x);
      if (d < -8) return;
      // spurs fan down from the crest: folds that widen as they fall
      const u = x + 14 * spurs(x / 150, y / 60);
      const fold = 0.65 * spurs(u / 40 + d / 60, 2 + d / 90) + 0.35 * spurs(u / 15 - d / 36, 6 + d / 50);
      const v = Math.max(0, Math.min(2, 1 + 0.95 * fold + 0.35 * smooth(14, 0, d)));
      const [from, to] = [tones[Math.min(1, Math.floor(v))]!, tones[Math.min(1, Math.floor(v)) + 1]!];
      const t = v - Math.min(1, Math.floor(v));
      for (let k = 0; k < 3; k++) {
        const s = 16 - k * 8;
        out[o + k] = ((from >> s) & 255) * (1 - t) + ((to >> s) & 255) * t;
      }
      out[o + 3] = 0.9 * smooth(58 + 12 * spurs(x / 110, 30), 12, d) * (0.8 + 0.2 * v);
    });
    L.lift(band(-20, WORLD_W + 20, () => 280, top, 3), 1);
    L.flush();
    yield;
  }
  yield* L.dryParts(FAR_DRY);
  yield;
}

interface Slope {
  top: Line;
  /** how far down the slope trees are drawn, and where its mist starts and ends */
  depth: number;
  from: number;
  fade: number;
  tones: readonly Pigment[];
  size: number;
  low: number;
  /** how strongly single trees stand out */
  k: number;
}

/** A wooded slope: a solid body, crowns in drifts of light and shade, cedars breaking the skyline. */
function* slope(p: Painter, rng: Rng, s: Slope): Strokes {
  const L = p.layer({ x: -20, y: 322, w: WORLD_W + 40, h: s.low - 322 });
  if (!L.empty) {
    const noise = createSimplex2D(rng.fork('drift'));
    const n = s.tones.length;
    const bumpy: Line = (x) => s.top(x) - s.size * 0.25 * (1 + noise(x / (s.size * 1.6), 3)) - s.size * 0.12 * noise(x / (s.size * 0.6), 8);
    L.fill(band(-20, WORLD_W + 20, bumpy, () => s.low - 1, s.size * 0.4), s.tones[1]!, 0.96);
    let count = 0;
    // rows of trees down the slope, the farther first
    for (let row = 0; row * s.size * 0.55 < s.depth; row++) {
      for (let x = -20 + rng.range(0, s.size); x < WORLD_W + 20; x += s.size * rng.range(0.4, 1)) {
        const y = s.top(x) + row * s.size * 0.55 + rng.range(-0.2, 0.4) * s.size;
        const d = noise(x / 90, y / 24 + row * 0.2);
        const light = 0.5 + 0.42 * d + rng.range(-0.18, 0.18);
        const tone = s.tones[Math.max(0, Math.min(n - 1, Math.floor(light * n)))]!;
        const stand = noise(x / 62 + 40, y / 50) > 0.22;
        if (stand && rng.chance(0.75)) L.fill(cedar(x, y + s.size * 0.5, s.size * rng.range(1.1, 2), s.size * rng.range(0.42, 0.6), rng), mix(tone, s.tones[0]!, 0.55), s.k);
        else L.fill(crown(x, y + s.size * 0.4, s.size * rng.range(0.8, 1.5), s.size * rng.range(0.6, 0.95), rng), tone, s.k * 0.85);
        if (++count % 160 === 0) {
          L.flush();
          yield;
        }
      }
    }
    mist(L, (x) => s.top(x) + s.from + 6 * noise(x / 130, 20), s.fade, rng.fork('mist'), s.low + 4);
    L.flush();
    yield;
  }
  yield* L.dryParts(WOOD_DRY);
  yield;
}

/** A hall's hip-and-gable roof over the trees, its eaves lifting at the corners. */
function temple(L: WetLayer, x: number, y: number, s: number): void {
  const eave = (u: number) => y - 1.4 * s * Math.abs(u) ** 3;
  L.fill(box(x - 9 * s, y - 1, x + 9 * s, y + 9 * s), TEMPLE.wall, 0.95);
  for (const u of [-8.4, -4.4, 0, 4.4, 8.4]) L.fill(box(x + u * s - 0.35 * s, y, x + u * s + 0.35 * s, y + 9 * s), TEMPLE.post, 0.8);
  L.fill(box(x - 9 * s, y, x + 9 * s, y + 2.4 * s), TEMPLE.shade, 0.6);
  const edge = Array.from({ length: 13 }, (_, i) => i / 6 - 1);
  const slopeAt = (u: number, t: number): Pt => ({ x: x + u * s * (13 - 8 * t ** 0.6), y: eave(u) - t * 8.6 * s });
  L.fill([...edge.map((u) => slopeAt(u, 0)), ...edge.slice().reverse().map((u) => slopeAt(u, 1))], TEMPLE.roof, 0.97);
  L.fill([...edge.filter((u) => u >= 0).map((u) => slopeAt(u, 0)), slopeAt(1, 1), slopeAt(0.3, 1)], TEMPLE.shade, 0.35);
  L.fill([...edge.map((u) => slopeAt(u, 0)), ...edge.slice().reverse().map((u) => ({ x: slopeAt(u, 0).x * 0.99 + x * 0.01, y: eave(u) + 1.1 * s }))], TEMPLE.shade, 0.9);
  // the gable's ridge, its ends turned up
  L.fill([{ x: x - 5.6 * s, y: y - 10.6 * s }, { x: x - 4.6 * s, y: y - 9.7 * s }, { x: x + 4.6 * s, y: y - 9.7 * s }, { x: x + 5.6 * s, y: y - 10.6 * s }, { x: x + 5 * s, y: y - 8.2 * s }, { x: x - 5 * s, y: y - 8.2 * s }], TEMPLE.shade, 0.95);
}

/** The wood at the meadow's far edge, in groups with the valley's mist between them. */
function* wood(p: Painter, rng: Rng): Strokes {
  const L = p.layer({ x: -20, y: 348, w: WORLD_W + 40, h: 80 });
  if (!L.empty) {
    const noise = createSimplex2D(rng.fork('stand'));
    const n = WOODS.length;
    temple(L, 776, 397, 1.25);
    L.flush();
    yield;
    // the shade between the trunks, under everything
    for (let x = -20; x < WORLD_W + 20; x += 7) if (woodAt(x) > 0.3) {
      const k = Math.min(0.5, woodAt(x) - 0.3);
      L.fill(crown(x, 409, 12 + 20 * k, 6 + 22 * k, rng), WOODS[1]!, k);
    }
    let count = 0;
    for (const [row, foot] of [[0, 404], [1, 409], [2, 414]] as const) {
      for (let x = -20 + rng.range(0, 8); x < WORLD_W + 20; x += rng.range(4, 9)) {
        const k = woodAt(x) - row * 0.08;
        if (k < 0.3 || rng.next() > 0.35 + k) continue;
        // the trees before the temple stay under its eaves
        const open = Math.abs(x - 776) < 22 ? 0.45 : 1;
        const d = noise(x / 34, row * 3);
        const h = (11 + 13 * k + 7 * d - row * 4.5) * rng.range(0.8, 1.15) * open;
        const y = foot + 2 * noise(x / 50, row);
        const a = 0.35 + 0.6 * k;
        if (row < 2 && noise(x / 48 + 9, row) > 0.18) {
          const w = h * rng.range(0.32, 0.46);
          const at = rng.fork(`c${row}${count}`);
          L.fill(cedar(x, y, h * rng.range(1, 1.45), w, at), WOODS[0]!, a);
          L.fill(cedar(x - w * 0.18, y - h * 0.12, h * 1.05, w * 0.5, at), WOODS[1]!, a * 0.7);
        } else {
          const w = h * rng.range(0.8, 1.3);
          L.fill(crown(x, y, w, h * 0.85, rng), WOODS[1]!, a);
          for (let q = 0; q < 6; q++) {
            const [u, v] = [rng.range(-0.42, 0.42), rng.range(0.15, 0.85)];
            const light = 0.2 + 0.5 * v - 0.4 * u + rng.range(-0.12, 0.12);
            L.fill(crown(x + u * w, y - h * 0.8 * v + 1, w * rng.range(0.16, 0.32), h * rng.range(0.12, 0.2), rng), WOODS[Math.max(0, Math.min(n - 1, Math.floor(light * n)))]!, a * 0.8);
          }
        }
        if (++count % 40 === 0) {
          L.flush();
          yield;
        }
      }
    }
    mist(L, (x) => 398 + 4 * noise(x / 140, 30), 9, rng.fork('mist'), 430);
    L.flush();
    yield;
  }
  yield* L.dryParts({ ...WOOD_DRY, flowScale: 16 });
  yield;
}

/** The borrowed scenery, far to near. */
export function* paintHills(p: Painter, rng: Rng): Strokes {
  yield* farRidge(p, rng.fork('far'));
  yield* slope(p, rng.fork('middle'), { top: ridgeLine(MIDDLE), depth: 16, from: 6, fade: 22, tones: MID, size: 5, low: 402, k: 0.4 });
  yield* slope(p, rng.fork('near'), { top: ridgeLine(HILLS[1]!.ridge), depth: 24, from: 10, fade: 22, tones: NEAR, size: 7.5, low: 418, k: 0.62 });
  yield* wood(p, rng.fork('wood'));
}
