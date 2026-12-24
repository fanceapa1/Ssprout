/**
 * The violet's flower (docs/systems/plants-species-a.md): two upper, two bearded side petals and
 * a veined lip, from the front or in profile with its spur, hung from a hooked stalk.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, deformPolygon, jitter, lighten, mix, ribbon, shade, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, lerp, smooth, visible } from './small-growth';
import type { PetalPlan } from './small-structure';
import { castOn, curve, leafForm, petalMap, petalOutline } from './wildflower-paint';

/** a broad heart with a rounded point; the lobes reach back past the stalk, the margin is scalloped */
export const VIOLET_LEAF = leafForm(
  [
    [0, 0],
    [-0.1, 0.09],
    [-0.16, 0.22],
    [-0.12, 0.37],
    [0.02, 0.47],
    [0.2, 0.5],
    [0.4, 0.44],
    [0.6, 0.32],
    [0.8, 0.17],
    [1, 0],
  ],
  { teeth: 9, depth: 0.022, round: true, from: 0.3 },
);

const UPPER = leafForm([[0, 0.03], [0.16, 0.1], [0.4, 0.25], [0.66, 0.36], [0.86, 0.3], [0.97, 0.15], [1, 0]]);
const SIDE = leafForm([[0, 0.03], [0.2, 0.1], [0.45, 0.21], [0.7, 0.29], [0.88, 0.24], [0.98, 0.11], [1, 0]]);
const LIP = leafForm([[0, 0.05], [0.18, 0.14], [0.42, 0.31], [0.66, 0.42], [0.86, 0.36], [0.96, 0.19], [0.95, 0]]);

const VEIN = mix('#513796', PIGMENTS.sumi, 0.35);
const GREEN = mix(PIGMENTS.sage, PIGMENTS.olive, 0.45);

type Map2 = (u: number, v: number) => Pt;

interface PetalTone {
  body: Pigment;
  deep: Pigment;
  lit: Pigment;
}

const tonesOf = (c: Pigment): PetalTone => ({ body: shade(c, 0.07), deep: mix(shade(c, 0.4), '#3a2a78', 0.35), lit: mix(c, '#c3b0ea', 0.55) });

function petal(L: WetLayer, rng: Rng, form: ReturnType<typeof leafForm>, map: Map2, t: PetalTone, a: number, o: { size: number; lit?: number; veins?: number }) {
  const loose = (poly: Pt[], v = 0.05) => deformPolygon(poly, rng, { depth: 1, variance: v });
  const whole = petalOutline(form, map);
  castOn(L, whole, o.size * 0.07, a, '#33285f');
  L.fill(whole, jitter(t.body, rng, 0.02), a);
  // one flank catches the light, the fold runs down the other
  const s = (o.lit ?? -1) < 0 ? -1 : 1;
  const flank = form.map(([u, v]) => map(u, s * v));
  L.fill(loose([...flank, map(0.75, s * 0.03), map(0.3, 0)]), t.lit, 0.36 * a);
  const under = form.map(([u, v]) => map(u, -s * v));
  L.fill(loose([...under, map(0.8, -s * 0.1), map(0.3, 0)]), t.deep, 0.24 * a);
  for (const k of [0.66, 0.46, 0.28]) L.fill(loose(petalOutline(form, map, { ku: k, kv: Math.min(1, k * 1.35) })), t.deep, 0.24 * a);
  const n = o.veins ?? 3;
  for (let i = 0; i < n; i++) {
    const v = ((i + 0.5) / n - 0.5) * 0.46;
    L.fill(ribbon(curve([map(0.16, v * 0.25), map(0.45, v * 0.75), map(0.74 - Math.abs(v) * 0.4, v)], 3), (q) => o.size * 0.011 * (1 - 0.8 * q)), VEIN, 0.34 * a);
  }
}

/** The lip: pale at the throat, with dark forked guide lines running into it. */
function lip(L: WetLayer, rng: Rng, map: Map2, t: PetalTone, alpha: number, size: number, open: number) {
  const a = alpha * smooth(open * 1.6 - 0.5);
  petal(L, rng, LIP, map, t, alpha, { size, veins: 0 });
  const loose = (poly: Pt[]) => deformPolygon(poly, rng, { depth: 1, variance: 0.06 });
  const pale = lighten(t.body, 0.78);
  L.fill(loose(petalOutline(LIP, map, { ku: 0.68, kv: 0.74 })), pale, 0.5 * a);
  L.fill(loose(petalOutline(LIP, map, { ku: 0.52, kv: 0.6 })), mix(pale, PIGMENTS.petalWhite, 0.7), 0.85 * a);
  for (const v of [-0.27, -0.14, 0, 0.14, 0.27]) {
    const end = 0.7 - Math.abs(v) * 0.7;
    L.fill(ribbon(curve([map(0.08, v * 0.15), map(end * 0.55, v * 0.7), map(end, v)], 3), (q) => size * 0.018 * (1 - 0.75 * q)), VEIN, 0.75 * a);
  }
}

export interface VioletBloom {
  c: Pt;
  petals: readonly PetalPlan[];
  tilt: number;
  roll: number;
  size: number;
  colour: Pigment;
  open: number;
  alpha: number;
}

export function violetFront(L: WetLayer, rng: Rng, f: VioletBloom): void {
  const a = clamp01(f.alpha);
  if (!visible(a)) return;
  const t = tonesOf(f.colour);
  const back = tonesOf(shade(f.colour, 0.1));
  const view = { tilt: f.tilt, roll: f.roll };
  const mapOf = (i: number, k = 1) => petalMap(f.c, f.petals[i]!.a, view, f.open, f.size * f.petals[i]!.len * k);
  // the spur's tip shows behind, between the upper petals
  for (const i of [0, 1]) petal(L, rng.fork(`up-${i}`), UPPER, mapOf(i, 1.04), back, a, { size: f.size, lit: i ? 1 : -1 });
  lip(L, rng.fork('lip'), mapOf(4, 1.02), t, a, f.size, f.open);
  for (const i of [2, 3]) {
    const m = mapOf(i, 1);
    petal(L, rng.fork(`side-${i}`), SIDE, m, t, a, { size: f.size, lit: i === 2 ? 1 : -1 });
    // the beard: a tuft of white hairs at the throat
    const r = rng.fork(`beard-${i}`);
    for (let j = 0; j < 9; j++) {
      const v = (j / 8 - 0.5) * 0.2;
      const u = 0.19 + r.range(-0.03, 0.04);
      L.fill(ribbon([m(u - 0.08, v * 0.5), m(u, v * 0.8), m(u + r.range(0.03, 0.09), v * 1.15)], (q) => f.size * 0.011 * (1.1 - q)), PIGMENTS.petalWhite, 0.8 * a * smooth(f.open));
    }
  }
  const up = { x: Math.cos(f.roll), y: Math.sin(f.roll) };
  const eye = (r: number, d: number): Pt[] =>
    Array.from({ length: 10 }, (_, i) => {
      const q = (i / 10) * Math.PI * 2;
      return { x: f.c.x - up.x * d + Math.cos(q) * r, y: f.c.y - up.y * d + Math.sin(q) * r * 0.85 };
    });
  L.fill(eye(f.size * 0.12, 0), t.deep, 0.75 * a * f.open);
  L.fill(eye(f.size * 0.072, f.size * 0.02), mix(PIGMENTS.gold, PIGMENTS.vermilion, 0.18), a * f.open);
  L.fill(eye(f.size * 0.032, -f.size * 0.01), mix(PIGMENTS.gold, PIGMENTS.petalWhite, 0.6), 0.8 * a * f.open);
}

/** Seen from the side: the spur behind, the upper petals thrown back, the lip held out below. */
export function violetSide(L: WetLayer, rng: Rng, f: VioletBloom & { side: number }): void {
  const a = clamp01(f.alpha);
  if (!visible(a)) return;
  const t = tonesOf(f.colour);
  const far = tonesOf(shade(f.colour, 0.16));
  const s = f.side;
  const z = f.size;
  const o = lerp(0.35, 1, f.open);
  const at = (x: number, y: number): Pt => ({ x: f.c.x + s * x * z, y: f.c.y + y * z });
  /** a petal from (x, y) at `deg` below straight ahead, closed petals gather toward the axis */
  const mapOf = (x: number, y: number, deg: number, len: number, wid: number): Map2 => {
    const d = (lerp(58, deg, f.open) * Math.PI) / 180;
    const [cx, sy] = [Math.cos(d), Math.sin(d)];
    return (u, v) => at(x + (cx * u * len - sy * v * wid) * o, y + (sy * u * len + cx * v * wid) * o);
  };
  const spur = curve([at(0.04, 0), at(-0.2 * o, -0.05 * o), at(-0.42 * o, -0.09 * o), at(-0.6 * o, -0.18 * o)], 5);
  const round = (w: number) => (q: number) => z * w * Math.sqrt(Math.max(0, 1 - Math.max(0, (q - 0.72) / 0.28) ** 2)) * (0.8 + 0.3 * q);
  L.fill(ribbon(spur, round(0.12)), lighten(t.body, 0.16), a);
  L.fill(ribbon(spur, round(0.05), () => -s * z * 0.055), t.deep, 0.42 * a);
  L.fill(ribbon(spur, round(0.025), () => s * z * 0.06), t.lit, 0.7 * a);
  petal(L, rng.fork('far-side'), SIDE, mapOf(0.02, -0.02, -14, 0.74, 0.7), far, a, { size: z });
  petal(L, rng.fork('far-up'), UPPER, mapOf(0, -0.03, -58, 0.92, 0.62), far, a, { size: z });
  lip(L, rng.fork('lip'), mapOf(0, 0.03, 40, 1.12, 0.5), t, a, z, f.open);
  petal(L, rng.fork('near-up'), UPPER, mapOf(0, -0.03, -92, 1, 0.8), t, a, { size: z, lit: -1 });
  petal(L, rng.fork('near-side'), SIDE, mapOf(0.02, 0, 4, 0.84, 0.8), t, a, { size: z, lit: -1 });
  calyx(L, at(0, 0), s, z * o, a);
}

function calyx(L: WetLayer, c: Pt, s: number, z: number, a: number) {
  for (const [deg, len] of [[-62, 0.3], [22, 0.32], [70, 0.28], [172, 0.2]] as const) {
    const d = (deg * Math.PI) / 180;
    const tip = { x: c.x + s * Math.cos(d) * z * len, y: c.y + Math.sin(d) * z * len };
    const mid = { x: (c.x + tip.x) / 2, y: (c.y + tip.y) / 2 };
    L.fill(ribbon([c, mid, tip], (q) => z * 0.062 * Math.sin(Math.PI * Math.min(1, 0.35 + q * 0.65)) + 0.01), deg > 0 ? shade(GREEN, 0.2) : GREEN, a);
  }
}

/** The bud: furled petals twisted to a point between its sepals. */
export function violetBud(L: WetLayer, rng: Rng, o: { at: Pt; angle: number; length: number; width: number; colour: Pigment; ripe: number; alpha: number }): void {
  const a = clamp01(o.alpha);
  if (!visible(a) || o.length < 0.2) return;
  const cos = Math.cos(o.angle);
  const sin = Math.sin(o.angle);
  const m: Map2 = (u, v) => ({ x: o.at.x + cos * u * o.length - sin * v * o.width, y: o.at.y + sin * u * o.length + cos * v * o.width });
  const form = leafForm([[-0.08, 0.1], [0.1, 0.4], [0.35, 0.5], [0.62, 0.38], [0.85, 0.17], [1, 0]]);
  const body = mix(lighten(GREEN, 0.2), o.colour, clamp01(o.ripe));
  L.fill(petalOutline(form, m), jitter(body, rng, 0.02), a);
  L.fill([...form.map(([u, v]) => m(u, v)), m(0.5, 0.05)], shade(body, 0.4), 0.45 * a);
  L.fill(ribbon(curve([m(0.2, -0.3), m(0.55, -0.02), m(0.95, 0.02)], 3), (q) => o.width * 0.05 * (1 - q * 0.6)), shade(body, 0.5), 0.5 * a);
  L.fill(ribbon(curve([m(0.12, -0.32), m(0.4, -0.27), m(0.68, -0.18)], 3), () => o.width * 0.05), lighten(body, 0.4), 0.55 * a);
  for (const [v, k] of [[-0.42, 0.5], [0.42, 0.52], [0, 0.42]] as const) {
    L.fill(ribbon(curve([m(-0.1, v * 0.3), m(k * 0.5, v * 1.1), m(k, v * 0.75)], 3), (q) => o.width * 0.12 * (1 - q * 0.95) + 0.01), v > 0 ? shade(GREEN, 0.22) : GREEN, a);
  }
}
