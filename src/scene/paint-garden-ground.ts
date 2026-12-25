/**
 * The Japanese garden's ground (AJ5): moss mounds from sunlit yellow-green to blue-green shade, the
 * worn earth of the path, the stepping stones and the grass. Every mark takes its tone from one
 * light field (`ground-forms.ts`), on cells of the world. docs/systems/scene.md › Ground.
 */
import type { Rng } from '../core/rng';
import { PIGMENTS, blob, bounds, createSimplex2D, mix, padRect, pointInPolygon, type DryOptions, type Painter, type Pigment, type Rect, type WetLayer } from '../paint';
import { cutTo } from '../paint/cut';
import { WORLD_W, type Pt } from '../render/viewport';
import type { SceneGeometry, Stone } from './geometry';
import { GROUND_TOP, bareAt, calmAt, lightAt, lipAt, nearness, smooth, stepStones, type StepStone } from './ground-forms';
import type { TuftSpec } from './layout';
import { paintedRect } from './paint-ground';
import { atmos, type Strokes } from './paint-land';
import { fillUnder } from './pavilion-kit';
import { perspectiveScale } from './slots';

/** Moss from the deepest hollow to a sunny crest. */
const MOSS: readonly Pigment[] = [
  mix(PIGMENTS.olive, PIGMENTS.celadonDeep, 0.27),
  mix(mix(PIGMENTS.olive, PIGMENTS.sage, 0.5), PIGMENTS.celadonMid, 0.15),
  mix(PIGMENTS.sage, PIGMENTS.sap, 0.4),
  mix(PIGMENTS.sap, PIGMENTS.sageLight, 0.45),
  mix(mix(PIGMENTS.sageLight, PIGMENTS.gold, 0.2), PIGMENTS.washiDeep, 0.2),
];
const EARTH = {
  dust: mix(PIGMENTS.washiDeep, PIGMENTS.stoneWarm, 0.45),
  damp: mix(PIGMENTS.stoneWarm, PIGMENTS.wood, 0.45),
  dark: mix(PIGMENTS.wood, PIGMENTS.sumi, 0.5),
} satisfies Record<string, Pigment>;
const STONE = {
  granite: { under: '#f4eee2', body: '#c4bcad', shade: '#8b8480', deep: '#4f4a49', stain: '#b99a72' },
  schist: { under: '#eef0e6', body: '#b3baac', shade: '#76837f', deep: '#46504c', stain: '#9c946c' },
} satisfies Record<string, Record<string, Pigment>>;
const GRAVEL: readonly Pigment[] = ['#a59b8c', '#8d877e', '#c2b6a2', '#b39c80', '#9aa096', '#d8cfbf'];

const LINE_DRY: DryOptions = { opacity: 0.9, edge: 0.25, edgeWidth: 0.6, sharpness: 0.7, centreLift: 0, granulation: 0.25, flow: 0.35, flowScale: 9 };

/** Moss of light `v` (0..1) seen at world y: far moss is paler and cooler. */
function moss(v: number, y: number): Pigment {
  const t = Math.max(0, Math.min(1, v)) * (MOSS.length - 1);
  const i = Math.min(MOSS.length - 2, Math.floor(t));
  return atmos(mix(MOSS[i]!, MOSS[i + 1]!, Math.round((t - i) * 6) / 6), Math.round((1 - nearness(y)) * 8) * 0.095);
}

/** A flat brush dab, lying along `turn`. */
function dab(x: number, y: number, rx: number, ry: number, turn: number, n = 7): Pt[] {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + 0.3;
    const [u, v] = [Math.cos(a) * rx, Math.sin(a) * ry];
    return { x: x + u * c - v * s, y: y + u * s + v * c };
  });
}

/** A blade from its foot: `w` wide, `h` tall, leaning by `lean`, its tip bent over by `bow`. */
function blade(x: number, y: number, h: number, w: number, lean: number, bow: number): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const hw = (w / 2) * (1 - t * 0.92);
    const px = x + Math.sin(lean) * h * t + bow * h * t * t;
    const py = y - Math.cos(lean) * h * t + Math.abs(bow) * h * 0.4 * t * t;
    left.push({ x: px - hw, y: py });
    right.push({ x: px + hw, y: py });
  }
  return [...left, ...right.reverse()];
}

/** The ground a painter's canvas shows (null: none). */
function groundIn(view: Rect): Rect | null {
  const y0 = Math.max(view.y, GROUND_TOP - 12);
  const y1 = Math.min(view.y + view.h, 1010);
  const x0 = Math.max(-10, view.x - 4);
  const x1 = Math.min(1610, view.x + view.w + 4);
  return y1 > y0 && x1 > x0 ? { x: x0, y: y0 - 4, w: x1 - x0, h: y1 - y0 + 8 } : null;
}

/** The cells of the world (w × h) whose marks, reaching `pad`, may show in `view`, a row at a time. */
function* rows(view: Rect, w: number, h: number, pad: number): Generator<{ i: number; j: number }[]> {
  const i0 = Math.floor((Math.max(-20, view.x) - pad) / w);
  const i1 = Math.ceil((Math.min(1620, view.x + view.w) + pad) / w);
  const j0 = Math.max(0, Math.floor((view.y - GROUND_TOP - pad) / h));
  const j1 = Math.ceil((Math.min(1010, view.y + view.h) - GROUND_TOP + pad) / h);
  for (let j = j0; j <= j1; j++) yield Array.from({ length: Math.max(0, i1 - i0 + 1) }, (_, k) => ({ i: i0 + k, j }));
}

/** Whether (x, y) lies well inside the water: its marks would only be lifted again. */
const inWater = (pond: readonly Pt[], x: number, y: number): boolean => y > 480 && y < 690 && pointInPolygon({ x: x - 20, y }, pond) && pointInPolygon({ x: x + 20, y }, pond);

/** Glazes laid one over another: the light in a few steps with soft, wandering edges, half smooth. */
function glazed(v: number, wander: number): number {
  const q = v * 6 + wander * 0.55;
  const base = Math.floor(q);
  return v * 0.4 + ((base + smooth(0.36, 0.64, q - base) - wander * 0.55) / 6) * 0.6;
}

/** `moss` for 9 depths and 33 lights, as RGB: the ground reads it at every point. */
function mossTable(): Uint8Array {
  const out = new Uint8Array(9 * 33 * 3);
  for (let d = 0; d < 9; d++) {
    for (let i = 0; i < 33; i++) {
      const c = parseInt(moss(i / 32, GROUND_TOP + (d / 8) * (980 - GROUND_TOP)).slice(1), 16);
      out.set([c >> 16, (c >> 8) & 255, c & 255], (d * 33 + i) * 3);
    }
  }
  return out;
}

/** Thinner paint toward the sides of the sheet, where the paper margins take it off. */
const sideAt = (x: number): number => 0.55 + 0.45 * smooth(20, 400, Math.min(x, WORLD_W - x));

/** Grid spacing (layer pixels) of the ground's field, and the rows painted in one part. */
const STEP = 4;
const BAND = 10;

/** A colour field: writes r, g, b (0..255) and alpha (0..1) of the world point (x, y) at `out[o]`. */
type Field = (x: number, y: number, out: Float32Array, o: number) => void;

/** Lay a continuous field into a fresh wet layer, sampled every STEP pixels and interpolated, a band of rows a part. */
export function* fieldInto(L: WetLayer, field: Field): Strokes {
  const c = L.ctx;
  const [W, H] = [c.canvas.width, c.canvas.height];
  const m = c.getTransform().inverse();
  const gw = Math.ceil(W / STEP) + 1;
  const row = (gy: number): Float32Array => {
    const out = new Float32Array(gw * 4);
    for (let gx = 0; gx < gw; gx++) field(m.a * (gx * STEP) + m.e, m.d * (gy * STEP) + m.f, out, gx * 4);
    return out;
  };
  let upper = row(0);
  for (let top = 0; top < H; top += BAND * STEP) {
    const h = Math.min(BAND * STEP, H - top);
    const img = c.createImageData(W, h);
    for (let gy = 0; gy * STEP < h; gy++) {
      const lower = row(top / STEP + gy + 1);
      for (let y = gy * STEP; y < Math.min(h, (gy + 1) * STEP); y++) {
        const v = (y - gy * STEP) / STEP;
        for (let x = 0; x < W; x++) {
          const g = (x >> 2) * 4;
          const u = (x & 3) / STEP;
          const o = (y * W + x) * 4;
          // a corner without pigment has no colour of its own: weigh the colours by their alpha
          const w = [upper[g + 3]! * (1 - u) * (1 - v), upper[g + 7]! * u * (1 - v), lower[g + 3]! * (1 - u) * v, lower[g + 7]! * u * v] as const;
          const a = w[0] + w[1] + w[2] + w[3];
          if (a <= 0.003) continue;
          for (let k = 0; k < 3; k++) img.data[o + k] = (upper[g + k]! * w[0] + upper[g + 4 + k]! * w[1] + lower[g + k]! * w[2] + lower[g + 4 + k]! * w[3]) / a;
          img.data[o + 3] = a * 255;
        }
      }
      upper = lower;
    }
    c.putImageData(img, 0, top);
    yield;
  }
}

/**
 * The banks: one continuous moss ground whose tone is the light field, so the mounds are modelled
 * by pigment and no bank has an outline. Thin over the crests, loaded in the hollows. Before the
 * pond's reserve.
 */
export function* paintBanks(p: Painter, rng: Rng): Strokes {
  const area = groundIn(paintedRect(p));
  if (!area) return;
  const L = p.layer(area);
  const table = mossTable();
  const noise = createSimplex2D(rng.fork('glaze'));
  yield* fieldInto(L, (x, y, out, o) => {
    const lip = lipAt(x);
    if (y < lip) return;
    const v = Math.max(0, Math.min(1, glazed(lightAt(x, y), noise(x / 44, y / 17) + 0.5 * noise(x / 13, y / 6))));
    const near = nearness(y);
    const i = (Math.round(near * 8) * 33 + Math.round(v * 32)) * 3;
    out[o] = table[i]!;
    out[o + 1] = table[i + 1]!;
    out[o + 2] = table[i + 2]!;
    out[o + 3] = (1 - 0.5 * v) * (0.68 + 0.32 * near) * sideAt(x) * smooth(-1, 16, y - lip) * (1 - 0.94 * bareAt(x, y));
  });
  yield* L.dryParts({ opacity: 0.86, edge: 0.05, edgeWidth: 2.5, sharpness: 0.05, centreLift: 0, granulation: 0.42, granules: 0.08, flow: 0.18, flowScale: 60 });
  yield;
}

/**
 * The moss itself: short dabs lying along the ground, darker in the hollows and light on the
 * crests, in drifts; calmer where plants stand.
 */
export function* paintMoss(p: Painter, rng: Rng, scene: SceneGeometry): Strokes {
  const view = paintedRect(p);
  const area = groundIn(view);
  if (!area) return;
  const L = p.layer(area);
  const drift = createSimplex2D(rng.fork('drift'));
  const st = scene.structure;
  const [w, h] = [24, 10];
  for (const row of rows(area, w, h, 14)) {
    for (const { i, j } of row) {
      const r = rng.fork(`m${i},${j}`);
      const near = nearness(GROUND_TOP + j * h);
      const n = near > 0.25 ? 9 : 5;
      for (let q = 0; q < n; q++) {
        const x = (i + r.next()) * w;
        const y = GROUND_TOP + (j + r.next()) * h;
        const [size, turn, tone] = [r.range(0.55, 1.15), r.gaussian(0, 0.2), r.range(-1, 1)];
        const d = drift(x / 58, y / 20);
        if (y < lipAt(x) + 3 || d < -0.25 + 0.3 * tone || inWater(scene.pond, x, y) || (st && x > st.x + 8 && y < st.y + st.h + 4)) continue;
        const bare = bareAt(x, y);
        if (bare > 0.55 + 0.3 * tone) continue;
        const calm = calmAt(x, y);
        const k = perspectiveScale(y) * size;
        const v = lightAt(x, y);
        // the pile: a shaded dab low, a lit one on its shoulder
        const lit = tone > 0.1 && v > 0.42;
        const pig = moss(lit ? v + 0.3 : v - 0.2 - 0.14 * d, y);
        L.fill(dab(x, y, 3 * k, 1.05 * k, turn), pig, (lit ? 0.55 : 0.4) * (1 - 0.55 * calm) * (0.55 + 0.45 * near) * sideAt(x));
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts({ opacity: 0.85, edge: 0.2, edgeWidth: 0.8, sharpness: 0.35, centreLift: 0.05, granulation: 0.35, flow: 0.45, flowScale: 30, darken: 0.12, blend: 'source-over' });
  yield;
}

/** Fallen maple leaves: turned colour, lying flat. */
const LEAVES: readonly Pigment[] = [mix(PIGMENTS.ochre, PIGMENTS.wood, 0.4), mix(PIGMENTS.vermilion, PIGMENTS.wood, 0.55), mix(PIGMENTS.gold, PIGMENTS.sage, 0.35)];

/** What grows on the moss: wisps of grass in drifts, seedlings, hair-cap stars, a few fallen leaves. */
export function* paintSprigs(p: Painter, rng: Rng, scene: SceneGeometry): Strokes {
  const view = paintedRect(p);
  const area = groundIn(view);
  if (!area) return;
  const L = p.layer(area);
  const drift = createSimplex2D(rng.fork('drift'));
  const st = scene.structure;
  const [w, h] = [32, 18];
  for (const row of rows(area, w, h, 16)) {
    for (const { i, j } of row) {
      const r = rng.fork(`s${i},${j}`);
      const x = (i + r.next()) * w;
      const y = GROUND_TOP + (j + r.next()) * h;
      const near = nearness(y);
      const pick = r.next();
      if (y < lipAt(x) + 8 || (st && x > st.x - 6 && y < st.y + st.h + 8) || pointInPolygon({ x, y: y + 6 }, scene.pond) || pointInPolygon({ x, y: y - 8 }, scene.pond)) continue;
      const calm = calmAt(x, y);
      const bare = bareAt(x, y);
      const k = perspectiveScale(y);
      const v = lightAt(x, y);
      const d = drift(x / 120, y / 46);
      if (pick < (0.05 + 0.3 * near) * smooth(-0.1, 0.7, d) && calm < 0.35 && bare < 0.3) {
        const n = r.int(6, 11);
        for (let q = 0; q < n; q++) {
          const u = r.gaussian(0, 0.5);
          L.fill(blade(x + u * 5 * k, y + r.range(-1, 1) * k, r.range(4, 10) * k * (1 - 0.3 * Math.min(1, Math.abs(u))), r.range(0.7, 1.1) * k, u * 0.8, u * r.range(0, 0.6)), moss(v - 0.22 - r.range(0, 0.2), y), r.range(0.4, 0.7));
        }
      } else if (pick > 0.55 && near > 0.35 && bare < 0.5 && drift(x / 70 + 30, y / 28) > 0.2) {
        // hair-cap moss: tiny stars, seen close
        const n = r.int(2, 5);
        for (let q = 0; q < n; q++) {
          const [cx, cy, s] = [x + r.range(-13, 13), y + r.range(-6, 6), r.range(1.1, 1.9) * k];
          for (let b = 0; b < 6; b++) {
            const a = (b / 6) * Math.PI * 2 + s;
            L.fill([{ x: cx - Math.sin(a) * 0.22 * s, y: cy + Math.cos(a) * 0.14 * s }, { x: cx + Math.cos(a) * s, y: cy + Math.sin(a) * s * 0.62 }, { x: cx + Math.sin(a) * 0.22 * s, y: cy - Math.cos(a) * 0.14 * s }], moss(v - 0.2, y), 0.4);
          }
        }
      } else if (pick > 0.5 && pick < 0.55 && near > 0.3 && calm < 0.5) {
        // a seedling: a stalk and two leaves
        const s = r.range(2, 3.2) * k;
        const pig = moss(v - 0.3, y);
        L.fill(blade(x, y, s * 1.5, 0.7 * k, 0, 0), pig, 0.7);
        for (const e of [-1, 1]) L.fill(dab(x + e * s * 0.62, y - s * 1.6, s * 0.72, s * 0.32, -e * 0.45), pig, 0.75);
      }
      // leaves lie under the trees and blow toward the path
      const tree = Math.max(smooth(260, 40, Math.hypot(x - 330, (y - 520) * 1.8)), 0.8 * smooth(200, 40, Math.hypot(x - 1130, (y - 500) * 2)), 0.35 * near);
      if (r.next() < 0.16 * tree && bare < 0.9) {
        const s = r.range(1.7, 2.7) * k;
        const [turn, pig] = [r.range(0, 6.3), r.pick(LEAVES)];
        const leaf: Pt[] = [];
        for (let b = 0; b < 5; b++) {
          const a = turn + (b - 2) * 0.68;
          const reach = s * (1.25 - Math.abs(b - 2) * 0.22);
          leaf.push({ x: x + Math.cos(a) * reach, y: y + Math.sin(a) * reach * 0.6 }, { x: x + Math.cos(a + 0.34) * s * 0.45, y: y + Math.sin(a + 0.34) * s * 0.27 });
        }
        leaf.push({ x: x + Math.cos(turn + Math.PI) * s * 0.5, y: y + Math.sin(turn + Math.PI) * s * 0.3 });
        L.fill(leaf, atmos(pig, (1 - near) * 0.6), 0.8);
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts({ ...LINE_DRY, opacity: 0.8, granulation: 0.12 });
  yield;
}

/** The path: pale worn earth, damp round the stones, gravel in drifts, moss creeping in over its edges. */
export function* paintPath(p: Painter, rng: Rng, path: readonly Stone[]): Strokes {
  const far = path.at(-1)!;
  const box: Rect = { x: 580, y: far.y - 30, w: 440, h: 1010 - far.y + 30 };
  const earth = p.layer(box);
  const noise = createSimplex2D(rng.fork('path'));
  for (const row of rows(box, 18, 8, 0)) {
    for (const { i, j } of row) {
      const r = rng.fork(`e${i},${j}`);
      const x = (i + r.next()) * 18;
      const y = GROUND_TOP + (j + r.next()) * 8;
      const bare = bareAt(x, y);
      if (bare < 0.25) continue;
      const k = perspectiveScale(y);
      // trodden pale between the stones, damp and darker at the moss
      const damp = smooth(0.98, 0.5, bare) * 0.7 + 0.35 * smooth(0, 0.7, noise(x / 40, y / 16));
      const pig = mix(EARTH.dust, EARTH.damp, Math.round(damp * 8) / 8);
      for (const e of [1, 0.62]) earth.fill(blob(x, y, r.range(20, 32) * k * e, r.range(6, 9) * k * e, r, { points: 12, irregularity: 0.25 }), pig, 0.17 * bare);
    }
    earth.flush();
    yield;
  }
  yield* earth.dryParts({ opacity: 0.85, edge: 0.06, edgeWidth: 2, sharpness: 0.1, centreLift: 0, granulation: 0.55, granules: 0.12, flow: 0.5, flowScale: 34 });
  yield;
  const L = p.layer(box);
  for (const row of rows(box, 12, 8, 0)) {
    for (const { i, j } of row) {
      const r = rng.fork(`g${i},${j}`);
      for (let q = 0; q < 3; q++) {
        const x = (i + r.next()) * 12;
        const y = GROUND_TOP + (j + r.next()) * 8;
        const [bare, k, size, tone] = [bareAt(x, y), perspectiveScale(y), r.next(), r.next()];
        if (bare > 0.6 && noise(x / 30 + 9, y / 13) > tone - 0.45) {
          const s = (0.5 + 1.9 * size ** 5) * k;
          const pig = r.pick(GRAVEL);
          if (s > 1.1) L.fill(dab(x + s * 0.4, y + s * 0.5, s * 1.4, s * 0.55, 0, 8), EARTH.dark, 0.3);
          L.fill(dab(x, y, s * 1.3, s * 0.8, r.range(-0.3, 0.3), s > 1.1 ? 9 : 6), s > 1.1 ? pig : mix(pig, EARTH.dark, 0.35), 0.35 + 0.35 * size);
          if (s > 1.1) L.fill(dab(x - s * 0.3, y - s * 0.28, s * 0.6, s * 0.24, 0, 7), '#f6f0e4', 0.6);
        } else if (bare > 0.12 && bare < 0.8 && tone > bare * 0.75) {
          // the moss' ragged hem over the earth: dark under, light on top
          const v = 0.5 + 0.35 * noise(x / 24, y / 12);
          for (let e = 0; e < 4; e++) {
            const [ex, ey] = [x + r.range(-4, 4) * k, y + r.range(-1.6, 1.6) * k];
            L.fill(dab(ex + 0.6, ey + 0.9 * k, 1.9 * k, 0.8 * k, 0), moss(v - 0.45, y), 0.4);
            L.fill(dab(ex, ey, 1.7 * k, 0.75 * k, r.range(-0.4, 0.4)), moss(v + r.range(-0.15, 0.25), y), 0.7);
          }
        }
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts({ opacity: 0.85, edge: 0.25, edgeWidth: 0.6, sharpness: 0.5, centreLift: 0.05, granulation: 0.25, flow: 0.3, flowScale: 12, darken: 0.2, blend: 'source-over' });
  yield;
}

const moved = (poly: readonly Pt[], x: number, y: number): Pt[] => poly.map((q) => ({ x: q.x + x, y: q.y + y }));
const about = (poly: readonly Pt[], s: Stone, k: number, dy = 0): Pt[] => poly.map((q) => ({ x: s.x + (q.x - s.x) * k, y: s.y + dy + (q.y - s.y) * k }));

/**
 * The stepping stones (tobi-ishi): solid slabs standing a little proud of the moss, a lit top, a
 * shaded edge toward the viewer and moss at the foot. After the margins, so the near ones stay crisp.
 */
export function* paintStones(p: Painter, rng: Rng, path: readonly Stone[]): Strokes {
  const stones = stepStones(path);
  const box = padRect(bounds(stones.flatMap((s) => s.top)), 20);
  // bedded in the ground: a hollow all round, deeper on the side away from the light
  const G = p.layer(box);
  for (const { top, thick, at } of stones) {
    for (let q = 0; q < 6; q++) G.fill(moved(about(top, at, 1.015 + q * 0.012), thick * (0.1 + 0.13 * q), thick * (0.85 + 0.14 * q)), mix(PIGMENTS.olive, PIGMENTS.shadow, 0.45), 0.18);
  }
  G.flush();
  yield;
  yield* G.dryParts({ opacity: 0.8, edge: 0.03, sharpness: 0.15, centreLift: 0, granulation: 0.35, flow: 0.4, flowScale: 14 });
  yield;
  for (const s of stones) {
    const pig = s.granite ? STONE.granite.under : STONE.schist.under;
    for (let q = 0; q <= 4; q++) fillUnder(p, moved(s.top, 0, (s.thick * q) / 4), pig);
  }
  yield;
  const tops = stones.map((s) => s.top);
  const faceDry: DryOptions = { opacity: 0.95, edge: 0.2, edgeWidth: 1, sharpness: 0.4, centreLift: 0.03, granulation: 0.42, granules: 0.08, flow: 0.45, flowScale: 18, darken: 0.2 };
  const E = p.layer(box);
  for (const s of stones) edgeInto(E, s);
  yield* E.dryParts(faceDry);
  yield;
  const B = p.layer(box);
  const noise = createSimplex2D(rng.fork('stone'));
  for (const [i, s] of stones.entries()) {
    faceInto(B, s, rng.fork(`face${i}`), noise);
    B.flush();
    yield;
  }
  cutTo(B, ...tops);
  yield* B.dryParts(faceDry);
  yield;
  const T = p.layer(box);
  for (const [i, s] of stones.entries()) lightInto(T, s, rng.fork(`lit${i}`), noise);
  cutTo(T, ...tops);
  T.flush();
  yield;
  for (const [i, s] of stones.entries()) {
    rimInto(T, s, rng.fork(`rim${i}`));
    creepInto(T, s, rng.fork(`moss${i}`), noise);
    T.flush();
    yield;
  }
  yield* T.dryParts({ opacity: 0.92, edge: 0.2, edgeWidth: 0.7, sharpness: 0.5, centreLift: 0.03, granulation: 0.25, flow: 0.35, flowScale: 12, darken: 0.15, blend: 'source-over' });
  yield;
}

/** A stone's edge toward the viewer, in shade. */
function edgeInto(L: WetLayer, { top, thick, granite }: StepStone): void {
  const s = granite ? STONE.granite : STONE.schist;
  for (let q = 0; q <= 4; q++) L.fill(moved(top, 0, (thick * q) / 4), s.shade, 0.3);
  L.fill(moved(top, 0, thick), s.deep, 0.42);
  L.lift(top, 1);
}

/** A stone's top turning from the light, its beds, stains and cracks (cut to the top afterwards). */
function faceInto(L: WetLayer, { top, granite, at }: StepStone, rng: Rng, noise: (x: number, y: number) => number): void {
  const s = granite ? STONE.granite : STONE.schist;
  L.fill(top, s.body, 0.44);
  // away from the light: right and near
  for (let q = 0; q < 5; q++) {
    L.fill(top, s.shade, 0.07);
    L.lift(about(moved(top, -at.rx * (0.05 + 0.075 * q), -at.ry * (0.08 + 0.1 * q)), at, 0.98), 0.1);
  }
  for (let q = 0; q < 7; q++) {
    const [x, y, r] = [at.x + rng.range(-0.8, 0.8) * at.rx, at.y + rng.range(-0.7, 0.6) * at.ry, rng.range(0.12, 0.3) * at.rx];
    const pig = q < 3 ? s.stain : q < 5 ? s.shade : PIGMENTS.shadow;
    for (let e = 1; e <= 3; e++) L.fill(blob(x, y, (r * e) / 3, (r * 0.3 * e) / 3, rng, { points: 12, irregularity: 0.35 }), pig, 0.1);
  }
  // beds in schist, pits in granite
  const n = granite ? at.rx * 1.5 : 7;
  for (let q = 0; q < n; q++) {
    const x = at.x + rng.range(-0.95, 0.95) * at.rx;
    const y = at.y + rng.range(-0.95, 0.75) * at.ry;
    if (granite) {
      if (noise(x / 15, y / 8) > rng.range(-0.5, 0.4)) L.fill(dab(x, y, rng.range(0.3, 0.8), rng.range(0.2, 0.5), 0, 6), s.deep, rng.range(0.3, 0.55));
      continue;
    }
    const e = rng.range(0.2, 0.6) * at.rx;
    const line = (u: number) => y + 0.05 * (u - x) + noise(u / 14, y) * 1.1;
    const xs = Array.from({ length: 9 }, (_, m) => x + (e * m) / 8);
    L.fill([...xs.map((u) => ({ x: u, y: line(u) })), ...xs.reverse().map((u) => ({ x: u, y: line(u) + 0.2 + 0.9 * Math.sin((Math.PI * (u - x)) / e) }))], s.deep, 0.42);
  }
}

/** Paper left on a stone: its worn middle, grains and lichen (cut to the top afterwards). */
function lightInto(L: WetLayer, { granite, at }: StepStone, rng: Rng, noise: (x: number, y: number) => number): void {
  const paper: Pigment = granite ? '#fbf5e9' : '#f4f6ea';
  for (let q = 1; q <= 5; q++) L.fill(blob(at.x - at.rx * 0.14, at.y - at.ry * 0.26, (at.rx * 0.62 * q) / 5, (at.ry * 0.42 * q) / 5, rng, { points: 18, irregularity: 0.25 }), paper, 0.075);
  for (let q = 0; q < at.rx * 0.5; q++) {
    const [x, y] = [at.x + rng.range(-0.95, 0.95) * at.rx, at.y + rng.range(-0.95, 0.75) * at.ry];
    if (noise(x / 13 + 5, y / 7) > 0) L.fill(dab(x, y, rng.range(0.4, 0.9), rng.range(0.3, 0.55), 0, 6), paper, rng.range(0.3, 0.6));
  }
  for (let q = 0; q < 2 + at.rx / 26; q++) {
    const [x, y, w] = [at.x + rng.range(-0.85, 0.85) * at.rx, at.y + rng.range(-0.8, 0.5) * at.ry, rng.range(2, 4.5)];
    const pig = rng.chance(0.2) ? '#cfb878' : '#dfe4cf';
    for (let e = 0; e < 10; e++) {
      const [a, d] = [rng.range(0, 6.28), Math.sqrt(rng.next())];
      L.fill(dab(x + Math.cos(a) * d * w * 1.4, y + Math.sin(a) * d * w * 0.6, w * rng.range(0.16, 0.36), w * rng.range(0.1, 0.2), 0, 7), pig, rng.range(0.35, 0.65));
    }
  }
}

/** The near rim catches the light, broken. */
function rimInto(L: WetLayer, { top, granite, at }: StepStone, rng: Rng): void {
  const paper: Pigment = granite ? '#fbf5e9' : '#f4f6ea';
  const rim = top.filter((q) => q.y > at.y - at.ry * 0.1).sort((a, b) => a.x - b.x);
  for (let q = 0; q < rim.length - 3; ) {
    const seg = rim.slice(q, q + rng.int(4, 9));
    const w = rng.range(0.4, 1.3);
    if (rng.chance(0.5)) L.fill([...seg.map((e, k) => ({ x: e.x, y: e.y - w * Math.sin((Math.PI * k) / (seg.length - 1)) })), ...seg.slice().reverse().map((e) => ({ x: e.x, y: e.y + 0.35 }))], paper, 0.6);
    q += seg.length;
  }
}

/** Moss at the stone's foot, climbing its edge here and there and spilling over one shoulder. */
function creepInto(L: WetLayer, { top, thick, at }: StepStone, rng: Rng, noise: (x: number, y: number) => number): void {
  const found: { poly: Pt[]; v: number; y: number }[] = [];
  const side = rng.chance(0.5) ? 1 : -1;
  for (let q = 0; q < at.rx * 26; q++) {
    const n = rng.int(0, top.length - 1);
    const [from, to, t] = [top[n]!, top[(n + 1) % top.length]!, rng.next()];
    const e = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    const u = (e.x - at.x) / at.rx;
    const front = smooth(-0.35, 0.2, (e.y - at.y) / at.ry);
    const grow = noise(e.x / 17, at.y) + 0.5 * side * u;
    if (grow < 0.1 - 0.35 * front) continue;
    const out = rng.next() ** 1.6;
    // from the foot outward, and up the edge where it grows thick
    const climb = Math.max(0, grow) * rng.next() * (thick + at.ry * 0.12);
    const x = e.x + (u * out * 5) + rng.range(-1.5, 1.5);
    const y = e.y + front * (thick + out * 3.5) - (rng.chance(0.6) ? climb * 1.6 * front : 0) - (1 - front) * out * 2 + rng.range(-0.6, 0.6);
    const s = rng.range(0.45, 0.95) * (0.6 + 0.6 * nearness(at.y));
    found.push({ poly: dab(x, y, s * 1.5, s * 0.8, rng.range(-0.5, 0.5)), v: 0.42 - 0.25 * u - 0.3 * out * front + rng.range(-0.25, 0.4), y });
  }
  for (const m of found.sort((a, b) => a.v - b.v)) L.fill(m.poly, moss(m.v, m.y), 0.72);
}

/** One tuft's blades: a dark heart, light arching blades outside, a few bent over. */
export function tuftInto(L: WetLayer, t: TuftSpec, rng: Rng, far = 0): void {
  const n = 11 + Math.round(t.h / 2.5);
  const lean = rng.range(-0.25, 0.25);
  for (let q = 0; q < 5; q++) L.fill(dab(t.x + rng.range(-0.2, 0.2) * t.h, t.y, t.h * rng.range(0.1, 0.2), t.h * 0.05, 0, 9), atmos(MOSS[0]!, far), 0.24);
  // moss gathered at its foot
  for (let q = 0; q < t.h * 0.9; q++) L.fill(dab(t.x + rng.gaussian(0, 0.22) * t.h, t.y + rng.range(-0.03, 0.08) * t.h, t.h * 0.05, t.h * 0.025, 0), atmos(mix(MOSS[1]!, MOSS[3]!, rng.next()), far), 0.5);
  for (let q = 0; q < n; q++) {
    const u = rng.gaussian(lean, 0.5);
    const outer = Math.min(1, Math.abs(u));
    const h = t.h * rng.range(0.55, 1.08) * (1 - 0.3 * outer);
    const pig = mix(MOSS[outer > 0.4 ? 3 : 2]!, MOSS[0]!, rng.range(0, 0.75));
    L.fill(blade(t.x + u * t.h * 0.3, t.y + rng.range(-0.05, 0.05) * t.h, h, Math.max(0.8, t.h * 0.042) * rng.range(0.7, 1.2), u * 0.75, u * rng.range(0.1, 0.7)), atmos(pig, far), rng.range(0.55, 0.85));
  }
}

export const TUFT_DRY: DryOptions = { opacity: 0.8, edge: 0.3, edgeWidth: 0.5, sharpness: 0.65, centreLift: 0.05, granulation: 0.12, flow: 0.4, flowScale: 9, darken: 0.2 };

/** The background's grass tufts, paler far away; each its own small layer. */
export function* paintTufts(p: Painter, rng: Rng, tufts: readonly TuftSpec[]): Strokes {
  for (const [i, t] of tufts.entries()) {
    const L = p.layer({ x: t.x - t.h, y: t.y - t.h * 1.15, w: t.h * 2, h: t.h * 1.3 });
    const r = rng.fork(`t${i}`);
    if (!L.empty) tuftInto(L, t, r, 0.7 * (1 - nearness(t.y)));
    yield* L.dryParts(TUFT_DRY);
    yield;
  }
}
