/**
 * The dandelion's marks (docs/systems/plants-species-a.md): back-toothed leaves, heads of strap
 * florets over thrown-back bracts, the closed bud, and the seed clock.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, lighten, mix, ribbon, shade, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, ease, lerp, smooth, visible } from './small-growth';
import { lerpAngle, projectDir, type FlowerView } from './small-structure';
import { castOn, curve } from './wildflower-paint';

/**
 * Half a runcinate leaf: a narrow winged stalk, then lobes whose points hook back toward the
 * base, growing toward a broad arrowhead at the tip.
 */
export function dandelionLeaf(rng: Rng, teeth: number): [number, number][] {
  const out: [number, number][] = [[0, 0.05], [0.1, 0.045], [0.2, 0.055]];
  const from = 0.24;
  const span = (0.76 - from) / teeth;
  for (let i = 0; i < teeth; i++) {
    const s = from + i * span;
    const v = lerp(0.2, 0.44, (i + 0.6) / teeth) * rng.range(0.85, 1.12);
    out.push([s, 0.08], [s - 0.035, v * 0.6], [s - 0.055, v], [s + span * 0.3, v * 0.72], [s + span * 0.52, v * 0.56], [s + span * 0.6, v * 0.64], [s + span * 0.86, 0.13]);
  }
  out.push([0.77, 0.12], [0.735, 0.32], [0.715, 0.48], [0.8, 0.4], [0.88, 0.28], [0.95, 0.13], [1, 0]);
  return out;
}

const GREEN = mix(PIGMENTS.sage, PIGMENTS.olive, 0.15);

export interface DandelionHead {
  c: Pt;
  view: FlowerView;
  size: number;
  open: number;
  rings: readonly (readonly { a: number; len: number }[])[];
  gold: Pigment;
}

function bracts(L: WetLayer, h: { c: Pt; view: FlowerView; size: number }, open: number, a: number) {
  const back = h.view.roll + Math.PI;
  for (let j = 0; j < 9; j++) {
    const t = (j / 8) * 2 - 1;
    const d = back + t * lerp(0.9, 1.75, open);
    const l = h.size * (0.62 - 0.1 * Math.abs(t));
    const mid = { x: h.c.x + Math.cos(d) * l * 0.55, y: h.c.y + Math.sin(d) * l * 0.55 };
    const tip = { x: h.c.x + Math.cos(lerpAngle(d, back, 0.45)) * l, y: h.c.y + Math.sin(lerpAngle(d, back, 0.45)) * l };
    L.fill(ribbon(curve([h.c, mid, tip], 3), (q) => h.size * 0.085 * (1 - q * 0.9)), j % 2 ? shade(GREEN, 0.25) : mix(GREEN, '#b8c46a', 0.25), a);
  }
}

export function dandelionHead(L: WetLayer, rng: Rng, h: DandelionHead): void {
  const o = clamp01(h.open);
  const a = smooth(o / 0.22);
  if (!visible(a)) return;
  const up = { x: Math.cos(h.view.roll), y: Math.sin(h.view.roll) };
  const z = h.size * lerp(0.55, 1, smooth(o / 0.6));
  bracts(L, { ...h, size: z }, o, a);
  const tones = [mix(lighten(h.gold, 0.2), '#fbe25a', 0.6), mix(h.gold, '#f9d53a', 0.55), mix(h.gold, '#f3b81f', 0.4), mix(h.gold, PIGMENTS.vermilion, 0.13)];
  const deep = mix(shade(h.gold, 0.3), '#a85f18', 0.45);
  // the plan's three rings, and a tuft still curled in the middle
  const rings = [...h.rings, h.rings[2]!.map((f, i) => ({ a: f.a + 0.23, len: f.len * (0.5 + 0.12 * (i % 3)) }))];
  rings.forEach((ring, ri) => {
    const k = smooth(ease(o, ri * 0.1, 0.68 + ri * 0.1));
    if (!visible(k)) return;
    // each ring stands higher on the cushion than the one outside it
    const lift = z * [0, 0.09, 0.18, 0.24][ri]! * lerp(1.7, 1.05 - 0.55 * h.view.tilt, k);
    const c = { x: h.c.x + up.x * lift, y: h.c.y + up.y * lift };
    const order = ring.map((f, i) => ({ f, i })).sort((p, q) => Math.sin(p.f.a) - Math.sin(q.f.a));
    for (const { f, i } of order) {
      const d = projectDir(f.a, h.view);
      const reach = Math.hypot(d.x, d.y);
      const shut = h.view.roll + Math.cos(f.a) * 0.3;
      const ang = lerpAngle(shut, Math.atan2(d.y, d.x), k);
      const len = z * f.len * 1.02 * lerp(0.5, lerp(0.3, 1, reach), k);
      const w = z * (ri === 3 ? 0.055 : 0.082) * lerp(0.7, 1, k);
      const [cx, sy] = [Math.cos(ang), Math.sin(ang)];
      const r = rng.fork(`floret-${ri}-${i}`);
      const bow = r.range(-0.07, 0.07);
      const m = (u: number, v: number): Pt => ({ x: c.x + cx * u * len - sy * (v * w + bow * u * u * len), y: c.y + sy * u * len + cx * (v * w + bow * u * u * len) });
      // a strap with a square tip cut into small teeth
      const strap = [m(0.08, -0.5), m(0.55, -0.95), m(0.96, -0.9), m(0.95, -0.55), m(1, -0.35), m(0.96, -0.05), m(1.01, 0.2), m(0.95, 0.5), m(0.97, 0.9), m(0.55, 0.95), m(0.08, 0.5)];
      castOn(L, strap, z * 0.06, a * k, '#7d4a12');
      const away = clamp01(0.5 + 0.5 * (cx * 0.55 + sy * 0.8));
      L.fill(strap, jitter(mix(tones[ri]!, deep, 0.5 * away * away), r, 0.03), a);
      L.fill([m(0.1, 0), m(0.6, 0.12), m(0.96, 0.2), m(0.97, 0.88), m(0.55, 0.92), m(0.1, 0.45)], deep, 0.24 * a);
      L.fill([m(0.06, -0.5), m(0.42, -0.7), m(0.5, 0), m(0.42, 0.7), m(0.06, 0.5)], deep, 0.3 * a);
      if (ri > 0 && i % 2 === 0) L.fill(ribbon([m(0.5, 0), m(0.8, -0.3), m(0.9, -1)], () => z * 0.012), mix(h.gold, '#8a4a10', 0.4), 0.7 * a * k);
    }
  });
}

/** The closed head: a green barrel of overlapping bracts with a tuft at its mouth. */
export function dandelionBud(L: WetLayer, o: { at: Pt; angle: number; size: number; tuft: Pigment; show: number; alpha: number }): void {
  const a = clamp01(o.alpha);
  if (!visible(a) || o.size < 0.2) return;
  const [cx, sy] = [Math.cos(o.angle), Math.sin(o.angle)];
  const l = o.size;
  const m = (u: number, v: number): Pt => ({ x: o.at.x + (cx * u - sy * v * 0.62) * l, y: o.at.y + (sy * u + cx * v * 0.62) * l });
  for (let i = 0; i < 7; i++) {
    const t = (i / 6) * 2 - 1;
    L.fill(ribbon([m(0.6, t * 0.24), m(0.9, t * 0.3), m(0.98 + 0.16 * o.show * (1 - t * t * 0.5), t * 0.34)], () => l * 0.045), i % 2 ? shade(o.tuft, 0.18) : o.tuft, a * smooth(o.show * 2));
  }
  L.fill(curve([m(0, 0.3), m(0.3, 0.5), m(0.66, 0.44), m(0.92, 0.24), m(0.92, -0.24), m(0.66, -0.44), m(0.3, -0.5), m(0, -0.3)], 3), GREEN, a);
  for (const v of [-0.34, -0.12, 0.12, 0.34]) {
    L.fill(ribbon(curve([m(0.04, v * 0.8), m(0.45, v * 1.2), m(0.96, v * 0.72)], 3), (q) => l * 0.075 * (1 - 0.75 * q)), v > 0 ? shade(GREEN, 0.3) : mix(GREEN, '#c4cf78', 0.4), 0.75 * a);
  }
  for (const s of [-1, 1]) L.fill(ribbon(curve([m(0.06, s * 0.3), m(0.02, s * 0.62), m(-0.22, s * 0.7)], 3), (q) => l * 0.06 * (1 - q * 0.9)), s > 0 ? shade(GREEN, 0.3) : GREEN, a);
}

export interface Silk {
  u: number;
  h: number;
  z: number;
  len: number;
}

const RAY = '#fffdf4';
const RAY_SHADE = '#9a96ad';

/** The seed clock: each fruit on its beak under a parachute, round a bare pale cushion. */
export function dandelionClock(L: WetLayer, rng: Rng, o: { c: Pt; size: number; open: number; silk: readonly Silk[]; view: FlowerView }): void {
  const k = clamp01(o.open);
  const a = smooth(k / 0.3);
  if (!visible(a)) return;
  const R = o.size * 1.4 * lerp(0.4, 1, k);
  const { c } = o;
  bracts(L, { c, view: o.view, size: o.size * 0.8 }, 1, a);
  const ball = (q: number, dx = 0, dy = 0): Pt[] => Array.from({ length: 20 }, (_, i) => ({ x: c.x + dx + Math.cos((i / 20) * Math.PI * 2) * R * q, y: c.y + dy + Math.sin((i / 20) * Math.PI * 2) * R * q }));
  L.fill(ball(0.94), '#dcd8e2', 0.12 * a);
  L.fill(ball(0.88, R * 0.03, R * 0.04), '#cfcad9', 0.12 * a);
  L.fill(ball(0.66, R * 0.17, R * 0.2), RAY_SHADE, 0.07 * a);
  L.fill(ball(0.6, -R * 0.22, -R * 0.24), RAY, 0.16 * a);
  // the plan's silks, and more between them, so the ball is evenly full
  const more: Silk[] = Array.from({ length: 44 }, (_, i) => {
    const h = 1 - (2 * (i + 0.5)) / 44;
    const t = i * 2.39996;
    const ring = Math.sqrt(1 - h * h);
    return { u: Math.cos(t) * ring, h, z: Math.sin(t) * ring, len: 0.98 };
  });
  const all = [...o.silk.map((s) => ({ ...s, len: lerp(s.len, 1, 0.6) })), ...more].map((s, i) => ({ s, i })).sort((p, q) => p.s.z - q.s.z);
  for (const { s, i } of all) {
    const r = rng.fork(`silk-${i}`);
    const grown = smooth(ease(k, (i % 7) * 0.04, 0.6 + (i % 7) * 0.05));
    if (!visible(grown)) continue;
    const front = 0.5 + 0.5 * s.z;
    const len = R * 0.8 * s.len * grown;
    const at = (q: number): Pt => ({ x: c.x + s.u * len * q, y: c.y - s.h * len * q });
    const end = at(1);
    L.fill(ribbon([at(0.3), end], () => 0.04), RAY_SHADE, (0.18 + 0.34 * front) * a);
    L.fill(ribbon([at(0.13), at(0.22), at(0.33)], (q) => R * 0.022 * (1 - 0.6 * q)), mix(PIGMENTS.wood, PIGMENTS.sumi, 0.2), (0.35 + 0.5 * front) * a);
    // a parachute: seen edge-on at the rim, as a full star where it faces us
    const out = Math.atan2(-s.h, s.u);
    const flat = Math.hypot(s.u, s.h);
    for (let t = 0; t < 10; t++) {
      const b = (t / 10) * Math.PI * 2 + r.range(-0.14, 0.14);
      const across = Math.sin(b) * 0.2;
      const along = 0.15 * flat + Math.cos(b) * (0.05 * flat + 0.2 * (1 - flat));
      const tip = { x: end.x + (Math.cos(out) * along - Math.sin(out) * across) * R * grown, y: end.y + (Math.sin(out) * along + Math.cos(out) * across) * R * grown };
      const dark = t % 5 === 1;
      L.fill(ribbon([end, tip], (q) => 0.042 * (1 - 0.5 * q)), dark ? RAY_SHADE : RAY, (dark ? 0.5 : 0.45 + 0.4 * front) * a);
    }
    L.fill(ribbon([at(0.97), at(1.02)], () => 0.07), RAY_SHADE, 0.6 * front * a);
  }
  L.fill(ball(0.13), mix(PIGMENTS.woodLight, PIGMENTS.sageLight, 0.4), a);
  L.fill(ball(0.08, -R * 0.03, -R * 0.03), '#efe6cc', 0.8 * a);
}

