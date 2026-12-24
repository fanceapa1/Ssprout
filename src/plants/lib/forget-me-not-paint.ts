/**
 * Forget-me-not's marks (docs/systems/plants-species-a.md): blunt narrow leaves, flat flowers of
 * five round lobes with a yellow eye in a white star, and pink buds packed in the curled tip.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, lighten, mix, ribbon, shade, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, lerp, smooth, visible } from './small-growth';
import { projectDir, type FlowerView, type PetalPlan } from './small-structure';
import { castOn, curve, leafForm, petalMap, petalOutline } from './wildflower-paint';

export const FORGET_LEAF = leafForm([[0, 0.14], [0.16, 0.24], [0.42, 0.44], [0.66, 0.5], [0.86, 0.36], [0.97, 0.14], [1, 0]]);

const LOBE = leafForm([[0, 0.1], [0.24, 0.2], [0.5, 0.42], [0.76, 0.46], [0.94, 0.28], [1, 0]]).filter((_, i) => i % 3 === 0);
const GREEN = mix(PIGMENTS.sage, PIGMENTS.olive, 0.2);

const disc = (at: Pt, r: number, v: FlowerView, n = 8): Pt[] =>
  Array.from({ length: n }, (_, i) => {
    const d = projectDir((i / n) * Math.PI * 2, v);
    return { x: at.x + d.x * r, y: at.y + d.y * r };
  });

export interface ForgetFlower {
  c: Pt;
  petals: readonly PetalPlan[];
  view: FlowerView;
  size: number;
  open: number;
  colour: Pigment;
  alpha: number;
}

export function forgetFlower(L: WetLayer, rng: Rng, f: ForgetFlower): void {
  const a = clamp01(f.alpha);
  if (!visible(a) || f.size < 0.15) return;
  const o = clamp01(f.open);
  const lit = mix(lighten(f.colour, 0.36), '#cfe0ff', 0.25);
  const deep = mix(shade(f.colour, 0.36), '#3f4f9e', 0.4);
  const maps = f.petals.map((pl) => petalMap(f.c, pl.a, f.view, o, f.size * pl.len, { len: 0.72, wid: 0.55 }));
  const lobes = f.petals.map((pl, i) => petalOutline(LOBE, (u, v) => maps[i]!(u, v * 0.92 * pl.wid)));
  for (const poly of lobes) castOn(L, poly, f.size * 0.16, a, '#2c3568');
  f.petals.forEach((pl, i) => {
    const m = maps[i]!;
    const sun = 0.5 - 0.5 * Math.sin(pl.a + 0.7);
    L.fill(lobes[i]!, deep, 0.5 * a);
    L.fill(petalOutline(LOBE, (u, v) => m(u, v * 0.92 * pl.wid), { ku: 0.97, kv: 0.92 }), jitter(mix(f.colour, sun > 0.5 ? lit : deep, Math.abs(sun - 0.5) * 0.7), rng.fork(`lobe-${i}`), 0.02), a);
    L.fill([m(0.42, 0.06), m(0.6, 0.3), m(0.86, 0.22), m(0.9, -0.02), m(0.66, 0.02)], lit, 0.55 * a * o);
    L.fill([m(0.1, -0.1), m(0.46, -0.24), m(0.5, 0), m(0.46, 0.18), m(0.1, 0.1)], deep, 0.24 * a * o);
  });
  const e = smooth(o * 1.6 - 0.6) * a;
  if (!visible(e)) return;
  // the honey guide: a white star, the yellow ring and its dark throat
  f.petals.forEach((_, i) => L.fill(ribbon([f.c, maps[i]!(0.4, 0)], (q) => f.size * 0.07 * (1 - q)), PIGMENTS.petalWhite, 0.9 * e));
  L.fill(disc(f.c, f.size * 0.22, f.view), PIGMENTS.petalWhite, 0.75 * e);
  L.fill(disc(f.c, f.size * 0.165, f.view), mix(PIGMENTS.gold, '#f6cf3e', 0.6), e);
  L.fill(disc(f.c, f.size * 0.06, f.view, 6), mix(PIGMENTS.wood, PIGMENTS.gold, 0.3), 0.9 * e);
}

/** A bud: a rounded tip of pink or mauve in a hairy green cup. */
export function forgetBud(L: WetLayer, o: { at: Pt; angle: number; size: number; colour: Pigment; alpha: number }): void {
  const a = clamp01(o.alpha);
  if (!visible(a) || o.size < 0.12) return;
  const [cx, sy] = [Math.cos(o.angle), Math.sin(o.angle)];
  const m = (u: number, v: number): Pt => ({ x: o.at.x + (cx * u - sy * v) * o.size, y: o.at.y + (sy * u + cx * v) * o.size });
  const tip = curve([m(0.3, 0.3), m(0.75, 0.36), m(1.08, 0), m(0.75, -0.36), m(0.3, -0.3)], 3);
  L.fill(tip, o.colour, a);
  L.fill([m(0.3, 0), m(0.75, 0.06), m(1.04, 0.02), m(0.78, 0.35), m(0.3, 0.3)], shade(o.colour, 0.3), 0.5 * a);
  forgetCup(L, o.at, o.angle, o.size, a);
}

export function forgetCup(L: WetLayer, at: Pt, angle: number, size: number, a: number): void {
  for (const [t, k] of [[-0.5, 1], [0.5, 0.95], [0, 1.05]] as const) {
    const d = angle + t;
    const tip = { x: at.x + Math.cos(d) * size * 0.7 * k, y: at.y + Math.sin(d) * size * 0.7 * k };
    L.fill(ribbon([at, { x: lerp(at.x, tip.x, 0.5), y: lerp(at.y, tip.y, 0.5) }, tip], (q) => size * 0.17 * Math.sin(Math.PI * Math.min(1, 0.35 + q * 0.65)) + 0.01), t > 0 ? shade(GREEN, 0.25) : GREEN, a);
  }
}
