/**
 * The oasis's channels (AO2): cut in clay and trodden along their banks, the far bank's wet face and its
 * lining stones, clear water over silt, rushes where it seeps; a small fall over each terrace wall, the
 * inlet through the basin's coping and the sluice's foam. docs/systems/scenery.md › Oasis › Water.
 */
import type { Rng } from '../../core/rng';
import { blob, bounds, createSimplex2D, jitter, lighten, mix, padRect, pathNormals, smoothPath, type Painter } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { BASIN, copingAt, SEGUIA_FALLS, SEGUIA_RUNS, SLUICE, WALLS } from './layout';
import { broken, DRY, fillUnder, LAND, layMarks, patch, strip, type Mark } from './paint-kit';
import { BASIN_INLET, fallHalf, fallSheet, STONE, WATER } from './paint-water';
import { SLUICE_GATE } from './shapes';
import { along, DEEPS, lerp, pebble, rushes, sliver, smooth, WET, WET_EARTH, type Reeds } from './water-kit';

type Fall = (typeof SEGUIA_FALLS)[number];
const CLAY = { lit: '#f3ddb6', body: '#c79b74', deep: '#8a5f49' } as const;

/** Rushes along the banks: foot and height, clear of the slots. */
export const SEGUIA_RUSHES: readonly Reeds[] = [
  { x: 341, y: 449, h: 10 }, { x: 404, y: 466, h: 9 }, { x: 487, y: 540, h: 10 }, { x: 552, y: 684, h: 15 }, { x: 498, y: 727, h: 13 },
  { x: 468, y: 716, h: 15 }, { x: 404, y: 794, h: 20 }, { x: 352, y: 852, h: 19 }, { x: 330, y: 813, h: 16 }, { x: 246, y: 924, h: 25 },
  { x: 1180, y: 643, h: 12 }, { x: 1262, y: 676, h: 14 }, { x: 1297, y: 663, h: 13 },
];

/** A run of channel: its middle, half its water's width along it, which side of it faces the viewer. */
interface Channel {
  line: Pt[];
  half: (t: number) => number;
  /** +1 or -1: the side of `line` whose normal points up the screen */
  far: number;
  /** keeps a point of the channel where it may show (a lip, the basin's wall) */
  hold: (q: Pt) => Pt;
  silt: number;
  /** where the run wells up out of a wall: a small pool round its head */
  head?: Pt;
}

function channel(run: readonly Pt[], w: number, grow: number, silt: number, hold: (q: Pt) => Pt = (q) => q): Channel {
  const line = smoothPath(run.map((q) => ({ ...q })), 4);
  const far = pathNormals(line).reduce((a, q) => a + q.y, 0) < 0 ? 1 : -1;
  return { line, half: (t) => w * (1 + grow * t), far, hold, silt };
}

/** The line `k` half-widths to the far side (negative: near), `d` units further out, pushed about by noise. */
function bankLine(c: Channel, k: number, d: number, noise: (x: number, y: number) => number, amp: number, size = 11): Pt[] {
  const n = pathNormals(c.line);
  const last = c.line.length - 1;
  return c.line.map((q, i) => {
    const o = c.far * (c.half(i / last) * k + Math.sign(k) * (d + noise(q.x / size + k * 9, q.y / size) * amp));
    return c.hold({ x: q.x + n[i]!.x * o, y: q.y + n[i]!.y * o });
  });
}
const between = (a: readonly Pt[], b: readonly Pt[]): Pt[] => [...a, ...b.slice().reverse()];

function* paintChannel(p: Painter, rng: Rng, c: Channel): Strokes {
  const well = (rx: number, ry: number): Pt[] => blob(c.head!.x, c.head!.y, rx, ry, rng, { points: 20, irregularity: 0.14 }).map(c.hold);
  const wander = createSimplex2D(rng.fork('banks'));
  const last = c.line.length - 1;
  const w = c.half(0.5);
  const at = (k: number, d: number, amp = w * 0.13, size = 11) => bankLine(c, k, d, wander, amp, size);
  const [farEdge, nearEdge] = [at(1, 0), at(-1, 0)];
  const water = between(farEdge, nearEdge);
  const rise = 1.6 + w * 0.32;
  const farTop = at(1, rise);
  const lip = at(-1, 1.4 + w * 0.1);
  const area = padRect(bounds([...at(1, w * 1.7, w * 0.4), ...at(-1, w * 1.7, w * 0.4)]), 8);

  // trodden, damp earth either side, then the clay thrown up when the channel is cleaned
  const damp = [1.7, 1.35, 1, 0.7, 0.4].map((k): Mark => ({ poly: between(at(1, rise + w * k, w * 0.5 * k, 34), at(-1, w * k * 0.9, w * 0.5 * k, 34)), pigment: mix(LAND.sandWet, LAND.soilDamp, 0.6 - k * 0.2), alpha: 0.2 }));
  yield* layMarks(p, area, damp, { ...DRY.soft, granulation: 0.5, sharpness: 0.15, opacity: 0.72 }, 0.6);
  const under = between(at(1, rise + w * 0.35, w * 0.25), at(-1, 1.5 + w * 0.42, w * 0.25));
  const wells = c.head ? [well(w * 1.5, w * 0.75), well(w * 1.1, w * 0.46)] : [];
  const clay = [under, ...wells.slice(0, 1)];
  const wet = [water, ...wells.slice(1)];
  for (const q of clay) fillUnder(p, q, '#f1dcb8');
  for (const q of wet) fillUnder(p, q, DEEPS.under);
  const body: Mark[] = clay.map((poly) => ({ poly, pigment: CLAY.body, alpha: 0.72 }));
  for (let i = 0; i <= last; i += 3) {
    const q = c.line[i]!;
    const side = rng.chance(0.5) ? 1 : -1;
    const n = pathNormals(c.line)[i]!;
    const o = c.far * side * (c.half(i / last) + rise + w * 0.2);
    body.push(...patch(q.x + n.x * o, q.y + n.y * o, w * rng.range(0.5, 1.3), w * rng.range(0.15, 0.35), rng.pick([CLAY.lit, CLAY.deep, LAND.sandShade]), rng.range(0.4, 0.9), rng));
  }
  body.push({ poly: between(farTop, farEdge), pigment: WET_EARTH, alpha: 0.75 });
  // the water: silt showing where it thins on the near side, green and dark under the far bank
  for (const poly of wet) body.push({ poly, pigment: WET_EARTH, alpha: 1, lift: true });
  for (const poly of wet) body.push({ poly, pigment: DEEPS.pale, alpha: 0.66 });
  if (c.head) body.push({ poly: wells[1]!, pigment: DEEPS.deep, alpha: 0.4 });
  for (let k = 0; k < 5; k++) body.push({ poly: between(farEdge, bankLine(c, 0.62 - k * 0.24, 0, (x, y) => wander(x * 0.6 + k * 5, y), w * 0.22)), pigment: k < 2 ? DEEPS.dark : k < 4 ? DEEPS.deep : DEEPS.green, alpha: 0.24 });
  for (let k = 0; k < 4; k++) body.push({ poly: between(nearEdge, bankLine(c, -0.82 + k * 0.17, 0, (x, y) => wander(x * 0.7 + 40 + k * 5, y), w * 0.2)), pigment: DEEPS.bed, alpha: 0.17 * c.silt });
  yield* layMarks(p, area, body, { ...DRY.body, opacity: 0.95, edge: 0.14, edgeWidth: 1.1, sharpness: 0.4, granulation: 0.38, granules: 0.08, flowScale: 20 });

  const dark: Mark[] = [];
  const lit: Mark[] = [];
  // the bed: gravel and weed combed along the flow
  const bed = Math.round(last * w * 0.13 * c.silt);
  for (let i = 0; i < bed; i++) {
    const j = rng.int(1, last - 1);
    const u = rng.range(-0.86, 0.35);
    const q = bankLine({ ...c, line: c.line.slice(j - 1, j + 2) }, u || 0.01, 0, wander, 0)[1]!;
    const r = rng.range(0.5, 1.5) * (0.5 + w * 0.07);
    if (rng.chance(0.75)) dark.push({ poly: blob(q.x, q.y, r * 1.5, r * 0.7, rng, { points: 8, irregularity: 0.25 }), pigment: rng.pick([DEEPS.bedDark, DEEPS.deep, STONE.wet, DEEPS.bed]), alpha: rng.range(0.12, 0.36) });
    else dark.push({ poly: along(c.line.slice(Math.max(0, j - 1), Math.min(last, j + rng.int(2, 4))), () => c.far * u * w, rng.range(0.7, 1.5)), pigment: DEEPS.deep, alpha: 0.4 });
  }
  // the undercut line below the far bank, the joints of its lining, the near lip's shade on the water
  for (const seg of broken(farEdge, 3, 12, 1, rng)) dark.push({ poly: strip(seg, () => rng.range(0.9, 2) * (0.7 + w * 0.05), rng), pigment: DEEPS.dark, alpha: rng.range(0.5, 0.85) });
  for (const seg of broken(farTop, 3, 9, 2, rng)) dark.push({ poly: strip(seg, () => 0.9, rng), pigment: WET_EARTH, alpha: 0.5 });
  for (const seg of broken(nearEdge, 2, 9, 1, rng)) dark.push({ poly: strip(seg, () => rng.range(0.8, 1.6), rng), pigment: WET_EARTH, alpha: rng.range(0.4, 0.75) });
  // lining stones: some stand proud, some have gone
  for (let i = 1; i < last; i += rng.int(1, 3)) {
    if (rng.chance(0.42)) continue;
    const [a, b] = [farEdge[i]!, farTop[i]!];
    const r = rng.range(0.32, 0.6) * rise;
    pebble({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + rise * 0.1 }, r, rng, dark, lit, 0.9);
  }
  // the near lip catches the light in runs; the far bank's top too, thinner
  for (const seg of broken(lip, 1, 5, 3, rng)) lit.push({ poly: strip(seg, () => rng.range(0.9, 2.3) * (0.6 + w * 0.05), rng), pigment: jitter(CLAY.lit, rng, 0.03), alpha: rng.range(0.35, 0.85) });
  for (const seg of broken(at(1, rise + 1.2), 2, 6, 3, rng)) lit.push({ poly: strip(seg, () => rng.range(1, 2), rng), pigment: CLAY.lit, alpha: rng.range(0.4, 0.75) });
  for (let i = 0; i < last * 0.5; i++) {
    const j = rng.int(1, last - 1);
    const q = rng.chance(0.6) ? lip[j]! : farTop[j]!;
    pebble({ x: q.x + rng.range(-2, 2), y: q.y + rng.range(-0.5, 2) }, rng.range(0.6, 1.5) * (0.7 + w * 0.05), rng, dark, lit);
  }
  // sky on the water: thin lights along the flow, thickest away from the far bank
  for (let i = 0; i < last * 0.9; i++) {
    const j = rng.int(0, Math.max(0, last - 3));
    const seg = c.line.slice(j, Math.min(last + 1, j + rng.int(3, 6)));
    const u = -0.72 + 1.1 * rng.next() ** 1.4;
    if (seg.length > 2) lit.push({ poly: along(seg, () => c.far * u * c.half(j / last), rng.range(0.35, 1.1) * (0.6 + w * 0.05)), pigment: mix(DEEPS.light, DEEPS.sky, rng.next() * 0.7), alpha: rng.range(0.25, 0.75) });
  }
  // stones banked round the place it wells up
  if (c.head) for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.62 + 0.86 * (i / 8));
    const q = c.hold({ x: c.head.x + Math.cos(a) * w * 1.3, y: c.head.y + Math.sin(a) * w * 0.62 });
    if (c.head.y < 600) pebble(q, w * rng.range(0.2, 0.42), rng, dark, lit, 0.5);
  }
  const inside = padRect(bounds([...farTop, ...lip]), 6);
  for (const r of SEGUIA_RUSHES) if (r.x > inside.x - 14 && r.x < inside.x + inside.w + 14 && r.y > inside.y - 8 && r.y < inside.y + inside.h + 14 && c.line.some((q) => Math.hypot(q.x - r.x, q.y - r.y) < w * 2.8 + 6)) rushes(r, rng.fork(`rush-${r.x}`), dark, lit);
  yield* layMarks(p, area, dark, { ...DRY.dark, dry: 0.06, sharpness: 0.5 });
  yield* layMarks(p, area, lit, { ...WET.crisp, opacity: 0.9 });
}

/** The wall each fall spills over, and how far below its top edge the lip lies. */
const FALL_WALLS = SEGUIA_FALLS.map((f) => {
  const wall = WALLS.find((w) => {
    const y = copingAt(w, f.top.x);
    return y !== null && Math.abs(y - f.top.y) < 6;
  })!;
  return { wall, dy: f.top.y - copingAt(wall, f.top.x)! };
});

/** x of the basin's outer edge at height `y`, left or right. */
const outerX = (y: number, side: 'left' | 'right'): number => {
  const [far, near] = side === 'left' ? [BASIN[0]!, BASIN[3]!] : [BASIN[1]!, BASIN[2]!];
  return far.x + ((near.x - far.x) * (Math.max(far.y, Math.min(near.y, y)) - far.y)) / (near.y - far.y);
};

/** The seguia: a run on each terrace and a fall over each wall, the inlet, the last run to the viewer, the sluice. */
export function* paintSeguia(p: Painter, rng: Rng): Strokes {
  for (const [i, f] of SEGUIA_FALLS.entries()) yield* fallStain(p, rng.fork(`stain-${i}`), f);
  for (const [i, run] of SEGUIA_RUNS.entries()) {
    const fw = FALL_WALLS[i];
    const hold = fw
      ? (q: Pt) => ({ x: q.x, y: Math.min(q.y, (copingAt(fw.wall, q.x) ?? fw.wall.edge.at(-1)!.y) + fw.dy + 0.5) })
      : (q: Pt) => ({ x: q.x, y: Math.max(q.y, 665.5) });
    // a run that spills over goes on past the lip, so its banks close round the fall (`hold` keeps them on the wall's top)
    const end = run.at(-1)!;
    const line = i === 2 ? [{ x: 562, y: 664 }, ...run.slice(1)] : [...run, { x: end.x + 2, y: end.y + 14 }];
    const bed = channel(line, i === 2 ? 11 : 6.4, i === 2 ? 0.55 : 0, i === 2 ? 1 : 0.6, hold);
    // the first run wells up at the bluff's foot, the last at the tank's
    const head = i === 0 ? { x: 305, y: 448 } : i === 2 ? { x: 560, y: 669 } : undefined;
    yield* paintChannel(p, rng.fork(`run-${i}`), head ? { ...bed, half: (t) => bed.half(t) * (0.55 + 0.45 * smooth(0, 0.07, t)), head } : bed);
  }
  const [g0, g1] = SLUICE_GATE.foam;
  yield* paintChannel(p, rng.fork('sluice'), channel([{ x: 1105, y: 630 }, ...SLUICE.slice(1), { x: 1350, y: 679 }], 6.4, 0.12, 0.8, (q) => ({ x: Math.max(q.x, outerX(q.y, 'right') - 1.5), y: q.y })));
  yield* paintInlet(p, rng.fork('inlet'));
  for (const [i, f] of SEGUIA_FALLS.entries()) yield* paintFall(p, rng.fork(`fall-${i}`), f);
  // the gate's spill churning in the sluice's head, and the spout at the tank's foot
  const foam: Mark[] = [];
  const mid = lerp(g0, g1, 0.5);
  churn(foam, rng, { x: mid.x, y: mid.y }, 6, 4.4);
  churn(foam, rng, { x: 561, y: 668 }, 12, 2.6);
  yield* layMarks(p, { x: 540, y: 612, w: 46, h: 66 }, foam.filter((m) => m.poly[0]!.x < 800), WET.crisp);
  yield* layMarks(p, { x: mid.x - 24, y: mid.y - 16, w: 48, h: 32 }, foam.filter((m) => m.poly[0]!.x > 800), WET.crisp);
}

/** Broken white water round a point: loose crescents and bubbles, thinning outward, never a solid patch. */
function churn(out: Mark[], rng: Rng, at: Pt, rx: number, ry: number): void {
  for (let i = 0; i < 12 + rx * 1.6; i++) {
    const [u, v] = [rng.gaussian(0, 0.5), rng.gaussian(0, 0.5)];
    const w = rng.range(1.2, 5) * (1 - 0.3 * Math.min(1, Math.abs(u)));
    out.push({ poly: rng.chance(0.55) ? blob(at.x + u * rx, at.y + v * ry, w * 0.62, rng.range(0.5, 1.15), rng, { points: 9, irregularity: 0.35 }) : sliver(at.x + u * rx - w, at.x + u * rx + w, at.y + v * ry, rng.range(0.6, 1.4), rng.range(-0.9, 0.5)), pigment: DEEPS.light, alpha: rng.range(0.45, 0.95) });
  }
  for (let i = 0; i < rx * 2; i++) out.push({ poly: blob(at.x + rng.gaussian(0, 0.7) * rx, at.y + rng.gaussian(0, 0.7) * ry, rng.range(0.35, 1), rng.range(0.25, 0.6), rng, { points: 7, irregularity: 0.3 }), pigment: DEEPS.light, alpha: rng.range(0.5, 0.95) });
}

/** The last fall's water in a short cut to the coping, then through a notch worn in the lime. */
function* paintInlet(p: Painter, rng: Rng): Strokes {
  const { from, to } = BASIN_INLET;
  const line = Array.from({ length: 13 }, (_, i) => lerp({ x: from.x + 4, y: from.y + 1 }, { x: to.x - 2, y: to.y + 0.4 }, i / 12));
  const n = createSimplex2D(rng);
  const edge = (o: number, k: number) => line.map((q) => ({ x: q.x, y: q.y + o + n(q.x / 6, k) * 0.6 }));
  // the clay stops at the wall's inner face; the water runs on to a point
  const inside = (pts: Pt[], x1: number, y1: number) => pts.map((q) => (q.x > x1 ? { x: x1 + (q.x - x1) * 0.3, y: y1 } : q));
  const wall = to.x - 11;
  const cut = between(edge(-4.4, 1), edge(3.7, 2)).filter((q) => q.x < wall);
  const water = inside(between(edge(-2.4, 1), edge(2.7, 2)), wall + 2, to.y + 0.6);
  fillUnder(p, cut, '#e9d2ae');
  fillUnder(p, water, DEEPS.under);
  const area = padRect(bounds([...cut, ...water]), 5);
  const body: Mark[] = [{ poly: cut, pigment: WET_EARTH, alpha: 0.66 }, { poly: water, pigment: WET_EARTH, alpha: 1, lift: true }, { poly: water, pigment: DEEPS.green, alpha: 0.7 }, { poly: between(edge(-2.4, 1), edge(-0.6, 3)).filter((q) => q.x < wall), pigment: DEEPS.dark, alpha: 0.55 }];
  yield* layMarks(p, area, body, { ...DRY.body, opacity: 0.94, sharpness: 0.45, edge: 0.15, edgeWidth: 0.8, flowScale: 8 });
  const lit: Mark[] = [];
  for (const seg of broken(edge(3.6, 2).filter((q) => q.x < wall), 2, 5, 1, rng)) lit.push({ poly: strip(seg, () => 1.3, rng), pigment: CLAY.lit, alpha: 0.85 });
  for (let i = 0; i < 9; i++) {
    const q = rng.pick(line);
    const w = rng.range(2, 6);
    lit.push({ poly: sliver(q.x - w, q.x + w, q.y + rng.range(-0.8, 1.8), rng.range(0.4, 0.9)), pigment: DEEPS.light, alpha: rng.range(0.4, 0.85) });
  }
  yield* layMarks(p, area, lit, WET.crisp);
}

/** A strip of a fall's sheet from `u0` to `u1` across it (-1 left edge, 1 right) and `k0` to `k1` down it, tapering. */
function fallStrip(f: Fall, u0: number, u1: number, k0: number, k1: number, taper = 0, wave = 0): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= 6; i++) {
    const k = k0 + ((k1 - k0) * i) / 6;
    const s = i / 6;
    const [m, w] = [(u0 + u1) / 2, ((u1 - u0) / 2) * (1 - taper * s * s)];
    const h = fallHalf(Math.max(0, k));
    const x = f.top.x + wave * Math.sin(k * 11 + u0 * 5);
    left.push({ x: x + (m - w) * h, y: f.top.y + f.drop * k });
    right.push({ x: x + (m + w) * h, y: f.top.y + f.drop * k });
  }
  return [...left, ...right.reverse()];
}

/** The wall soaked round a fall: a damp halo, dark either side of the sheet, moss low down, runnels. */
function* fallStain(p: Painter, rng: Rng, f: Fall): Strokes {
  const { x, y } = f.top;
  const m: Mark[] = [];
  for (const [k, a] of [[1, 0.2], [0.72, 0.26], [0.46, 0.4]] as const) {
    const side = (s: number) => Array.from({ length: 9 }, (_, i) => ({ x: x + s * (fallHalf(i / 8) + (2 + 11 * (i / 8) ** 2) * k + rng.range(-1, 1)), y: y + f.drop * (i / 8) * 1.08 }));
    m.push({ poly: between(side(-1), side(1)), pigment: WET_EARTH, alpha: a });
  }
  for (let i = 0; i < 34; i++) {
    const s = rng.chance(0.5) ? -1 : 1;
    const k = 1 - rng.next() ** 1.8 * 0.75;
    m.push({ poly: blob(x + s * (fallHalf(k) + rng.range(0, 6) * k), y + f.drop * k, rng.range(0.7, 2), rng.range(0.6, 1.5), rng, { points: 7, irregularity: 0.35 }), pigment: rng.chance(0.6) ? STONE.algae : '#66713f', alpha: rng.range(0.3, 0.7) });
  }
  yield* layMarks(p, { x: x - 34, y: y - 4, w: 68, h: f.drop + 14 }, m, { ...DRY.body, opacity: 0.78, sharpness: 0.2, edge: 0.05, flowScale: 9 });
}

/** A small fall: a glassy tongue over the lip, breaking into strands with the wet wall between them, foam at its foot. */
function* paintFall(p: Painter, rng: Rng, f: Fall): Strokes {
  const { x, y } = f.top;
  const foot = y + f.drop;
  const area = { x: x - 26, y: y - 6, w: 52, h: f.drop + 20 };
  // the pool it has dug, dark in the middle
  const pool: Mark[] = [1, 0.7, 0.44].map((k, i) => ({ poly: blob(x + 1, foot + 3, (fallHalf(1) + 8) * k, 4.6 * k, rng, { irregularity: 0.16 }), pigment: i ? DEEPS.dark : DEEPS.green, alpha: 0.42 }));
  yield* layMarks(p, area, pool, { ...DRY.body, opacity: 0.85, sharpness: 0.3, flowScale: 9 });
  const sheet: Mark[] = [];
  const paper = mix(DEEPS.light, DEEPS.sky, 0.2);
  sheet.push({ poly: fallStrip(f, -1, 1, -0.03, 0.12), pigment: paper, alpha: 0.92 });
  // it leaves the lip whole and parts as it falls: strands of every length, close at the top
  for (let u = -1; u < 0.97; ) {
    const w = rng.range(0.1, 0.24);
    const to = Math.min(1, u + w);
    sheet.push({ poly: fallStrip(f, u, to, 0.05, rng.range(0.4, 0.85), 0.75, 0.15), pigment: paper, alpha: 0.85 });
    if (!rng.chance(0.18)) sheet.push({ poly: fallStrip(f, u + w * 0.1, to - w * rng.range(0, 0.3), rng.range(0.06, 0.3), rng.range(0.94, 1.05), rng.range(0, 0.35), 0.2), pigment: lighten(paper, 0.3), alpha: rng.range(0.6, 0.95) });
    u += w * rng.range(0.8, 1.05);
  }
  // drops flung clear of the sheet
  for (let i = 0; i < 12; i++) sheet.push({ poly: blob(x + rng.gaussian(0, 0.7) * fallHalf(1), foot - rng.next() ** 1.6 * 15, rng.range(0.3, 0.65), rng.range(0.4, 0.8), rng, { points: 6 }), pigment: DEEPS.light, alpha: 0.85 });
  yield* layMarks(p, area, sheet, { ...WET.crisp, sharpness: 0.4 });
  // its own colour: the channel's green in the roll, cool threads on the strands' shaded sides
  const cool: Mark[] = [
    { poly: fallStrip(f, -1, 1, -0.03, 0.1), pigment: DEEPS.green, alpha: 0.5 },
    ...[-0.85, -0.55, -0.22, 0.1, 0.42, 0.72].map((u) => ({ poly: fallStrip(f, u - 0.2, u + 0.22, 0.02, rng.range(0.22, 0.6), 0.95), pigment: DEEPS.green, alpha: 0.34 })),
    { poly: fallStrip(f, -1, -0.62, 0.02, 0.85, 0.7), pigment: WATER.teal, alpha: 0.4 },
  ];
  for (let u = -0.9; u <= 0.9; u += rng.range(0.14, 0.3)) {
    const [k0, k1] = [rng.range(0.05, 0.45), rng.range(0.7, 0.98)];
    cool.push({ poly: fallStrip(f, u, u + rng.range(0.05, 0.12), k0, k1, 0.8, 0.3), pigment: rng.chance(0.5) ? WATER.teal : DEEPS.green, alpha: rng.range(0.3, 0.65) });
  }
  yield* layMarks(p, area, cool, { ...DRY.body, opacity: 0.7, sharpness: 0.4, edge: 0.05, granulation: 0.15, flowScale: 8 }, undefined, fallSheet(f));
  const white: Mark[] = [];
  const bow = Array.from({ length: 9 }, (_, i, u = (i / 8) * 2 - 1) => ({ x: x + u * fallHalf(0) * 1.02, y: y + 0.4 + 1.3 * (1 - u * u) }));
  white.push({ poly: strip(bow, () => 1.1, rng), pigment: DEEPS.light, alpha: 0.9 });
  churn(white, rng, { x: x + 0.5, y: foot + 1.6 }, fallHalf(1) * 0.95, 2.2);
  churn(white, rng, { x: x + 3, y: foot + 3.6 }, fallHalf(1) * 1.5, 1.6);
  yield* layMarks(p, area, white, WET.crisp);
}
