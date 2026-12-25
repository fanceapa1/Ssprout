/**
 * The waterfall garden's ground (PV2): wet moss banks from yellow-green crests to blue-green hollows,
 * the trail's dark earth and litter, its stones and the grass. Every mark takes its tone from one
 * light field (`land-forms.ts`), as in the Japanese garden. docs/systems/scenery.md › Waterfall › Painting › The ground.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, blob, createSimplex2D, mix, pointInPolygon, stoneShape, type Painter, type Pigment, type Rect, type WetLayer } from '../../paint';
import { WORLD_W, type Pt } from '../../render/viewport';
import { paintStones, paintTufts } from '../../scene/paint-garden-ground';
import { paintedRect } from '../../scene/paint-ground';
import { atmos, type Strokes } from '../../scene/paint-land';
import { perspectiveScale } from '../../scene/slots';
import { TRAIL } from './geometry';
import { FIELD_STONES, LAND_TOP, TUFTS, bareAt, calmAt, lightAt, lipAt, nearness } from './land-forms';
import { CLIFF } from './layout';
import { SHORE, stoneInto } from './paint-pool';
import { WET_ROCK } from './paint-rocks';
import { fillUnder } from './rock-marks';
import { inWater, smooth } from './water-form';

/** Moss from the wettest hollow to a sunny crest: a shade cooler than the garden's. */
const MOSS: readonly Pigment[] = [
  mix(mix(PIGMENTS.olive, PIGMENTS.celadonDeep, 0.26), PIGMENTS.indigo, 0.08),
  mix(mix(PIGMENTS.olive, PIGMENTS.sage, 0.4), PIGMENTS.celadonDeep, 0.13),
  mix(mix(PIGMENTS.sage, PIGMENTS.sap, 0.3), PIGMENTS.celadonMid, 0.08),
  mix(PIGMENTS.sap, PIGMENTS.sageLight, 0.25),
  mix(PIGMENTS.sageLight, PIGMENTS.sap, 0.4),
];
const EARTH = {
  dust: mix(mix(PIGMENTS.stoneWarm, PIGMENTS.wood, 0.45), PIGMENTS.olive, 0.14),
  damp: mix(mix(PIGMENTS.wood, PIGMENTS.stoneDark, 0.5), PIGMENTS.olive, 0.2),
  dark: mix(PIGMENTS.wood, PIGMENTS.sumi, 0.6),
} satisfies Record<string, Pigment>;
/** Needles, katsura and maple leaves, wet through. */
const LITTER: readonly Pigment[] = ['#9a7650', '#7d6146', '#b08a4e', '#8c5a3f', '#6b6a45', '#a69a5c'];
const GRAVEL: readonly Pigment[] = ['#8f9390', '#9d9889', '#7f8a88', '#b7b1a2'];

/** Moss of light `v` (0..1) seen at world y: far moss is paler and cooler. */
function moss(v: number, y: number): Pigment {
  const t = Math.max(0, Math.min(1, v)) * (MOSS.length - 1);
  const i = Math.min(MOSS.length - 2, Math.floor(t));
  return atmos(mix(MOSS[i]!, MOSS[i + 1]!, Math.round((t - i) * 6) / 6), Math.round((1 - nearness(y)) * 8) * 0.055);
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
  const side = (s: number) => Array.from({ length: 5 }, (_, i) => {
    const t = i / 4;
    return { x: x + Math.sin(lean) * h * t + bow * h * t * t + s * (w / 2) * (1 - t * 0.92), y: y - Math.cos(lean) * h * t + Math.abs(bow) * h * 0.4 * t * t };
  });
  return [...side(-1), ...side(1).reverse()];
}

/** The ground a painter's canvas shows (null: none). */
function landIn(p: Painter): Rect | null {
  const view = paintedRect(p);
  const y0 = Math.max(view.y, LAND_TOP - 12);
  const y1 = Math.min(view.y + view.h, 1010);
  const x0 = Math.max(-10, view.x - 4);
  const x1 = Math.min(1610, view.x + view.w + 4);
  return y1 > y0 && x1 > x0 ? { x: x0, y: y0 - 4, w: x1 - x0, h: y1 - y0 + 8 } : null;
}

/** The cells of the world (w × h) whose marks, reaching `pad`, may show in `view`, a row at a time. */
function* rows(view: Rect, w: number, h: number, pad: number): Generator<{ i: number; j: number }[]> {
  const i0 = Math.floor((view.x - pad) / w);
  const i1 = Math.ceil((view.x + view.w + pad) / w);
  const j0 = Math.max(0, Math.floor((view.y - LAND_TOP - pad) / h));
  const j1 = Math.ceil((view.y + view.h - LAND_TOP + pad) / h);
  for (let j = j0; j <= j1; j++) yield Array.from({ length: Math.max(0, i1 - i0 + 1) }, (_, k) => ({ i: i0 + k, j }));
}

/** Whether a mark at (x, y) would be hidden: behind the cliff or lifted for the water. */
const hidden = (x: number, y: number): boolean => y < lipAt(x) + 3 || (y < 640 && x < 1040 && pointInPolygon({ x, y: y + 4 }, CLIFF)) || inWater({ x, y });

/** The light in a few glazes with soft, wandering edges, half smooth. */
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
      const c = parseInt(moss(i / 32, LAND_TOP + (d / 8) * (980 - LAND_TOP)).slice(1), 16);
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

/** The banks: one continuous ground whose tone is the light field, so no bank has an outline. */
export function* paintBanks(p: Painter, rng: Rng): Strokes {
  const area = landIn(p);
  if (!area) return;
  const L = p.layer(area);
  const c = L.ctx;
  const [W, H] = [c.canvas.width, c.canvas.height];
  const m = c.getTransform().inverse();
  const table = mossTable();
  const noise = createSimplex2D(rng.fork('glaze'));
  const gw = Math.ceil(W / STEP) + 1;
  const row = (gy: number): Float32Array => {
    const out = new Float32Array(gw * 4);
    for (let gx = 0; gx < gw; gx++) {
      const x = m.a * (gx * STEP) + m.e;
      const y = m.d * (gy * STEP) + m.f;
      const lip = lipAt(x);
      if (y < lip) continue;
      const v = Math.max(0, Math.min(1, glazed(lightAt(x, y), noise(x / 44, y / 17) + 0.5 * noise(x / 13, y / 6))));
      const near = nearness(y);
      const i = (Math.round(near * 8) * 33 + Math.round(v * 32)) * 3;
      out[gx * 4] = table[i]!;
      out[gx * 4 + 1] = table[i + 1]!;
      out[gx * 4 + 2] = table[i + 2]!;
      // the far meadow rises out of the mist
      out[gx * 4 + 3] = (1 - 0.42 * v) * (0.84 + 0.16 * near) * sideAt(x) * smooth(-4, 44, y - lip) * (1 - 0.9 * bareAt(x, y));
    }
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
  yield* L.dryParts({ opacity: 0.9, edge: 0.05, edgeWidth: 2.5, sharpness: 0.05, centreLift: 0, granulation: 0.44, granules: 0.09, flow: 0.2, flowScale: 60 });
  yield;
}

/** The moss itself: short dabs lying along the ground, darker in the hollows, light on the crests, calm at the slots. */
export function* paintMoss(p: Painter, rng: Rng): Strokes {
  const area = landIn(p);
  if (!area) return;
  const L = p.layer(area);
  const drift = createSimplex2D(rng.fork('drift'));
  const [w, h] = [24, 10];
  for (const row of rows(area, w, h, 14)) {
    for (const { i, j } of row) {
      const r = rng.fork(`m${i},${j}`);
      const near = nearness(LAND_TOP + j * h);
      if (near === 0) continue;
      const n = near > 0.25 ? 9 : 5;
      for (let q = 0; q < n; q++) {
        const x = (i + r.next()) * w;
        const y = LAND_TOP + (j + r.next()) * h;
        const [size, turn, tone] = [r.range(0.55, 1.15), r.gaussian(0, 0.2), r.range(-1, 1)];
        const d = drift(x / 58, y / 20);
        if (d < -0.25 + 0.3 * tone || hidden(x, y) || bareAt(x, y) > 0.55 + 0.3 * tone) continue;
        const k = perspectiveScale(y) * size;
        const v = lightAt(x, y);
        // the pile: a shaded dab low, a lit one on its shoulder
        const lit = tone > 0.1 && v > 0.42;
        L.fill(dab(x, y, 3 * k, 1.05 * k, turn), moss(lit ? v + 0.28 : v - 0.22 - 0.14 * d, y), (lit ? 0.5 : 0.42) * (1 - 0.55 * calmAt(x, y)) * (0.35 + 0.65 * smooth(0, 0.3, near)) * sideAt(x));
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts({ opacity: 0.85, edge: 0.2, edgeWidth: 0.8, sharpness: 0.35, centreLift: 0.05, granulation: 0.35, flow: 0.45, flowScale: 30, darken: 0.12, blend: 'source-over' });
  yield;
}

/** What grows on it: wisps of grass in drifts, small ferns in the shade, seedlings. */
export function* paintSprigs(p: Painter, rng: Rng): Strokes {
  const area = landIn(p);
  if (!area) return;
  const L = p.layer(area);
  const drift = createSimplex2D(rng.fork('drift'));
  const [w, h] = [32, 18];
  for (const row of rows(area, w, h, 20)) {
    for (const { i, j } of row) {
      const r = rng.fork(`s${i},${j}`);
      const x = (i + r.next()) * w;
      const y = LAND_TOP + (j + r.next()) * h;
      const [near, pick] = [nearness(y), r.next()];
      if (near < 0.08 || hidden(x, y) || inWater({ x, y: y + 6 }) || calmAt(x, y) > 0.35 || bareAt(x, y) > 0.3) continue;
      const k = perspectiveScale(y);
      const v = lightAt(x, y);
      if (pick < (0.06 + 0.3 * near) * smooth(-0.1, 0.7, drift(x / 120, y / 46))) {
        for (let q = r.int(6, 11); q > 0; q--) {
          const u = r.gaussian(0, 0.5);
          L.fill(blade(x + u * 5 * k, y + r.range(-1, 1) * k, r.range(4, 11) * k * (1 - 0.3 * Math.min(1, Math.abs(u))), r.range(0.7, 1.1) * k, u * 0.8, u * r.range(0, 0.6)), moss(v - 0.24 - r.range(0, 0.2), y), r.range(0.4, 0.7));
        }
      } else if (pick > 0.9 && v < 0.52 && near > 0.18) {
        // a young fern: fronds arching from one crown, narrow leaflets on both sides, tapering
        for (let q = r.int(4, 7); q > 0; q--) {
          const [a, len] = [r.range(-1.25, 1.25), r.range(13, 21) * k];
          const pig = moss(v + 0.1 - r.range(0, 0.3), y);
          const at = (t: number): Pt => ({ x: x + Math.sin(a) * len * t, y: y - Math.cos(a * 0.8) * len * 0.8 * t + Math.abs(a) * len * 0.42 * t * t });
          for (let e = 2; e <= 13; e++) {
            const [t, to] = [e / 13, at(e / 13)];
            const s = len * 0.2 * Math.sin(Math.PI * (0.12 + 0.86 * t));
            const from = at(t - 0.05);
            for (const f of [-1, 1]) L.fill([from, { x: to.x + f * s * 0.8, y: to.y + s * (0.32 + 0.3 * f * Math.sin(a)) }, { x: to.x + f * s * 0.2, y: to.y }], pig, 0.75);
          }
        }
      } else if (pick > 0.5 && pick < 0.53 && near > 0.3) {
        const s = r.range(2, 3.2) * k;
        const pig = moss(v - 0.3, y);
        L.fill(blade(x, y, s * 1.5, 0.7 * k, 0, 0), pig, 0.7);
        for (const e of [-1, 1]) L.fill(dab(x + e * s * 0.62, y - s * 1.6, s * 0.72, s * 0.32, -e * 0.45), pig, 0.75);
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts({ opacity: 0.82, edge: 0.25, edgeWidth: 0.6, sharpness: 0.7, centreLift: 0, granulation: 0.12, flow: 0.35, flowScale: 9 });
  yield;
}

/** The trail: dark damp earth, needles and leaves trodden into it, gravel, moss creeping in from both sides. */
export function* paintTrail(p: Painter, rng: Rng): Strokes {
  const box: Rect = { x: 520, y: 722, w: 300, h: 290 };
  const earth = p.layer(box);
  const noise = createSimplex2D(rng.fork('trail'));
  for (const row of rows(box, 18, 8, 0)) {
    for (const { i, j } of row) {
      const r = rng.fork(`e${i},${j}`);
      const x = (i + r.next()) * 18;
      const y = LAND_TOP + (j + r.next()) * 8;
      const bare = bareAt(x, y);
      if (bare < 0.25 || inWater({ x, y })) continue;
      const k = perspectiveScale(y);
      const damp = smooth(0.98, 0.5, bare) * 0.6 + 0.5 * smooth(-0.2, 0.6, noise(x / 40, y / 16));
      const pig = mix(EARTH.dust, EARTH.damp, Math.round(Math.min(1, damp) * 8) / 8);
      for (const e of [1, 0.62]) earth.fill(blob(x, y, r.range(20, 32) * k * e, r.range(6, 9) * k * e, r, { points: 12, irregularity: 0.25 }), pig, 0.23 * bare);
    }
    earth.flush();
    yield;
  }
  yield* earth.dryParts({ opacity: 0.82, edge: 0.06, edgeWidth: 2, sharpness: 0.1, centreLift: 0, granulation: 0.55, granules: 0.14, flow: 0.5, flowScale: 34 });
  yield;
  const L = p.layer(box);
  for (const row of rows(box, 12, 8, 0)) {
    for (const { i, j } of row) {
      const r = rng.fork(`g${i},${j}`);
      for (let q = 0; q < 4; q++) {
        const x = (i + r.next()) * 12;
        const y = LAND_TOP + (j + r.next()) * 8;
        const [bare, k, size, tone] = [bareAt(x, y), perspectiveScale(y), r.next(), r.next()];
        if (inWater({ x, y: y - 3 })) continue;
        if (bare > 0.55 && noise(x / 30 + 9, y / 13) > tone - 0.5) {
          if (r.chance(0.45)) {
            // a needle or a leaf lying flat
            const s = r.range(1.6, 3.6) * k;
            L.fill(dab(x, y, s, r.chance(0.6) ? 0.4 * k : s * 0.42, r.range(-1.2, 1.2), 7), r.pick(LITTER), r.range(0.45, 0.8));
          } else {
            const s = (0.5 + 1.7 * size ** 5) * k;
            if (s > 1.1) L.fill(dab(x - s * 0.3, y + s * 0.5, s * 1.4, s * 0.55, 0, 8), EARTH.dark, 0.32);
            L.fill(dab(x, y, s * 1.3, s * 0.8, r.range(-0.3, 0.3), s > 1.1 ? 9 : 6), s > 1.1 ? r.pick(GRAVEL) : EARTH.dark, 0.35 + 0.35 * size);
          }
        } else if (bare > 0.12 && bare < 0.8 && tone > bare * 0.72) {
          const v = 0.42 + 0.35 * noise(x / 24, y / 12);
          for (let e = 0; e < 4; e++) {
            const [ex, ey] = [x + r.range(-4, 4) * k, y + r.range(-1.6, 1.6) * k];
            L.fill(dab(ex - 0.6, ey + 0.9 * k, 1.9 * k, 0.8 * k, 0), moss(v - 0.4, y), 0.4);
            L.fill(dab(ex, ey, 1.7 * k, 0.75 * k, r.range(-0.4, 0.4)), moss(v + r.range(-0.15, 0.25), y), 0.7);
          }
        }
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts({ opacity: 0.86, edge: 0.25, edgeWidth: 0.6, sharpness: 0.5, centreLift: 0.05, granulation: 0.25, flow: 0.3, flowScale: 12, darken: 0.2, blend: 'source-over' });
  yield;
}

/** The trail's stones: the garden's slabs, wet through, with moss left on their shoulders. */
export function* paintTrailStones(p: Painter, rng: Rng): Strokes {
  yield* paintStones(p, rng.fork('slabs'), TRAIL);
  const L = p.layer({ x: 530, y: 730, w: 260, h: 280 });
  const noise = createSimplex2D(rng.fork('wet'));
  for (const s of TRAIL) {
    for (let q = 0; q < 5; q++) L.fill(blob(s.x - s.rx * 0.06, s.y + s.ry * 0.02, s.rx * (0.9 - 0.1 * q), s.ry * (0.8 - 0.1 * q), rng, { points: 22, irregularity: 0.18 }), WET_ROCK, 0.1);
    for (let q = 0; q < s.rx * 5; q++) {
      const a = rng.range(0, Math.PI * 2);
      const d = Math.sqrt(rng.range(0.42, 0.86));
      const [x, y, r] = [s.x + Math.cos(a) * d * s.rx, s.y + Math.sin(a) * d * s.ry - 1, rng.range(0.6, 1.3) * (0.7 + 0.5 * nearness(s.y))];
      if (noise(x / 20, y / 9) > 0.18) L.fill(dab(x, y, r * 1.5, r * 0.75, rng.range(-0.4, 0.4)), moss(0.3 + rng.range(-0.2, 0.3), s.y), 0.6);
    }
  }
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.6, edge: 0.15, edgeWidth: 0.8, sharpness: 0.35, centreLift: 0, granulation: 0.4, flow: 0.4, flowScale: 14 });
  yield;
}

/** Stones left in the moss, buried to their shoulders. */
function* paintFieldStones(p: Painter, rng: Rng): Strokes {
  for (const [i, s] of FIELD_STONES.entries()) {
    const r = rng.fork(`f${i}`);
    const h = s.w * r.range(0.4, 0.5);
    const area = { x: s.x - s.w, y: s.y - h * 1.6, w: s.w * 2, h: h * 2.4 };
    const stone = { ...s, h, wet: 0.1, outline: stoneShape(s.x, s.y, s.w, h, r.fork('cut')) };
    const B = p.layer(area);
    const T = p.layer(area);
    if (!B.empty) {
      fillUnder(p, stone.outline, SHORE.stoneUnder);
      stoneInto(B, T, stone, r);
      // the moss runs up over its foot, higher at the shaded end, and hides where it ends
      for (let q = 0; q < s.w * 3.4; q++) {
        const u = r.range(-0.47, 0.47);
        const climb = r.next() ** 2 * (0.2 + 0.5 * smooth(0.3, -0.5, u + 0.3 * Math.sin(u * 9 + i))) * h;
        mossDab(B, s.x + u * s.w, s.y + 0.05 * h - u * u * h * 0.3 - climb, r, lightAt(s.x + u * s.w, s.y + 4) - 0.12, s.y);
      }
    }
    yield* B.dryParts({ opacity: 0.9, edge: 0.25, edgeWidth: 0.7, sharpness: 0.5, centreLift: 0.05, granulation: 0.4, granules: 0.08, flow: 0.4, flowScale: 12 });
    yield* T.dryParts({ opacity: 0.6, edge: 0.05, sharpness: 0.45, centreLift: 0, granulation: 0.14, darken: 0, blend: 'source-over' });
    yield;
  }
}

const mossDab = (L: WetLayer, x: number, y: number, r: Rng, v: number, at: number): void => L.fill(dab(x, y, r.range(0.8, 1.7), r.range(0.5, 0.95), r.range(-0.3, 0.3)), moss(v + r.range(-0.2, 0.2), at), 0.72);

/** The near ground's last marks: stones in the moss, then the tufts. */
export function* paintBankTufts(p: Painter, rng: Rng): Strokes {
  yield* paintFieldStones(p, rng.fork('stones'));
  yield* paintTufts(p, rng, TUFTS);
}
