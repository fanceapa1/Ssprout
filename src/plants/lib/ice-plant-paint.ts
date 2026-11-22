/**
 * Painting helpers for the ice plant (docs/devlog/172-ice-plant.md, 231): the cushion lobes seen
 * from about 25° up, their fat three-sided finger leaves in tufts, and the daisies in drifts laid
 * over them. New helpers, so the shared `small-*` stay untouched.
 */
import type { Rng } from '../../core/rng';
import type { Ctx2D } from '../../paint/canvas';
import { lighten, mix, type Painter, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, lerp, smooth, visible } from './small-growth';

export const SIN_E = 0.42;
export const COS_E = Math.sqrt(1 - SIN_E * SIN_E);

/** Unit vector towards the light: upper left, a little toward the viewer. */
const LIGHT3 = (() => {
  const v = { x: -0.55, y: 0.25, z: 0.8 };
  const n = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / n, y: v.y / n, z: v.z / n };
})();

const LIGHT2 = { x: -0.78, y: -0.62 };
const TIP = '#c58585';

export interface Bloom {
  a: number;
  b: number;
  r: number;
  /** −1 a deep fold … +1 a sunlit patch */
  shift: number;
}

/** One cushion: a flattened dome on the ground, planned in unit-disc coordinates (a, b). */
export interface Lobe {
  cx: number;
  cy: number;
  rx: number;
  rd: number;
  h: number;
  /** dome profile: Z = h (1 − s)^q */
  q: number;
  blooms: readonly Bloom[];
  wobble: readonly number[];
}

export interface Surface {
  x: number;
  y: number;
  nx: number;
  ny: number;
  nz: number;
  face: number;
  lit: number;
  rim: number;
}

/** The point (a, b) of lobe `l` grown to `k` (0..1), with its normal and light. */
export function surface(l: Lobe, k: number, a: number, b: number): Surface {
  const s = Math.min(0.985, a * a + b * b);
  const w = 1 - s;
  const Z = l.h * k * w ** l.q;
  const X = l.cx + a * l.rx * k;
  const Y = l.cy + b * l.rd * k;
  const slope = 2 * l.q * l.h * w ** (l.q - 1);
  const gx = (slope * a) / l.rx;
  const gy = (slope * b) / l.rd;
  const len = Math.hypot(gx, gy, 1);
  const nx = gx / len;
  const ny = gy / len;
  const nz = 1 / len;
  return {
    x: X,
    y: Y * SIN_E - Z * COS_E,
    nx,
    ny,
    nz,
    face: clamp01(ny * COS_E + nz * SIN_E),
    lit: clamp01(nx * LIGHT3.x + ny * LIGHT3.y + nz * LIGHT3.z),
    rim: s,
  };
}

/** How much the blooms of a lobe push the tone at (a, b): −1 deep … +1 sunlit. */
export function bloomShift(l: Lobe, a: number, b: number): number {
  let v = 0;
  for (const m of l.blooms) {
    const d = Math.hypot(a - m.a, b - m.b) / m.r;
    if (d < 1.6) v += m.shift * Math.exp(-d * d * 1.3);
  }
  return Math.max(-1, Math.min(1, v));
}

/** How far a flower has opened at growth `g`, 0..1. */
export const openness = (g: number, open: readonly [number, number]): number => smooth((g - open[0]) / (open[1] - open[0]));

const BINS = 40;

/** The lobe's outline: the farthest surface point in each direction round the crown. */
export function silhouette(l: Lobe, k: number): Pt[] {
  const top = surface(l, k, 0, 0);
  const cx = top.x;
  const cy = (l.cy * SIN_E + top.y) / 2;
  const reach = new Array<number>(BINS).fill(0);
  const rings = [1, 0.93, 0.8, 0.6, 0.35];
  for (const rr of rings) {
    for (let i = 0; i < 96; i++) {
      const t = (i / 96) * Math.PI * 2;
      const q = surface(l, k, Math.cos(t) * rr, Math.sin(t) * rr);
      const ang = Math.atan2(q.y - cy, q.x - cx);
      const bin = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * BINS) % BINS;
      reach[bin] = Math.max(reach[bin]!, Math.hypot(q.x - cx, q.y - cy));
    }
  }
  const out: Pt[] = [];
  for (let i = 0; i < BINS; i++) {
    const r = (reach[i] || reach[(i + 1) % BINS] || reach[(i + BINS - 1) % BINS] || 1) * (1 + (l.wobble[i % l.wobble.length] ?? 0));
    const ang = ((i + 0.5) / BINS) * Math.PI * 2 - Math.PI;
    out.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
  }
  return smoothClosed(out);
}

function smoothClosed(pts: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
  }
  return out;
}

const scaleAbout = (poly: readonly Pt[], c: Pt, k: number): Pt[] => poly.map((q) => ({ x: c.x + (q.x - c.x) * k, y: c.y + (q.y - c.y) * k }));

const centroid = (poly: readonly Pt[]): Pt => {
  let x = 0;
  let y = 0;
  for (const q of poly) {
    x += q.x;
    y += q.y;
  }
  return { x: x / poly.length, y: y / poly.length };
};

function boundsOf(pts: readonly Pt[], pad: number): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of pts) {
    x0 = Math.min(x0, q.x);
    y0 = Math.min(y0, q.y);
    x1 = Math.max(x1, q.x);
    y1 = Math.max(y1, q.y);
  }
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}

const ellipse = (c: Pt, rx: number, ry: number, n = 12): Pt[] => Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * Math.PI * 2) * rx, y: c.y + Math.sin((i / n) * Math.PI * 2) * ry }));

function rgba(hex: Pigment, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

// ---------------------------------------------------------------------------------------------
// finger leaves

export interface Finger {
  a: number;
  b: number;
  /** turn from the outward direction on the ground, radians */
  turn: number;
  /** how steeply it rises from the ground, radians (negative droops) */
  pitch: number;
  len: number;
  wid: number;
  /** 0 sage … 1 deep */
  tone: number;
  /** 0 plain green … 1 blushed red at the tip */
  tip: number;
  /** where in the lobe's growth it starts */
  start: number;
  key: string;
}

export interface RimFinger extends Finger {
  lobe: number;
}

export interface Greens {
  leaf: Pigment;
  deep: Pigment;
  pale: Pigment;
}

interface FingerShape {
  outline: Pt[];
  lit: Pt[];
  shade: Pt[];
  end: Pt[];
}

/** A club-shaped, three-sided finger seen from above: a lit face, a shaded face, a pointed tip. */
function fingerShape(at: Pt, az: number, pitch: number, len: number, wid: number): FingerShape {
  const cp = Math.cos(pitch);
  const sx = Math.cos(az) * cp;
  const sy = Math.sin(az) * cp * SIN_E - Math.sin(pitch) * COS_E;
  const ang = Math.atan2(sy, sx);
  const Ls = Math.max(len * Math.hypot(sx, sy), wid * 0.85);
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const to = (u: number, v: number): Pt => ({ x: at.x + u * Ls * ca - v * sa, y: at.y + u * Ls * sa + v * ca });
  const litSign = -sa * LIGHT2.x + ca * LIGHT2.y > 0 ? 1 : -1;
  const hw = (u: number) => (wid / 2) * (u < 0.6 ? 0.8 + (0.2 * u) / 0.6 : Math.cos(((u - 0.6) / 0.4) * (Math.PI / 2)) ** 0.6 * 0.98 + 0.02);
  const us = [0.04, 0.14, 0.28, 0.44, 0.6, 0.74, 0.85, 0.93, 0.985];
  const left = us.map((u) => to(u, hw(u)));
  const right = us.map((u) => to(u, -hw(u)));
  const keel = us.map((u) => to(u, litSign * hw(u) * 0.22)).reverse();
  const tip = to(1.03, 0);
  const base = to(0, 0);
  const litSide = litSign > 0 ? left : right;
  const shadeSide = litSign > 0 ? right : left;
  return {
    outline: [base, ...left, tip, ...[...right].reverse()],
    lit: [base, ...litSide, tip, ...keel],
    shade: [base, ...shadeSide, tip, ...keel],
    end: [...left.slice(5), tip, ...right.slice(5).reverse()],
  };
}

function paintFinger(L: WetLayer, f: Finger, s: Surface, azOut: number, c: Greens, fk: number, rimK: number): void {
  const shape = fingerShape({ x: s.x, y: s.y }, azOut + f.turn, f.pitch, f.len * lerp(0.25, 1, fk) * rimK, f.wid * lerp(0.55, 1, fk));
  const dark = (1 - s.lit) * 0.32 + f.tone * 0.14;
  const base = mix(mix(mix(c.pale, c.leaf, 0.5 + f.tone * 0.3), '#b0b878', f.tone > 0.7 ? 0.28 : 0), c.deep, dark);
  const a = Math.min(1, fk * 3);
  L.fill(shape.outline, base, 0.9 * a);
  L.fill(shape.lit, lighten(base, 0.3), 0.42 * a);
  L.fill(shape.shade, c.deep, (0.3 + 0.2 * (1 - s.lit)) * a);
  if (f.tip > 0.08) L.fill(shape.end, TIP, 0.34 * f.tip * a);
}

/** The ground-plane azimuth of the way out from the crown at (a, b). */
const outward = (l: Lobe, a: number, b: number): number => Math.atan2(b * l.rd, a * l.rx);

/** The leaf body and its fleshy fingers, one wet layer: the cushion before it flowers. */
export function lobeBody(
  p: Painter,
  rng: Rng,
  l: Lobe,
  k: number,
  fingers: readonly Finger[],
  c: Greens,
  o: { opacity: number; cover: number },
  flowers: readonly Bloomlet[] = [],
  g = 1,
): Pt[] {
  void rng;
  const outline = silhouette(l, k);
  const area = boundsOf(outline, 9);
  const L = p.layer(area);
  const mid = centroid(outline);
  L.fill(scaleAbout(outline, mid, 0.62), mix(c.leaf, c.pale, 0.2), 0.24 * smooth((k - 0.15) / 0.4));
  const drawn = fingers
    .map((f) => ({ f, s: surface(l, k, f.a, f.b), fk: smooth((k - f.start) / 0.22) }))
    .filter((q) => visible(q.fk))
    .sort((x, y) => x.s.y - y.s.y);
  for (const { f, s, fk } of drawn) paintFinger(L, f, s, outward(l, f.a, f.b), c, fk, lerp(0.7, 1, s.rim ** 1.5) * (1 - o.cover * 0.1));
  for (const f of flowers) {
    const open = openness(g, f.open);
    if (!visible(open)) continue;
    const s = surface(l, k, f.a, f.b);
    if (s.face < 0.05) continue;
    const r = f.r * lerp(0.5, 1, open);
    L.fill(ellipse({ x: s.x + r * 0.25, y: s.y + r * 0.1 }, r * 0.95, r * 0.42), mix(c.deep, '#4b4a6a', 0.35), 0.13 * open);
  }
  L.dry({ opacity: o.opacity, edge: 0.3, edgeWidth: 0.4, sharpness: 0.55, centreLift: 0.12, granulation: 0.25, flow: 0.5, flowScale: 3, darken: 0.22, blend: 'source-over' });
  return outline;
}

// ---------------------------------------------------------------------------------------------
// daisies

export interface Bloomlet {
  a: number;
  b: number;
  r: number;
  rot: number;
  rays: number;
  /** per-ray length jitter, 0..1 */
  tips: readonly number[];
  jit: number;
  /** growth at which it starts to open, and finishes */
  open: readonly [number, number];
  /** 0 seen edge on … 1 facing the viewer */
  tilt: number;
  /** lean of its axis from upright, radians */
  lean: number;
  /** how far it ever opens: some stay half open */
  maxOpen: number;
  key: string;
}

export interface Colourway {
  shade: Pigment;
  mid: Pigment;
  pale: Pigment;
  eye: Pigment;
  bud: Pigment;
}

/** Tone for a shading value v (0 deep fold … 1 sunlit): shade → mid → pale. */
export const toneAt = (c: Colourway, v: number): Pigment => (v < 0.5 ? mix(c.shade, c.mid, v / 0.5) : mix(c.mid, c.pale, (v - 0.5) / 0.5));

const TAU = Math.PI * 2;

/** Colour stops on a gradient (a test canvas has none: the last colour then). */
function ramp(g: CanvasGradient | undefined, stops: readonly (readonly [number, Pigment])[], alpha: number, last: Pigment): CanvasGradient | string {
  if (!g) return rgba(last, alpha);
  for (const [at, colour] of stops) g.addColorStop(at, rgba(colour, alpha));
  return g;
}

interface Look {
  centre: Pigment;
  ring: Pigment;
  tip: Pigment;
  under: Pigment;
}

function starPath(ctx: Ctx2D, f: Bloomlet, size: number, inner: number, phase: number): void {
  const n = f.rays;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const t = f.rot + phase + (i / n) * TAU;
    const rt = size * (0.84 + 0.16 * (f.tips[i % f.tips.length] ?? 0.5));
    const rn = size * inner * (0.86 + 0.2 * (f.tips[(i + 3) % f.tips.length] ?? 0.5));
    const half = Math.PI / n;
    const tn = t + half;
    const sh = rt * 0.88;
    if (i === 0) ctx.moveTo(Math.cos(t - half * 0.34) * sh, Math.sin(t - half * 0.34) * sh);
    else ctx.lineTo(Math.cos(t - half * 0.34) * sh, Math.sin(t - half * 0.34) * sh);
    ctx.lineTo(Math.cos(t) * rt, Math.sin(t) * rt);
    ctx.lineTo(Math.cos(t + half * 0.34) * sh, Math.sin(t + half * 0.34) * sh);
    ctx.lineTo(Math.cos(tn) * rn, Math.sin(tn) * rn);
  }
  ctx.closePath();
}

/** A daisy facing up: many thin rays, pale round the eye and graded to the magenta tips. */
function faceDaisy(L: WetLayer, f: Bloomlet, at: Pt, size: number, e: number, squash: number, look: Look, alpha: number, eye: Pigment): void {
  const ctx = L.ctx;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(f.lean * 0.5);
  ctx.scale(1, squash);
  const inner = lerp(0.8, 0.42, e);
  const grad = ramp(ctx.createRadialGradient(0, 0, 0, 0, 0, size), [[0, look.centre], [0.3, look.ring], [0.68, mix(look.ring, look.tip, 0.7)], [1, look.tip]], alpha, look.tip);
  starPath(ctx, f, size, inner, 0);
  ctx.fillStyle = grad;
  ctx.fill();
  if (e > 0.35) {
    starPath(ctx, f, size * 0.66, 0.4, Math.PI / f.rays);
    ctx.fillStyle = rgba(lighten(look.ring, 0.25), 0.5 * alpha * smooth((e - 0.35) / 0.4));
    ctx.fill();
  }
  ctx.fillStyle = rgba(look.under, 0.2 * alpha * e);
  ctx.beginPath();
  ctx.ellipse(size * 0.18, size * 0.22, size * 0.8, size * 0.5, 0.5, 0, Math.PI);
  ctx.fill();
  const er = size * lerp(0.1, 0.2, e);
  ctx.fillStyle = rgba(eye, 0.95 * alpha * smooth(e * 1.5));
  ctx.beginPath();
  ctx.arc(0, 0, er, 0, TAU);
  ctx.fill();
  ctx.fillStyle = rgba('#c88a2c', 0.7 * alpha * smooth((e - 0.3) * 2));
  ctx.beginPath();
  ctx.arc(size * 0.02, size * 0.02, er * 0.45, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** A daisy seen edge on: a fan of thin rays standing up from a small yellow cup. */
function sideDaisy(L: WetLayer, f: Bloomlet, at: Pt, size: number, e: number, look: Look, alpha: number, eye: Pigment): void {
  const ctx = L.ctx;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(f.lean);
  const grad = ramp(ctx.createLinearGradient(0, 0, 0, -size), [[0, look.ring], [0.45, mix(look.ring, look.tip, 0.6)], [1, look.tip]], alpha, look.tip);
  const m = 7;
  const spread = lerp(0.5, 1.15, e);
  ctx.fillStyle = grad;
  for (let i = 0; i < m; i++) {
    const u = i / (m - 1) - 0.5;
    const t = -Math.PI / 2 + u * 2 * spread;
    const len = size * (0.5 + 0.3 * (f.tips[i % f.tips.length] ?? 0.5)) * (1 - 0.25 * Math.abs(u));
    const w = size * 0.2;
    ctx.beginPath();
    ctx.moveTo(-Math.sin(t) * w * 0.5, Math.cos(t) * w * 0.5);
    ctx.lineTo(Math.cos(t) * len, Math.sin(t) * len);
    ctx.lineTo(Math.sin(t) * w * 0.5, -Math.cos(t) * w * 0.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = rgba(mix(eye, look.under, 0.25), 0.9 * alpha);
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.2, size * 0.12, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** One lobe's daisies in three glazes: neighbours go to different layers, so overlaps darken. */
export function lobeFlowers(p: Painter, rng: Rng, l: Lobe, k: number, outline: readonly Pt[], flowers: readonly Bloomlet[], g: number, c: Colourway, o: { wash: number; opacity: number }): void {
  void rng;
  const live = flowers.filter((f) => visible(openness(g, f.open)));
  if (!live.length) return;
  const area = boundsOf(outline, 7);
  const sorted = live
    .map((f) => ({ f, s: surface(l, k, f.a, f.b), open: openness(g, f.open) * f.maxOpen }))
    .filter((q) => q.s.face > 0.05)
    .sort((x, y) => x.s.y - y.s.y);
  const layers = [p.layer(area), p.layer(area), p.layer(area)];
  sorted.forEach(({ f, s, open }, i) => {
    const L = layers[i % 3]!;
    const v = clamp01(0.14 + 0.72 * s.lit - 0.3 * s.rim ** 3 + 0.3 * bloomShift(l, f.a, f.b) + f.jit);
    const size = f.r * lerp(0.42, 1, open);
    const tip = toneAt(c, 0.18 + 0.5 * v);
    const look: Look = {
      centre: mix('#fff3e6', c.pale, 0.35),
      ring: mix(c.pale, '#fff0f4', 0.35 * v),
      tip: mix(mix(mix(c.bud, tip, 0.45 + 0.55 * open), c.mid, 0.25), c.pale, 0.1),
      under: c.shade,
    };
    const at = { x: s.x, y: s.y - f.r * 0.45 };
    const alpha = Math.min(1, open * 3) * o.opacity;
    const squash = lerp(0.3, 1, f.tilt) * (0.5 + 0.5 * s.face);
    if (f.tilt < 0.22) sideDaisy(L, f, at, size * 0.95, open, look, alpha, c.eye);
    else faceDaisy(L, f, at, size, open, squash, look, alpha, c.eye);
  });
  for (const L of layers) L.dry({ opacity: 0.95, edge: 0.24, edgeWidth: 0.3, sharpness: 0.5, centreLift: 0.06, granulation: 0.06, flow: 0.55, flowScale: 3, darken: 0.18, blend: 'source-over' });
}

/** Fingers trailing over the rim in front of the flowers, in uneven tongues, all lobes in one layer. */
export function spill(p: Painter, rng: Rng, lobes: readonly { l: Lobe; k: number }[], fs: readonly RimFinger[], g: number, c: Greens): void {
  void rng;
  const live = fs
    .map((f) => {
      const { l, k } = lobes[f.lobe]!;
      return { f, l, s: surface(l, k, f.a, f.b), fk: k < 0.02 ? 0 : smooth((g - f.start) / 0.25) };
    })
    .filter((q) => visible(q.fk))
    .sort((x, y) => x.s.y - y.s.y);
  if (!live.length) return;
  const area = boundsOf(live.map((q) => q.s), 12);
  const L = p.layer(area);
  for (const { f, l, s, fk } of live) paintFinger(L, f, s, outward(l, f.a, f.b), c, fk, 1);
  L.dry({ opacity: 0.9, edge: 0.4, edgeWidth: 0.35, sharpness: 0.6, centreLift: 0.12, granulation: 0.25, flow: 0.45, flowScale: 3, darken: 0.25, blend: 'source-over' });
}
