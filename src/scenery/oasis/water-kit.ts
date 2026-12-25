/**
 * What the oasis's water painters share (AO2): the water's pigments under a desert sky, level slivers
 * of light, reflections hung from their foot, pebbles, reeds and rushes, as marks for `layMarks`.
 * Lazy chunk only. docs/systems/scenery.md › Oasis › Water.
 */
import type { Rng } from '../../core/rng';
import { blob, jitter, lighten, mix, pathNormals, type DryOptions, type Pigment } from '../../paint';
import type { Pt } from '../../render/viewport';
import { LAND, tick, type Mark } from './paint-kit';
import { STONE, WATER } from './paint-water';

/** The water, light to dark, and what shows through it. */
export const DEEPS = {
  under: '#eaf0e2',
  sky: '#c3d9cd',
  pale: '#a9cbbd',
  green: '#79a598',
  deep: '#4a736b',
  dark: '#314e49',
  bed: '#a9935f',
  bedDark: '#6d6243',
  light: '#f4f6ea',
} satisfies Record<string, Pigment>;

export const REED = {
  leaf: '#8d9a58',
  shade: '#5e7147',
  dark: '#475a3d',
  dry: '#c9b47a',
  plume: '#d8c39c',
} satisfies Record<string, Pigment>;

export const PEBBLES: readonly Pigment[] = ['#c4ab90', '#ab9c8e', '#d6b994', '#a08474', '#bdb0a2', '#dcc4a0', '#b88f74', '#94897f'];
export const WET_EARTH: Pigment = mix(STONE.clayWet, LAND.soilDark, 0.45);

/** How a body of water, what lies in it, and the light on it dry. */
export const WET = {
  body: { opacity: 0.96, edge: 0.12, edgeWidth: 2.4, sharpness: 0.16, centreLift: 0.02, granulation: 0.34, granules: 0.05, flow: 0.36, flowScale: 70 },
  mirror: { opacity: 0.86, edge: 0.14, edgeWidth: 1.2, sharpness: 0.3, centreLift: 0.02, granulation: 0.28, flow: 0.45, flowScale: 34 },
  light: { opacity: 0.78, edge: 0.04, sharpness: 0.4, centreLift: 0, granulation: 0.12, flow: 0.4, flowScale: 22, darken: 0, blend: 'source-over' },
  crisp: { opacity: 0.94, edge: 0.18, edgeWidth: 0.6, sharpness: 0.55, centreLift: 0.03, granulation: 0.25, flow: 0.4, flowScale: 12, darken: 0.15, blend: 'source-over' },
} satisfies Record<string, DryOptions>;

export const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** A level sliver of light or shade on the water: pointed ends, a slight bow. */
export function sliver(x0: number, x1: number, y: number, h: number, bow = 0): Pt[] {
  const up: Pt[] = [];
  const down: Pt[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const s = Math.sin(Math.PI * t);
    const x = x0 + (x1 - x0) * t;
    up.push({ x, y: y + bow * s - (h / 2) * s ** 0.7 });
    down.push({ x, y: y + bow * s + (h / 2) * s ** 0.7 });
  }
  return [...up, ...down.reverse()];
}

/** A sliver lying along a path instead of level: `off` units to its side, `w` thick in its middle. */
export function along(path: readonly Pt[], off: (i: number) => number, w: number): Pt[] {
  const n = pathNormals(path);
  const last = Math.max(1, path.length - 1);
  const side = (k: number) => path.map((q, i) => {
    const o = off(i) + k * (w / 2) * Math.sin((Math.PI * i) / last) ** 0.7;
    return { x: q.x + n[i]!.x * o, y: q.y + n[i]!.y * o };
  });
  return [...side(1), ...side(-1).reverse()];
}

/** The mirrored thing's left and right at a water height, or null where there is none. */
export type Chord = (y: number) => readonly [number, number] | null;

/**
 * A reflection as the surface shows it: the shape hung from its foot in three washes, each shorter
 * than the last, its sides wavering more with depth, and a few level strokes come loose from it.
 */
export function mirrorInto(out: Mark[], rng: Rng, y0: number, y1: number, chord: Chord, pigment: Pigment, alpha: number, loose = 5): void {
  const ph = rng.range(0, Math.PI * 2);
  const sway = (y: number, t: number) => Math.sin(y * 0.4 + ph) * (0.2 + 1.8 * t);
  for (const reach of [1, 0.74, 0.46]) {
    const end = y0 + (y1 - y0) * reach;
    let left: Pt[] = [];
    let right: Pt[] = [];
    const flush = () => {
      if (left.length > 1) out.push({ poly: [...left, ...right.reverse()], pigment, alpha: alpha * 0.45 });
      left = [];
      right = [];
    };
    for (let y = y0; y < end; ) {
      const t = (y - y0) / (y1 - y0);
      const [step, jl, jr, gap] = [rng.range(0.7, 1.7) * (1 + t), rng.range(-1, 1), rng.range(-1, 1), rng.chance(0.12 * t)];
      const c = gap ? null : chord(y);
      if (!c) flush();
      else {
        const j = Math.min(0.4 + 5 * t, (c[1] - c[0]) * 0.3);
        left.push({ x: c[0] + sway(y, t) + jl * j, y });
        right.push({ x: c[1] + sway(y, t) + jr * j, y });
      }
      y += step;
    }
    flush();
  }
  for (let i = 0; i < (y1 - y0) / loose; i++) {
    const t = rng.range(0.25, 1.12);
    const y = y0 + (y1 - y0) * t;
    const [far, w, h] = [rng.chance(0.5), rng.range(5, 22), rng.range(0.7, 1.5)];
    const c = chord(Math.min(y, y1 - (y1 - y0) * 0.12));
    if (!c) continue;
    const m = Math.min(1, (c[1] - c[0]) / 24);
    const x = c[far ? 1 : 0] + sway(y, t) + rng.range(-5, 5) * m;
    out.push({ poly: sliver(x - (w / 2) * m, x + (w / 2) * m, y, h, rng.range(-0.4, 0.4)), pigment, alpha: alpha * 0.6 });
  }
}

/** A stone `r` across its half: its shade at the lower left, its body, a wet or dusty foot, a lit back. */
export function pebble(q: Pt, r: number, rng: Rng, dark: Mark[], lit: Mark[], wet = 0): void {
  const tone = jitter(mix(rng.pick(PEBBLES), WET_EARTH, wet * 0.45), rng, 0.03);
  const turn = rng.range(-0.25, 0.25);
  dark.push({ poly: blob(q.x - r * 0.35, q.y + r * 0.42, r * 1.3, r * 0.5, rng, { points: 9, irregularity: 0.2 }), pigment: WET_EARTH, alpha: 0.5 });
  lit.push({ poly: blob(q.x, q.y, r * 1.12, r * 0.68, rng, { points: 11, irregularity: 0.14, rotation: turn }), pigment: tone, alpha: 0.95 });
  if (r < 1.5) return;
  lit.push({ poly: blob(q.x - r * 0.3, q.y + r * 0.24, r * 0.8, r * 0.34, rng, { points: 9, irregularity: 0.14, rotation: turn }), pigment: mix(tone, WET_EARTH, 0.45), alpha: 0.6 });
  lit.push({ poly: blob(q.x + r * 0.3, q.y - r * 0.28, r * 0.55, r * 0.2, rng, { points: 8, irregularity: 0.2, rotation: turn }), pigment: lighten(tone, 0.55), alpha: 0.75 });
}

/** One long blade or stem: thin, bowed by `lean` at its tip. */
function blade(foot: Pt, h: number, lean: number, w: number, fall = 0): Pt[] {
  const side = (s: number) => Array.from({ length: 7 }, (_, i) => {
    const v = i / 6;
    return { x: foot.x + lean * v * v + s * (w / 2) * (1 - v * 0.88), y: foot.y - h * v + fall * v ** 3 };
  });
  return [...side(-1), ...side(1).reverse()];
}

export interface Reeds {
  x: number;
  y: number;
  h: number;
}

/** A clump of common reed: dark stems behind, long leaves folding over, dry stalks and a few plumes; its shade at the foot. */
export function reeds(r: Reeds, rng: Rng, dark: Mark[], lit: Mark[]): void {
  const spread = r.h * 0.34;
  dark.push({ poly: blob(r.x - r.h * 0.1, r.y + 0.5, spread * 1.25, r.h * 0.07, rng, { irregularity: 0.4 }), pigment: WET_EARTH, alpha: 0.6 });
  const n = Math.round(10 + r.h * 0.34);
  for (let i = 0; i < n; i++) {
    const u = rng.gaussian(0, 0.42);
    const back = i < n * 0.45;
    const h = r.h * rng.range(0.55, 1) * (1 - Math.min(0.4, Math.abs(u) * 0.3));
    const foot = { x: r.x + u * spread, y: r.y + rng.range(-0.05, 0.03) * r.h };
    const lean = u * r.h * 0.26 - r.h * rng.range(0, 0.1);
    const w = Math.max(0.8, r.h * 0.024);
    lit.push({ poly: blade(foot, h, lean, w), pigment: back ? REED.dark : rng.chance(0.24) ? REED.dry : REED.shade, alpha: back ? 0.75 : 0.95 });
    for (let k = 0; k < 3; k++) {
      const v = rng.range(0.18, 0.85);
      const at = { x: foot.x + lean * v * v, y: foot.y - h * v };
      const dir = rng.chance(0.5) ? 1 : -1;
      const l = r.h * rng.range(0.16, 0.34);
      const tip = { x: at.x + dir * l * 0.85, y: at.y - l * rng.range(-0.05, 0.6) };
      lit.push({ poly: tick(at, tip, w * 1.5, dir * -0.16), pigment: back ? REED.shade : rng.pick([REED.leaf, REED.leaf, REED.shade, REED.dry]), alpha: back ? 0.65 : 0.88 });
    }
    if (!back && rng.chance(0.42)) {
      const top = { x: foot.x + lean, y: foot.y - h };
      for (let k = 0; k < 5; k++) lit.push({ poly: tick({ x: top.x, y: top.y + k * r.h * 0.026 }, { x: top.x - r.h * rng.range(0.03, 0.09), y: top.y - r.h * rng.range(0.02, 0.09) + k * 1.2 }, w * 1.7, 0.2), pigment: mix(REED.plume, STONE.joint, rng.range(0, 0.35)), alpha: 0.85 });
    }
  }
}

/** A tuft of rushes and mint where a channel seeps: short, fresh, dark at the foot. */
export function rushes(r: Reeds, rng: Rng, dark: Mark[], lit: Mark[]): void {
  dark.push({ poly: blob(r.x - r.h * 0.12, r.y + 0.4, r.h * 0.6, r.h * 0.13, rng, { irregularity: 0.4 }), pigment: WET_EARTH, alpha: 0.55 });
  const n = 11 + Math.round(r.h * 0.5);
  for (let i = 0; i < n; i++) {
    const u = rng.gaussian(0, 0.5);
    const h = r.h * rng.range(0.45, 1);
    lit.push({ poly: blade({ x: r.x + u * r.h * 0.42, y: r.y + rng.range(-0.8, 0.8) }, h, u * r.h * 0.5, rng.range(0.9, 1.5), Math.abs(u) * h * 0.4), pigment: i < n * 0.4 ? REED.dark : rng.pick([REED.leaf, REED.shade, mix(REED.leaf, WATER.light, 0.25), REED.dry]), alpha: 0.85 });
  }
}
