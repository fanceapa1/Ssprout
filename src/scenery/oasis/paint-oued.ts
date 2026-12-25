/**
 * The oasis's oued (AO2): a braided stream over gravel, deep and green along its cut outer bank, thinning
 * to clear shallows inside the bend; the palms standing in it upside down; gravel bars, drying mud, a
 * crust of salt and stands of reed. Dries in shared layers. docs/systems/scenery.md › Oasis › Water.
 */
import type { Rng } from '../../core/rng';
import { blob, bounds, createSimplex2D, mix, pointInPolygon, type Painter } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { SLUICE } from './layout';
import { broken, DRY, fillUnder, LAND, layMarks, patch, rough, strip, type Mark } from './paint-kit';
import { OUED_BARS, ouedAt, STONE } from './paint-water';
import { BIG_PALM_SHAPES } from './shapes';
import { DEEPS, mirrorInto, pebble, reeds, REED, rushes, sliver, smooth, WET, WET_EARTH, type Reeds } from './water-kit';

const SALT = '#faf3e4';
const MUD = { body: '#b79473', dry: '#d8bd97', gap: '#6f5242' } as const;

/** Stands of reed on the banks: foot and height, clear of the slots, the heron's stands and the sluice's mouth. */
export const OUED_REEDS: readonly Reeds[] = [
  { x: 1478, y: 598, h: 25 }, { x: 1498, y: 594, h: 31 }, { x: 1523, y: 588, h: 27 }, { x: 1600, y: 577, h: 30 },
  { x: 1268, y: 866, h: 46 }, { x: 1257, y: 876, h: 34 }, { x: 1238, y: 1000, h: 58 }, { x: 1255, y: 1008, h: 44 },
  { x: 1574, y: 728, h: 38 }, { x: 1592, y: 722, h: 46 },
];
export const OUED_RUSHES: readonly Reeds[] = [{ x: 1364, y: 657, h: 13 }, { x: 1330, y: 704, h: 15 }, { x: 1288, y: 772, h: 15 }, { x: 1440, y: 613, h: 12 }, { x: 1516, y: 902, h: 20 }, { x: 1524, y: 797, h: 16 }, { x: 1438, y: 892, h: 13 }];
/** Where the mud has dried and split: centre and reach. */
const CRACKED: readonly (readonly [number, number, number, number])[] = [[1546, 900, 30, 34], [1592, 770, 30, 16], [1220, 850, 17, 22]];

/** How far a bank's painted edge wanders from the shape daylight and motion read. */
const SWAY = 3.2;

export function* paintOued(p: Painter, rng: Rng): Strokes {
  const noise = createSimplex2D(rng.fork('edge'));
  const ss = Array.from({ length: 74 }, (_, i) => (i / 73) * 1.03);
  /** a line along the stream: `u` across (0 left bank, 1 right), pushed `d` units outward and about */
  const line = (u: number, d = 0, amp = SWAY, seed = 0): Pt[] => ss.map((s) => {
    const [q, l, r] = [ouedAt(s, u), ouedAt(s, 0), ouedAt(s, 1)];
    const w = Math.hypot(r.x - l.x, r.y - l.y) || 1;
    const o = (u < 0.5 ? -1 : 1) * (d + amp * (noise(q.x / 34 + seed, q.y / 34) + 0.45 * noise(q.x / 9, q.y / 9 + seed)));
    return { x: q.x + ((r.x - l.x) / w) * o, y: q.y + ((r.y - l.y) / w) * o + (s > 1 ? 8 : 0) };
  });
  const between = (a: readonly Pt[], b: readonly Pt[]): Pt[] => [...a, ...b.slice().reverse()];
  const [left, right] = [line(0), line(1, -2, 4.5, 5)];
  const water = between(left, right);
  const area = { x: 1190, y: 548, w: 430, h: 470 };

  // the ground the stream wets: damp sand fading outward, darkest at the edge
  const damp: Mark[] = [];
  for (const [d, a] of [[34, 0.16], [23, 0.2], [13, 0.26], [6, 0.34]] as const) {
    damp.push({ poly: between(line(0, d, d * 0.42, d), line(0.08)), pigment: mix(LAND.sandWet, LAND.soilDamp, 0.55), alpha: a });
    damp.push({ poly: between(line(0.92), line(1, d * 1.15, d * 0.5, d + 3)), pigment: mix(LAND.sandWet, LAND.sandShade, 0.4), alpha: a });
  }
  for (let i = 0; i < 12; i++) {
    const [s, side] = [rng.range(0.1, 0.98), rng.chance(0.4) ? -1 : 1];
    const q = ouedAt(s, side < 0 ? rng.range(-0.16, -0.04) : rng.range(1.06, 1.24));
    damp.push(...patch(q.x, q.y, rng.range(12, 34), rng.range(5, 13), rng.pick([LAND.sandWet, STONE.sand, mix(LAND.sandShade, LAND.rose, 0.3)]), 0.7, rng));
  }
  yield* layMarks(p, area, damp, { ...DRY.soft, granulation: 0.55, granules: 0.15, opacity: 0.8, sharpness: 0.12 }, 0.5);

  yield* body(p, rng.fork('body'), area, water, line, between);
  yield* mirrorAndBed(p, rng.fork('mirror'), area, water, noise);

  const dark: Mark[] = [];
  const lit: Mark[] = [];
  bars(rng.fork('bars'), dark, lit);
  banks(rng.fork('banks'), line, dark, lit);
  lights(rng.fork('lights'), noise, dark, lit);
  for (const [cx, cy, rx, ry] of CRACKED) crackedMud(cx, cy, rx, ry, rng.fork(`mud-${cx}`), dark, lit);
  const plants = rng.fork('reeds');
  for (const r of [...OUED_RUSHES].sort((a, b) => a.y - b.y)) rushes(r, plants, dark, lit);
  for (const r of [...OUED_REEDS].sort((a, b) => a.y - b.y)) reeds(r, plants, dark, lit);
  yield* layMarks(p, area, dark, { ...DRY.dark, dry: 0.08, sharpness: 0.45 }, 0.9);
  yield* layMarks(p, area, lit, { ...WET.crisp, granulation: 0.35 }, 0.9);
}

type Line = (u: number, d?: number, amp?: number, seed?: number) => Pt[];
type Between = (a: readonly Pt[], b: readonly Pt[]) => Pt[];

/** The water's depth in one wet layer: gravel gold in the shallows, green threads braiding round the bars. */
function* body(p: Painter, rng: Rng, area: { x: number; y: number; w: number; h: number }, water: readonly Pt[], line: Line, between: Between): Strokes {
  fillUnder(p, water, '#f0ead2');
  const m: Mark[] = [{ poly: water, pigment: '#d8bd85', alpha: 0.62 }];
  // the film of water over the gravel, thinner toward the inside of the bend
  for (const [u, a] of [[0.98, 0.14], [0.93, 0.13], [0.86, 0.12], [0.77, 0.11], [0.66, 0.1]] as const) m.push({ poly: between(line(0, 4), line(u, 0, 9, u * 40)), pigment: DEEPS.sky, alpha: a });
  /** a thread of deeper water from s0 to s1 about `u(s)`, `w(s)` wide, its sides soft */
  const thread = (s0: number, s1: number, u: (s: number) => number, w: (s: number) => number, a: number, heart: string) => {
    for (const [k, c] of [[1, DEEPS.pale], [0.8, DEEPS.green], [0.6, DEEPS.green], [0.42, heart], [0.24, heart]] as const) {
      const wob = createSimplex2D(rng.fork(`thread-${s0}-${k}`));
      const [l, r]: [Pt[], Pt[]] = [[], []];
      for (let s = s0; s <= s1; s += 0.015) {
        const half = (w(s) / 2) * k * (s0 <= 0 ? 1 : 0.06 + 0.94 * smooth(s0, s0 + 0.14, s)) * (s1 >= 1 ? 1 : 0.06 + 0.94 * smooth(s1, s1 - 0.14, s));
        l.push(ouedAt(s, u(s) - half + 0.045 * wob(s * 11, 1)));
        r.push(ouedAt(s, u(s) + half + 0.06 * wob(s * 10, 5)));
      }
      m.push({ poly: [...l, ...r.reverse()], pigment: c, alpha: a });
    }
  };
  thread(0, 1.02, (s) => 0.17 + 0.035 * Math.sin(s * 6 + 1), (s) => 0.44 + 0.08 * Math.sin(s * 5 + 1), 0.21, DEEPS.deep);
  thread(0.38, 1.02, (s) => 0.81 + 0.035 * Math.sin(s * 7), () => 0.24, 0.2, DEEPS.green);
  thread(0, 0.44, (s) => 0.5 + 0.05 * Math.sin(s * 11), () => 0.26, 0.17, DEEPS.green);
  // little channels leaving one thread for the next
  for (const [s0, s1, u0, u1] of [[0.36, 0.52, 0.36, 0.74], [0.66, 0.84, 0.34, 0.5], [0.78, 0.94, 0.42, 0.7]] as const) thread(s0, s1, (s) => u0 + ((u1 - u0) * (s - s0)) / (s1 - s0), () => 0.16, 0.12, DEEPS.green);
  // gravel shelving away from each bar
  for (const bar of OUED_BARS) {
    const b = bounds(bar);
    for (let i = 0; i < 14; i++) {
      const t = (i / 14) * Math.PI * 2;
      m.push(...patch(b.x + b.w * (0.5 + 0.54 * Math.cos(t)), b.y + b.h * (0.5 + 0.54 * Math.sin(t)), b.w * 0.24, b.h * 0.12, mix(STONE.sand, DEEPS.bed, 0.4), 0.75, rng));
    }
  }
  // the outer bank stands over its own shade
  for (const [d, a] of [[13, 0.14], [8, 0.2], [4, 0.32]] as const) m.push({ poly: between(line(0, 5), line(0, -d, d * 0.5, d + 9)), pigment: DEEPS.dark, alpha: a });
  for (let i = 0; i < 9; i++) {
    const q = ouedAt(rng.range(0.1, 1), rng.range(0.4, 0.96));
    m.push(...patch(q.x, q.y, rng.range(16, 40), rng.range(5, 12), rng.pick([DEEPS.bed, STONE.sand, DEEPS.sky]), 0.5, rng));
  }
  yield* layMarks(p, area, m, { ...WET.body, opacity: 0.95, edge: 0.08, granules: 0.1, flowScale: 46 }, 0.65, water);
}

/** The palms and the far bank's reeds hung on the water, and the gravel of the bed. */
function* mirrorAndBed(p: Painter, rng: Rng, area: { x: number; y: number; w: number; h: number }, water: readonly Pt[], noise: (x: number, y: number) => number): Strokes {
  const m: Mark[] = [];
  // stones of the bed, in drifts, sorted by the current: coarse toward the bars, none in the deep
  for (let i = 0; i < 620; i++) {
    const s = rng.next() ** 0.85 * 1.02;
    const u = rng.range(0.3, 1);
    const q = ouedAt(s, u);
    const drift = noise(q.x / 30, q.y / 18) + 0.6 * noise(q.x / 11, q.y / 8);
    const size = rng.next();
    if (drift < -0.15 || (u < 0.42 && size > 0.3)) continue;
    const r = (0.6 + 2.9 * size ** 3) * (0.55 + 0.75 * s);
    m.push({ poly: blob(q.x, q.y, r * 1.5, r * 0.72, rng, { points: 9, irregularity: 0.2 }), pigment: rng.pick([DEEPS.bedDark, STONE.wet, '#8d7a62', DEEPS.bed, '#7b7a68']), alpha: rng.range(0.16, 0.5) });
  }
  // the two palms on the bank: long broken uprights, stirred by the current
  for (const s of [BIG_PALM_SHAPES[1]!, BIG_PALM_SHAPES[2]!]) {
    const reach = 170 * (s.width / 49);
    for (const [a, c, al] of [[-0.36, 0.34, 0.46], [-0.36, -0.06, 0.4]] as const) mirrorInto(m, rng, s.base.y - 4, s.base.y + reach, (y) => {
      const x = s.base.x + (s.base.x - s.trunk[8]!.x) * -0.35 * ((y - s.base.y) / reach) + 3 * noise(y / 9, s.width);
      return [x + s.width * a, x + s.width * c];
    }, mix(REED.dark, DEEPS.dark, 0.55), al, 2.2);
  }
  for (const r of OUED_REEDS) if (r.y < 620) for (let i = 0; i < 9; i++) {
    const x = r.x + rng.gaussian(0, 0.5) * r.h * 0.5;
    const l = r.h * rng.range(0.3, 0.8);
    m.push({ poly: strip([{ x, y: r.y + 2 }, { x: x + rng.range(-1.5, 1.5), y: r.y + l * 0.5 }, { x: x + rng.range(-2.5, 2.5), y: r.y + l }], () => rng.range(1, 2.4), rng), pigment: REED.dark, alpha: 0.36 });
  }
  // dark breaks along the current
  for (let i = 0; i < 80; i++) {
    const s = rng.range(0.02, 1);
    const q = ouedAt(s, rng.range(0.05, 0.42));
    const w = rng.range(6, 24) * (0.6 + 0.7 * s);
    m.push({ poly: sliver(q.x - w / 2, q.x + w / 2, q.y, rng.range(0.7, 1.7) * (0.7 + 0.6 * s), rng.range(-1.4, 1)), pigment: rng.chance(0.4) ? DEEPS.dark : DEEPS.deep, alpha: rng.range(0.2, 0.46) });
  }
  yield* layMarks(p, area, m, { ...WET.mirror, opacity: 0.8 }, 0.8, water);
}

/** Gravel bars: wet and dark at the water, pale and dusty on their backs, their stones sorted from head to tail. */
function bars(rng: Rng, dark: Mark[], lit: Mark[]): void {
  for (const [i, bar] of OUED_BARS.entries()) {
    const r = rng.fork(`bar-${i}`);
    const b = bounds(bar);
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const noise = createSimplex2D(r);
    const scaled = (k: number, amp: number) => bar.map((q) => ({ x: c.x + (q.x - c.x) * k + noise(q.x / 9, q.y / 9) * amp, y: c.y + (q.y - c.y) * k + noise(q.y / 9 + 9, q.x / 9) * amp }));
    for (const [k, col, a] of [[0.99, mix(STONE.sandWet, WET_EARTH, 0.3), 0.55], [0.95, STONE.sandWet, 0.6], [0.9, mix(STONE.sandWet, STONE.sand, 0.4), 0.6]] as const) lit.push({ poly: scaled(k, 2.6), pigment: col, alpha: a });
    for (let k = 0; k < 12; k++) lit.push({ poly: scaled(0.88 - k * 0.05, 2.6 + k * 0.5), pigment: mix(STONE.sand, LAND.sandLight, k / 12), alpha: 0.2 });
    for (let k = 0; k < 16; k++) {
      const t = r.range(0, Math.PI * 2);
      const d = r.range(0.45, 0.88);
      lit.push(...patch(c.x + Math.cos(t) * d * b.w * 0.46, c.y + Math.sin(t) * d * b.h * 0.46, b.w * r.range(0.08, 0.2), b.h * r.range(0.03, 0.07), r.pick([STONE.sandWet, LAND.sandLight, LAND.sandShade]), 0.5, r));
    }
    // ribs left by the last high water, and a wet line round the edge
    for (const seg of broken(scaled(1, 1.4), 2, 7, 2, r)) dark.push({ poly: strip(seg, () => r.range(0.7, 1.7), r), pigment: WET_EARTH, alpha: r.range(0.25, 0.6) });
    const n = Math.round((b.w * b.h) / (i === 0 ? 34 : 22));
    for (let k = 0; k < n; k++) {
      const [u, v] = [r.range(-0.96, 0.96), r.range(-0.98, 0.94)];
      const q = { x: c.x + (u * b.w) / 2, y: c.y + (v * b.h) / 2 };
      if (!pointInPolygon(q, bar)) continue;
      // coarse at the head and the rim; the middle, where a plant may stand, stays fine
      const rim = Math.hypot(u, v);
      const coarse = Math.max(smooth(0.1, -0.9, v), smooth(0.55, 0.95, rim));
      const size = (0.5 + 3.6 * r.next() ** 3 * (0.25 + 0.9 * coarse)) * (0.62 + 0.42 * smooth(560, 1000, q.y));
      pebble(q, size, r, lit, lit, smooth(0.7, 1, rim));
    }
  }
}

/** The outer bank's cut face, the inside's wash of stones, the salt left where the damp ends. */
function banks(rng: Rng, line: Line, dark: Mark[], lit: Mark[]): void {
  const edge = line(0);
  const top = line(0, 6, 2.4, 0).map((q, i) => ({ x: q.x, y: q.y - 3 - 2 * Math.sin(i / 5) }));
  // the cut: earth in the shade of its own top, roots and clods falling from it
  // broken where the sluice comes in
  const mouth = SLUICE.at(-1)!;
  const open = edge.findIndex((q) => q.y > mouth.y - 9);
  const shut = edge.findIndex((q) => q.y > mouth.y + 9);
  const sides = (l: readonly Pt[]) => [l.slice(0, open), l.slice(shut)];
  for (const k of [0, 1]) dark.push({ poly: [...sides(edge)[k]!, ...sides(top)[k]!.reverse()], pigment: WET_EARTH, alpha: 0.55 });
  for (const s of sides(edge).flatMap((l) => broken(l, 2, 8, 1, rng))) dark.push({ poly: strip(s, () => rng.range(1.6, 3.4), rng), pigment: DEEPS.dark, alpha: rng.range(0.45, 0.8) });
  for (const s of sides(top).flatMap((l) => broken(l, 1, 4, 3, rng))) lit.push({ poly: strip(s, () => rng.range(1.2, 3), rng), pigment: mix(LAND.sandLight, STONE.clay, 0.2), alpha: rng.range(0.5, 0.88) });
  for (let i = 0; i < 46; i++) {
    const k = rng.int(2, top.length - 3);
    if (k >= open - 1 && k <= shut) continue;
    const [a, b] = [edge[k]!, top[k]!];
    const t = rng.next();
    if (rng.chance(0.4)) dark.push({ poly: strip([b, { x: (a.x + b.x) / 2 + rng.range(-1, 1), y: (a.y + b.y) / 2 }, a], () => 0.9, rng), pigment: MUD.gap, alpha: 0.6 });
    else pebble({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, rng.range(0.8, 2.6), rng, dark, lit, 0.7);
  }
  // inside the bend the water ends in wet sand and washed stones, no line
  const inner = line(1, -2, 4.5, 5);
  for (const s of broken(inner, 1, 5, 4, rng)) dark.push({ poly: strip(s, () => rng.range(0.9, 2), rng), pigment: STONE.sandWet, alpha: rng.range(0.4, 0.75) });
  for (let i = 0; i < 34; i++) {
    const q = ouedAt(rng.range(0.03, 1), rng.range(0.965, 1.02));
    lit.push(...patch(q.x, q.y, rng.range(5, 13), rng.range(3, 8), mix(STONE.sandWet, STONE.sand, rng.next()), 0.6, rng));
  }
  for (let i = 0; i < 210; i++) {
    const s = rng.range(0.04, 1.01);
    const inside = rng.chance(0.72);
    const out = rng.next() ** 2;
    const q = ouedAt(s, inside ? 0.97 + out * 0.2 : -0.045 - out * 0.12);
    pebble(q, (0.6 + 3.9 * rng.next() ** 5) * (0.55 + 0.6 * s), rng, dark, lit, 1 - out * 2);
  }
  // salt: a white bloom where the damp ends, thick and thin
  for (const [u, d, seed] of [[1, 17, 21], [0, 19, 33]] as const) {
    for (const [i, q] of line(u, d, 9, seed).entries()) {
      const k = Math.sin(i * 0.61 + seed) + rng.range(-0.5, 0.5);
      if (k < 0.1) continue;
      lit.push(...patch(q.x, q.y, 6 + 9 * k, 2 + 2 * k, SALT, 0.42 * k, rng));
      for (let j = 0; j < 7; j++) lit.push({ poly: blob(q.x + rng.gaussian(0, 7), q.y + rng.gaussian(0, 3.4), rng.range(0.4, 1.5), rng.range(0.3, 0.8), rng, { points: 6, irregularity: 0.4 }), pigment: SALT, alpha: rng.range(0.4, 0.85) });
    }
  }
}

/** Sky and riffles on the stream, lying along the current, thick where it breaks over the bars' heads and the sluice comes in. */
function lights(rng: Rng, noise: (x: number, y: number) => number, dark: Mark[], lit: Mark[]): void {
  const dry = (q: Pt) => OUED_BARS.some((bar) => pointInPolygon(q, bar));
  for (let i = 0; i < 250; i++) {
    const s = rng.range(0.01, 1);
    const u = rng.range(0.04, 0.97);
    const q = ouedAt(s, u);
    if (noise(q.x / 44 + 7, q.y / 16) < -0.05 || dry(q)) continue;
    const w = rng.range(4, 26) * (0.55 + 0.75 * s);
    lit.push({ poly: sliver(q.x - w / 2, q.x + w / 2, q.y, rng.range(0.5, 1.3) * (0.7 + 0.6 * s), rng.range(-1.5, 1)), pigment: mix(DEEPS.light, DEEPS.sky, rng.next() * 0.6), alpha: rng.range(0.25, 0.8) });
  }
  for (const bar of OUED_BARS) {
    const b = bounds(bar);
    for (let i = 0; i < 30; i++) {
      const a = rng.range(Math.PI * 1.02, Math.PI * 1.98);
      const k = rng.range(1.02, 1.22);
      const q = { x: b.x + b.w / 2 + Math.cos(a) * (b.w / 2) * k, y: b.y + b.h / 2 + Math.sin(a) * (b.h / 2) * k };
      const w = rng.range(2, 9);
      lit.push({ poly: sliver(q.x - w, q.x + w, q.y, rng.range(0.6, 1.5), rng.range(-2, 0.4)), pigment: DEEPS.light, alpha: rng.range(0.4, 0.9) });
    }
  }
  const from = SLUICE.at(-1)!;
  for (let i = 0; i < 26; i++) {
    const w = rng.range(2, 8);
    const [x, y] = [from.x + 2 + rng.next() ** 1.5 * 38, from.y + 3 + rng.gaussian(1, 4)];
    (rng.chance(0.75) ? lit : dark).push({ poly: sliver(x - w, x + w, y, rng.range(0.6, 1.5), rng.range(-1, 1)), pigment: DEEPS.light, alpha: rng.range(0.4, 0.85) });
  }
}

/** Mud dried in plates: uneven cells, curled at the lit edge, the splits between them dark, lost outward. */
function crackedMud(cx: number, cy: number, rx: number, ry: number, rng: Rng, dark: Mark[], lit: Mark[]): void {
  const [dx, dy] = [8.2, 4.8];
  const seed = (i: number, j: number): Pt => {
    const r = rng.fork(`${i},${j}`);
    return { x: cx + (i + (j % 2 ? 0.5 : 0) + r.range(-0.42, 0.42)) * dx, y: cy + (j + r.range(-0.42, 0.42)) * dy };
  };
  for (let j = -8; j <= 8; j++) for (let i = -5; i <= 5; i++) {
    const c = seed(i, j);
    const d = Math.hypot((c.x - cx) / rx, (c.y - cy) / ry);
    if (d > 1) continue;
    // the ground nearer to this cell's middle than to any other's: cut by the line half way to each neighbour
    let cell: Pt[] = [{ x: c.x - dx, y: c.y - dy }, { x: c.x + dx, y: c.y - dy }, { x: c.x + dx, y: c.y + dy }, { x: c.x - dx, y: c.y + dy }];
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) if (u || v) cell = cutHalf(cell, c, seed(i + u, j + v));
    if (cell.length < 3) continue;
    const fade = 1 - 0.85 * d;
    lit.push({ poly: rough(cell.map((q) => ({ x: c.x + (q.x - c.x) * 0.84, y: c.y + (q.y - c.y) * 0.78 })), rng, 0.5, 1.8), pigment: mix(MUD.body, MUD.dry, rng.range(0.6, 1.2)), alpha: rng.range(0.2, 0.5) * fade });
    // the splits themselves, wide in places and closed in others
    for (let k = 0; k < cell.length; k++) {
      const [a, b] = [cell[k]!, cell[(k + 1) % cell.length]!];
      const mid = { x: (a.x + b.x) / 2 + rng.range(-0.5, 0.5), y: (a.y + b.y) / 2 + rng.range(-0.4, 0.4) };
      if (rng.chance(0.45 + 0.35 * fade)) dark.push({ poly: strip([a, mid, b], () => rng.range(0.5, 1.5), rng), pigment: MUD.gap, alpha: rng.range(0.2, 0.62) * fade });
    }
  }
}

/** The part of a cell on `c`'s side of the line half way to `o` (distances squashed as the ground is). */
function cutHalf(cell: readonly Pt[], c: Pt, o: Pt): Pt[] {
  const n = { x: o.x - c.x, y: (o.y - c.y) * 2.6 };
  const k = n.x * ((o.x + c.x) / 2) + n.y * ((o.y + c.y) / 2);
  const side = (q: Pt) => n.x * q.x + n.y * q.y - k;
  return cell.flatMap((a, i) => {
    const b = cell[(i + 1) % cell.length]!;
    const [sa, sb] = [side(a), side(b)];
    const cross = sa < 0 !== sb < 0 ? [{ x: a.x + ((b.x - a.x) * sa) / (sa - sb), y: a.y + ((b.y - a.y) * sa) / (sa - sb) }] : [];
    return sa < 0 ? [a, ...cross] : cross;
  });
}
