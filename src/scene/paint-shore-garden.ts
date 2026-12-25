/**
 * The garden pond's shore: a moss bank that overhangs the water on the far side and the ends, low
 * stones set along it, sedge, and the pebble beach (suhama) where the path arrives. Over the water,
 * on white, in parts. docs/systems/scene.md › Pond.
 */
import type { Rng } from '../core/rng';
import { PAPER_WHITE, PIGMENTS, blob, bounds, createSimplex2D, lighten, mix, padRect, rgba, type Painter, type Pigment, type WetLayer } from '../paint';
import { holdParts } from '../paint/cut';
import type { Pt } from '../render/viewport';
import type { Strokes } from './paint-land';
import { EDGE_STONES, PEBBLE_BEACH, beachAt, edgeStoneOutline, lineAt, pondEdges, waterEdge } from './paint-pond';

/** Moss from sunlit yellow-green to blue-green shade, the beach dry and wet, and its pebbles. */
const SHORE = {
  mossUnder: '#dfe0c0',
  mossLit: mix(PIGMENTS.sageLight, PIGMENTS.sap, 0.5),
  moss: mix(mix(PIGMENTS.sap, PIGMENTS.sage, 0.6), PIGMENTS.celadonMid, 0.12),
  mossShade: mix(PIGMENTS.olive, PIGMENTS.celadonDeep, 0.3),
  earth: mix(PIGMENTS.olive, PIGMENTS.sumi, 0.45),
  sand: mix(PIGMENTS.stoneWarm, PIGMENTS.washiDeep, 0.45),
  wet: mix(PIGMENTS.stoneDark, PIGMENTS.wood, 0.4),
  stoneUnder: '#e4dfd2',
} satisfies Record<string, Pigment>;

const PEBBLES: readonly Pigment[] = [PIGMENTS.stone, lighten(PIGMENTS.stoneDark, 0.12), PIGMENTS.stoneWarm, lighten(PIGMENTS.stone, 0.3), mix(PIGMENTS.stone, PIGMENTS.shadow, 0.5), lighten(PIGMENTS.stoneWarm, 0.25)];

/** Sedge at the water's edge, clear of the shore slots: foot and height. */
export const SEDGE: readonly { x: number; y: number; h: number }[] = [
  { x: 542, y: 471, h: 15 },
  { x: 770, y: 455, h: 11 },
  { x: 942, y: 458, h: 12 },
  { x: 1172, y: 495, h: 15 },
  { x: 1240, y: 536, h: 14 },
  { x: 1254, y: 618, h: 20 },
  { x: 1208, y: 652, h: 20 },
  { x: 474, y: 516, h: 15 },
  { x: 728, y: 711, h: 17 },
  { x: 1004, y: 712, h: 16 },
];

/** An opaque underlayer: hides the water behind the lip and the stones. */
function fillUnder(p: Painter, shape: readonly Pt[], pigment: Pigment): void {
  p.ctx.save();
  p.ctx.beginPath();
  shape.forEach((q, i) => (i ? p.ctx.lineTo(q.x, q.y) : p.ctx.moveTo(q.x, q.y)));
  p.ctx.closePath();
  p.ctx.fillStyle = rgba(pigment);
  p.ctx.fill();
  p.ctx.restore();
}

/** A blade from its foot to its tip: `w` wide at the foot, bent by `bow`, ending in a point. */
function blade(a: Pt, b: Pt, w: number, bow: number): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const hw = (w / 2) * (1 - t * 0.9);
    const x = a.x + (b.x - a.x) * t + bow * t * t;
    const y = a.y + (b.y - a.y) * t + Math.abs(bow) * 0.35 * t * t;
    left.push({ x: x - hw, y });
    right.push({ x: x + hw, y });
  }
  return [...left, ...right.reverse()];
}

/** A point of the waterline with its outward direction. */
interface EdgePoint extends Pt {
  nx: number;
  ny: number;
}

function outward(edge: readonly Pt[]): EdgePoint[] {
  const c = bounds(edge);
  const n = edge.length;
  return edge.map((q, i) => {
    const a = edge[(i + n - 9) % n]!;
    const d = edge[(i + 9) % n]!;
    const l = Math.hypot(d.x - a.x, d.y - a.y) || 1;
    let nx = (d.y - a.y) / l;
    let ny = -(d.x - a.x) / l;
    if (nx * (q.x - c.x - c.w / 2) + ny * (q.y - c.y - c.h / 2) < 0) [nx, ny] = [-nx, -ny];
    return { x: q.x, y: q.y, nx, ny };
  });
}

/** Clear the banks' washes where the water will lie, to its own hand-cut edge. */
export function* reservePond(p: Painter, rng: Rng, pond: readonly Pt[]): Strokes {
  yield* p.parts.lift(waterEdge(pond), { rng, amount: 0.96, deform: 0.004, spread: 0.01, layers: 10, sharpness: 0.6, edge: 0 });
}

export function* paintShore(p: Painter, rng: Rng, pond: readonly Pt[]): Strokes {
  const edge = outward(waterEdge(pond));
  const box = padRect(bounds(pond), 34);
  const { front } = pondEdges(pond);
  yield* paintGround(p, rng.fork('ground'), edge, front);
  // the opaque bodies first: the lip and the stones hide the water behind them
  const lips = lipShapes(rng.fork('lips'), edge);
  for (const l of lips) fillUnder(p, l.body, SHORE.mossUnder);
  EDGE_STONES.forEach((_, i) => fillUnder(p, edgeStoneOutline(i), SHORE.stoneUnder));
  yield;
  const L = { body: p.layer(box), lit: p.layer(box) };
  for (const l of lips) {
    L.body.fill(l.body, SHORE.moss, 0.55);
    L.body.fill(l.under, SHORE.mossShade, 0.6);
  }
  mossInto(L.body, L.lit, rng.fork('moss'), edge);
  L.body.flush();
  yield;
  yield* stonesInto(L.body, L.lit, rng.fork('stones'));
  pebblesInto(L.body, L.lit, rng.fork('pebbles'), front);
  L.body.flush();
  yield;
  sedgeInto(L.body, rng.fork('sedge'));
  brinkInto(L.body, rng.fork('brink'), edge);
  L.body.flush();
  yield;
  L.lit.flush();
  yield;
  yield* L.body.dryParts({ opacity: 0.86, edge: 0.32, edgeWidth: 0.8, sharpness: 0.6, centreLift: 0.12, granulation: 0.45, granules: 0.08, flow: 0.4, flowScale: 14 });
  yield;
  yield* L.lit.dryParts({ opacity: 0.6, edge: 0.05, sharpness: 0.45, centreLift: 0, granulation: 0.1, flow: 0.4, flowScale: 16, darken: 0, blend: 'source-over' });
  yield;
}

/** Soft washes round the water: moss lost outward into the banks, and the beach, wet to dry. */
function* paintGround(p: Painter, rng: Rng, edge: readonly EdgePoint[], front: readonly Pt[]): Strokes {
  const L = p.layer(padRect(bounds(edge), 34));
  const noise = createSimplex2D(rng.fork('skirt'));
  for (let k = 0; k < 10; k++) {
    const d = 2 + k * 3.1;
    const skirt = edge.map((q, i) => {
      const near = 1 + 0.5 * Math.max(0, Math.min(1, (q.y - 480) / 220));
      const bare = q.ny > 0.3 ? beachAt(q.x) : 0;
      const out = d * near * (1 + 0.6 * noise(Math.cos((i / edge.length) * Math.PI * 2) * 5 + k * 3, Math.sin((i / edge.length) * Math.PI * 2) * 5)) * (1 - bare) - 6 * bare;
      return { x: q.x + q.nx * out, y: q.y + q.ny * out * 0.8 };
    });
    L.fill(skirt, k < 2 ? SHORE.mossShade : k < 5 ? SHORE.moss : SHORE.mossLit, k < 2 ? 0.16 : 0.1);
  }
  L.lift(edge, 1);
  const xs = Array.from({ length: 90 }, (_, i) => PEBBLE_BEACH.x0 + ((PEBBLE_BEACH.x1 - PEBBLE_BEACH.x0) * i) / 89);
  const strand = (from: number, to: number, seed: number): Pt[] => [
    ...xs.map((x) => ({ x, y: lineAt(front, x) + from * beachAt(x) })),
    ...xs.slice().reverse().map((x) => ({ x, y: lineAt(front, x) + to * beachAt(x) * (1 + 0.4 * noise(x / 26, seed) + 0.25 * noise(x / 6, seed)) })),
  ];
  for (let k = 0; k < 4; k++) L.fill(strand(-3, 24 - k * 5, 40 + k), SHORE.sand, 0.22);
  for (let k = 0; k < 4; k++) L.fill(strand(-0.5, 8 - k * 1.7, 50 + k), SHORE.wet, 0.13);
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.72, edge: 0.05, edgeWidth: 2, sharpness: 0.2, centreLift: 0, granulation: 0.5, granules: 0.1, flow: 0.6, flowScale: 30 });
  yield;
}

interface Lip {
  body: Pt[];
  under: Pt[];
}

/** The moss lip: runs of uneven cushions hanging over the water on the far side and the ends. */
function lipShapes(rng: Rng, edge: readonly EdgePoint[]): Lip[] {
  const noise = createSimplex2D(rng.fork('lip'));
  // the bank faces the viewer where the water lies below it
  const hangs = (q: EdgePoint) => Math.max(0, Math.min(1, (0.35 - q.ny) / 0.6));
  const out: Lip[] = [];
  const start = edge.findIndex((q, i) => hangs(q) > 0 && hangs(edge[(i + edge.length - 1) % edge.length]!) === 0);
  for (let i = 0; i < edge.length; ) {
    const n = rng.int(7, 24);
    const run = Array.from({ length: n + 1 }, (_, k) => edge[(start + i + k) % edge.length]!);
    i += n + (rng.chance(0.35) ? rng.int(2, 6) : 0);
    if (run.some((q) => hangs(q) === 0)) continue;
    const swell = (k: number) => Math.max(0, Math.sin((Math.PI * k) / n)) ** 0.45;
    const drop = (q: EdgePoint, k: number) => {
      const cushions = 0.5 + 0.5 * Math.abs(noise(q.x / 15, q.y / 15)) + 0.35 * noise(q.x / 5, q.y / 5);
      return (1.6 + 6.5 * cushions) * swell(k) * hangs(q) * (0.8 + Math.max(0, (q.y - 450) / 260));
    };
    const top = run.map((q, k) => ({ x: q.x + q.nx * 2.5 * swell(k), y: q.y + q.ny * 2.5 * swell(k) }));
    const hem = run.map((q, k) => ({ x: q.x - q.nx * drop(q, k) * 0.35, y: q.y - q.ny * drop(q, k) * 0.35 + drop(q, k) * 0.7 }));
    const mid = run.map((q, k) => ({ x: (top[k]!.x + hem[k]!.x * 2) / 3, y: (top[k]!.y + hem[k]!.y * 2) / 3 + rng.range(-0.4, 0.4) }));
    out.push({ body: [...top, ...hem.slice().reverse()], under: [...mid, ...hem.slice().reverse()] });
  }
  return out;
}

/** Velvet: short dabs of moss in drifts along the bank, dark below, light on the cushions' tops. */
function mossInto(body: WetLayer, lit: WetLayer, rng: Rng, edge: readonly EdgePoint[]): void {
  const drift = createSimplex2D(rng.fork('drift'));
  for (let i = 0; i < 900; i++) {
    const q = rng.pick(edge);
    const d = rng.next() ** 1.8 * 24;
    const r = rng.range(0.7, 1.9) * (0.75 + Math.max(0, (q.y - 450) / 420));
    const x = q.x + q.nx * d + rng.range(-3, 3);
    const y = q.y + q.ny * d * 0.8 + rng.range(-1.5, 1);
    const tone = drift(x / 28, y / 14) + rng.range(-0.4, 0.4);
    if (tone < -0.45 || (q.ny > 0.3 && beachAt(q.x) > rng.next())) continue;
    const dab = blob(x, y, r * 1.5, r * 0.7, rng, { points: 7, irregularity: 0.3 });
    if (tone > 0.55 && d < 9) lit.fill(dab, mix(SHORE.mossLit, PAPER_WHITE, 0.55), 0.7);
    else body.fill(dab, tone < 0 ? SHORE.mossShade : SHORE.moss, rng.range(0.3, 0.6) * (1 - d / 34));
  }
}

/** The edge stones: a lit top, a shaded flank, a wet foot, moss at one shoulder. */
function* stonesInto(body: WetLayer, lit: WetLayer, rng: Rng): Strokes {
  for (const [i, s] of EDGE_STONES.entries()) {
    const outline = edgeStoneOutline(i);
    const lay = yield* holdParts(body.ctx, [outline]);
    body.fill(outline, mix(PIGMENTS.stone, rng.pick([PIGMENTS.stoneWarm, PIGMENTS.shadow, PIGMENTS.stoneDark]), 0.35), 0.6);
    body.fill(blob(s.x + s.w * 0.2, s.y - s.h * 0.16, s.w * 0.52, s.h * 0.46, rng, { points: 12, irregularity: 0.3 }), PIGMENTS.stoneDark, 0.6);
    body.fill(sliver2(s.x - s.w * 0.6, s.x + s.w * 0.6, s.y, s.h * 0.42), SHORE.earth, 0.7);
    if (rng.chance(0.6)) body.fill(blob(s.x - s.w * 0.3, s.y - s.h * 0.75, s.w * 0.24, s.h * 0.24, rng, { points: 9, irregularity: 0.4 }), SHORE.moss, 0.6);
    yield* lay();
    lit.fill(blob(s.x - s.w * 0.1, s.y - s.h * 0.78, s.w * 0.27, s.h * 0.12, rng, { points: 16, irregularity: 0.2 }), PAPER_WHITE, 0.55);
  }
}

const sliver2 = (x0: number, x1: number, y: number, h: number): Pt[] => [{ x: x0, y: y - h }, { x: x1, y: y - h * 0.8 }, { x: x1, y: y + 2 }, { x: x0, y: y + 2 }];

/** The beach's shingle: gravel in drifts, larger pebbles with a shaded foot and a lit back. */
function pebblesInto(body: WetLayer, lit: WetLayer, rng: Rng, front: readonly Pt[]): void {
  const { x0, x1 } = PEBBLE_BEACH;
  const quiet = (x: number, y: number) => Math.hypot(x - 934, (y - 730) * 2) < 15;
  for (let i = 0; i < 300; i++) {
    const x = rng.range(x0, x1);
    const u = rng.next() ** 1.25;
    const y = lineAt(front, x) + (-3 + u * 27) * beachAt(x);
    const r = rng.range(0.6, 1.7);
    if (beachAt(x) > 0.12) body.fill(blob(x, y, r * 1.4, r * 0.8, rng, { points: 7, irregularity: 0.3 }), rng.pick(PEBBLES), rng.range(0.25, 0.6) * (1 - 0.5 * u));
  }
  for (let i = 0; i < 58; i++) {
    const x = rng.range(x0 + 14, x1 - 14);
    const y = lineAt(front, x) + (rng.next() ** 1.1 * 22 - 0.5) * beachAt(x);
    const r = rng.range(1.8, 4.8);
    const pig = rng.pick(PEBBLES);
    const turn = rng.range(-0.25, 0.25);
    if (quiet(x, y)) continue;
    body.fill(blob(x + r * 0.3, y + r * 0.55, r * 1.35, r * 0.42, rng, { points: 9 }), PIGMENTS.shadow, 0.34);
    body.fill(blob(x, y, r * 1.35, r * 0.78, rng, { points: 16, irregularity: 0.09, rotation: turn }), pig, 0.5);
    body.fill(blob(x + r * 0.3, y + r * 0.28, r * 0.95, r * 0.4, rng, { points: 12, irregularity: 0.1, rotation: turn }), PIGMENTS.stoneDark, 0.28);
    lit.fill(blob(x - r * 0.35, y - r * 0.32, r * 0.6, r * 0.2, rng, { points: 8, rotation: turn }), PAPER_WHITE, 0.7);
  }
}

/** The near bank seen from behind: its moss and short grass stand up before the water, so no waterline is ruled there. */
function brinkInto(body: WetLayer, rng: Rng, edge: readonly EdgePoint[]): void {
  const drift = createSimplex2D(rng.fork('drift'));
  for (const q of edge) {
    if (q.ny < 0.3 || beachAt(q.x) > 0.3) continue;
    const thick = 0.55 + 0.45 * drift(q.x / 21, 4);
    for (let k = 0; k < 2; k++) {
      const r = rng.range(1.2, 2.8) * (0.6 + 0.6 * thick);
      body.fill(blob(q.x + rng.range(-3, 3), q.y + rng.range(-1.5, 3), r * 1.5, r * 0.8, rng, { points: 7, irregularity: 0.35 }), rng.chance(0.4) ? SHORE.mossShade : SHORE.moss, 0.5);
    }
    if (rng.next() > thick * 0.8) continue;
    const foot = { x: q.x + rng.range(-3, 3), y: q.y + rng.range(1, 4) };
    const h = rng.range(5, 13) * (0.5 + 0.7 * thick);
    const lean = rng.gaussian(0, 0.4);
    body.fill(blade(foot, { x: foot.x + Math.sin(lean) * h, y: foot.y - Math.cos(lean) * h }, rng.range(0.8, 1.3), Math.sin(lean) * h * 0.4), rng.pick([SHORE.moss, SHORE.mossShade, PIGMENTS.sage]), rng.range(0.5, 0.8));
  }
}

/** Sedge: arching blades from one foot, a few fallen outward over the water. */
function sedgeInto(body: WetLayer, rng: Rng): void {
  for (const t of SEDGE) {
    const n = 9 + Math.round(t.h / 3);
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + rng.gaussian(0, 0.5);
      const h = t.h * rng.range(0.5, 1.05);
      const foot = { x: t.x + rng.range(-3, 3), y: t.y + rng.range(-0.8, 0.8) };
      const tip = { x: foot.x + Math.cos(a) * h, y: foot.y + Math.sin(a) * h * 0.95 };
      body.fill(blade(foot, tip, rng.range(0.9, 1.5), Math.cos(a) * h * rng.range(0.1, 0.6)), rng.pick([SHORE.moss, SHORE.mossShade, SHORE.mossShade, PIGMENTS.sage]), rng.range(0.55, 0.85));
    }
  }
}
