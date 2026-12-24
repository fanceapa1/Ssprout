/**
 * Wild strawberry's marks (docs/systems/plants-species-a.md): pleated, coarsely toothed
 * leaflets, white flowers with a green-gold heart, and hanging fruit set with seeds.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, deformPolygon, jitter, lighten, mix, ribbon, shade, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, lerp, smooth, visible } from './small-growth';
import { petalPose, projectDir, type FlowerView, type PetalPlan } from './small-structure';
import { castOn, curve, leafForm, leafTones, mappedBlade, paintBlade, petalMap, petalOutline } from './wildflower-paint';

const LEAFLET = leafForm(
  [
    [0, 0],
    [0.08, 0.06],
    [0.26, 0.27],
    [0.5, 0.45],
    [0.72, 0.47],
    [0.9, 0.3],
    [1, 0],
  ],
  { teeth: 8, depth: 0.05, from: 0.26 },
);

export function strawberryLeaf(L: WetLayer, rng: Rng, at: Pt, o: { leaflets: readonly PetalPlan[]; view: FlowerView; open: number; size: number; tone: Pigment; alpha: number }): void {
  if (!visible(o.open) || o.size < 0.3) return;
  const order = o.leaflets.map((pl, i) => ({ pl, i, depth: petalPose(pl.a, o.view, 1).depth })).sort((a, b) => a.depth - b.depth);
  for (const { pl, i } of order) {
    const length = o.size * pl.len * 1.04;
    const t = leafTones(jitter(mix(o.tone, pl.tone > 0.5 ? '#a9bd5a' : '#41704f', Math.abs(pl.tone - 0.5) * 0.4), rng.fork(`tone-${i}`), 0.02));
    const map = petalMap(at, pl.a, o.view, o.open, length, { len: 0.78, wid: 0.42 });
    paintBlade(L, rng.fork(`leaflet-${i}`), LEAFLET, mappedBlade(LEAFLET, map, length, length * 0.78 * pl.wid), t, {
      alpha: o.alpha,
      veins: 6,
      sweep: 0.3,
      veinSpan: [0.05, 0.72],
    });
  }
}

const PETAL = leafForm([[0, 0.09], [0.16, 0.24], [0.42, 0.45], [0.7, 0.49], [0.9, 0.34], [0.985, 0.14], [0.96, 0]]);
const WHITE = '#fdfaf2';
const COOL = '#b7b0cb';
const GREEN = mix(PIGMENTS.sage, PIGMENTS.olive, 0.2);

export interface StrawberryFlower {
  c: Pt;
  petals: readonly PetalPlan[];
  view: FlowerView;
  size: number;
  bud: number;
  open: number;
  budAngle: number;
}

export function strawberryFlower(L: WetLayer, rng: Rng, f: StrawberryFlower): void {
  const open = clamp01(f.open);
  const a = smooth(f.bud * 5);
  const z = f.size;
  // the closed bud: five sepals round a white tip
  const shut = 1 - smooth(open / 0.45);
  if (visible(shut)) {
    const len = z * 0.86 * smooth(f.bud) * lerp(1, 1.15, open);
    const [cx, sy] = [Math.cos(f.budAngle), Math.sin(f.budAngle)];
    const m = (u: number, v: number): Pt => ({ x: f.c.x + cx * u * len - sy * v * len * 0.72, y: f.c.y + sy * u * len + cx * v * len * 0.72 });
    const egg = [[0, 0.2], [0.2, 0.42], [0.5, 0.5], [0.8, 0.34], [1, 0]] as const;
    L.fill([...curve(egg.map(([u, v]) => m(u, v)), 3), ...curve(egg.map(([u, v]) => m(u, -v)), 3).reverse()], mix(GREEN, WHITE, smooth(f.bud * 1.6 - 0.6) * 0.9), a * shut);
    for (const [v, k] of [[-0.42, 0.72], [0.42, 0.72], [0, 0.6]] as const) {
      L.fill(ribbon(curve([m(-0.04, v * 0.3), m(k * 0.45, v * 1.12), m(k, v * 0.6)], 3), (q) => len * 0.13 * (1 - q) + 0.02), v > 0 ? shade(GREEN, 0.25) : GREEN, a * shut);
    }
  }
  if (!visible(open)) return;
  const o = smooth(open / 0.22);
  const grown = z * lerp(0.5, 1, smooth(open / 0.6));
  // green sepals show in the gaps between the petals
  f.petals.forEach((pl, i) => {
    const d = projectDir(pl.a + Math.PI / 5, f.view);
    const tip = { x: f.c.x + d.x * grown * 0.92 * open, y: f.c.y + d.y * grown * 0.92 * open };
    L.fill(ribbon([f.c, { x: (f.c.x + tip.x) / 2, y: (f.c.y + tip.y) / 2 }, tip], (q) => grown * 0.15 * (1 - q) + 0.02), i % 2 ? shade(GREEN, 0.15) : GREEN, o);
  });
  const order = f.petals.map((pl, i) => ({ pl, i, depth: petalPose(pl.a, f.view, 1).depth })).sort((p, q) => p.depth - q.depth);
  for (const { pl, i, depth } of order) {
    const r = rng.fork(`petal-${i}`);
    const loose = (poly: Pt[], v = 0.05) => deformPolygon(poly, r, { depth: 1, variance: v });
    const length = grown * pl.len;
    const m = petalMap(f.c, pl.a, f.view, open, length, { len: 0.62, wid: 0.7 });
    const map = (u: number, v: number) => m(u, v * 0.86 * pl.wid);
    const whole = petalOutline(PETAL, map);
    castOn(L, whole, grown * 0.1, o, '#5f6680');
    L.fill(loose(whole, 0.02), jitter(WHITE, r, 0.008), o);
    // a cool hollow toward the heart, a little deeper on the petals turned from the light
    const away = 0.5 + 0.5 * Math.sin(pl.a);
    L.fill(loose(petalOutline(PETAL, map, { ku: 0.62, kv: 0.7 })), COOL, (0.2 + 0.12 * away) * o);
    L.fill(loose(petalOutline(PETAL, map, { ku: 0.4, kv: 0.6 })), mix(COOL, PIGMENTS.sageLight, 0.5), 0.34 * o);
    const s = depth > 0 ? 1 : -1;
    L.fill(loose([map(0.2, 0), map(0.55, s * 0.2), map(0.9, s * 0.28), map(0.78, s * 0.44), map(0.4, s * 0.4)]), COOL, 0.26 * o);
    for (const v of [-0.22, 0.02, 0.24]) L.fill(ribbon(curve([map(0.25, v * 0.4), map(0.55, v * 0.9), map(0.82, v)], 2), (q) => grown * 0.012 * (1 - q * 0.7)), COOL, 0.5 * o);
  }
  // the heart: a dome of pistils in a ring of stamens
  const up = { x: Math.cos(f.view.roll), y: Math.sin(f.view.roll) };
  const lift = grown * 0.1 * (1.2 - f.view.tilt);
  const h = { x: f.c.x + up.x * lift, y: f.c.y + up.y * lift };
  const disc = (at: Pt, r: number, squash = 1): Pt[] => Array.from({ length: 9 }, (_, i) => ({ x: at.x + Math.cos((i / 9) * Math.PI * 2) * r, y: at.y + Math.sin((i / 9) * Math.PI * 2) * r * squash }));
  for (let i = 0; i < 18; i++) {
    const r = rng.fork(`stamen-${i}`);
    const d = projectDir((i / 18) * Math.PI * 2 + r.range(-0.1, 0.1), f.view);
    const reach = grown * r.range(0.34, 0.46) * lerp(0.6, 1, open);
    const end = { x: h.x + d.x * reach, y: h.y + d.y * reach };
    L.fill(ribbon([h, end], () => grown * 0.012), mix(PIGMENTS.gold, PIGMENTS.olive, 0.35), 0.6 * o);
    L.fill(disc({ x: end.x + 0.03 * grown, y: end.y + 0.04 * grown }, grown * 0.05), mix(PIGMENTS.wood, PIGMENTS.gold, 0.35), 0.5 * o);
    L.fill(disc(end, grown * 0.05), mix(PIGMENTS.gold, '#f3cf52', 0.6), o);
  }
  const heart = mix('#c7bd3f', PIGMENTS.sage, 0.28);
  L.fill(disc(h, grown * 0.235, lerp(0.82, 1, f.view.tilt)), shade(heart, 0.22), o);
  L.fill(disc({ x: h.x - grown * 0.03, y: h.y - grown * 0.04 }, grown * 0.185, 0.92), heart, o);
  for (let i = 0; i < 12; i++) {
    const t = i * 2.4;
    const q = Math.sqrt((i + 0.5) / 12) * grown * 0.18;
    L.fill(disc({ x: h.x + Math.cos(t) * q, y: h.y + Math.sin(t) * q * 0.9 }, grown * 0.026), i % 3 ? lighten(heart, 0.45) : shade(heart, 0.4), 0.7 * o);
  }
}

const BERRY = leafForm([[0, 0.12], [0.06, 0.34], [0.22, 0.49], [0.45, 0.47], [0.7, 0.32], [0.9, 0.14], [1, 0]]);

export function strawberry(L: WetLayer, rng: Rng, o: { at: Pt; angle: number; size: number; ripe: number; red: Pigment; alpha: number }): void {
  const a = clamp01(o.alpha);
  if (!visible(a) || o.size < 0.25) return;
  const s = o.size;
  const [cx, sy] = [Math.cos(o.angle), Math.sin(o.angle)];
  const len = s * 1.3;
  const m = (u: number, v: number): Pt => ({ x: o.at.x + cx * u * len - sy * v * s, y: o.at.y + sy * u * len + cx * v * s });
  const loose = (poly: Pt[], v = 0.04) => deformPolygon(poly, rng, { depth: 1, variance: v });
  const body = mix(mix(PIGMENTS.sageLight, WHITE, 0.3), o.red, smooth(o.ripe));
  const deep = mix(shade(body, 0.32), mix(PIGMENTS.olive, '#8c2036', smooth(o.ripe)), 0.55);
  // the flank away from the light
  const k = m(0.5, 0.5).x > m(0.5, -0.5).x ? 1 : -1;
  const whole = petalOutline(BERRY, m);
  castOn(L, whole, s * 0.1, a);
  L.fill(whole, body, a);
  L.fill(loose([...BERRY.map(([u, v]) => m(u, k * v)), m(0.72, k * 0.02), m(0.3, k * 0.14)]), deep, 0.42 * a);
  L.fill(loose([...BERRY.map(([u, v]) => m(u, k * v)), m(0.8, k * 0.12), m(0.35, k * 0.3)]), deep, 0.36 * a);
  L.fill(loose(petalOutline(BERRY, m, { ku: 0.24 })), deep, 0.34 * a);
  L.fill(loose([m(0.2, -k * 0.36), m(0.36, -k * 0.4), m(0.56, -k * 0.3), m(0.5, -k * 0.18), m(0.28, -k * 0.22)]), lighten(body, 0.55), 0.6 * a);
  // seeds in crossing rows, each in its own dimple, closing up toward the edges
  const seen = smooth(o.ripe * 2 - 0.3);
  if (visible(seen)) {
    [0.16, 0.32, 0.48, 0.64, 0.8].forEach((u, row) => {
      const half = Math.max(0.05, 0.5 * Math.sin(Math.PI * Math.min(0.94, 0.2 + u * 0.78)));
      const n = [5, 6, 5, 4, 2][row]!;
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5 + (row % 2) * 0.12) / n) * 2 - 1;
        const v = Math.sin(t * 1.35) * half * 0.88;
        const q = m(u + rng.range(-0.012, 0.012), v);
        const w = s * 0.034 * (1 - 0.5 * Math.abs(t));
        L.fill(ribbon([{ x: q.x - cx * s * 0.04, y: q.y - sy * s * 0.04 }, { x: q.x + cx * s * 0.1, y: q.y + sy * s * 0.1 }], () => w * 1.7), deep, 0.5 * seen * a);
        L.fill(ribbon([{ x: q.x - cx * s * 0.03, y: q.y - sy * s * 0.03 }, { x: q.x + cx * s * 0.055, y: q.y + sy * s * 0.055 }], () => w), mix(PIGMENTS.gold, '#fbeeb8', 0.45), seen * a);
      }
    });
  }
  // the calyx: narrow sepals thrown back over the shoulders
  for (let i = 0; i < 7; i++) {
    const t = (i / 6) * 2 - 1;
    const d = o.angle + t * 1.75 + rng.range(-0.1, 0.1);
    const l = s * (0.62 - 0.12 * Math.abs(t)) * (i % 2 ? 0.8 : 1);
    const mid = { x: o.at.x + Math.cos(d) * l * 0.55, y: o.at.y + Math.sin(d) * l * 0.55 };
    const tip = { x: o.at.x + Math.cos(d) * l - cx * s * 0.2, y: o.at.y + Math.sin(d) * l - sy * s * 0.2 };
    const leaf = ribbon(curve([o.at, mid, tip], 3), (q) => s * 0.085 * Math.sin(Math.PI * Math.min(1, 0.3 + q * 0.7)) + 0.01);
    castOn(L, leaf, s * 0.06, a);
    L.fill(leaf, i % 2 ? shade(GREEN, 0.18) : mix(GREEN, '#b9c667', 0.25), a);
  }
}
