/**
 * White clover's marks (docs/systems/plants-species-a.md): blunt, notched leaflets with a pale
 * chevron, and round heads of many small pea florets, the oldest turned down and browning.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, mix, type Pigment, type Pt, type WetLayer } from '../../paint';
import { clamp01, ease, lerp, smooth, visible } from './small-growth';
import type { FlowerView, PetalPlan } from './small-structure';
import { petalPose } from './small-structure';
import { castOn, leafForm, leafTones, mappedBlade, paintBlade, petalMap } from './wildflower-paint';

const LEAFLET = leafForm(
  [
    [0, 0],
    [0.12, 0.07],
    [0.32, 0.24],
    [0.55, 0.42],
    [0.76, 0.5],
    [0.92, 0.42],
    [1, 0.22],
    [0.95, 0],
  ],
  { teeth: 11, depth: 0.012, from: 0.35 },
);

/** the chevron: a pale V over both halves, its point toward the tip */
const CHEVRON = [
  [0.36, -0.29],
  [0.52, -0.3],
  [0.66, -0.14],
  [0.72, 0],
  [0.66, 0.14],
  [0.52, 0.3],
  [0.36, 0.29],
  [0.48, 0.13],
  [0.54, 0],
  [0.48, -0.13],
] as const;

export function cloverLeaf(L: WetLayer, rng: Rng, at: Pt, o: { leaflets: readonly PetalPlan[]; view: FlowerView; open: number; size: number; tone: Pigment; alpha: number }): void {
  if (!visible(o.open) || o.size < 0.3) return;
  const order = o.leaflets.map((pl, i) => ({ pl, i, depth: petalPose(pl.a, o.view, 1).depth })).sort((a, b) => a.depth - b.depth);
  for (const { pl, i } of order) {
    const length = o.size * pl.len;
    const t = leafTones(jitter(mix(o.tone, pl.tone > 0.5 ? '#b4bf62' : '#4f7a55', Math.abs(pl.tone - 0.5) * 0.4), rng.fork(`tone-${i}`), 0.02));
    const map = petalMap(at, pl.a, o.view, o.open, length, { len: 0.7, wid: 0.45 });
    paintBlade(L, rng.fork(`leaflet-${i}`), LEAFLET, mappedBlade(LEAFLET, map, length, length * 0.9 * pl.wid), t, {
      alpha: o.alpha,
      veins: 4,
      sweep: 0.26,
      veinSpan: [0.12, 0.66],
      midrib: 0.7,
      cast: 0.08,
      mark: { poly: CHEVRON, pigment: mix(t.vein, '#eef2d8', 0.6), alpha: 0.6 * smooth(o.open) },
    });
  }
}

const WHITE = '#fdf9ef';
const SHADE = '#b3abc9';
const OLD = mix(PIGMENTS.sakuraLight, PIGMENTS.woodLight, 0.6);
const FLORET = leafForm([[0, 0.12], [0.3, 0.2], [0.62, 0.42], [0.86, 0.4], [1, 0]]).filter((_, i) => i % 3 === 0);

export interface CloverHeadLook {
  c: Pt;
  r: number;
  /** 0 a green knob … 1 all florets open, the lowest already turned down */
  open: number;
  /** how far the florets have turned from green to white */
  white: number;
  alpha: number;
}

export function cloverHead(L: WetLayer, rng: Rng, o: CloverHeadLook): void {
  const a = clamp01(o.alpha);
  if (!visible(a) || o.r < 0.2) return;
  const { c, r } = o;
  const N = 62;
  const spin = rng.fork('spin').range(0, 7);
  const ball = (k: number): Pt[] => Array.from({ length: 16 }, (_, i) => ({ x: c.x + Math.cos((i / 16) * Math.PI * 2) * r * k, y: c.y + Math.sin((i / 16) * Math.PI * 2) * r * k }));
  castOn(L, ball(0.95), r * 0.14, a);
  L.fill(ball(0.6), mix(PIGMENTS.sage, SHADE, 0.35 + 0.25 * o.white), a);
  const florets = Array.from({ length: N }, (_, i) => {
    const h = 1 - (2 * (i + 0.5)) / N;
    const f = rng.fork(`floret-${i}`);
    const turn = spin + i * 2.39996 + f.range(-0.16, 0.16);
    const ring = Math.sqrt(1 - h * h);
    return { f, h, x: Math.cos(turn) * ring, z: Math.sin(turn) * ring, len: f.range(0.88, 1.12), tone: f.next() };
  }).sort((p, q) => p.z - q.z);
  for (const q of florets) {
    if (q.z < -0.55) continue;
    // open from the bottom of the head upward; then the lowest fold down along the stalk
    const start = (1 + q.h) * 0.22;
    const k = ease(o.open, start, start + 0.5);
    const old = smooth((-q.h - 0.45) * 2.4) * ease(o.open, 0.55, 1);
    const droop = old * 1.5;
    const dx = q.x;
    const dy = -q.h + droop;
    const d = Math.hypot(dx, dy) || 1;
    // florets that point at us are short, those at the edge show their full length
    const edge = Math.min(1, Math.hypot(q.x, q.h));
    const reach = lerp(0.5, 1, edge * edge);
    const len = r * 0.62 * q.len * reach * lerp(0.62, 1, k);
    const wid = r * lerp(0.25, 0.34, k) * lerp(1.15, 0.95, reach);
    // (and start further up the ball: their base is hidden below them)
    const out = r * (0.46 - 0.3 * (1 - edge) * (1 - edge));
    const b = { x: c.x + q.x * out - (dx / d) * len * 0.55 * (1 - edge), y: c.y - q.h * out - (dy / d) * len * 0.55 * (1 - edge) };
    const [ux, uy] = [dx / d, dy / d];
    const at = (u: number, v: number): Pt => ({ x: b.x + ux * len * u - uy * wid * v, y: b.y + uy * len * u + ux * wid * v });
    const lit = clamp01(0.62 + (-q.x * 0.42 + q.h * 0.5 + q.z * 0.28));
    const fresh = mix(mix(PIGMENTS.sageLight, '#b9c67c', 0.4), WHITE, clamp01(o.white * 0.55 + k * 0.5 - Math.max(0, q.h - 0.6) * 0.5));
    const body = mix(mix(fresh, SHADE, 0.62 * (1 - lit)), OLD, old * 0.8);
    const poly = [...FLORET.map(([u, v]) => at(u, v)), ...FLORET.map(([u, v]) => at(u, -v)).reverse()];
    const rim = mix(mix(body, SHADE, 0.55), PIGMENTS.olive, 0.24);
    L.fill(poly.map((p) => ({ x: p.x + r * 0.035, y: p.y + r * 0.05 })), rim, 0.6 * a);
    L.fill(poly, jitter(body, q.f, 0.012), a);
    // the keel lies in the shade of the folded standard; the base is green
    L.fill([at(0.2, 0), at(0.6, 0.06), at(0.95, 0.1), at(0.8, 0.36), at(0.45, 0.3)], rim, 0.34 * a);
    L.fill([at(0, 0.1), at(0.34, 0.16), at(0.42, 0), at(0.34, -0.16), at(0, -0.1)], mix(PIGMENTS.sage, body, 0.45), 0.55 * a * (1 - old * 0.5) * edge * edge);
  }
}
