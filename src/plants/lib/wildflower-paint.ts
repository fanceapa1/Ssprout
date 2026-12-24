/**
 * Painting helpers of the six first plants (docs/systems/plants-species-a.md › Wildflowers):
 * solid leaves with a lit and a shaded half, stalks, petals and a soft foot. Marks go opaque
 * into one wet layer, back to front, so a leaf hides what is behind it.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, deformPolygon, jitter, mix, ribbon, shade, type Painter, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, lerp, smooth, visible } from './small-growth';
import { LIGHT, shadowSide } from './small-paint';
import { lerpAngle, petalPose, projectDir, type FlowerView } from './small-structure';

const SHADE = mix(PIGMENTS.olive, PIGMENTS.indigo, 0.42);

type UV = readonly [number, number];

/** Catmull-Rom through `pts`, `per` steps a span: the same number of points at every growth. */
export function spline(pts: readonly UV[], per = 4): [number, number][] {
  const out: [number, number][] = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(n - 1, i + 2)]!;
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push([pts[n - 1]![0], pts[n - 1]![1]]);
  return out;
}

export const curve = (pts: readonly Pt[], per = 4): Pt[] => spline(pts.map((q) => [q.x, q.y] as const), per).map(([x, y]) => ({ x, y }));

/** One half of a leaf from base to tip: `u` along the midrib, `v` out from it (0.5 = the full half width). */
export function leafForm(half: readonly UV[], o: { teeth?: number; depth?: number; round?: boolean; from?: number } = {}): UV[] {
  const line = spline(half, 6);
  const n = o.teeth ?? 0;
  if (!n) return line;
  const depth = o.depth ?? 0.05;
  const from = o.from ?? 0.15;
  const at = (s: number): { p: UV; n: UV } => {
    const x = clamp01(s) * (line.length - 1);
    const i = Math.min(line.length - 2, Math.floor(x));
    const [a, b] = [line[i]!, line[i + 1]!];
    const d: UV = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(d[0], d[1]) || 1;
    return { p: [a[0] + d[0] * (x - i), a[1] + d[1] * (x - i)], n: [-d[1] / l, d[0] / l] };
  };
  const out: UV[] = [];
  for (let i = 0; i < 6; i++) out.push(at((from * i) / 6).p);
  const push = (s: number, k: number) => {
    const q = at(s);
    const e = depth * k * Math.min(1, (1 - s) * 5);
    out.push([q.p[0] + q.n[0] * e, q.p[1] + q.n[1] * e]);
  };
  for (let i = 0; i < n; i++) {
    const s = (f: number) => from + ((1 - from) * (i + f)) / n;
    push(s(0), 0);
    if (o.round) for (const [f, k] of [[0.25, 0.8], [0.55, 1], [0.82, 0.7]] as const) push(s(f), k);
    else for (const [f, k] of [[0.4, 0.5], [0.85, 1]] as const) push(s(f), k);
  }
  out.push([half[half.length - 1]![0], half[half.length - 1]![1]]);
  return out;
}

export interface BladePose {
  at: Pt;
  angle: number;
  length: number;
  width: number;
  curve?: number;
  /** width of the lit and of the shaded half (1 = flat; less = turned or folded away) */
  lit?: number;
  dark?: number;
}

export interface Blade {
  /** a point of the leaf: `u` along the midrib, `v` toward the shaded side */
  point(u: number, v: number): Pt;
  /** the whole outline, or one half (−1 lit, 1 shaded), scaled about the base along `ku` and toward the midrib by `kv` */
  outline(side?: -1 | 1, ku?: number, kv?: number): Pt[];
  width: number;
  length: number;
}

export function blade(form: readonly UV[], o: BladePose): Blade {
  const c = o.curve ?? 0;
  const side = shadowSide(o.angle + c * 0.7);
  const cos = Math.cos(o.angle);
  const sin = Math.sin(o.angle);
  const lit = o.lit ?? 1;
  const dark = o.dark ?? 1;
  const point = (u: number, v: number): Pt => {
    const b = u > 0 ? c * (u * u * 0.7 + Math.sin(Math.PI * Math.min(1, u)) * 0.15) : c * 0.47 * u;
    const slope = u > 0 ? c * (1.4 * u + 0.47 * Math.cos(Math.PI * Math.min(1, u))) : c * 0.47;
    const h = 1 / Math.hypot(1, slope);
    const w = v * (v < 0 ? lit : dark) * side * o.width;
    const along = u * o.length - slope * h * w;
    const across = b * o.length + h * w;
    return { x: o.at.x + cos * along - sin * across, y: o.at.y + sin * along + cos * across };
  };
  return bladeOf(form, point, o.length, o.width);
}

function bladeOf(form: readonly UV[], point: Blade['point'], length: number, width: number): Blade {
  const half = (s: -1 | 1, ku: number, kv: number) => form.map(([u, v]) => point(u * ku, s * v * kv));
  return {
    point,
    width,
    length,
    outline: (s, ku = 1, kv = 1) => (s ? [...half(s, ku, kv), point(ku * 0.5, 0), point(0, 0)] : [...half(-1, ku, kv), ...half(1, ku, kv).reverse()]),
  };
}

/** A blade placed by a map from leaf space (as `petalMap`): a leaflet seen in perspective. */
export function mappedBlade(form: readonly UV[], map: (u: number, v: number) => Pt, length: number, width: number): Blade {
  const [m, e] = [map(0.5, 0), map(0.5, 0.5)];
  const side = Math.cos(LIGHT) * (e.x - m.x) + Math.sin(LIGHT) * (e.y - m.y) > 0 ? -1 : 1;
  const k = (side * width) / Math.max(1e-6, length);
  return bladeOf(form, (u, v) => map(u, v * k), length, width);
}

export interface LeafTones {
  lit: Pigment;
  body: Pigment;
  deep: Pigment;
  /** lifted midrib and veins */
  vein: Pigment;
}

/** Tones of a green: warmer in the light, cooler and darker away from it. */
export function leafTones(green: Pigment, o: { warm?: number; cool?: number } = {}): LeafTones {
  return {
    lit: mix(green, '#c9cf6e', o.warm ?? 0.42),
    body: green,
    deep: mix(shade(green, 0.3), '#27493f', o.cool ?? 0.5),
    vein: mix(green, '#eef0c4', 0.62),
  };
}

/** Marks that only land on paint already in the layer: shade cast on what lies behind. */
export function atop(L: WetLayer, draw: () => void): void {
  const prev = L.ctx.globalCompositeOperation;
  L.ctx.globalCompositeOperation = 'source-atop';
  draw();
  L.ctx.globalCompositeOperation = prev;
}

const moved = (poly: readonly Pt[], dx: number, dy: number) => poly.map((q) => ({ x: q.x + dx, y: q.y + dy }));

/** Shade a shape casts on what is behind it, down and to the right. */
export function castOn(L: WetLayer, poly: readonly Pt[], reach: number, a: number, pigment: Pigment = SHADE): void {
  atop(L, () => {
    L.fill(moved(poly, reach * 0.8, reach), pigment, 0.2 * a);
    L.fill(moved(poly, reach * 0.4, reach * 0.5), pigment, 0.26 * a);
  });
}

export interface LeafStyle {
  /** 0..1, how much of the leaf is there */
  alpha?: number;
  /** side veins a half */
  veins?: number;
  /** how far a vein runs forward on its way to the margin (fraction of the length) */
  sweep?: number;
  /** where the veins start and end along the midrib */
  veinSpan?: readonly [number, number];
  midrib?: number;
  /** a pale mark across the blade (clover), drawn under the veins */
  mark?: { poly: readonly UV[]; pigment: Pigment; alpha: number };
  /** a margin turned over, showing the paler underside */
  curl?: number;
  cast?: number;
}

/** Half width of a form at `u` (the outermost margin point near it). */
function halfAt(form: readonly UV[], u: number): number {
  let best = 0;
  for (let i = 1; i < form.length; i++) {
    const [a, b] = [form[i - 1]!, form[i]!];
    if (Math.min(a[0], b[0]) <= u && Math.max(a[0], b[0]) >= u) best = Math.max(best, lerp(a[1], b[1], b[0] === a[0] ? 0 : (u - a[0]) / (b[0] - a[0])));
  }
  return best;
}

export function paintBlade(L: WetLayer, rng: Rng, form: readonly UV[], pose: BladePose | Blade, t: LeafTones, o: LeafStyle = {}): void {
  const a = clamp01(o.alpha ?? 1);
  if (pose.length < 0.25 || pose.width < 0.1 || !visible(a)) return;
  const g = 'point' in pose ? pose : blade(form, pose);
  const loose = (poly: Pt[], v = 0.02) => deformPolygon(poly, rng, { depth: 1, variance: v });
  const whole = g.outline();
  castOn(L, whole, (o.cast ?? 0.09) * Math.min(pose.width, 9), a);
  L.fill(whole, jitter(t.body, rng, 0.02), a);
  L.fill(loose(g.outline(-1), 0.03), t.lit, 0.5 * a);
  L.fill(loose(g.outline(-1, 0.94, 0.72), 0.1), mix(t.lit, t.vein, 0.35), 0.24 * a);
  L.fill(g.outline(1), t.deep, 0.34 * a);
  L.fill(loose(g.outline(1, 0.9, 0.7), 0.09), t.deep, 0.24 * a);
  // the wash pools at the base and runs out toward the tip
  L.fill(loose(g.outline(undefined, 0.62, 0.8), 0.06), t.deep, 0.13 * a);
  L.fill(loose(g.outline(undefined, 0.36, 0.55), 0.06), t.deep, 0.2 * a);
  if (o.mark) L.fill(loose(o.mark.poly.map(([u, v]) => g.point(u, v)), 0.05), o.mark.pigment, o.mark.alpha * a);
  const n = o.veins ?? 0;
  const [from, to] = o.veinSpan ?? [0.08, 0.72];
  const sweep = o.sweep ?? 0.24;
  const w = Math.min(0.42, pose.width * 0.032);
  for (let i = 0; i < n; i++) {
    const u0 = lerp(from, to, n === 1 ? 0.4 : i / (n - 1)) + rng.range(-0.02, 0.02);
    const u1 = Math.min(0.96, u0 + sweep * (1 - 0.35 * u0));
    const reach = halfAt(form, u1) * rng.range(0.78, 0.92);
    for (const s of [-1, 1] as const) {
      const line = curve([g.point(u0, 0), g.point(lerp(u0, u1, 0.4), s * reach * 0.52), g.point(u1, s * reach)], 3);
      const thin = (q: number) => w * (1 - 0.75 * q);
      if (s < 0) L.fill(ribbon(line, thin), t.deep, 0.3 * a);
      else L.fill(ribbon(line, thin), t.lit, 0.42 * a);
    }
  }
  if (o.midrib !== 0) {
    const m = pose.width * 0.024 * (o.midrib ?? 1);
    const us = [0, 0.2, 0.4, 0.6, 0.8, 0.93];
    L.fill(ribbon(us.map((u) => g.point(u, 0.05)), (q) => m * (1 - 0.7 * q)), t.deep, 0.4 * a);
    L.fill(ribbon(us.map((u) => g.point(u, 0.012)), (q) => m * (1 - 0.8 * q)), t.vein, 0.62 * a);
  }
  if (o.curl) {
    const s = rng.chance(0.6) ? -1 : 1;
    const us = [0.22, 0.34, 0.46, 0.58, 0.7, 0.82];
    const lip = us.map((u, i) => g.point(u, s * halfAt(form, u) * (1 - o.curl! * Math.sin((Math.PI * i) / 5))));
    const rim = us.map((u) => g.point(u, s * halfAt(form, u) * 1.01));
    L.fill(ribbon(lip, () => pose.width * 0.03), t.deep, 0.4 * a);
    L.fill([...rim, ...lip.reverse()], mix(t.vein, '#a9b59a', 0.5), 0.85 * a);
  }
  // pigment gathered along the lower margin as the wash dried
  const rim = form.filter((_, i) => i > 1).map(([u, v]) => g.point(u, v * 0.985));
  L.fill(ribbon(rim, (q) => Math.min(0.3, pose.width * 0.03) * Math.sin(Math.PI * Math.min(1, q * 1.05))), t.deep, 0.5 * a);
}

/** A stalk: a solid ribbon with a shaded and a lit edge; `width` in design units. */
export function paintStalk(L: WetLayer, pts: readonly Pt[], width: number, t: { lit: Pigment; body: Pigment; deep: Pigment }, o: { alpha?: number; tip?: number; foot?: number } = {}): void {
  const a = clamp01(o.alpha ?? 1);
  if (pts.length < 2 || !visible(a) || width < 0.05) return;
  const line = curve(pts, 3);
  const end = o.tip ?? 0.7;
  const hw = (q: number) => (width / 2) * lerp(1, end, q) * (1 + (o.foot ?? 0.25) * Math.max(0, 1 - q * 6));
  castOn(L, ribbon(line, hw), width * 0.7, a * 0.8);
  L.fill(ribbon(line, hw), t.body, a);
  // the side the light misses: right of an upright stalk, below a leaning one
  const mid = Math.floor(line.length / 2);
  const s = shadowSide(Math.atan2(line[mid]!.y - line[0]!.y, line[mid]!.x - line[0]!.x));
  L.fill(ribbon(line, (q) => hw(q) * 0.45, (q) => s * hw(q) * 0.55), t.deep, 0.55 * a);
  L.fill(ribbon(line, (q) => hw(q) * 0.3, (q) => -s * hw(q) * 0.6), t.lit, 0.6 * a);
}

export const GREENS = {
  dry: { opacity: 1, edge: 0.3, edgeWidth: 0.35, sharpness: 0.55, centreLift: 0.06, granulation: 0.2, flow: 0.42, flowScale: 5, darken: 0.22, blend: 'source-over' as GlobalCompositeOperation },
};
export const PETALS = {
  dry: { opacity: 1, edge: 0.26, edgeWidth: 0.35, sharpness: 0.55, centreLift: 0.04, granulation: 0.14, flow: 0.3, flowScale: 4, darken: 0.2, blend: 'source-over' as GlobalCompositeOperation },
};

/**
 * A petal of a flower seen in perspective: maps petal space (`u` out from the centre, `v`
 * across, both in petal lengths) to the page, swinging from the closed bud to the open face.
 */
export function petalMap(c: Pt, a: number, view: FlowerView, open: number, length: number, closed = { len: 0.6, wid: 0.6 }): (u: number, v: number) => Pt {
  const pose = petalPose(a, view, open, closed.len);
  const across = projectDir(a + Math.PI / 2, view);
  const k = clamp01(open);
  const ang = lerpAngle(pose.angle + Math.PI / 2, Math.atan2(across.y, across.x), k);
  const wid = lerp(closed.wid, Math.max(0.3, Math.hypot(across.x, across.y)), k) * length;
  const len = pose.len * length;
  const A = { x: Math.cos(pose.angle) * len, y: Math.sin(pose.angle) * len };
  const B = { x: Math.cos(ang) * wid, y: Math.sin(ang) * wid };
  return (u, v) => ({ x: c.x + A.x * u + B.x * v, y: c.y + A.y * u + B.y * v });
}

/** Mirror a half petal into a closed outline through `map`, with a seeded waver. */
export function petalOutline(form: readonly UV[], map: (u: number, v: number) => Pt, o: { ku?: number; kv?: number; bias?: number } = {}): Pt[] {
  const ku = o.ku ?? 1;
  const kv = o.kv ?? 1;
  const b = o.bias ?? 0;
  return [...form.map(([u, v]) => map(u * ku, -v * kv * (1 - b))), ...form.map(([u, v]) => map(u * ku, v * kv * (1 + b))).reverse()];
}

/** The plant's foot: a soft pool of shade with no edge, darkest where the stalks go in. */
export function foot(p: Painter, rng: Rng, o: { rx: number; k: number; x?: number }): void {
  if (!visible(o.k)) return;
  const x = o.x ?? 0;
  const L = p.layer({ x: x - o.rx * 1.2, y: -o.rx * 0.45, w: o.rx * 2.4, h: o.rx * 0.9 });
  const r = rng.fork('foot');
  const n = 11;
  for (let j = 0; j < n; j++) {
    const k = 1 - (j / n) * 0.88;
    const poly: Pt[] = [];
    for (let i = 0; i < 16; i++) {
      const t = (i / 16) * Math.PI * 2;
      const w = k * (1 + r.range(-0.12, 0.12));
      poly.push({ x: x + o.rx * (0.1 * k + Math.cos(t) * w), y: o.rx * (0.02 + Math.sin(t) * 0.19 * w) });
    }
    L.fill(poly, mix(PIGMENTS.olive, PIGMENTS.shadow, 0.4), (0.075 + j * 0.006) * smooth(o.k));
  }
  L.dry({ opacity: 0.5, edge: 0, edgeWidth: 1, sharpness: 0, centreLift: 0, granulation: 0.35, flow: 0.5, flowScale: 9, darken: 0 });
}

/**
 * The pigment settling: a mottled cool wash and a thin warm one over everything painted so far,
 * and only there. It breaks the solid marks up into watercolour.
 */
export function settle(p: Painter, box: { x: number; y: number; w: number; h: number }, o: { shade?: Pigment; glow?: Pigment; amount?: number } = {}): void {
  const k = o.amount ?? 1;
  const poly = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
    { x: box.x + box.w, y: box.y + box.h },
    { x: box.x, y: box.y + box.h },
  ];
  const wash = (pigment: Pigment, alpha: number, flowScale: number, granulation: number) => {
    const L = p.layer(box);
    L.fill(poly, pigment, 0.5);
    L.dry({ opacity: alpha * k, edge: 0, edgeWidth: 1, sharpness: 0, centreLift: 0, granulation, flow: 1.15, flowScale, darken: 0, blend: 'source-atop' });
  };
  wash(o.shade ?? '#2c4a5c', 0.3, 5, 1);
  wash(o.glow ?? '#ffefa8', 0.2, 6, 0.5);
}
