/**
 * The waterfall's rock: the upper gorge behind the lip, the cliff and the buttress as columns of
 * jointed blocks (`cliff-form.ts`), the ledges with their moss. Painted on white in world units, in
 * parts, many marks to one wet layer. docs/systems/scenery.md › Waterfall › Painting.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, blob, bounds, lighten, mix, ribbon, shade, type Painter, type Pigment } from '../../paint';
import { holdParts } from '../../paint/cut';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { band, box, fillUnder, liftBatch, mixBatch, rough, settle, streak, type Mark, type Wash } from './rock-marks';
import {
  BUTTRESS_FACE, LEFT_FACE, ROCK_NOISE, buttressShape, cliffBody, depthAt, facet, footAt, jointAt, ledgeLine, noise01, rimAt, wetAt,
  type Column, type Face, type Joint,
} from './cliff-form';
import { FALLS } from './geometry';
import { CLIFF, LEDGES, SKYLINE, skylineAt, type Ledge } from './layout';

/** Where the light comes from on the rock: the upper right, where the sun sets and rises. */
export const ROCK_LIGHT = -0.95;

/** wet rock: darker, cooler, a little green */
export const WET_ROCK: Pigment = mix(shade(PIGMENTS.stoneDark, 0.3), PIGMENTS.celadonDeep, 0.18);

/** Volcanic stone: warm grey where it is dry and lit, blue-grey in shade, near black in the clefts. */
const STONE = {
  under: '#ece4d5',
  dry: '#cbb698',
  body: '#b6afa2',
  cool: '#9a9ea6',
  shade: '#7f8096',
  recess: '#565467',
  lit: '#f6eedd',
  tread: '#e9dec7',
  rust: '#b98b62',
  wet: '#4b5552',
  slime: '#5c6b48',
} satisfies Record<string, Pigment>;

const MOSS = {
  light: lighten(PIGMENTS.sap, 0.08),
  mid: mix(PIGMENTS.sap, PIGMENTS.sage, 0.5),
  shadow: mix(PIGMENTS.olive, PIGMENTS.sage, 0.4),
  dark: mix(PIGMENTS.olive, PIGMENTS.sumi, 0.3),
};
const CLIFF_LIT: Pigment = lighten(mix(PIGMENTS.stone, PIGMENTS.stoneWarm, 0.55), 0.06);
const CLIFF_SHADOW: Pigment = mix(PIGMENTS.stoneDark, PIGMENTS.bellflower, 0.18);
const RECESS: Pigment = mix(shade(PIGMENTS.stoneDark, 0.35), PIGMENTS.indigo, 0.12);

/** A rectangle a little larger than `b`, for washes whose edge a clip decides. */
const around = (b: { x: number; y: number; w: number; h: number }, pad = 24): Pt[] => box(b.x - pad, b.y - pad, b.x + b.w + pad, b.y + b.h + pad);

/**
 * The upper gorge behind the lip, seen from below: spurs of rock overlapping from either side,
 * each farther one paler and cooler, with mist between them (deep distance), and a few far trees.
 */
export function* paintGorge(p: Painter, rng: Rng): Strokes {
  yield* settle(p);
  const haze = lighten(mix(CLIFF_SHADOW, PIGMENTS.bellflower, 0.4), 0.1);
  // kept under the notch's skyline: above it the sky plate darkened the haze into a hard blue band
  const lay = yield* holdParts(p.ctx, [[{ x: 528, y: 306 }, ...SKYLINE.filter((q) => q.x >= 530 && q.x <= 700), { x: 702, y: 306 }]]);
  const far: Pt[] = [{ x: 532, y: 248 }, { x: 700, y: 240 }, { x: 684, y: 302 }, { x: 548, y: 302 }];
  yield* p.parts.wash(far, haze, { rng, deform: 0.05, opacity: 0.3, edge: 0.1, granules: 0.2, fade: { angle: Math.PI / 2, start: 0.4, amount: 0.7 } });
  yield;
  // far → near: the outline, its pigment and strength
  const spurs: [Pt[], Pigment, number][] = [
    [[{ x: 548, y: 262 }, { x: 572, y: 255 }, { x: 590, y: 253 }, { x: 604, y: 249 }, { x: 618, y: 252 }, { x: 636, y: 255 }, { x: 650, y: 262 }, { x: 652, y: 302 }, { x: 548, y: 302 }], haze, 0.52],
    [[{ x: 706, y: 240 }, { x: 680, y: 248 }, { x: 672, y: 256 }, { x: 648, y: 262 }, { x: 640, y: 270 }, { x: 624, y: 274 }, { x: 620, y: 302 }, { x: 706, y: 302 }], mix(RECESS, haze, 0.45), 0.5],
    [[{ x: 524, y: 250 }, { x: 552, y: 255 }, { x: 560, y: 262 }, { x: 580, y: 266 }, { x: 588, y: 276 }, { x: 600, y: 282 }, { x: 600, y: 302 }, { x: 524, y: 302 }], mix(CLIFF_LIT, haze, 0.2), 0.52],
  ];
  for (const [shape, pig, opacity] of spurs) {
    const cut = rough(shape, 0.8);
    const laySpur = yield* holdParts(p.ctx, [cut]);
    yield* p.parts.wash(around(bounds(cut), 8), pig, { rng, deform: 0.06, spread: 0.08, opacity, edge: 0.5, edgeWidth: 2, sharpness: 0.65, granules: 0.45, fade: { angle: Math.PI / 2, start: 0.3, amount: 0.8, ragged: 0.7 } });
    yield* laySpur();
    // its found top edge, a little darker where the wash pools
    p.stroke(shape.slice(0, -2), { rng, pigment: pig, width: 2, taper: [0.2, 0.2], wetness: 0.5, wobble: 0.1, opacity: opacity * 0.6 });
    yield;
    // mist pooling at the spur's foot, parting it from the one behind
    const b = bounds(shape);
    const top = shape[shape.length - 3]!;
    yield* p.parts.lift({ cx: top.x, cy: Math.min(296, top.y + 14), rx: b.w * 0.35, ry: 5 }, { rng, amount: 0.25, deform: 0.4, spread: 0.5, layers: 5, sharpness: 0.05 });
    yield;
  }
  // a crease down each near spur and its bedding, in the spur's own light
  const ink = mix(PIGMENTS.sumi, RECESS, 0.5);
  p.inkLine([{ x: 556, y: 257 }, { x: 562, y: 274 }, { x: 566, y: 290 }], { rng, width: 0.9, pigment: ink, breaks: 0.3, opacity: 0.26 });
  p.inkLine([{ x: 676, y: 251 }, { x: 668, y: 270 }, { x: 664, y: 290 }], { rng, width: 1, pigment: ink, breaks: 0.3, opacity: 0.34 });
  for (const [x0, y0, x1, y1] of [
    [530, 266, 568, 270],
    [536, 280, 580, 284],
    [700, 256, 664, 266],
    [698, 272, 646, 280],
  ] as const) {
    p.dryBrush([{ x: x0, y: y0 }, { x: x1, y: y1 + rng.range(-1, 1) }], { rng, pigment: CLIFF_SHADOW, width: 3, opacity: 0.28 });
  }
  yield;
  // far trees along the farthest spur's rim, lost in the haze
  const palette = { light: mix(MOSS.light, haze, 0.6), mid: mix(MOSS.mid, haze, 0.6), shadow: mix(MOSS.shadow, haze, 0.55), dark: mix(MOSS.dark, haze, 0.55) };
  for (const x of [584, 604, 622, 640]) {
    const y = 258 + (x - 584) * 0.08;
    yield* p.parts.foliageClump({ x: x + rng.range(-3, 3), y }, rng.range(5, 8), palette, { rng, light: ROCK_LIGHT, flatness: 0.8, density: 0.7, dabSize: 0.35, gaps: 0.3, shadow: 0.4, opacity: 0.5 });
    yield;
  }
  yield* lay();
}

/** The strip along a joint from y0 to y1, `d0` to `d1` units off it (− left), its outer edge uneven by `rag`. */
function strip(j: Joint, y0: number, y1: number, d0: number, d1: number, rag: number): Pt[] {
  const inner: Pt[] = [];
  const outer: Pt[] = [];
  for (let y = y0; ; y = Math.min(y1, y + 5)) {
    const x = jointAt(j, y);
    inner.push({ x: x + d0, y });
    outer.push({ x: x + d1 * (1 + rag * (2 * facet(y / 27, j.seed + d1) - 1)), y });
    if (y >= y1) break;
  }
  return [...inner, ...outer.reverse()];
}

/** A line along a joint, a brush's pressure thick: heavy at its middle, gone at its ends. */
function crackLine(j: Joint, y0: number, y1: number, w: number): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  const n = Math.max(3, Math.round((y1 - y0) / 6));
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    const hw = w * (0.15 + 0.85 * Math.sin(Math.PI * Math.min(1, i / n + 0.12))) * (0.6 + 0.8 * noise01(y / 15, j.seed));
    const x = jointAt(j, y);
    left.push({ x: x - hw * 0.4, y });
    right.push({ x: x + hw * 0.6, y });
  }
  return [...left, ...right.reverse()];
}

/** A block of a column between two heights, cut to its joints. */
function blockPoly(c: Column, y0: (x: number) => number, y1: (x: number) => number): Pt[] {
  const m = (c.a.x + c.b.x) / 2;
  const [t, l] = [y0(m), y1(m)];
  const [xa, xb] = [jointAt(c.a, t), jointAt(c.b, t)];
  const [ya, yb] = [jointAt(c.a, l), jointAt(c.b, l)];
  const out: Pt[] = [];
  for (let k = 0; k <= 6; k++) out.push({ x: xa + ((xb - xa) * k) / 6, y: y0(xa + ((xb - xa) * k) / 6) });
  for (let y = t + 6; y < l - 4; y += 6) out.push({ x: jointAt(c.b, y), y });
  for (let k = 6; k >= 0; k--) out.push({ x: ya + ((yb - ya) * k) / 6, y: y1(ya + ((yb - ya) * k) / 6) });
  for (let y = l - 6; y > t + 4; y -= 6) out.push({ x: jointAt(c.a, y), y });
  return out;
}

/** The stone's pigment at a place: warm where it is dry, greyer by its tone, dark and greenish in the spray. */
function stoneAt(x: number, y: number, tone: number): Pigment {
  const dry = Math.min(1, Math.max(0, x < 612 ? (330 - x) / 330 : (x - 820) / 180));
  const own = tone < 0.4 ? mix(STONE.body, STONE.dry, 0.5 + 0.5 * dry) : tone < 0.72 ? mix(STONE.body, STONE.dry, 0.35 * dry) : mix(STONE.cool, STONE.body, 0.5 * dry);
  return mix(own, STONE.wet, wetAt(x, y) * 0.85);
}

/**
 * One face of columns. The light is upper right: where a block stands out, its left side and the
 * rock left of and under it are in shade, its right side and its top are lit.
 */
function* paintFace(p: Painter, rng: Rng, f: Face): Strokes {
  const tones: Wash[] = [];
  const shades: Wash[] = [];
  const lit: Mark[] = [];
  const lines: Wash[] = [];
  const add = (to: Wash[], poly: Pt[], pigment: Pigment, alpha: number) => to.push({ poly, pigment, alpha });
  for (const [i, c] of f.columns.entries()) {
    yield;
    const m = (c.a.x + c.b.x) / 2;
    const w = c.b.x - c.a.x;
    for (const [n, r] of c.rows.entries()) {
      const [t, l] = [r.y0(m), r.y1(m)];
      const mid = (t + l) / 2;
      const wet = wetAt(m, mid);
      const pig = stoneAt(m, mid, r.tone);
      const back = Math.max(0, 0.5 - r.depth) * 2;
      add(tones, blockPoly(c, r.y0, r.y1), mix(pig, STONE.shade, back * 0.7), 0.1 + 0.16 * rng.next() + 0.4 * wet + back * 0.34);
      // the block grades darker toward its foot, lost upward
      if (l - t > 30) for (const k of [0.5, 0.22]) add(tones, blockPoly(c, (x) => l - (l - t) * k * (0.5 + noise01(x / 30, t + k)), r.y1), mix(pig, STONE.shade, 0.6), 0.1);
      // a proud, dry block keeps its light on the right
      if (r.depth > 0.5 && !r.slab && l - t > 16) lit.push({ poly: strip(c.b, t + 2, l - 3, -1.5, -w * rng.range(0.25, 0.6), 0.5), alpha: 0.34 * (r.depth - 0.3) * (1 - wet) });
      const next = c.rows[n + 1];
      if (next) {
        const d = next.depth - r.depth;
        const [x0, x1] = [jointAt(c.a, l) + 0.5, jointAt(c.b, l) - 0.5];
        const at = r.y1;
        if (d > 0.1 && !next.slab) {
          const h = 1 + d * 8;
          lit.push({ poly: rough(band(x0 + rng.range(0, w * 0.3), x1, (x) => at(x) - h * (0.4 + 0.6 * facet(x / 15, l)), at, 4), 0.3, 4), alpha: 0.6 * (1 - wet * 0.6) });
        } else if (d < -0.08 && !r.slab) {
          const h = 1.5 - d * 14;
          const deep = (k: number) => (x: number) => at(x) + h * k * (0.3 + facet(x / 16, l + k));
          add(shades, band(x0, x1, at, deep(1), 5), STONE.recess, 0.55);
          add(shades, band(x0, x1 - w * 0.15, at, deep(2.8), 6), STONE.shade, 0.3);
        }
        // the bed itself: a broken line, not one from joint to joint
        if (Math.abs(d) > 0.05 || rng.chance(0.4)) {
          const e0 = x0 + rng.range(0, w * 0.45);
          add(lines, band(e0, Math.max(e0 + 4, x1 - rng.range(0, w * 0.35)), at, (x) => at(x) + 1.3 * noise01(x / 9, l), 4), STONE.recess, rng.range(0.3, 0.6));
        }
      }
      if (r.slab || l - t < 18) continue;
      // a corner broken off the block: a small plane of its own
      if (w > 18 && l - t > 34 && rng.chance(0.3)) {
        const right = rng.chance(0.5);
        const top = rng.chance(0.6);
        const [cy, dir] = top ? [t + 1, 1] : [l - 1, -1];
        const j = right ? c.b : c.a;
        const [dx, dy] = [rng.range(0.25, 0.6) * w * (right ? -1 : 1), rng.range(0.25, 0.7) * Math.min(46, l - t) * dir];
        const chip = [{ x: jointAt(j, cy), y: cy }, { x: jointAt(j, cy) + dx, y: cy }, { x: jointAt(j, cy) + dx * 0.45, y: cy + dy * 0.45 }, { x: jointAt(j, cy + dy), y: cy + dy }];
        if (right && top && r.depth > 0.4) lit.push({ poly: chip, alpha: 0.4 * (1 - wet) });
        else add(shades, chip, STONE.shade, rng.range(0.24, 0.42));
        add(lines, ribbon(chip.slice(1), (v) => 0.2 + 0.7 * Math.sin(Math.PI * v)), STONE.recess, 0.4);
      }
      // cooling joints: finer columns within the block, most running part way
      const k = Math.round(w / rng.range(9, 17));
      for (let q = 1; q < k; q++) {
        if (rng.chance(0.3)) continue;
        const u = (q + rng.range(-0.3, 0.3)) / k;
        const j: Joint = { x: c.a.x + w * u, lean: c.a.lean * (1 - u) + c.b.lean * u, seed: c.a.seed + q * 7, weight: 0, kinks: c.a.kinks.map((g, z) => g * (1 - u) + c.b.kinks[z]! * u) };
        const len = (l - t) * (rng.chance(0.25) ? 0.95 : rng.range(0.2, 0.65));
        const top = rng.chance(0.5) ? t + 1 : l - len - 1;
        add(lines, crackLine(j, top, top + len, rng.range(0.4, 1)), STONE.recess, rng.range(0.18, 0.46));
        if (rng.chance(0.5)) add(shades, strip(j, top, top + len, 0, rng.range(3, 8), 0.5), STONE.shade, rng.range(0.1, 0.24));
      }
    }
    // the joint on its right, by how far the blocks either side of it stand out
    const right = f.columns[i + 1];
    if (!right) break;
    const j = c.b;
    const foot = Math.min(footAt(j.x), 650);
    const cuts = [rimAt(j.x) - 8, ...[...c.rows, ...right.rows].map((r) => r.y1(j.x)).filter((y) => y > rimAt(j.x) && y < foot), foot + 6].sort((a, b) => a - b);
    for (let n = 1; n < cuts.length; n++) {
      const [y0, y1] = [cuts[n - 1]!, cuts[n]!];
      if (y1 - y0 < 3) continue;
      const y = (y0 + y1) / 2;
      const d = depthAt(right, j.x, y) - depthAt(c, j.x, y);
      const wet = wetAt(j.x, y);
      // two blocks nearly flush: the joint closes and the stone runs on
      if (Math.abs(d) < 0.1 && j.weight < 0.6 && rng.chance(0.6)) continue;
      const k = 0.5 + j.weight;
      if (d > 0.05) {
        add(shades, strip(j, y0, y1, 0, 2 + d * 14, 0.4), STONE.shade, 0.46);
        add(shades, strip(j, y0, y1, 0, -(3 + d * 34), 0.5), STONE.shade, 0.34);
        add(shades, strip(j, y0, y1, 0, -(1 + d * 9 * k), 0.6), STONE.recess, 0.5);
      } else {
        if (d < -0.12) lit.push({ poly: strip(j, y0 + 1, y1 - 1, -0.6, -(1 - d * 7), 0.7), alpha: 0.6 * (1 - wet * 0.8) });
        add(shades, strip(j, y0, y1, 0, 1.5 - d * 6, 0.5), STONE.shade, 0.32);
      }
      if (j.weight > 0.6) add(shades, strip(j, y0, y1, -1, 1.5 + 3.5 * j.weight, 0.9), STONE.recess, 0.4);
      for (let y2 = y0; y2 < y1 - 3; ) {
        const e = Math.min(y1, y2 + rng.range(18, 60));
        if (rng.chance(0.55 + 0.4 * j.weight)) add(lines, crackLine(j, y2, e, rng.range(0.9, 1.5) * (0.6 + 1.3 * j.weight)), STONE.recess, rng.range(0.4, 0.75));
        y2 = e + rng.range(1, 9);
      }
    }
  }
  // the stone's own variety, across the blocks: iron-stained and weathered blue-grey passages
  const [xa, xb] = [f.joints[0]!.x, f.joints.at(-1)!.x];
  for (let i = (xb - xa) / 42; i > 0; i--) {
    const x = rng.range(xa, xb);
    const y = rng.range(rimAt(x) + 20, footAt(x) - 20);
    const dry = 1 - wetAt(x, y);
    add(tones, blob(x, y, rng.range(24, 70), rng.range(16, 44), rng, { irregularity: 0.5, points: 24 }), rng.chance(0.55) ? mix(STONE.rust, STONE.dry, 0.35) : STONE.shade, rng.range(0.1, 0.22) * dry);
  }
  yield;
  yield* mixBatch(p, tones, { edge: 0.12, edgeWidth: 2, sharpness: 0.45, granulation: 0.55, granules: 0.2, flow: 0.55, flowScale: 50 });
  yield* liftBatch(p, lit, STONE.lit, { edge: 0.05, sharpness: 0.45 });
  yield* mixBatch(p, shades, { edge: 0.14, edgeWidth: 1.6, sharpness: 0.42, granulation: 0.5, granules: 0.15, flow: 0.45, flowScale: 40 });
  yield* mixBatch(p, lines, { edge: 0.2, edgeWidth: 1, sharpness: 0.7, granulation: 0.35 });
}

/** What water and weather leave on the face: dark seeps from the beds, wet runs by the falls, rust, moss creeping down. */
function* paintStains(p: Painter, rng: Rng, f: Face, x0: number, x1: number): Strokes {
  const marks: Wash[] = [];
  const tops: Mark[] = [];
  const add = (poly: Pt[], pigment: Pigment, alpha: number) => marks.push({ poly, pigment, alpha });
  const n = (x1 - x0) / 9;
  for (let i = 0; i < n; i++) {
    const c = rng.pick(f.columns);
    const x = rng.range(c.a.x, c.b.x);
    if (x < x0 || x > x1) continue;
    const from = rng.chance(0.3) ? rimAt(x) + 2 : rng.pick(c.rows).y1(x) + 2;
    const wet = wetAt(x, from + 30);
    const room = footAt(x) - from - 6;
    if (room < 16) continue;
    const len = Math.min(room, rng.range(18, 60) + wet * 110);
    const s = streak({ x, y: from }, { x: x + rng.range(-3, 3), y: from + len }, rng.range(2.5, 8) + wet * 5, rng);
    const r = rng.next();
    if (wet > 0.25) add(s, r < 0.7 ? STONE.wet : STONE.slime, rng.range(0.24, 0.42));
    else add(s, r < 0.4 ? mix(STONE.wet, STONE.shade, 0.4) : r < 0.62 ? STONE.rust : STONE.cool, rng.range(0.13, 0.26));
  }
  // moss gathers where a bed holds the damp: cushions on it, tongues hanging from it
  for (const c of f.columns) {
    for (const r of c.rows) {
      const m = (c.a.x + c.b.x) / 2;
      const y = r.y1(m);
      const wet = wetAt(m, y);
      if (r.slab || y > footAt(m) - 4 || !rng.chance(0.16 + wet * 0.7)) continue;
      mossRun(rng, marks, tops, jointAt(c.a, y) + rng.range(0, 8), jointAt(c.b, y) - rng.range(0, 12), r.y1, 0.6 + wet * 0.5);
    }
  }
  yield* mixBatch(p, marks, { edge: 0.12, edgeWidth: 1.2, sharpness: 0.45, granulation: 0.5, granules: 0.2 });
  yield* liftBatch(p, tops, MOSS_TOP, { edge: 0.05, sharpness: 0.4, granulation: 0.3 });
}

const MOSS_TOP: Pigment = mix(MOSS.light, '#dfe0ae', 0.2);

/** A run of moss along a lip: cushions of uneven size, dark at the foot, light stippled on top, tongues hanging down the rock. */
function mossRun(rng: Rng, marks: Wash[], tops: Mark[], x0: number, x1: number, at: (x: number) => number, k: number): void {
  for (let x = x0; x < x1; ) {
    const r = rng.range(1.8, 5) * k * (0.5 + 0.8 * Math.sin((Math.PI * (x - x0 + 4)) / (x1 - x0 + 8)));
    const y = at(x);
    marks.push({ poly: blob(x, y - r * 0.3, r * 1.25, r * 0.8, rng, { irregularity: 0.3, points: 18 }), pigment: rng.chance(0.5) ? MOSS.mid : MOSS.shadow, alpha: rng.range(0.5, 0.75) });
    marks.push({ poly: blob(x + rng.range(-1, 1), y + r * 0.3, r * 1.1, r * 0.4, rng, { irregularity: 0.3, points: 14 }), pigment: MOSS.dark, alpha: 0.5 });
    for (let q = rng.int(2, 5); q > 0; q--) tops.push({ poly: blob(x + rng.range(-0.8, 0.9) * r, y - r * rng.range(0.4, 0.95), rng.range(0.5, 1.1) * k, rng.range(0.35, 0.7) * k, rng, { irregularity: 0.3, points: 8 }), alpha: rng.range(0.3, 0.65) });
    if (rng.chance(0.35)) marks.push({ poly: streak({ x, y }, { x: x + rng.range(-2, 2), y: y + r * rng.range(2, 7) }, r * rng.range(0.7, 1.4), rng), pigment: MOSS.shadow, alpha: rng.range(0.35, 0.6) });
    x += r * rng.range(0.9, 1.9);
  }
}

/** The dark, rooty lip the woods stand on: earth and moss hanging over the rock's top edge. */
function crownLip(rng: Rng, x0: number, x1: number): Wash[] {
  const out: Wash[] = [];
  const deep = (k: number) => (x: number) => skylineAt(x) + k * (4 + 11 * noise01(x / 19, 3) + 5 * noise01(x / 6, 9));
  for (const [k, a] of [[1, 0.6], [1.7, 0.3], [2.6, 0.16]] as const) out.push({ poly: band(x0, x1, (x) => skylineAt(x) - 8, deep(k), 3), pigment: k === 1 ? MOSS.dark : mix(MOSS.dark, STONE.shade, 0.5), alpha: a });
  for (let x = x0; x < x1; x += rng.range(5, 17)) {
    const y = deep(0.8)(x);
    out.push({ poly: streak({ x, y }, { x: x + rng.range(-3, 3), y: y + rng.range(6, 30) }, rng.range(1.2, 5), rng), pigment: rng.chance(0.6) ? MOSS.shadow : MOSS.dark, alpha: rng.range(0.35, 0.6) });
  }
  return out;
}

/** The cliff left of the falls and the alcove behind them, opaque to its exact edge. */
export function* paintCliff(p: Painter, rng: Rng): Strokes {
  yield* settle(p);
  const body = rough(cliffBody(), 1.5);
  fillUnder(p, body, STONE.under);
  const lay = yield* holdParts(p.ctx, [body]);
  yield* settle(p);
  yield* p.parts.wetInWet(box(-90, 190, 712, 660), mix(STONE.dry, STONE.body, 0.35), mix(STONE.cool, STONE.body, 0.3), {
    rng, layers: 8, angle: 0.35, split: 0.45, softness: 0.8, deform: 0.03, spread: 0.03, opacity: 0.34, edge: 0, granulation: 0.55, granules: 0.18, flow: 0.6, flowScale: 90,
  });
  yield* settle(p);
  yield* paintFace(p, rng.fork('face'), LEFT_FACE);
  yield* paintStains(p, rng.fork('stains'), LEFT_FACE, -20, 566);
  yield* mixBatch(p, crownLip(rng.fork('lip'), -30, 536), { edge: 0.12, sharpness: 0.45, granulation: 0.5 });
  yield* paintFoot(p, rng.fork('foot'), -80, 700);
  // paler under the sheet: through its thin edges the dark rock read as a grey frame round the water
  yield* liftBatch(p, [{ poly: FALLS.outline, alpha: 0.62 }], STONE.under, { edge: 0, sharpness: 0.3 });
  yield* lay();
  yield* paintTalus(p, rng.fork('talus'), TALUS_LEFT);
}

/** The face's foot: a cool shade low down, darker and wet along the pool. */
function* paintFoot(p: Painter, rng: Rng, x0: number, x1: number): Strokes {
  const marks: Wash[] = [];
  const rise = (h: number, k: number) => (x: number) => footAt(x) - h * (0.5 + noise01(x / 34, k));
  marks.push({ poly: rough(band(x0, x1, rise(56, 1), (x) => footAt(x) + 10, 8), 3, 6), pigment: STONE.shade, alpha: 0.2 });
  marks.push({ poly: rough(band(x0, x1, rise(26, 2), (x) => footAt(x) + 10, 6), 2, 5), pigment: STONE.shade, alpha: 0.24 });
  marks.push({ poly: rough(band(Math.max(x0, 440), x1, rise(9, 3), (x) => footAt(x) + 10, 4), 0.8, 4), pigment: STONE.wet, alpha: 0.6 });
  yield* mixBatch(p, marks, { edge: 0.08, sharpness: 0.35, granulation: 0.6, granules: 0.2 });
}

/** The buttress: the tallest rock beside the falls, wet and dark at the water, dry and sunlit down its stepped flank. */
export function* paintButtress(p: Painter, rng: Rng): Strokes {
  const shape = rough(buttressShape(), 1.5);
  const lay = yield* holdParts(p.ctx, [shape]);
  yield* p.parts.wetInWet(around(bounds(shape)), mix(STONE.cool, STONE.wet, 0.35), mix(STONE.dry, STONE.body, 0.25), {
    rng, layers: 8, angle: -0.15, split: 0.42, softness: 0.8, deform: 0.03, spread: 0.03, opacity: 0.42, edge: 0, granulation: 0.55, granules: 0.22, flow: 0.55, flowScale: 80,
  });
  yield* settle(p);
  yield* paintFace(p, rng.fork('face'), BUTTRESS_FACE);
  yield* paintStains(p, rng.fork('stains'), BUTTRESS_FACE, 684, 1040);
  // the flank turns under toward its foot, so the rock stands on the ground and is not a loaf
  const turn: Wash[] = [];
  const edge = shape.filter((q) => q.x > 850 && q.y > 440);
  for (const [d, a] of [[62, 0.16], [36, 0.2], [14, 0.24]] as const) {
    turn.push({ poly: rough([...edge, ...edge.slice().reverse().map((q) => ({ x: q.x - d * Math.min(1, (q.y - 440) / 70), y: q.y - d * 0.55 * Math.min(1, (q.y - 440) / 70) }))], 2.5, 6), pigment: STONE.shade, alpha: a });
  }
  yield* mixBatch(p, [...crownLip(rng.fork('lip'), 690, 872), ...turn], { edge: 0.12, sharpness: 0.45, granulation: 0.5 });
  yield* paintFoot(p, rng.fork('foot'), 690, 960);
  // the treads of the stepped flank catch the sun
  const treads: Mark[] = [];
  for (let x = 852; x < 1010; ) {
    const e = Math.min(1012, x + rng.range(8, 26));
    if (rng.chance(0.8)) treads.push({ poly: rough(band(x, e, (q) => skylineAt(q) - 1, (q) => skylineAt(q) + 1.5 + 4 * noise01(q / 9, 4), 3), 0.4, 3), alpha: 0.6 });
    x = e + rng.range(1, 6);
  }
  yield* liftBatch(p, treads, STONE.lit, { edge: 0.05, sharpness: 0.6 });
  yield* lay();
  yield* paintFlankFoot(p, rng.fork('ground'));
  yield* paintTalus(p, rng.fork('talus'), TALUS_RIGHT);
}

/** Where the flank meets the grass: shade and moss over the rock's clean edge, a few blades up against it. */
function* paintFlankFoot(p: Painter, rng: Rng): Strokes {
  const line = CLIFF.filter((q) => q.x > 925 && q.y > 480);
  const marks: Wash[] = [];
  const edge = (i: number, t: number): Pt => ({ x: line[i]!.x + (line[i + 1]!.x - line[i]!.x) * t, y: line[i]!.y + (line[i + 1]!.y - line[i]!.y) * t });
  for (let i = 0; i + 1 < line.length; i++) {
    const n = Math.max(2, Math.round(Math.hypot(line[i + 1]!.x - line[i]!.x, line[i + 1]!.y - line[i]!.y) / 7));
    for (let k = 0; k < n; k++) {
      const q = edge(i, (k + rng.next()) / n);
      const r = rng.range(4, 9);
      marks.push({ poly: blob(q.x + 3, q.y + 2, r * 1.7, r * 0.7, rng, { irregularity: 0.35, points: 16, rotation: -0.5 }), pigment: mix(MOSS.shadow, STONE.shade, 0.4), alpha: 0.2 });
      if (rng.chance(0.55)) marks.push({ poly: blob(q.x, q.y, r * 0.7, r * 0.45, rng, { irregularity: 0.35, points: 14, rotation: -0.5 }), pigment: rng.chance(0.5) ? MOSS.shadow : MOSS.mid, alpha: rng.range(0.3, 0.55) });
      if (rng.chance(0.6)) marks.push({ poly: streak({ x: q.x + 2, y: q.y + 3 }, { x: q.x + rng.range(-4, 7), y: q.y - rng.range(6, 15) }, 1.8, rng), pigment: MOSS.shadow, alpha: rng.range(0.4, 0.65) });
    }
  }
  yield* mixBatch(p, marks, { edge: 0.12, edgeWidth: 1, sharpness: 0.45, granulation: 0.4 });
}

type Block = readonly [x: number, y: number, w: number, h: number];

/** Blocks fallen from the face, where it meets the grass (x, y of the foot, size), far to near. Clear of the slots and the ferns. */
const TALUS_LEFT: readonly Block[] = [
  [38, 648, 26, 15], [14, 651, 34, 18], [54, 653, 16, 8], [196, 649, 22, 13], [132, 651, 38, 20], [153, 655, 20, 9], [250, 649, 30, 15], [372, 647, 22, 12], [402, 646, 30, 17], [390, 650, 14, 7],
];
const TALUS_RIGHT: readonly Block[] = [
  [962, 611, 34, 20], [940, 622, 26, 13], [975, 616, 15, 8], [1040, 545, 28, 17], [1052, 551, 15, 8],
];

/** Fallen blocks: opaque and angular, a lit top, a shaded side left and low, sunk in the grass. */
function* paintTalus(p: Painter, rng: Rng, stones: readonly Block[]): Strokes {
  const cast: Wash[] = [];
  const marks: Wash[] = [];
  const tops: Mark[] = [];
  const bodies: [Pt[], Pigment][] = [];
  for (const [x, y, w, h] of stones) {
    const at = (u: number, v: number): Pt => ({ x: x + w * (u + rng.range(-0.05, 0.05)), y: y - h * (v + rng.range(-0.06, 0.06)) });
    // the outline round from the left foot; `brow` runs along the front of its top, left to right
    const [foot0, l0, l1, t0, t1, r1, foot1] = [at(-0.5, 0.02), at(-0.56, 0.34), at(-0.42, 0.7), at(-0.2, 0.96), at(0.24, 0.88), at(0.5, 0.52), at(0.54, 0.02)] as const;
    const brow = [l1, at(-0.14, 0.7), at(0.16, 0.6), r1];
    const tone = mix(STONE.cool, STONE.body, rng.next());
    cast.push({ poly: blob(x - w * 0.1, y + 1, w * 0.7, Math.max(1.6, h * 0.2), rng, { irregularity: 0.25, points: 16 }), pigment: mix(MOSS.dark, STONE.shade, 0.5), alpha: 0.42 });
    bodies.push([[foot0, l0, l1, t0, t1, r1, foot1], mix(STONE.under, STONE.body, 0.6)]);
    marks.push({ poly: [foot0, l0, ...brow, foot1], pigment: tone, alpha: 0.6 });
    marks.push({ poly: [foot0, l0, l1, brow[1]!, at(-0.1, 0.36), at(-0.18, 0)], pigment: STONE.shade, alpha: 0.42 });
    marks.push({ poly: [foot0, foot1, at(0.5, 0.2), at(0, 0.3), at(-0.5, 0.26)], pigment: STONE.recess, alpha: 0.3 });
    marks.push({ poly: ribbon([brow[1]!, at(-0.1, 0.36), at(-0.16, 0.1)], (v) => 0.6 * (1 - v)), pigment: STONE.recess, alpha: 0.5 });
    if (w > 21 && rng.chance(0.7)) mossRun(rng, marks, tops, t0.x, t1.x, (q) => t0.y + ((t1.y - t0.y) * (q - t0.x)) / (t1.x - t0.x) + 2.2, 0.36);
    marks.push({ poly: rough(band(foot0.x - 1, foot1.x + 1, (q) => y - 0.8 - 2.6 * noise01(q / 3, x), () => y + 1.4, 1.5), 0.3, 2), pigment: MOSS.shadow, alpha: 0.55 });
  }
  yield* mixBatch(p, cast, { edge: 0.05, sharpness: 0.3 });
  for (const [poly, pigment] of bodies) fillUnder(p, poly, pigment);
  yield;
  yield* mixBatch(p, marks, { edge: 0.18, edgeWidth: 1, sharpness: 0.55, granulation: 0.5, granules: 0.2 });
  yield* liftBatch(p, tops, MOSS_TOP, { edge: 0.05, sharpness: 0.4 });
}

/** One ledge's marks: a hard slab broken into blocks, its lit tread, the undercut and the moss on it. */
function ledgeMarks(rng: Rng, l: Ledge, into: { tread: Mark[]; dark: Wash[]; lines: Wash[]; lip: Mark[]; moss: Wash[]; tops: Mark[] }): void {
  const s = l.scale;
  const [x0, x1] = [l.edge[0].x, l.edge[1].x];
  const id = l.edge[0].y;
  const at = (x: number) => ledgeLine(l, x) + ROCK_NOISE(x / 8, id) * 0.9;
  // the slab pinches out at both ends, into the bed that runs on
  const pinch = (x: number) => Math.min(1, Math.max(0, Math.min(x - x0 + 5, x1 + 5 - x) / 20));
  const back = (x: number) => at(x) - s * (6 + 9 * facet(x / 21, id + 5)) * pinch(x);
  into.tread.push({ poly: rough(band(x0 - 5, x1 + 5, back, at, 4), 0.5, 3), alpha: 0.72 });
  // where the wall meets the tread: a thin shade, broken
  for (let x = x0 + 4; x < x1 - 6; ) {
    const e = Math.min(x1 - 2, x + rng.range(10, 34));
    if (rng.chance(0.75)) into.dark.push({ poly: rough(band(x, e, (q) => back(q) - 1.1, (q) => back(q) + 0.5, 4), 0.3, 3), pigment: STONE.recess, alpha: rng.range(0.2, 0.45) });
    x = e + rng.range(2, 16);
  }
  for (let x = x0 - 4; x < x1 + 2; ) {
    const e = Math.min(x1 + 4, x + rng.range(13, 46));
    const m = (x + e) / 2;
    const wet = wetAt(m, id);
    const lost = rng.chance(0.14);
    const th = s * (lost ? rng.range(4, 7) : rng.range(13, 23)) * (0.35 + 0.65 * pinch(m));
    const dy = rng.range(-0.6, 0.9);
    const low = (q: number) => at(q) + th * (0.9 + 0.2 * noise01(q / 6, id));
    const front = band(x, e, (q) => at(q) + dy, low, 4);
    into.dark.push({ poly: rough(front, 0.5, 3), pigment: mix(stoneAt(m, id, rng.next()), STONE.shade, 0.3), alpha: rng.range(0.3, 0.55) + wet * 0.2 });
    // its left side turned from the light
    into.dark.push({ poly: rough(band(x, x + Math.min(e - x, rng.range(3, 8)), (q) => at(q) + dy, low, 2), 0.4, 2), pigment: STONE.recess, alpha: 0.3 });
    // the undercut, deep in places and gone in others, then its shade lost down the face
    const u = s * (lost ? 2 : 3 + 34 * noise01(m / 38, id + 8) ** 2);
    const under = (k: number) => (q: number) => low(q) + u * k * (0.45 + 0.85 * facet(q / 13, id + k));
    into.dark.push({ poly: band(x + 0.5, e, low, under(1), 5), pigment: STONE.recess, alpha: 0.62 });
    into.dark.push({ poly: band(x - 4, e - 3, low, under(2.4), 6), pigment: STONE.shade, alpha: 0.34 });
    if (rng.chance(0.75)) into.lip.push({ poly: rough(band(x + 1, e - rng.range(1, 5), (q) => at(q) + dy - 0.4, (q) => at(q) + dy + 1.5, 4), 0.35, 3), alpha: 0.75 * (1 - wet * 0.4) });
    into.lines.push({ poly: streak({ x: e, y: at(e) }, { x: e + rng.range(-2, 2), y: low(e) + 3 }, rng.range(1.2, 2.6), rng), pigment: STONE.recess, alpha: 0.75 });
    x = e + 0.5;
  }
  // moss in uneven runs, thickest toward the falls, bare rock between
  const fall = x0 < 612 ? 1 : 0;
  for (let x = x0 + rng.range(0, 14); x < x1 - 8; ) {
    const u = (x - x0) / (x1 - x0);
    const k = 0.55 + 0.75 * (fall ? u : 1 - u);
    const e = Math.min(x1 + 2, x + rng.range(10, 30) * (0.6 + k));
    if (rng.chance(0.35 + 0.4 * k)) mossRun(rng, into.moss, into.tops, x, e, (q) => at(q) + 0.8, k * 1.05);
    x = e + rng.range(8, 34);
  }
}

/** The ledges, left of the falls and right of them: each side's marks wet together. */
export function* paintLedges(p: Painter, rng: Rng): Strokes {
  for (const left of [true, false]) {
    const m = { tread: [] as Mark[], dark: [] as Wash[], lines: [] as Wash[], lip: [] as Mark[], moss: [] as Wash[], tops: [] as Mark[] };
    for (const l of LEDGES.filter((q) => q.edge[0].x < 612 === left)) {
      ledgeMarks(rng.fork(l.id), l, m);
      yield;
    }
    yield* liftBatch(p, m.tread, STONE.tread, { edge: 0.1, sharpness: 0.6, granulation: 0.25 });
    yield* mixBatch(p, m.dark, { edge: 0.16, edgeWidth: 1.4, sharpness: 0.55, granulation: 0.5, granules: 0.18 });
    yield* mixBatch(p, m.lines, { edge: 0.2, edgeWidth: 1, sharpness: 0.8, granulation: 0.3 });
    yield* liftBatch(p, m.lip, STONE.lit, { edge: 0.05, sharpness: 0.75 });
    yield* mixBatch(p, m.moss, { edge: 0.16, edgeWidth: 1, sharpness: 0.5, granulation: 0.45, granules: 0.2 });
    yield* liftBatch(p, m.tops, MOSS_TOP, { edge: 0.05, sharpness: 0.4, granulation: 0.3 });
  }
}
