/**
 * The waterfall garden's plunge pool and its shore (PV2): dark under the cliff, deep green round the
 * plunge, clear over cobbles toward the viewer; the cliff and the falls lying on it, the churn; then
 * mossy banks, wet stones and gravel. On white, in parts. docs/systems/scenery.md › Waterfall › Painting › Water.
 */
import type { Rng } from '../../core/rng';
import { PAPER_WHITE, PIGMENTS, blob, bounds, createSimplex2D, lighten, mix, padRect, type DryOptions, type Painter, type Pigment, type WetLayer } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { mirrorInto, rockOutline, sliver, spanAt } from '../../scene/paint-pond';
import { FALLS, POOL, ROCKS } from './geometry';
import { WET_ROCK } from './paint-rocks';
import { band, box, fillUnder, mixBatch } from './rock-marks';
import { POOL_EDGE, POOL_SEDGE, POOL_SHORE, POOL_STONES, STREAM_EDGE, GRAVEL, gravelAt, inWater, poolBack, poolFront, smooth, type ShorePoint, type ShoreStone } from './water-form';

/** Mountain water, light to dark, and the bed seen through it. */
export const DEEPS = {
  pale: mix(lighten(PIGMENTS.celadon, 0.06), PIGMENTS.cerulean, 0.1),
  green: mix(PIGMENTS.celadonDeep, PIGMENTS.olive, 0.24),
  deep: mix(mix(PIGMENTS.celadonDeep, PIGMENTS.indigo, 0.3), PIGMENTS.olive, 0.24),
  dark: mix(mix(PIGMENTS.celadonDeep, PIGMENTS.indigo, 0.35), PIGMENTS.sumi, 0.5),
  bed: mix(PIGMENTS.stoneWarm, PIGMENTS.sap, 0.45),
  bedDark: mix(PIGMENTS.stoneDark, PIGMENTS.olive, 0.4),
} satisfies Record<string, Pigment>;

export const SHORE = {
  under: '#cdd0ac',
  lit: mix(PIGMENTS.sageLight, PIGMENTS.sap, 0.55),
  moss: mix(mix(PIGMENTS.sap, PIGMENTS.sage, 0.7), PIGMENTS.celadonMid, 0.2),
  shade: mix(PIGMENTS.olive, PIGMENTS.celadonDeep, 0.34),
  earth: mix(PIGMENTS.olive, PIGMENTS.sumi, 0.55),
  sand: mix(PIGMENTS.stoneWarm, PIGMENTS.stoneDark, 0.3),
  wet: mix(WET_ROCK, PIGMENTS.sumi, 0.25),
  stoneUnder: '#dadbd0',
} satisfies Record<string, Pigment>;
const STONES: readonly Pigment[] = ['#8f9690', '#999a8d', '#7f8a88', '#a09f92', '#868b84'];
const PEBBLES: readonly Pigment[] = [...STONES, '#b7b1a2', '#c4bcaa', '#7c837f', '#b09a83'];

/** Paper laid back over the paint, dried in one layer. */
export const LIFT: DryOptions = { edge: 0.06, sharpness: 0.4, centreLift: 0, granulation: 0.12, flow: 0.35, flowScale: 24, darken: 0, blend: 'source-over' };

/** 1 where the falls stand behind the water, 0 away from them. */
const underFalls = (x: number): number => Math.exp(-(((x - FALLS.foot.x) / 92) ** 2));

/** Part of a flat ring on the water: `w` thick in its middle, pointed at both ends. */
function ringArc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number): Pt[] {
  const outer: Pt[] = [];
  const inner: Pt[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const a = a0 + (a1 - a0) * t;
    const h = (w / 2) * Math.sin(Math.PI * t) ** 0.7;
    outer.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry + h });
    inner.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry - h });
  }
  return [...outer, ...inner.reverse()];
}

export function* paintPool(p: Painter, rng: Rng): Strokes {
  yield* p.parts.lift(POOL_EDGE, { rng, amount: 0.97, deform: 0.004, spread: 0.01, layers: 10, sharpness: 0.6, edge: 0 });
  yield;
  yield* poolBody(p, rng.fork('body'));
  yield* poolReflections(p, rng.fork('reflections'));
  yield* poolLight(p, rng.fork('light'));
  yield* waterline(p, rng.fork('waterline'));
}

/** Where the cliff stands in the pool: a thin wet line, and damp climbing the rock from it, uneven. */
function* waterline(p: Painter, rng: Rng): Strokes {
  const noise = createSimplex2D(rng);
  const strip = (up: number, down: number, seed: number) => {
    const line = band(453, 924, (x) => poolBack(x) - up * (0.7 + 0.6 * noise(x / 19, seed)), (x) => poolBack(x) + down * (1 + 0.6 * noise(x / 23, seed + 5)) + 2 * smooth(512, 488, x), 4);
    return [line.filter((q) => q.x < 560), line.filter((q) => q.x > 670)];
  };
  for (const part of strip(1.8, 1.4, 1)) fillUnder(p, part, mix(WET_ROCK, DEEPS.dark, 0.25));
  yield;
  const marks = ([[17, 0.13], [11, 0.15], [6, 0.2], [2.6, 0.4]] as const).flatMap(([up, alpha], i) => strip(up, 1, 9 + i * 3).map((poly) => ({ poly, pigment: i < 2 ? WET_ROCK : DEEPS.dark, alpha })));
  yield* mixBatch(p, marks, { opacity: 0.85, edge: 0.05, sharpness: 0.1, centreLift: 0, granulation: 0.6, granules: 0.2, flow: 0.5, flowScale: 20 });
}

/** The body, one wet layer: shade from the cliff, the deep round the plunge, the bed rising toward the viewer. */
function* poolBody(p: Painter, rng: Rng): Strokes {
  const b = bounds(POOL);
  const wander = createSimplex2D(rng.fork('wander'));
  const L = p.layer(padRect(b, 6));
  L.ctx.save();
  L.clip(POOL_EDGE);
  L.fill(box(b.x - 9, b.y - 9, b.x + b.w + 9, b.y + b.h + 9), DEEPS.pale, 0.55);
  const xs = Array.from({ length: Math.ceil((b.w + 40) / 14) + 1 }, (_, i) => b.x - 20 + i * 14);
  for (let k = 0; k < 13; k++) {
    const t = k / 12;
    L.fill(blob(700 - 26 * t, 664 - 12 * t, 268 * (1 - 0.72 * t), 62 * (1 - 0.7 * t), rng, { irregularity: 0.16, points: 40 }), k < 6 ? DEEPS.green : DEEPS.deep, 0.1);
    yield;
  }
  L.flush();
  yield;
  for (let k = 0; k < 15; k++) {
    const d = 8 + 0.3 * k * k;
    L.fill([...xs.map((x) => ({ x, y: poolBack(x) - 12 })), ...xs.slice().reverse().map((x) => ({ x, y: poolBack(x) + d * (1 + 0.35 * wander(x / 90, k * 0.5)) * (1 - 0.8 * underFalls(x)) * smooth(1010, 900, x) }))], k < 6 ? DEEPS.dark : DEEPS.deep, k < 6 ? 0.12 : 0.075);
    yield;
  }
  L.flush();
  yield;
  // seen into: the warm bed toward the near edge and the outflow
  for (let k = 0; k < 12; k++) {
    const d = 5 + k * 4.6;
    L.lift([...xs.map((x) => ({ x, y: poolFront(x) - d * (1 + 0.5 * wander(x / 60, 9 + k * 0.6)) })), ...xs.slice().reverse().map((x) => ({ x, y: poolFront(x) + 12 }))], 0.055);
    L.fill([...xs.map((x) => ({ x, y: poolFront(x) - d * (1 + 0.5 * wander(x / 60, 9 + k * 0.6)) })), ...xs.slice().reverse().map((x) => ({ x, y: poolFront(x) + 12 }))], DEEPS.bed, 0.06);
    yield;
  }
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.96, edge: 0.14, edgeWidth: 3, sharpness: 0.18, centreLift: 0.03, granulation: 0.38, granules: 0.06, flow: 0.34, flowScale: 90 });
  yield;
}

/** What stands behind and in the water, hung from its foot, and the cobbles of the bed. */
function* poolReflections(p: Painter, rng: Rng): Strokes {
  const L = p.layer(padRect(bounds(POOL), 6));
  L.ctx.save();
  L.clip(POOL_EDGE);
  // the cliff's joints and blocks: uneven upright passages, none under the falls
  for (let x = 462; x < 940; ) {
    const w = rng.range(9, 38);
    const y0 = poolBack(x + w / 2) - 3;
    const reach = rng.range(24, 78) * smooth(990, 840, x);
    const [dark, chance] = [rng.chance(0.5), rng.next()];
    if (underFalls(x + w / 2) < 0.35 && chance < 0.86) mirrorInto(L, rng, y0, y0 + reach, () => [x, x + w], dark ? DEEPS.dark : mix(WET_ROCK, PIGMENTS.stoneWarm, 0.35), dark ? 0.42 : 0.32);
    x += w * rng.range(0.7, 1.25);
  }
  L.flush();
  yield;
  for (const r of ROCKS) {
    if (!inWater({ x: r.x, y: r.y + 6 })) continue;
    const outline = rockOutline(r, 11).map((q) => ({ x: 2 * r.x - q.x, y: q.y }));
    const at = (y: number) => spanAt(outline, r.y - Math.max(r.h * 0.22, (y - r.y) / 0.7));
    mirrorInto(L, rng, r.y - 9, r.y + r.h * 0.7, at, mix(WET_ROCK, DEEPS.deep, 0.35), 0.6);
  }
  L.flush();
  yield;
  // cobbles, clearest under the near edge, gone a few paces out
  for (let i = 0; i < 260; i++) {
    const x = rng.range(480, 1000);
    const out = rng.next() ** 1.5;
    const y = poolFront(x) - 1 - out * 46;
    const r = rng.range(1.4, 7.2) * (1 - 0.35 * out);
    const [pig, a] = [rng.pick([DEEPS.bedDark, DEEPS.bedDark, PIGMENTS.stoneDark, WET_ROCK, mix(PIGMENTS.stoneWarm, PIGMENTS.wood, 0.4)]), rng.range(0.24, 0.56) * (1 - 0.85 * out)];
    if (y > poolBack(x) + 30) L.fill(blob(x, y, r * 1.45, r * 0.52, rng, { points: 12, irregularity: 0.16 }), pig, a);
  }
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.82, edge: 0.2, edgeWidth: 1.2, sharpness: 0.35, centreLift: 0.04, granulation: 0.3, flow: 0.45, flowScale: 30 });
  yield;
}

/** Light on the surface: the falls' broken white column, the churn spreading from their foot, foam carried off. */
function* poolLight(p: Painter, rng: Rng): Strokes {
  const L = p.layer(padRect(bounds(POOL), 6));
  const { foot } = FALLS;
  L.ctx.save();
  L.clip(POOL_EDGE);
  for (let i = 0; i < 84; i++) {
    const t = rng.next() ** 1.3;
    const w = (8 + 50 * rng.next() ** 1.6) * (1 - 0.5 * t);
    const x = foot.x + 4 + rng.gaussian(0, 0.5) * (62 - 26 * t);
    L.fill(sliver(x - w / 2, x + w / 2, foot.y + 10 + t * 118, rng.range(0.8, 2.4), rng.range(-1.8, 1.8)), PAPER_WHITE, rng.range(0.3, 0.75) * (1 - 0.6 * t));
  }
  // rings leaning toward the outflow, broken
  for (let k = 0; k < 8; k++) {
    const rx = 74 + k * 27;
    for (let a = 0.85 + 0.03 * k; a < 2.45 - 0.05 * k; ) {
      const len = rng.range(0.1, 0.34);
      const [keep, w, alpha] = [rng.chance(0.62 - 0.045 * k), rng.range(1, 3.2) * (1 - 0.06 * k), rng.range(0.4, 0.85)];
      if (keep) L.fill(ringArc(foot.x + k * 9, foot.y + 5 + k * 1.6, rx, rx * 0.25, a, a + len, w), PAPER_WHITE, alpha * (1 - 0.085 * k));
      a += len + rng.range(0.03, 0.3);
    }
  }
  L.flush();
  yield;
  // the open water right of the churn holds a little sky
  for (let i = 0; i < 34; i++) {
    const x = rng.gaussian(0, 0.5) * 130 + 850;
    const y = 686 + rng.gaussian(0, 0.5) * 34;
    const w = 8 + 44 * rng.next() ** 2;
    L.fill(sliver(x - w / 2, x + w / 2, y, rng.range(0.7, 1.9), rng.range(-1.6, 1.6)), mix(PAPER_WHITE, DEEPS.pale, 0.35), rng.range(0.15, 0.45));
  }
  for (let i = 0; i < 170; i++) {
    const t = rng.next() ** 1.5;
    const x = foot.x + 50 + t * 330;
    const y = foot.y + 22 + t * 76 + rng.gaussian(0, 0.5) * (12 + 20 * t);
    const r = (0.4 + 1.7 * rng.next() ** 3) * (1 - 0.4 * t);
    L.fill(blob(x, y, r * 2.2, r * 0.75, rng, { points: 8, irregularity: 0.3 }), PAPER_WHITE, rng.range(0.4, 0.85) * (1 - 0.5 * t));
  }
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ ...LIFT, opacity: 0.74 });
  yield;
}

export function paintPoolShore(p: Painter, rng: Rng): Strokes {
  return paintShore(p, rng, { shore: POOL_SHORE, stones: POOL_STONES, sedge: POOL_SEDGE });
}

interface ShoreParts {
  shore: readonly ShorePoint[];
  stones: readonly ShoreStone[];
  sedge: readonly { x: number; y: number; h: number }[];
}

/** A bank: damp earth and moss lost outward, the lip over the water, gravel, stones and sedge. */
export function* paintShore(p: Painter, rng: Rng, { shore, stones, sedge }: ShoreParts): Strokes {
  const area = padRect(bounds(shore), 44);
  const noise = createSimplex2D(rng.fork('skirt'));
  const G = p.layer(area);
  // runs of shore between the places where water opens into water
  const runs: ShorePoint[][] = [];
  for (const q of shore) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (run && last && Math.hypot(last.x - q.x, last.y - q.y) < 14) run.push(q);
    else runs.push([q]);
  }
  for (let k = 0; k < 11; k++) {
    const d = 3 + k * 3.3;
    for (const run of runs) {
      const out = run.map((q, i) => {
        const near = 1 + 0.5 * smooth(620, 960, q.y);
        const end = Math.min(1, Math.min(i, run.length - 1 - i) / 4);
        const w = d * near * end * (1 + 0.6 * noise(q.x / 44 + k * 3, q.y / 30)) * (1 - 0.7 * gravelAt(q.x, q.y));
        return { x: q.x + q.nx * w, y: q.y + q.ny * w * 0.8 };
      });
      G.fill([...run.map((q) => ({ x: q.x - q.nx * 4, y: q.y - q.ny * 4 })), ...out.reverse()], k < 3 ? SHORE.shade : k < 6 ? SHORE.moss : SHORE.lit, k < 3 ? 0.2 : 0.13);
    }
  }
  G.flush();
  yield;
  gravelInto(G, rng.fork('gravel'), shore, false);
  G.lift(POOL_EDGE, 1);
  G.lift(STREAM_EDGE, 1);
  G.flush();
  yield;
  yield* G.dryParts({ opacity: 0.8, edge: 0.05, edgeWidth: 2, sharpness: 0.2, centreLift: 0, granulation: 0.5, granules: 0.1, flow: 0.6, flowScale: 30 });
  yield;

  const lips = lipShapes(rng.fork('lips'), runs);
  for (const l of lips) fillUnder(p, l.body, SHORE.under);
  for (const s of stones) fillUnder(p, s.outline, SHORE.stoneUnder);
  yield;
  const B = p.layer(area);
  const T = p.layer(area);
  for (const l of lips) {
    B.fill(l.body, SHORE.moss, 0.62);
    B.fill(l.under, SHORE.earth, 0.62);
  }
  mossInto(B, T, rng.fork('moss'), shore);
  B.flush();
  yield;
  gravelInto(B, rng.fork('pebbles'), shore, true, T);
  B.flush();
  yield;
  for (const s of stones) stoneInto(B, T, s, rng.fork(`${Math.round(s.x)},${Math.round(s.y)}`));
  B.flush();
  yield;
  sedgeInto(B, rng.fork('sedge'), sedge);
  B.flush();
  yield;
  T.flush();
  yield;
  yield* B.dryParts({ opacity: 0.9, edge: 0.3, edgeWidth: 0.8, sharpness: 0.6, centreLift: 0.08, granulation: 0.45, granules: 0.08, flow: 0.4, flowScale: 14 });
  yield;
  yield* T.dryParts({ opacity: 0.66, edge: 0.05, sharpness: 0.45, centreLift: 0, granulation: 0.14, flow: 0.4, flowScale: 14, darken: 0, blend: 'source-over' });
  yield;
}

/** Runs of moss cushions hanging over the water where the bank faces the viewer. */
function lipShapes(rng: Rng, runs: readonly (readonly ShorePoint[])[]): { body: Pt[]; under: Pt[] }[] {
  const noise = createSimplex2D(rng.fork('lip'));
  const hangs = (q: ShorePoint) => Math.max(0, Math.min(1, (0.3 - q.ny) / 0.6)) * (1 - gravelAt(q.x, q.y));
  const out: { body: Pt[]; under: Pt[] }[] = [];
  for (const run of runs) {
    for (let i = 0; i < run.length - 5; ) {
      const n = Math.min(rng.int(6, 20), run.length - 1 - i);
      const part = run.slice(i, i + n + 1);
      i += n + (rng.chance(0.35) ? rng.int(1, 5) : 0);
      if (part.some((q) => hangs(q) === 0)) continue;
      const swell = (k: number) => Math.max(0, Math.sin((Math.PI * k) / n)) ** 0.45;
      const drop = (q: ShorePoint, k: number) => (2 + 7 * (0.5 + 0.5 * Math.abs(noise(q.x / 15, q.y / 15)) + 0.35 * noise(q.x / 5, q.y / 5))) * swell(k) * hangs(q) * (0.8 + smooth(620, 960, q.y) * 0.8);
      const top = part.map((q, k) => ({ x: q.x + q.nx * 3 * swell(k), y: q.y + q.ny * 3 * swell(k) }));
      const hem = part.map((q, k) => ({ x: q.x - q.nx * drop(q, k) * 0.35, y: q.y - q.ny * drop(q, k) * 0.35 + drop(q, k) * 0.7 }));
      const mid = part.map((_, k) => ({ x: (top[k]!.x + hem[k]!.x * 2) / 3, y: (top[k]!.y + hem[k]!.y * 2) / 3 + rng.range(-0.4, 0.4) }));
      out.push({ body: [...top, ...hem.slice().reverse()], under: [...mid, ...hem.slice().reverse()] });
    }
  }
  return out;
}

/** Short dabs of moss in drifts along the bank, dark below, light on the cushions' tops, a few over the edge. */
function mossInto(body: WetLayer, lit: WetLayer, rng: Rng, shore: readonly ShorePoint[]): void {
  const drift = createSimplex2D(rng.fork('drift'));
  for (let i = 0; i < shore.length * 7; i++) {
    const q = rng.pick(shore);
    const d = rng.next() ** 1.8 * 30 - 2;
    const r = rng.range(0.7, 1.9) * (0.8 + 0.5 * smooth(620, 960, q.y));
    const x = q.x + q.nx * d + rng.range(-3, 3);
    const y = q.y + q.ny * d * 0.8 + rng.range(-1.5, 1);
    const tone = drift(x / 28, y / 14) + rng.range(-0.4, 0.4);
    if (tone < -0.5 || gravelAt(x, y) > rng.next()) continue;
    const dab = blob(x, y, r * 1.5, r * 0.7, rng, { points: 7, irregularity: 0.3 });
    if (tone > 0.6 && d < 12) lit.fill(dab, mix(SHORE.lit, PAPER_WHITE, 0.45), 0.6);
    else body.fill(dab, tone < 0.05 ? SHORE.shade : SHORE.moss, rng.range(0.35, 0.65) * (1 - Math.max(0, d) / 32));
  }
}

/** Gravel where the water leaves it: the wet sand as a wash, or its pebbles with a shaded foot and a lit back. */
function gravelInto(body: WetLayer, rng: Rng, shore: readonly ShorePoint[], pebbles: boolean, lit?: WetLayer): void {
  // by place, not along the edge, so a bar is covered to its middle
  const bars = GRAVEL.filter(([cx, cy, rx]) => shore.some((q) => Math.hypot(q.x - cx, q.y - cy) < rx));
  const marks = bars.flatMap((bar) => Array.from({ length: Math.round(bar[2] * bar[3] * (pebbles ? 0.34 : 0.06)) }, () => ({ bar, y: rng.range(-1.05, 1.05), x: rng.range(-1.05, 1.05) })));
  for (const { bar, ...m } of marks.sort((q, v) => q.y - v.y)) {
    const [x, y] = [bar[0] + m.x * bar[2], bar[1] + m.y * bar[3]];
    const [g, size, tone, turn] = [gravelAt(x, y), rng.next(), rng.next(), rng.range(-0.25, 0.25)];
    if (g < 0.1 + 0.6 * tone || inWater({ x, y: y - 2 })) continue;
    if (!pebbles) {
      body.fill(blob(x, y, rng.range(8, 20), rng.range(3, 6), rng, { points: 12, irregularity: 0.3 }), inWater({ x, y: y - 9 }) ? SHORE.wet : SHORE.sand, 0.12);
      continue;
    }
    const r = 0.5 + 4.6 * size ** 6;
    const pig = rng.pick(PEBBLES);
    if (r < 1.7) {
      body.fill(blob(x, y, r * 1.4, r * 0.8, rng, { points: 7, irregularity: 0.3 }), pig, rng.range(0.25, 0.6));
      continue;
    }
    body.fill(blob(x - r * 0.3, y + r * 0.55, r * 1.35, r * 0.45, rng, { points: 9 }), SHORE.earth, 0.4);
    body.fill(blob(x, y, r * 1.35, r * 0.78, rng, { points: 14, irregularity: 0.1, rotation: turn }), pig, 0.5);
    body.fill(blob(x - r * 0.3, y + r * 0.28, r * 0.95, r * 0.4, rng, { points: 10, irregularity: 0.1, rotation: turn }), SHORE.wet, 0.22);
    lit?.fill(blob(x + r * 0.35, y - r * 0.32, r * 0.6, r * 0.2, rng, { points: 8, rotation: turn }), PAPER_WHITE, 0.7);
  }
}

/** A shore stone, lit from the upper right: a cut top, a shaded left flank, a dark wet foot, moss on the dry ones. */
export function stoneInto(body: WetLayer, lit: WetLayer, s: ShoreStone, rng: Rng): void {
  const { x, y, w, h } = s;
  const lip = (u: number) => y - h * (0.62 + 0.14 * Math.sin(u * 3 + x) - 0.1 * u);
  const us = [-0.7, -0.45, -0.2, 0.05, 0.3, 0.55, 0.75];
  body.ctx.save();
  body.clip(s.outline);
  body.fill(s.outline, mix(rng.pick(STONES), WET_ROCK, 0.4 * s.wet), 0.6);
  // the face under the lip, then its darker left part
  body.fill([...us.map((u) => ({ x: x + u * w, y: lip(u) })), { x: x + w, y: y + h }, { x: x - w, y: y + h }], SHORE.wet, 0.34);
  body.fill([{ x: x - w, y: y - h * 1.2 }, { x: x - w * rng.range(0.16, 0.3), y: y - h * 1.2 }, { x: x - w * rng.range(0, 0.16), y: y + h }, { x: x - w, y: y + h }], WET_ROCK, 0.4);
  if (w > 26) body.fill([{ x: x + w * 0.12, y: y - h }, { x: x + w * 0.15, y: y - h }, { x: x + w * 0.2, y }, { x: x + w * 0.16, y }], SHORE.earth, 0.6);
  for (let q = 1; q <= 3; q++) body.fill(box(x - w, y - h * (0.13 + 0.09 * q * s.wet), x + w, y + h), WET_ROCK, 0.24 + 0.1 * s.wet);
  body.ctx.restore();
  const moss = s.wet < 0.75 ? w * 0.9 : w * 0.2;
  for (let q = 0; q < moss; q++) {
    const u = rng.gaussian(-0.1, 0.24);
    const r = rng.range(0.6, 1.3) * (0.7 + w / 60);
    body.fill(blob(x + u * w, y - h * (0.93 - 0.5 * u * u) + rng.next() ** 2 * h * 0.35, r * 1.4, r * 0.75, rng, { points: 7, irregularity: 0.3 }), rng.chance(0.5) ? SHORE.shade : SHORE.moss, 0.62);
  }
  if (rng.chance(0.8)) lit.fill(blob(x + w * 0.17, y - h * 0.8, w * 0.2, h * 0.09, rng, { points: 12, irregularity: 0.25, rotation: 0.12 }), PAPER_WHITE, 0.6);
  // the ring of light where water meets a standing stone
  if (s.wet > 0.6) lit.fill(sliver(x - w * 0.55, x + w * 0.5, y + h * 0.1, 0.9 + w * 0.02, 0.6), PAPER_WHITE, 0.6);
}

/** Sedge: arching blades from one foot, a few fallen outward over the water. */
function sedgeInto(body: WetLayer, rng: Rng, tufts: readonly { x: number; y: number; h: number }[]): void {
  for (const t of tufts) {
    const n = 12 + Math.round(t.h / 2);
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + rng.gaussian(0, 0.55);
      const h = t.h * rng.range(0.5, 1.08);
      const w = rng.range(0.9, 1.6);
      const bow = Math.cos(a) * h * rng.range(0.1, 0.7);
      const foot = { x: t.x + rng.range(-3.5, 3.5), y: t.y + rng.range(-0.8, 0.8) };
      const side = (s: number) => Array.from({ length: 6 }, (_, i) => {
        const v = i / 5;
        return { x: foot.x + Math.cos(a) * h * v + bow * v * v + s * (w / 2) * (1 - v * 0.9), y: foot.y + Math.sin(a) * h * v + Math.abs(bow) * 0.4 * v * v };
      });
      body.fill([...side(-1), ...side(1).reverse()], rng.pick([SHORE.moss, SHORE.shade, SHORE.shade, PIGMENTS.sage]), rng.range(0.55, 0.88));
    }
  }
}
