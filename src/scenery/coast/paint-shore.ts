/**
 * The coast's shore (GB2): painted over the beach, the pools' water and the shelf. The static wet
 * band, the shingle sorted by the sea (fine sand low, the berm's cobbles packed up the back), the
 * Posidonia wrack and its sea balls, dry tufts at the back, and each rock pool as a hollow in a low
 * limestone platform. On white, in world units, in parts (ADR 0330). docs/systems/scenery.md › Coast › Shore.
 */
import type { Rng } from '../../core/rng';
import { PAPER_WHITE, blob, bounds, mix, type DryOptions, type Painter, type Pigment, type WetLayer } from '../../paint';
import type { Pt, Rect } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { inView } from './paint-land';
import { SAND, SEA } from './paint-water';
import { LIME, band, box, fillUnder, streak, trace } from './rock-kit';
import { WRACK_LINE } from './sea';
import {
  BACK_TUFTS, BEACH_X, BURIED, COBBLES, POOL_SHAPES, SEA_BALLS, WRACK_DRIFTS, backAt, foamAt, wetWidth, type PoolShape,
} from './shore-shapes';

/** The shore's own colours, beside the beach's `SAND` and the rock's `LIME`. */
export const SHORE = {
  wet: mix(SAND.wetDark, SEA.seabed, 0.35),
  grain: '#b39770',
  coarse: '#b3a692',
  shade: '#8c89a1',
  cast: '#7d7a90',
  leaf: '#4d3f2b',
  leafOlive: '#685a3a',
  leafPale: '#a8946f',
  leafGrey: '#7b7163',
  ball: '#8a6a47',
  straw: '#c6ab76',
  strawDark: '#97814f',
  grassGrey: '#9a9e82',
  crust: '#e4c3c3',
  weed: mix(LIME.algae, SEA.seagrass, 0.45),
  crevice: mix(SEA.cliffDark, LIME.deep, 0.4),
  floor: mix(SAND.pebble, SEA.aqua, 0.4),
} satisfies Record<string, Pigment>;

/** The cobbles' palette, cream to dark, by `Cobble.tone`. */
const TONES: readonly Pigment[] = ['#e6dcc8', '#d6c09c', '#b9b1a6', '#a2a3a8', '#7a736a', '#c09a7a', '#f0ebe2'];

/** Paper laid back over the paint, dried in one layer. */
const LIFT: DryOptions = { edge: 0.05, sharpness: 0.35, centreLift: 0, granulation: 0, flow: 0.3, darken: 0, blend: 'source-over' };

/** The beach's box, waterline to back, past both ends. */
const BEACH_BOX: Rect = { x: BEACH_X[0] - 8, y: 728, w: BEACH_X[1] - BEACH_X[0] + 24, h: 132 };

/** A thin lens from `a` to `b`, `w` wide in its middle: a leaf, a blade, a streak of light. */
function sliver(a: Pt, b: Pt, w: number, bow = 0): Pt[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l;
  const ny = dx / l;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const hw = (w / 2) * Math.sin(Math.PI * t) ** 0.8;
    const c = { x: a.x + dx * t + nx * bow * Math.sin(Math.PI * t), y: a.y + dy * t + ny * bow * Math.sin(Math.PI * t) };
    left.push({ x: c.x + nx * hw, y: c.y + ny * hw });
    right.push({ x: c.x - nx * hw, y: c.y - ny * hw });
  }
  return [...left, ...right.reverse()];
}

/** A point along a polyline at fraction `t` of its points. */
function along(path: readonly Pt[], t: number): Pt {
  const f = Math.max(0, Math.min(1, t)) * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(f));
  const k = f - i;
  return { x: path[i]!.x + (path[i + 1]!.x - path[i]!.x) * k, y: path[i]!.y + (path[i + 1]!.y - path[i]!.y) * k };
}

/** A ring: `outer` with `inner` cut out (opposite winding, so a non-zero fill leaves the hole). */
const ring = (outer: readonly Pt[], inner: readonly Pt[]): Pt[] => [...outer, outer[0]!, inner[0]!, ...inner.slice().reverse(), inner[0]!];

/** A closed outline pushed out from its centre by `d` units (`d * k` down). */
function grow(poly: readonly Pt[], cx: number, cy: number, d: number, k = 0.5): Pt[] {
  return poly.map((q) => {
    const l = Math.hypot(q.x - cx, q.y - cy) || 1;
    return { x: q.x + ((q.x - cx) / l) * d, y: q.y + ((q.y - cy) / l) * d * k };
  });
}

function* dry(L: WetLayer, opts: DryOptions): Strokes {
  L.flush();
  yield;
  yield* L.dryParts(opts);
  yield;
}

export function* paintShore(p: Painter, rng: Rng): Strokes {
  if (inView(p, BEACH_BOX)) yield* paintBeach(p, rng);
  yield* paintPoolStone(p, rng.fork('stone'));
  for (const [i, q] of POOL_SHAPES.entries()) yield* paintPool(p, q, rng.fork(`pool-${i}`));
}

// ── the beach ─────────────────────────────────────────────────────────────────────────────

/** The beach's marks wet into a few shared layers, each dried once: shades, bodies, lifts, strands. */
interface BeachLayers {
  shade: WetLayer;
  body: WetLayer;
  lit: WetLayer;
  strands: WetLayer;
}

/**
 * The beach over the water painter's: the wet band and the sea's sorting as washes, then the
 * wrack, the berm's cobbles, the buried stones, the sea balls and the tufts laid into shared
 * layers (multiply layers commute, so one drying pass serves every kind of mark).
 */
function* paintBeach(p: Painter, rng: Rng): Strokes {
  yield* paintWetSand(p, rng.fork('wet'));
  yield* paintSorting(p, rng.fork('sorting'));
  const L: BeachLayers = { shade: p.layer(BEACH_BOX), body: p.layer(BEACH_BOX), lit: p.layer(BEACH_BOX), strands: p.layer(BEACH_BOX) };
  const flush = () => Object.values(L).forEach((l: WetLayer) => l.flush());
  sheenInto(L, rng.fork('sheen'));
  wrackInto(L, rng.fork('wrack'));
  flush();
  yield;
  cobblesInto(L, rng.fork('cobbles'));
  flush();
  yield;
  buriedInto(L, rng.fork('buried'));
  ballsInto(L, rng.fork('balls'));
  tuftsInto(L, rng.fork('tufts'));
  yield* dry(L.shade, { opacity: 0.45, edge: 0.12, edgeWidth: 0.8, sharpness: 0.4, centreLift: 0, granulation: 0.4, granules: 0.05, flow: 0.4, flowScale: 10 });
  yield* dry(L.body, { opacity: 0.7, edge: 0.45, edgeWidth: 0.7, sharpness: 0.72, centreLift: 0.2, granulation: 0.65, granules: 0.18, flow: 0.4, flowScale: 8 });
  yield* dry(L.lit, { ...LIFT, opacity: 0.6, sharpness: 0.55, flow: 0.4, flowScale: 20 });
  yield* dry(L.strands, { opacity: 0.75, edge: 0.3, edgeWidth: 0.45, sharpness: 0.72, centreLift: 0.08, granulation: 0.2, flow: 0.3 });
}

/** The sand the swash keeps wet under the waterline: darker and cooler, lost up the beach. */
function* paintWetSand(p: Painter, rng: Rng): Strokes {
  const [x0, x1] = BEACH_X;
  const wet = band(x0, x1 + 12, (x) => foamAt(x) - 0.5, (x) => foamAt(x) + wetWidth(x), 6);
  yield* p.parts.glaze(wet, SHORE.wet, { rng, opacity: 0.32, layers: 6, deform: 0.06, spread: 0.18, edge: 0.04, granulation: 0.4, fade: { angle: Math.PI / 2, start: 0.3, amount: 1, ragged: 0.7 } });
  yield;
}

/** Slivers of the sky's sheen lifted out of the wet band. */
function sheenInto(L: BeachLayers, rng: Rng): void {
  const [x0, x1] = BEACH_X;
  for (let x = x0 + rng.range(0, 30); x < x1 - 10; x += rng.range(20, 70)) {
    const len = rng.range(10, 34);
    const y = foamAt(x) + rng.range(2, 6);
    L.lit.fill(sliver({ x, y }, { x: x + len, y: foamAt(x + len) + (y - foamAt(x)) + rng.range(-0.5, 0.5) }, rng.range(0.6, 1.3)), PAPER_WHITE, 0.4);
  }
}

/** The sea's sorting: fine pale grains low on the beach, a coarser grey cast up the berm. */
function* paintSorting(p: Painter, rng: Rng): Strokes {
  const [x0, x1] = BEACH_X;
  const depth = (x: number, u: number) => foamAt(x) + (backAt(x) - foamAt(x)) * u;
  const fine = p.layer(BEACH_BOX);
  fine.fill(band(x0, x1, (x) => foamAt(x) + wetWidth(x) * 0.7, (x) => depth(x, 0.5), 6), SHORE.grain, 0.5);
  yield* dry(fine, { speckle: 1, granulation: 1, opacity: 0.3, flow: 0.6, flowScale: 30 });
  yield* p.parts.glaze(band(x0, x1, (x) => depth(x, 0.42), (x) => backAt(x) - 0.5, 6), SHORE.coarse, {
    rng, opacity: 0.12, layers: 5, deform: 0.08, spread: 0.2, edge: 0.03, granulation: 0.6, granules: 0.2, fade: { angle: -Math.PI / 2, start: 0.35, amount: 1, ragged: 0.8 },
  });
  yield;
}

/** The wrack line's drifts of dead Posidonia: a soft brown mat, the leaves lying along it, dark to bleached. */
function wrackInto(L: BeachLayers, rng: Rng): void {
  const n = WRACK_LINE.length - 1;
  for (const d of WRACK_DRIFTS) {
    const run = WRACK_LINE.slice(Math.round(d.t0 * n), Math.round(d.t1 * n) + 1);
    if (run.length > 1) {
      const x0 = run[0]!.x;
      const x1 = run[run.length - 1]!.x;
      // thick in the middle of the drift, thin at its ends
      const thick = (x: number) => Math.sin(Math.PI * Math.max(0, Math.min(1, (x - x0) / (x1 - x0 || 1)))) ** 0.6;
      for (let k = 0; k < 3; k++) L.shade.fill(band(x0, x1, (x) => lineOn(run, x) - (1 + 1.4 * k) * thick(x) * 0.6, (x) => lineOn(run, x) + (1.5 + 1.6 * k) * thick(x) * 0.6, 3), SHORE.leaf, 0.29);
    }
    const count = Math.round((d.t1 - d.t0) * 640);
    for (let k = 0; k < count; k++) {
      const t = rng.range(d.t0, d.t1);
      const q = along(WRACK_LINE, t);
      const a = along(WRACK_LINE, Math.min(1, t + 0.01));
      const ang = Math.atan2(a.y - q.y, a.x - q.x) + rng.gaussian(0, 0.25);
      const len = rng.range(3, 7);
      const c = { x: q.x + rng.range(-1, 1), y: q.y + rng.gaussian(0.3, 1.1) };
      const half = { x: (Math.cos(ang) * len) / 2, y: (Math.sin(ang) * len) / 2 };
      const pig = rng.pick([SHORE.leaf, SHORE.leaf, SHORE.leafOlive, SHORE.leafGrey, SHORE.leafPale]);
      L.strands.fill(sliver({ x: c.x - half.x, y: c.y - half.y }, { x: c.x + half.x, y: c.y + half.y }, rng.range(0.45, 0.9), rng.range(-0.4, 0.4)), pig, rng.range(0.45, 0.75));
    }
  }
  // a few stray leaves blown up the beach
  for (let k = 0; k < 18; k++) {
    const x = rng.range(BEACH_X[0], BEACH_X[1] - 30);
    const y = foamAt(x) + (backAt(x) - foamAt(x)) * rng.range(0.45, 0.9);
    const ang = rng.range(-0.6, 0.6);
    const len = rng.range(3, 6);
    L.strands.fill(sliver({ x, y }, { x: x + Math.cos(ang) * len, y: y + Math.sin(ang) * len }, rng.range(0.5, 0.9), rng.range(-0.5, 0.5)), rng.pick([SHORE.leafPale, SHORE.leafGrey]), 0.6);
  }
}

/** y on a polyline sorted by x, linear between its points. */
function lineOn(run: readonly Pt[], x: number): number {
  for (let i = 1; i < run.length; i++) if (run[i]!.x >= x) return run[i - 1]!.y + ((run[i]!.y - run[i - 1]!.y) * (x - run[i - 1]!.x)) / (run[i]!.x - run[i - 1]!.x || 1);
  return run[run.length - 1]!.y;
}

/** The berm's cobbles, each its own colour, sat in the sand: a cast shade, the body, its shaded underside, a lit top. */
function cobblesInto(L: BeachLayers, rng: Rng): void {
  for (const c of COBBLES) {
    const ry = c.r * c.squash;
    L.shade.fill(blob(c.x + c.r * 0.4, c.y + ry * 0.75, c.r * 1.05, ry * 0.5, rng, { points: 9, irregularity: 0.15, rotation: c.tilt * 0.5 }), SHORE.cast, 0.36);
    L.body.fill(blob(c.x, c.y, c.r, ry, rng, { points: 11, irregularity: 0.12, rotation: c.tilt }), TONES[c.tone]!, rng.range(0.5, 0.72));
    L.shade.fill(blob(c.x + c.r * 0.22, c.y + ry * 0.38, c.r * 0.82, ry * 0.55, rng, { points: 9, irregularity: 0.15, rotation: c.tilt }), SHORE.shade, 0.47);
    if (c.r > 1.6) L.lit.fill(blob(c.x - c.r * 0.28, c.y - ry * 0.38, c.r * 0.48, ry * 0.3, rng, { points: 8, irregularity: 0.2, rotation: c.tilt }), PAPER_WHITE, 0.85);
  }
}

/** Larger stones half buried in the berm: the dome above the sand, flat at its foot, a line of shade where the sand meets it. */
function buriedInto(L: BeachLayers, rng: Rng): void {
  for (const s of BURIED) {
    const rx = s.w / 2;
    const ry = s.w * 0.3;
    const cy = s.y - ry * 0.45;
    L.body.fill(blob(s.x, cy, rx, ry, rng, { points: 16, irregularity: 0.1, flatBottom: 1 }), mix(LIME.body, LIME.grey, rng.range(0.2, 0.6)), 0.75);
    L.shade.fill(blob(s.x + rx * 0.2, cy + ry * 0.3, rx * 0.85, ry * 0.6, rng, { points: 12, irregularity: 0.12, flatBottom: 1 }), SHORE.shade, 0.55);
    L.shade.fill(band(s.x - rx * 0.6, s.x + rx * 1.25, (x) => s.y - 0.4 + (x - s.x) * 0.02, (x) => s.y + 1 + 0.8 * Math.max(0, (x - s.x) / rx), 2), SHORE.cast, 0.55);
    L.lit.fill(blob(s.x - rx * 0.3, cy - ry * 0.45, rx * 0.5, ry * 0.28, rng, { points: 10, irregularity: 0.2 }), PAPER_WHITE, 0.85);
  }
}

/** The felted Posidonia balls: brown, each with its shade. */
function ballsInto(L: BeachLayers, rng: Rng): void {
  for (const b of SEA_BALLS) {
    L.shade.fill(blob(b.x + b.r * 0.5, b.y + b.r * 0.6, b.r * 1.2, b.r * 0.45, rng, { points: 9 }), SHORE.cast, 0.5);
    L.body.fill(blob(b.x, b.y, b.r * 1.25, b.r * 0.85, rng, { points: 12, irregularity: 0.18, rotation: rng.range(-0.4, 0.4) }), SHORE.ball, 0.8);
    L.shade.fill(blob(b.x + b.r * 0.25, b.y + b.r * 0.3, b.r * 0.95, b.r * 0.5, rng, { points: 9 }), SHORE.leaf, 0.45);
  }
}

/** Dry grass in the sand against the shelf: a few bleached blades fanned from each foot, a little shade under it. */
function tuftsInto(L: BeachLayers, rng: Rng): void {
  for (const t of BACK_TUFTS) {
    L.shade.fill(blob(t.x + 2, t.y + 0.6, t.h * 0.5, 1.4, rng, { points: 10 }), SHORE.cast, 0.31);
    const n = 7 + Math.round(t.h / 2);
    const lean = rng.range(-0.25, 0.35);
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + lean + rng.gaussian(0, 0.42);
      const h = t.h * rng.range(0.45, 1);
      const foot = { x: t.x + rng.range(-2.4, 2.4), y: t.y + rng.range(-0.5, 0.5) };
      const tip = { x: foot.x + Math.cos(a) * h, y: foot.y + Math.sin(a) * h };
      L.strands.fill(streak(foot, tip, rng.range(0.7, 1.2), rng), rng.pick([SHORE.straw, SHORE.straw, SHORE.strawDark, SHORE.grassGrey]), rng.range(0.65, 0.9));
    }
  }
}

// ── the rock pools ────────────────────────────────────────────────────────────────────────

/**
 * Paper over the old pools' smooth edges, then the shelf's own first wash again (its colour at the
 * pools' height, clipped to the covers), so the cover reads as the shelf and the hand-cut edge shows.
 */
function* paintPoolStone(p: Painter, rng: Rng): Strokes {
  const covers = POOL_SHAPES.map((q) => ring(q.rim, q.water));
  const b = bounds(covers.flat());
  if (!inView(p, b)) return;
  for (const c of covers) fillUnder(p, c, LIME.under);
  p.ctx.save();
  p.ctx.beginPath();
  for (const c of covers) c.forEach((v, i) => (i ? p.ctx.lineTo(v.x, v.y) : p.ctx.moveTo(v.x, v.y)));
  p.ctx.clip();
  yield;
  // the shelf's wet-in-wet at the pools' height is mostly its first pigment
  yield* p.parts.wash(box(b.x - 4, b.y - 4, b.x + b.w + 4, b.y + b.h + 4), mix(mix(LIME.cream, LIME.body, 0.5), LIME.grey, 0.15), {
    rng, opacity: 0.5, layers: 4, deform: 0.02, spread: 0.02, edge: 0, centreLift: 0, granulation: 0.7, granules: 0.25, flow: 0.5, flowScale: 60,
  });
  p.ctx.restore();
  yield;
}

/**
 * A rock pool: the low pitted platform it lies in, its rim of stone over the old water's edge (a
 * lit lip on the near side, the inner wall in shade on the far side, pink crusts at the
 * waterline), and in the water the dark hollow under the far wall, the floor, weed and the sky's sheen.
 */
function* paintPool(p: Painter, q: PoolShape, rng: Rng): Strokes {
  const b = bounds(q.platform);
  const area: Rect = { x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 };
  if (!inView(p, area)) return;
  // the platform: cooler, pitted limestone round the pool, lost into the shelf
  const plat = p.layer(area);
  for (let k = 0; k < 4; k++) plat.fill(grow(q.platform, q.cx, q.cy, -k * 4), mix(LIME.grey, LIME.shade, 0.25), 0.09);
  plat.lift(q.water, 1);
  yield* dry(plat, { opacity: 0.8, edge: 0.04, sharpness: 0.2, centreLift: 0, granulation: 0.5, granules: 0.08, flow: 0.6, flowScale: 12 });
  const pits = p.layer(area);
  for (let k = 0; k < Math.round(q.rx * 0.5); k++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(1, 1.45) ** 1.5;
    const x = q.cx + Math.cos(a) * (q.rx + 3) * d;
    const y = q.cy + Math.sin(a) * (q.ry + 2.5) * d;
    pits.fill(blob(x, y, rng.range(0.6, 1.8), rng.range(0.4, 0.9), rng, { points: 7 }), LIME.recess, rng.range(0.35, 0.6));
  }
  yield* dry(pits, { opacity: 0.5, edge: 0.4, edgeWidth: 0.5, sharpness: 0.8, centreLift: 0.1, granulation: 0.3 });
  const damp = p.layer(area);
  damp.fill(ring(grow(q.water, q.cx, q.cy, 2.2), q.water), mix(LIME.wet, LIME.algae, 0.5), 0.3);
  damp.fill(ring(grow(q.water, q.cx, q.cy, 7), q.water), mix(LIME.wet, LIME.grey, 0.4), 0.18);
  for (let k = 0; k < Math.round(q.rx / 5); k++) {
    const v = q.water[rng.int(0, q.water.length - 1)]!;
    const l = Math.hypot(v.x - q.cx, (v.y - q.cy) * 2) || 1;
    const out = rng.range(1, 4);
    damp.fill(blob(v.x + ((v.x - q.cx) / l) * out, v.y + ((v.y - q.cy) / l) * out, rng.range(4, 10), rng.range(1.6, 3.4), rng, { irregularity: 0.35 }), mix(LIME.wet, LIME.algae, 0.6), 0.16);
  }
  damp.lift(q.water, 1);
  yield* dry(damp, { opacity: 0.7, edge: 0.05, sharpness: 0.15, centreLift: 0, granulation: 0.3, flow: 0.5, flowScale: 10 });
  // the far inner wall in shade, dark and wet at the waterline; a wet line along the near edge
  const wall = p.layer(area);
  wall.fill([...q.wallTop, ...q.wallFoot.slice().reverse()], mix(LIME.shade, LIME.recess, 0.3), 0.75);
  wall.fill([...q.wallFoot.map((v) => ({ x: v.x, y: v.y - 1.1 })), ...q.wallFoot.slice().reverse().map((v) => ({ x: v.x, y: v.y + 0.3 }))], LIME.wet, 0.45);
  wall.fill([...q.nearEdge.map((v) => ({ x: v.x, y: v.y - 0.2 })), ...q.nearEdge.slice().reverse().map((v) => ({ x: v.x, y: v.y + 0.7 }))], LIME.wet, 0.35);
  yield* dry(wall, { opacity: 0.65, edge: 0.2, edgeWidth: 0.8, sharpness: 0.5, centreLift: 0, granulation: 0.6, flow: 0.4 });
  const lip = p.layer(area);
  const inner = q.nearEdge.slice(3, -3);
  lip.fill([...inner.map((v) => ({ x: v.x, y: v.y + 0.8 })), ...inner.slice().reverse().map((v) => ({ x: v.x, y: v.y + 3 }))], PAPER_WHITE, 0.9);
  for (const c of q.crust) lip.fill(blob(c.x, c.y, c.r, c.r * 0.45, rng, { points: 8, irregularity: 0.3 }), PAPER_WHITE, 0.5);
  yield* dry(lip, { ...LIFT, opacity: 0.65, sharpness: 0.5 });
  const crust = p.layer(area);
  for (const c of q.crust) crust.fill(blob(c.x, c.y, c.r, c.r * 0.45, rng, { points: 8, irregularity: 0.3 }), SHORE.crust, 0.6);
  yield* dry(crust, { opacity: 0.6, edge: 0.3, edgeWidth: 0.5, sharpness: 0.45, centreLift: 0.2, granulation: 0.7, granules: 0.3, flow: 0.5, flowScale: 4 });
  // the water: deep in the middle, shallow and pale over the near ledge, the hollow under the far wall, the floor, weed, the sky
  p.ctx.save();
  trace(p, q.water);
  p.ctx.clip();
  yield* p.parts.glaze(q.water, mix(SEA.deepTeal, SEA.turquoise, 0.3), { rng, opacity: 0.42, layers: 6, deform: 0.05, spread: 0.1, edge: 0, fade: { angle: Math.PI / 2, start: 0.05, amount: 1, ragged: 0.5 } });
  yield;
  const deep = p.layer(area);
  const foot = q.wallFoot;
  deep.fill(grow(q.water, q.cx, q.cy, -Math.min(q.rx, q.ry * 3) * 0.28, 0.32).map((v) => ({ x: v.x, y: v.y - q.ry * 0.12 })), mix(SEA.deepTeal, SEA.seagrass, 0.45), 0.7);
  deep.fill([...foot.map((v) => ({ x: v.x, y: v.y - 0.5 })), ...foot.slice().reverse().map((v, i, a) => ({ x: v.x, y: v.y + 1.4 + q.ry * 0.3 * Math.sin((Math.PI * i) / (a.length - 1)) ** 0.7 }))], SHORE.crevice, 0.8);
  const notch = foot[Math.round(foot.length * 0.62)]!;
  deep.fill(blob(notch.x, notch.y + 1.2, q.rx * 0.16, q.ry * 0.16, rng, { points: 12, irregularity: 0.3 }), SHORE.crevice, 0.5);
  yield* dry(deep, { opacity: 0.6, edge: 0.08, sharpness: 0.15, centreLift: 0, granulation: 0.35, flow: 0.5, flowScale: 6 });
  // the near ledge under shallow water: the bottom's warm stone shows through
  const shallow = p.layer(area);
  const ne = q.nearEdge;
  shallow.fill([...ne.map((v) => ({ x: v.x, y: v.y - 0.3 })), ...ne.slice().reverse().map((v) => ({ x: v.x + (q.cx - v.x) * 0.08, y: v.y - 2 - q.ry * 0.36 }))], mix(SHORE.floor, SAND.pebbleWarm, 0.5), 0.75);
  yield* dry(shallow, { opacity: 0.7, edge: 0.05, sharpness: 0.1, centreLift: 0, granulation: 0.6, granules: 0.2, flow: 0.4, flowScale: 8 });
  const floor = p.layer(area);
  for (const s of q.floor) {
    floor.fill(blob(s.x, s.y, s.r, s.r * 0.55, rng, { points: 10, irregularity: 0.2 }), s.dark ? mix(SEA.seabed, SEA.deepTeal, 0.3) : SHORE.floor, s.dark ? 0.45 : 0.55);
    floor.fill(blob(s.x + s.r * 0.3, s.y + s.r * 0.35, s.r * 0.8, s.r * 0.3, rng, { points: 8 }), SEA.seabed, 0.35);
  }
  for (const w of q.weed) {
    for (let k = 0; k < 4; k++) {
      const a = Math.atan2(q.cy - w.y, q.cx - w.x) + rng.gaussian(0, 0.6);
      const l = w.r * rng.range(0.8, 1.6);
      floor.fill(sliver({ x: w.x, y: w.y }, { x: w.x + Math.cos(a) * l, y: w.y + Math.sin(a) * l * 0.6 }, rng.range(0.5, 0.9), rng.range(-0.4, 0.4)), SHORE.weed, 0.7);
    }
  }
  // tufts of weed on the bottom, olive and brown
  for (let k = 0; k < 2 + Math.round(q.rx / 22); k++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(0.2, 0.6);
    const x = q.cx + Math.cos(a) * q.rx * d;
    const y = q.cy + Math.sin(a) * q.ry * d * 0.7;
    floor.fill(blob(x, y, rng.range(2.5, 5), rng.range(1.2, 2), rng, { points: 9, irregularity: 0.5 }), rng.chance(0.6) ? SHORE.weed : SHORE.leafOlive, 0.55);
  }
  yield* dry(floor, { opacity: 0.6, edge: 0.18, edgeWidth: 0.6, sharpness: 0.35, centreLift: 0.1, granulation: 0.45, flow: 0.4 });
  // the sky on the water: a pale band across the middle, the far wall mirrored dark over it
  const sheen = p.layer(area);
  for (let k = 0; k < 3; k++) {
    const y = q.cy + q.ry * rng.range(-0.15, 0.2);
    const x0 = q.cx + q.rx * rng.range(-1.3, 0.2);
    sheen.fill(sliver({ x: x0, y }, { x: x0 + q.rx * rng.range(0.5, 1.1), y: y + rng.range(-0.4, 0.4) }, rng.range(0.8, 1.6), rng.range(-0.3, 0.3)), PAPER_WHITE, rng.range(0.4, 0.6));
  }
  sheen.fill(sliver({ x: q.cx - q.rx * 0.62, y: q.cy + q.ry * 0.36 }, { x: q.cx + q.rx * 0.2, y: q.cy + q.ry * 0.4 }, 1.1, 0.3), PAPER_WHITE, 0.8);
  yield* dry(sheen, { ...LIFT, opacity: 0.6, sharpness: 0.25, flow: 0.4, flowScale: 10 });
  p.ctx.restore();
}
