/**
 * The maidenhair fern's fan (docs/systems/plants-species-a.md): fingers spread from the top of a
 * wiry stalk like a peacock's tail, each a ladder of one-sided leaflets with a notched far edge.
 */
import type { Rng } from '../../core/rng';
import { jitter, mix, ribbon, shade, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, lerp, smooth, visible } from './small-growth';
import { castOn, curve } from './wildflower-paint';

/** how much the level fan is squashed by our low viewpoint */
const TILT = 0.5;

/** a leaflet: `x` out from the finger, `y` toward the finger's tip; straight below, lobed above */
const LEAFLET = [
  [0, 0],
  [0.3, -0.05],
  [0.72, -0.03],
  [0.98, 0.06],
  [1.04, 0.22],
  [0.94, 0.36],
  [0.84, 0.34],
  [0.8, 0.47],
  [0.62, 0.54],
  [0.54, 0.44],
  [0.46, 0.55],
  [0.28, 0.5],
  [0.14, 0.32],
] as const;

export interface FernFan {
  /** direction of the middle finger on the ground plane (0 right, π/2 toward us) */
  facing: number;
  fingers: readonly { length: number; side: number; leaflets: readonly { size: number; turn: number }[] }[];
  open: number;
  tone: Pigment;
  stalk: { lit: Pigment; body: Pigment; deep: Pigment };
}

export function fernFan(L: WetLayer, rng: Rng, c: Pt, o: FernFan): void {
  const n = o.fingers.length;
  const open = clamp01(o.open);
  const fingers = o.fingers.map((f, j) => {
    const u = n === 1 ? 0 : (j / (n - 1)) * 2 - 1;
    const r = rng.fork(`finger-${j}`);
    const dir = o.facing + u * 2.05 * lerp(0.35, 1, open) + r.range(-0.08, 0.08);
    const k = smooth(clamp01(open * 1.5 - Math.abs(u) * 0.5));
    // the plan's box ends at 35: a finger that would leave it stays shorter
    const room = (31 - Math.sign(Math.cos(dir)) * c.x) / Math.max(0.2, Math.abs(Math.cos(dir)));
    const full = f.length * (1.12 - 0.38 * u * u);
    return { f, j, r, u, dir, k, length: Math.min(full, Math.max(room, 3)) * k };
  });
  // the far fingers first, then those that reach toward us
  fingers.sort((a, b) => Math.sin(a.dir) - Math.sin(b.dir));
  for (const q of fingers) {
    if (!visible(q.k) || q.length < 0.4) continue;
    const [dx, dz] = [Math.cos(q.dir), Math.sin(q.dir)];
    const sag = 0.12 + 0.06 * q.r.next();
    // along the finger, and across it on the level plane; the tips arch down
    const at = (s: number, across: number): Pt => {
      const d = s * q.length;
      const bow = q.u * 0.1 * s * s * q.length;
      const x = dx * d - dz * (across + bow);
      const z = dz * d + dx * (across + bow);
      return { x: c.x + x, y: c.y + z * TILT - q.length * (0.16 * s - (0.16 + sag) * s * s) };
    };
    const line = curve([0, 0.25, 0.5, 0.75, 1].map((s) => at(s, 0)), 3);
    L.fill(ribbon(line, (s) => 0.13 * (1 - 0.65 * s)), o.stalk.body, smooth(q.k * 4));
    const m = q.f.leaflets.length * 2 + 9;
    const near = clamp01(0.5 + dz * 0.5);
    for (let i = m - 1; i >= 0; i--) {
      const s = 0.1 + (0.9 * i) / (m - 1);
      const grown = smooth(clamp01(q.k * 1.7 - s * 0.7));
      if (!visible(grown)) continue;
      const plan = q.f.leaflets[i % q.f.leaflets.length]!;
      const side = (i % 2 === 0 ? 1 : -1) * q.f.side;
      const size = plan.size * 1.02 * grown * (i === m - 1 ? 0.8 : 1 - 0.5 * Math.max(0, s - 0.35)) * Math.min(1, 0.62 + s * 2);
      const lean = 0.3 + plan.turn * 0.5 + (i === m - 1 ? 1 : 0);
      const [cl, sl] = [Math.cos(lean), Math.sin(lean)];
      const point = (x: number, y: number): Pt => at(s + ((x * sl + y * cl) * size) / Math.max(1, q.length), side * (0.09 * grown + (x * cl - y * sl) * size));
      const poly = LEAFLET.map(([x, y]) => point(x, y));
      const f = q.r.fork(`leaflet-${i}`);
      const lit = f.next();
      const tone = jitter(mix(o.tone, lit > 0.5 ? '#cddb7e' : '#48774f', Math.abs(lit - 0.5) * 0.62 + (1 - near) * 0.08), f, 0.02);
      const deep = mix(shade(tone, 0.34), '#24523f', 0.4);
      castOn(L, poly, size * 0.13, 0.9 * grown);
      L.fill(poly, tone, smooth(grown * 4));
      // shaded by the finger at its stalk, pale at the notched edge
      L.fill([point(0, 0), point(0.3, -0.05), point(0.72, -0.03), point(0.62, 0.14), point(0.3, 0.24), point(0.12, 0.22)], deep, 0.42 * grown);
      L.fill([point(0.94, 0.34), point(0.8, 0.46), point(0.62, 0.53), point(0.46, 0.53), point(0.3, 0.49), point(0.5, 0.36), point(0.74, 0.28)], mix(tone, '#e9efb4', 0.55), 0.5 * grown);
      for (const [x, y] of [[0.88, 0.2], [0.7, 0.42], [0.36, 0.44]] as const) {
        L.fill(ribbon([point(0.06, 0.05), point(x * 0.55, y * 0.45), point(x, y)], (t) => size * 0.016 * (1 - 0.6 * t)), deep, 0.4 * grown);
      }
    }
  }
}

