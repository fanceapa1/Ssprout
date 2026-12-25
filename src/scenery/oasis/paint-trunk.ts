/**
 * The oasis's palms below their crowns (AO3): a trunk as a round column of old leaf bases, each a broken
 * stub over the one above, fibre between them, a mound of roots at the foot, an offshoot, the skirt of
 * dead fronds; and the fig, pomegranate and olive storey as leaves. docs/systems/scenery.md › Oasis › Vegetation.
 */
import type { Rng } from '../../core/rng';
import { blob, bounds, jitter, lighten, mix, padRect, ribbon, smoothPolygon, type Painter, type Pigment } from '../../paint';
import type { Pt } from '../../render/viewport';
import { along, rachisPath } from '../../scene/palm-paint';
import type { Strokes } from '../../scene/paint-land';
import { DRY, fillUnder, LAND, layMarks, patch, strip, tick, type Mark } from './paint-kit';
import type { PalmShape } from './shapes';

/** Old palm wood: grey-buff in the sun, violet-brown turned away; the fibre is redder. */
export const BARK = { lit: '#e9d6b2', body: '#b0936e', shade: '#7c6353', deep: '#4f3e3a', cut: '#d9bd8e', fibre: '#8d6240' } as const satisfies Record<string, Pigment>;

/** A trunk's half-width `t` of the way up: flared at the foot, a little thicker again under the crown. */
export const trunkHalf = (s: PalmShape, t: number): number => (s.width / 2) * (1.05 - 0.25 * t + 0.5 * Math.max(0, 0.06 - t) * 16);

interface Frame {
  at: Pt;
  up: Pt;
  right: Pt;
}
function frame(s: PalmShape, t: number): Frame {
  const { at, heading } = along(s.trunk, t);
  return { at, up: { x: Math.cos(heading), y: Math.sin(heading) }, right: { x: -Math.sin(heading), y: Math.cos(heading) } };
}
const put = (f: Frame, across: number, upward: number): Pt => ({ x: f.at.x + f.right.x * across + f.up.x * upward, y: f.at.y + f.right.y * across + f.up.y * upward });

/** A near trunk: the round of it in one wet layer, then its stubs laid from the top down. */
export function* paintTrunk(p: Painter, s: PalmShape, rng: Rng, litK = 1): Strokes {
  const area = padRect(bounds(s.trunk), s.width * 1.7);
  const length = s.trunk.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - s.trunk[i]!.x, q.y - s.trunk[i]!.y), 0);
  fillUnder(p, ribbon(s.trunk, (t) => trunkHalf(s, t)), '#f4e6cb');
  const body: Mark[] = [{ poly: ribbon(s.trunk, (t) => trunkHalf(s, t)), pigment: BARK.body, alpha: 0.85 }];
  for (const [w, off, c, a] of [[0.72, -0.3, BARK.shade, 0.3], [0.54, -0.47, BARK.shade, 0.34], [0.34, -0.66, BARK.deep, 0.32], [0.16, -0.84, BARK.deep, 0.3], [0.1, 0.92, BARK.shade, 0.3]] as const) {
    body.push({ poly: ribbon(s.trunk, (t) => trunkHalf(s, t) * w, (t) => trunkHalf(s, t) * off), pigment: c, alpha: a });
  }
  // mounded roots and packed earth round the foot
  const foot = s.base;
  body.push(...patch(foot.x - s.width * 0.3, foot.y + 1, s.width * 1.25, s.width * 0.2, mix(BARK.deep, LAND.soilDamp, 0.4), 1, rng));
  yield* layMarks(p, area, body, { ...DRY.body, opacity: 0.94, edge: 0.2, edgeWidth: 1, sharpness: 0.5, granulation: 0.55, flowScale: 9 });

  const marks: Mark[] = [];
  const row = s.width * 0.27;
  const n = Math.floor(length / row);
  for (let i = n - 1; i >= 0; i--) {
    const t = (i + 0.3) / n;
    const f = frame(s, t);
    const half = trunkHalf(s, t);
    // the stubs climb in a spiral: each row a third of a stub further round
    const turn = (i * 0.38) % 1;
    for (let c = -3; c <= 3; c++) {
      const th = (c + turn) * 0.57 + rng.range(-0.06, 0.06);
      if (Math.abs(th) > 1.42) continue;
      const cos = Math.cos(th);
      const x = Math.sin(th) * half;
      const w = half * 0.33 * (0.3 + 0.7 * cos) * rng.range(0.85, 1.15);
      const h = row * rng.range(1.15, 1.75) * (rng.chance(0.14) ? 0.62 : 1);
      // light from the right: full there, gone on the left flank
      const sun = Math.max(0, Math.min(1, 0.5 + 0.62 * Math.sin(th))) * litK;
      const tone = jitter(sun > 0.5 ? mix(BARK.body, BARK.lit, (sun - 0.5) * 1.3) : mix(BARK.deep, BARK.body, 0.25 + sun * 1.4), rng, 0.022);
      const lean = Math.sin(th) * w * 0.5;
      const y0 = row * (-0.5 + rng.range(-0.28, 0.28));
      const q = (u: number, v: number): Pt => put(f, x + u * w + lean * v, y0 + v * h);
      const top = rng.range(0.44, 0.68);
      const nick = rng.range(-0.16, 0.16);
      // fibre and shade behind the stub's broken head, then the stub
      marks.push({ poly: smoothPolygon([q(-1.04, 0.3), q(-top - 0.2, 0.92), q(-0.25, 1.1), q(top * 0.8, 1.02), q(0.94, 0.4)], 1), pigment: mix(BARK.deep, BARK.fibre, rng.range(0, 0.6)), alpha: rng.range(0.35, 0.62) });
      // cut across with a billhook, never twice alike
      marks.push({ poly: [q(-0.96, 0), q(-0.92, 0.36), q(-0.8, 0.62), q(-top, 0.9 + nick), q(-top * 0.6, 0.97 + nick), q(top * 0.5, 0.99 - nick), q(top, 0.88 - nick), q(0.8, 0.6), q(0.93, 0.34), q(0.96, 0), q(0, -0.14)], pigment: tone, alpha: 0.96 });
      marks.push({ poly: smoothPolygon([q(-0.96, 0), q(-0.9, 0.4), q(-top, 0.9 + nick), q(-top + 0.24, 0.84), q(-0.42, 0.34), q(-0.36, 0)], 1), pigment: BARK.deep, alpha: 0.38 });
      // the cut face, pale where the sun reaches it
      if (cos > 0.3) marks.push({ poly: smoothPolygon([q(-top + 0.08, 0.9 + nick), q(0, 0.98 - nick * 0.5), q(top - 0.06, 0.87), q(top * 0.5, 0.79), q(-top * 0.5, 0.81)], 1), pigment: mix(BARK.shade, lighten(BARK.cut, 0.3), sun), alpha: rng.range(0.45, 0.85) });
      if (sun > 0.55 && rng.chance(0.7)) marks.push({ poly: strip([q(0.72, 0.1), q(0.74, 0.44), q(top * 0.86, 0.84)], () => w * 0.2, rng), pigment: lighten(BARK.lit, 0.35), alpha: 0.6 });
      for (let k = rng.int(0, 2); k > 0; k--) {
        const u = rng.range(-0.8, 0.8);
        marks.push({ poly: tick(q(u, 0.02), q(u + rng.range(-0.3, 0.3), rng.range(0.4, 0.8)), 0.9), pigment: rng.chance(0.5) ? BARK.deep : BARK.fibre, alpha: 0.4 });
      }
      // threads of fibre hanging loose at the edge
      if (cos < 0.45 && rng.chance(0.4)) marks.push({ poly: tick(q(Math.sign(x) * 0.6, 0.7), { x: q(0, 0).x + Math.sign(x) * w * rng.range(1.2, 2.6), y: q(0, 0.2).y + rng.range(2, 9) }, 0.8, 0.06), pigment: BARK.fibre, alpha: 0.55 });
    }
  }
  // rootlets splaying out of the mound
  for (let i = 0; i < 34; i++) {
    const u = rng.range(-1, 1);
    const from = { x: foot.x + u * trunkHalf(s, 0) * 0.95, y: foot.y - rng.range(2, s.width * 0.3) };
    marks.push({ poly: tick(from, { x: from.x + u * s.width * rng.range(0.08, 0.3), y: foot.y + rng.range(-1, 4) }, rng.range(1.2, 2.8), u * 0.12), pigment: u > 0.1 ? mix(BARK.body, BARK.lit, rng.next() * 0.6) : BARK.shade, alpha: 0.75 });
  }
  yield* layMarks(p, area, marks, { opacity: 0.97, edge: 0.16, edgeWidth: 0.6, sharpness: 0.5, centreLift: 0.03, granulation: 0.42, flow: 0.5, flowScale: 8, darken: 0.2, blend: 'source-over' });
}

/** A frond that has died and hangs: its bowed rib and leaflets folded down along it. */
function deadFrond(from: Pt, side: number, len: number, rng: Rng, out: Mark[], tone: Pigment): void {
  const path = rachisPath({ from, heading: Math.PI / 2 - side * rng.range(0.3, 1.15), length: len, bend: rng.range(0.4, 0.9), side }, 9);
  for (let i = 1; i < path.length; i++) for (const k of [-1, 1]) for (let j = 0; j < 2; j++) {
    const q = { x: path[i]!.x + rng.range(-1, 1), y: path[i]!.y - j * len * 0.05 };
    const l = len * rng.range(0.14, 0.27) * (1 - 0.5 * Math.abs(i / 9 - 0.45));
    out.push({ poly: tick(q, { x: q.x + k * l * rng.range(0.2, 0.55), y: q.y + l }, Math.max(1, len / 44), k * 0.1), pigment: jitter(mix(tone, k * side > 0 ? '#f0dcae' : BARK.shade, rng.range(0.05, 0.5)), rng, 0.02), alpha: 0.8 });
  }
  out.push({ poly: strip(path, (i) => (len / 26) * (1 - i * 0.07), rng), pigment: mix(tone, BARK.lit, 0.35), alpha: 0.9 });
}

/** The skirt of last years' fronds under a crown no one has climbed to clean. */
export function* paintSkirt(p: Painter, s: PalmShape, len: number, count: number, rng: Rng): Strokes {
  const marks: Mark[] = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const f = frame(s, 1 - rng.range(0, 0.05));
    deadFrond(put(f, side * s.width * rng.range(0.05, 0.4), 0), side, len * rng.range(0.6, 1), rng, marks, rng.pick(['#c2a068', '#ad8a5a', '#d0b37a']));
  }
  yield* layMarks(p, padRect(bounds(marks.flatMap((m) => m.poly)), 4), marks, { ...DRY.lit, opacity: 0.94, sharpness: 0.55, dry: 0.05 });
}

/** A young palm sprung from the root of an old one: a low fan of stiff grey-green fronds. */
export function* paintOffshoot(p: Painter, at: Pt, h: number, rng: Rng): Strokes {
  const marks: Mark[] = [];
  const dark: Mark[] = [{ poly: blob(at.x - h * 0.1, at.y + 1, h * 0.6, h * 0.08, rng, { irregularity: 0.3 }), pigment: mix(BARK.deep, LAND.soilDamp, 0.4), alpha: 0.6 }];
  for (let i = 0; i < 13; i++) {
    const u = ((i * 5) % 13) / 6 - 1;
    const side = u < 0 ? -1 : 1;
    const path = rachisPath({ from: { x: at.x + u * 3, y: at.y - 2 }, heading: -Math.PI / 2 + u * 1.05, length: h * rng.range(0.75, 1.05), bend: 0.35 + 0.7 * Math.abs(u), side }, 9);
    const green = i < 5 ? '#4f6350' : rng.pick(['#7f9268', '#93a277', '#6c8263']);
    for (let j = 1; j < path.length; j++) for (const k of [-1, 1]) {
      const { heading } = along(path, j / 9);
      const a = heading + k * rng.range(0.4, 0.75);
      const l = h * 0.24 * Math.sin(Math.PI * (0.15 + 0.75 * (j / 9)));
      const q = path[j]!;
      marks.push({ poly: tick(q, { x: q.x + Math.cos(a) * l, y: q.y + Math.sin(a) * l }, h * 0.035, 0), pigment: jitter(green, rng, 0.03), alpha: 0.85 });
    }
    marks.push({ poly: strip(path, () => h * 0.028, rng), pigment: '#b4b083', alpha: 0.8 });
  }
  const area = padRect(bounds(marks.flatMap((m) => m.poly)), 6);
  yield* layMarks(p, area, dark, DRY.dark);
  yield* layMarks(p, area, marks, { ...DRY.lit, opacity: 0.94, dry: 0.04, sharpness: 0.55 });
}

export interface GroveTree {
  at: Pt;
  r: number;
  kind: 'fig' | 'pomegranate' | 'olive';
}
const LEAVES = {
  fig: { dark: '#525f42', mid: '#7d8a56', light: '#b0b67e', size: 1.05, squash: 0.72 },
  pomegranate: { dark: '#3f5040', mid: '#6c8054', light: '#a3ad74', size: 0.75, squash: 0.5 },
  olive: { dark: '#5f6b5c', mid: '#8c987c', light: '#c6cbab', size: 0.7, squash: 0.36 },
} as const satisfies Record<GroveTree['kind'], { dark: Pigment; mid: Pigment; light: Pigment; size: number; squash: number }>;

/** The fruit trees' storey: boughs, a dark inside, leaves in clusters toward the light, fruit; haze over the back ones. */
export function* paintOrchard(p: Painter, trees: readonly GroveTree[], rng: Rng, haze: (c: Pigment, k: number) => Pigment): Strokes {
  const mass: Mark[] = [];
  const leaves: Mark[] = [];
  for (const t of [...trees].sort((a, b) => a.at.y - b.at.y)) {
    const r = rng.fork(`tree-${Math.round(t.at.x)}`);
    const c = LEAVES[t.kind];
    const k = 0.3 - ((t.at.y - 430) / 16) * 0.16;
    const foot = { x: t.at.x + r.range(-3, 3), y: t.at.y + t.r * 0.86 };
    // a few stems from one stool, seen under the leaves
    for (let i = 0; i < 3; i++) mass.push({ poly: strip([foot, { x: foot.x + (i - 1) * t.r * 0.2, y: foot.y - t.r * 0.4 }, { x: t.at.x + (i - 1) * t.r * 0.5, y: t.at.y }], (j) => (3 - j) * t.r * 0.03 + 0.8, r), pigment: haze(BARK.shade, k), alpha: 0.7 });
    mass.push({ poly: blob(foot.x - t.r * 0.2, foot.y + 1, t.r * 0.95, t.r * 0.12, r, { irregularity: 0.35 }), pigment: haze(c.dark, k * 0.6), alpha: 0.4 });
    const lobes = Array.from({ length: 6 }, (_, i) => {
      const a = Math.PI * (1.02 + (i / 5) * 0.96) + r.range(-0.15, 0.15);
      const d = t.r * r.range(0.42, 0.62);
      return { x: t.at.x + Math.cos(a) * d * 1.15, y: t.at.y + 4 + Math.sin(a) * d * 0.8, r: t.r * r.range(0.3, 0.46) };
    });
    lobes.push({ x: t.at.x, y: t.at.y - t.r * 0.05, r: t.r * 0.5 });
    for (const l of lobes) mass.push({ poly: blob(l.x, l.y, l.r * 0.86, l.r * 0.62, r, { points: 18, irregularity: 0.35 }), pigment: haze(mix(c.dark, c.mid, 0.3), k), alpha: 0.82 });
    for (const l of lobes) {
      const n = Math.round((l.r * 4.4) / c.size);
      for (let i = 0; i < n; i++) {
        const [u, v] = [r.gaussian(0, 0.56), r.gaussian(0, 0.56)];
        // the upper right of each bough has the sun
        const sun = 0.5 * u - 0.75 * v + r.range(-0.35, 0.35);
        const s = c.size * r.range(1.3, 2.5);
        leaves.push({ poly: blob(l.x + u * l.r, l.y + v * l.r * 0.8, s, s * c.squash, r, { points: 7, irregularity: 0.25, rotation: r.range(-0.9, 0.9) }), pigment: haze(jitter(sun > 0.32 ? c.light : sun > -0.15 ? c.mid : c.dark, r, 0.03), k), alpha: r.range(0.55, 0.9) });
      }
    }
    if (t.kind === 'pomegranate') for (let i = 0; i < 5; i++) {
      const l = r.pick(lobes);
      leaves.push({ poly: blob(l.x + r.range(-0.6, 0.6) * l.r, l.y + r.range(-0.2, 0.7) * l.r, 1.5, 1.5, r, { points: 9, irregularity: 0.1 }), pigment: haze('#b4513c', k * 0.7), alpha: 0.9 });
    }
  }
  yield* layMarks(p, padRect(bounds(mass.flatMap((m) => m.poly)), 5), mass, { ...DRY.body, opacity: 0.96, edge: 0.05, sharpness: 0.3, flowScale: 14, blend: 'source-over' }, 0.8);
  yield* layMarks(p, padRect(bounds(leaves.flatMap((m) => m.poly)), 5), leaves, { ...DRY.lit, opacity: 0.92, dry: 0.04, sharpness: 0.5 }, 0.95);
}

/** Light falling through the crowns onto the grove's floor: pale flecks lying level, in drifts, and the shade between. */
export function* paintDapple(p: Painter, x0: number, x1: number, y0: number, y1: number, rng: Rng): Strokes {
  const shade: Mark[] = [];
  const flecks: Mark[] = [];
  for (let x = x0; x < x1; x += rng.range(28, 60)) shade.push(...patch(x, rng.range(y0, y1), rng.range(24, 56), rng.range(3, 7), rng.pick(['#5e6b45', '#6a6248', '#4f5f49']), 0.7, rng));
  for (let i = 0; i < 190; i++) {
    const y = rng.range(y0, y1);
    const x = rng.range(x0, x1);
    if (Math.sin(x / 23 + y / 5) + Math.sin(x / 9.7) < -0.3) continue;
    flecks.push({ poly: blob(x, y, rng.range(1.5, 6.5), rng.range(0.5, 1.4), rng, { points: 9, irregularity: 0.3 }), pigment: rng.pick(['#eadb9d', '#d8d08c', '#f1e3b4']), alpha: rng.range(0.3, 0.75) });
  }
  const area = { x: x0 - 40, y: y0 - 12, w: x1 - x0 + 80, h: y1 - y0 + 24 };
  yield* layMarks(p, area, shade, { ...DRY.soft, opacity: 0.6 }, 0.5);
  yield* layMarks(p, area, flecks, { ...DRY.lit, opacity: 0.8 }, 0.9);
}
