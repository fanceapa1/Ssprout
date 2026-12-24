/**
 * The waterfall's woods (AW2): the cool-temperate edge along the cliff top (conifers, katsura and
 * maple gripping the lip), the two trees leaning over the drop, and the sword ferns by the ledges.
 * Lit from the upper right, like the rock. docs/systems/scenery.md › Waterfall › Painting › The woods.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, bounds, createSimplex2D, mix, padRect, ribbon, rgba, smoothPath, type Ctx2D, type DryOptions, type Painter, type Pigment, type WetLayer } from '../../paint';
import { pathNormals } from '../../paint/geometry';
import type { Pt, Rect } from '../../render/viewport';
import { atmos, type Strokes } from '../../scene/paint-land';
import { LEDGES, skylineAt } from './layout';

/** Leaf tones, inner dark to sunlit. Light and yellow: the sky plate is multiplied over what stands above the skyline. */
const CONIFER: readonly Pigment[] = ['#3f4d3f', '#566649', '#74834f', '#98a35c', '#bdbf70', '#dcd790'];
const BROADLEAF: readonly Pigment[] = ['#4b5c42', '#69794a', '#8f9d52', '#b7bd62', '#d9d67c', '#efe9a4'];
/** The maple over the drop: thinner leaves, the light through them. */
const MAPLE: readonly Pigment[] = ['#5d6a42', '#848f4b', '#aab058', '#cfca69', '#e7dd88', '#f4edb2'];
/** The same leaves under the skyline, where no sky is multiplied over them. */
const HANGING: readonly Pigment[] = ['#2b342d', '#3d4a36', '#54633f', '#6d7b4a', '#8a9358', '#a8aa6e'];
const BARK = { body: '#8a7a6b', lit: '#cdbb9e', shade: '#5a5054', deep: '#38313a' } satisfies Record<string, Pigment>;
/** Roots on the rock, under the skyline. */
const ROOT = { body: '#6a5d50', lit: '#b3a184', deep: '#2f2a2e' } satisfies Record<string, Pigment>;

/** The woods' shade on the rock. */
const SHADE = mix(PIGMENTS.sumi, PIGMENTS.olive, 0.35);

const LEAF_DRY: DryOptions = { opacity: 0.97, edge: 0.28, edgeWidth: 0.8, sharpness: 0.42, centreLift: 0.05, granulation: 0.22, granules: 0.06, flow: 0.32, flowScale: 22, darken: 0.22, blend: 'source-over' };
const BARK_DRY: DryOptions = { opacity: 0.98, edge: 0.32, edgeWidth: 0.8, sharpness: 0.42, centreLift: 0.05, granulation: 0.28, granules: 0.08, flow: 0.25, flowScale: 16, darken: 0.28, blend: 'source-over' };

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const toneOf = (light: number, n: number): number => clamp(Math.floor(light * n), 0, n - 1);
/** Tones at a distance: paler, bluer and closer together. */
const ramp = (tones: readonly Pigment[], d: number): Pigment[] => (d ? tones.map((t) => atmos(mix(t, tones[2]!, d * 0.55), d)) : [...tones]);

// ── marks ────────────────────────────────────────────────────────────────────────────────

/** A pointed leaf or a needle dab, along `rot`. */
function leaf(c: Ctx2D, x: number, y: number, len: number, wid: number, rot: number): void {
  const dx = Math.cos(rot) * len * 0.5;
  const dy = Math.sin(rot) * len * 0.5;
  const nx = -Math.sin(rot) * wid;
  const ny = Math.cos(rot) * wid;
  c.moveTo(x - dx, y - dy);
  c.quadraticCurveTo(x + nx, y + ny, x + dx, y + dy);
  c.quadraticCurveTo(x - nx, y - ny, x - dx, y - dy);
  c.closePath();
}

/** A small maple leaf: five pointed lobes fanning from the stalk. */
function mapleLeaf(c: Ctx2D, x: number, y: number, r: number, rot: number, squash: number): void {
  for (let k = -5; k <= 5; k++) {
    const d = k === -5 || k === 5 ? 0.3 : k % 2 ? 0.42 : 1 - Math.abs(k) * 0.09;
    const a = rot + k * 0.46;
    const px = x + Math.cos(a) * r * d;
    const py = y + Math.sin(a) * r * d * squash;
    if (k === -5) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
}

type Draw = (c: Ctx2D) => void;

/** Leaves gathered by tone and laid dark to light, one path a tone, so like leaves merge into a mass. */
class Leaves {
  private readonly marks: Draw[][];
  constructor(private readonly tones: readonly Pigment[]) {
    this.marks = tones.map(() => []);
  }
  add(light: number, draw: Draw): void {
    this.marks[toneOf(light, this.tones.length)]!.push(draw);
  }
  lay(c: Ctx2D, alpha = 0.8): void {
    for (const [i, own] of this.marks.entries()) {
      if (!own.length) continue;
      c.beginPath();
      for (const draw of own) draw(c);
      c.fillStyle = rgba(this.tones[i]!, alpha);
      c.fill();
      own.length = 0;
    }
  }
}

/** Several outlines as one fill, so where they join nothing shows. */
function fillTogether(c: Ctx2D, polys: readonly (readonly Pt[])[], pigment: Pigment, alpha: number): void {
  c.beginPath();
  for (const poly of polys) {
    poly.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
    c.closePath();
  }
  c.fillStyle = rgba(pigment, alpha);
  c.fill();
}

/** One wet layer over `area`, laid by `lay` in parts and dried once; nothing when the view does not reach it. */
function* wetLayer(p: Painter, area: Rect, dry: DryOptions, lay: (L: WetLayer) => Strokes): Strokes {
  const L = p.layer(area);
  if (!L.empty) {
    yield* lay(L);
    L.flush();
    yield;
  }
  yield* L.dryParts(dry);
  yield;
  if (L.empty) return;
  // pay for laying it on the painting now: the browser would save several up for one long part
  p.ctx.getImageData(0, 0, 1, 1);
  yield;
}

// ── wood ─────────────────────────────────────────────────────────────────────────────────

/** A piece of wood: its centreline from foot to tip and its half width at each point. */
interface Wood {
  path: Pt[];
  hw: number[];
}

/** A centreline through `ctrl` with the small bends living wood has, tapering from `h0` to `h1`. */
function grown(ctrl: readonly Pt[], rng: Rng, amp: number, h0: number, h1: number, power = 0.8): Wood {
  const path = smoothPath(ctrl, 3);
  const nm = pathNormals(path);
  const noise = createSimplex2D(rng);
  const n = path.length - 1;
  return {
    path: path.map((q, i) => {
      const k = amp * Math.min(1, i / 3, (n - i) / 3) * (noise(i / 5, 3) + 0.5 * noise(i / 2.2, 9));
      return { x: q.x + nm[i]!.x * k, y: q.y + nm[i]!.y * k };
    }),
    hw: path.map((_, i) => h1 + (h0 - h1) * Math.pow(1 - i / n, power)),
  };
}

const woodShape = (w: Wood): Pt[] => ribbon(w.path, (_, i) => w.hw[i]!);

/** A band along one side of a piece of wood, `from`..`to` across it (−1 its lit edge, 1 its shaded edge). */
function flank(w: Wood, from: number, to: number, k: number): Pt[] {
  const nm = pathNormals(w.path);
  const side = (u: number, wob: number) =>
    w.path.map((q, i) => {
      const s = nm[i]!.x * -0.75 + nm[i]!.y * 0.66 >= 0 ? 1 : -1;
      const f = w.hw[i]! * s * (u + wob * Math.sin(i * 0.6 + k));
      return { x: q.x + nm[i]!.x * f, y: q.y + nm[i]!.y * f };
    });
  return [...side(from, 0.16), ...side(to, 0).reverse()];
}

/** Wood wet into a layer: body, turned side, lit edge, a few lines of grain. */
function layWood(L: WetLayer, woods: readonly Wood[], tone: typeof BARK, rng: Rng, d = 0): void {
  const t = (pig: Pigment) => (d ? atmos(pig, d) : pig);
  fillTogether(L.ctx, woods.map(woodShape), t(tone.body), 1);
  const thick = woods.filter((w) => w.hw[0]! > 0.9);
  fillTogether(L.ctx, thick.map((w, k) => flank(w, 0, 1, k)), t(tone.shade), 0.66);
  fillTogether(L.ctx, thick.map((w, k) => flank(w, 0.55, 1, k)), t(tone.deep), 0.55);
  fillTogether(L.ctx, thick.map((w, k) => flank(w, -1, -0.45, k)), t(tone.lit), 0.7);
  const grain: Pt[][] = [];
  for (const w of thick) {
    if (w.hw[0]! < 2) continue;
    const nm = pathNormals(w.path);
    const n = w.path.length - 1;
    for (let m = 0; m < w.hw[0]! * 5; m++) {
      const u = rng.range(-0.75, 0.7);
      const i0 = rng.int(0, Math.max(1, n - 5));
      const seg = w.path.slice(i0, i0 + rng.int(4, 9)).map((q, j) => {
        const i = i0 + j;
        return { x: q.x + nm[i]!.x * w.hw[i]! * (u + 0.08 * Math.sin(i + m)), y: q.y + nm[i]!.y * w.hw[i]! * (u + 0.08 * Math.sin(i + m)) };
      });
      if (seg.length > 2) grain.push(ribbon(seg, (s) => 0.28 * Math.sin(Math.PI * Math.min(1, s + 0.08))));
    }
  }
  if (grain.length) fillTogether(L.ctx, grain, t(tone.deep), 0.6);
}

// ── trees ────────────────────────────────────────────────────────────────────────────────

export interface WoodsTree {
  kind: 'fir' | 'cedar' | 'broadleaf';
  /** foot on the skyline, height above it, full width of the crown */
  x: number;
  h: number;
  w: number;
  /** 0 on the lip, more behind it */
  d: number;
  /** how far the tip stands off its foot */
  lean?: number;
}

/** The woods, back to front, in stands with gaps between. Over the crown slots (x 300, 450, 790) they stay low and pale. */
export const WOODS_TREES: readonly WoodsTree[] = [
  // behind the lip: hazed by distance
  { kind: 'fir', x: 14, h: 66, w: 34, d: 0.55 },
  { kind: 'broadleaf', x: 64, h: 50, w: 74, d: 0.5 },
  { kind: 'fir', x: 106, h: 66, w: 32, d: 0.5 },
  { kind: 'cedar', x: 164, h: 60, w: 32, d: 0.5, lean: 2 },
  { kind: 'broadleaf', x: 218, h: 50, w: 58, d: 0.45 },
  { kind: 'fir', x: 262, h: 42, w: 22, d: 0.5 },
  { kind: 'fir', x: 276, h: 26, w: 16, d: 0.6 },
  { kind: 'fir', x: 324, h: 27, w: 16, d: 0.6 },
  { kind: 'cedar', x: 341, h: 48, w: 28, d: 0.5, lean: -2 },
  { kind: 'broadleaf', x: 414, h: 38, w: 48, d: 0.45 },
  { kind: 'fir', x: 474, h: 36, w: 20, d: 0.55 },
  { kind: 'cedar', x: 492, h: 46, w: 26, d: 0.5 },
  { kind: 'fir', x: 694, h: 30, w: 17, d: 0.5 },
  { kind: 'cedar', x: 726, h: 46, w: 27, d: 0.45 },
  { kind: 'broadleaf', x: 832, h: 32, w: 34, d: 0.45 },
  // on the lip
  { kind: 'broadleaf', x: 24, h: 52, w: 80, d: 0.15 },
  { kind: 'cedar', x: 86, h: 62, w: 38, d: 0.1 },
  { kind: 'broadleaf', x: 112, h: 34, w: 40, d: 0.05 },
  { kind: 'fir', x: 134, h: 68, w: 38, d: 0 },
  { kind: 'broadleaf', x: 186, h: 50, w: 70, d: 0 },
  { kind: 'cedar', x: 240, h: 60, w: 36, d: 0, lean: 4 },
  { kind: 'broadleaf', x: 366, h: 45, w: 60, d: 0 },
  { kind: 'fir', x: 396, h: 60, w: 36, d: 0, lean: -2 },
  { kind: 'broadleaf', x: 497, h: 30, w: 44, d: 0.05 },
  { kind: 'broadleaf', x: 710, h: 40, w: 54, d: 0 },
  { kind: 'cedar', x: 744, h: 42, w: 30, d: 0, lean: -2 },
  { kind: 'broadleaf', x: 842, h: 34, w: 42, d: 0 },
];

/** A fir: a trunk seen between uneven tiers of drooping boughs, each dark under and light on the sun's side. */
function layFir(L: WetLayer, t: WoodsTree, rng: Rng): void {
  const foot = skylineAt(t.x) + 3;
  const lean = t.lean ?? 0;
  const at = (v: number): Pt => ({ x: t.x + lean * v * v, y: foot - t.h * v });
  layWood(L, [grown([at(0), at(0.5), at(1)], rng.fork('trunk'), 0.3, t.h * 0.03, 0.35, 1)], BARK, rng, t.d);
  const leaves = new Leaves(ramp(CONIFER, t.d));
  const tones = ramp(CONIFER, t.d);
  const size = 3 * (1 - t.d * 0.2);
  // top bough last: each tier hangs over the one below it
  const tiers = Math.max(5, Math.round(t.h / 6.2));
  for (let k = 0; k < tiers; k++) {
    const v = 0.14 + 0.8 * ((k + rng.range(-0.2, 0.2)) / (tiers - 1 || 1));
    const reach = (t.w / 2) * Math.pow(1 - v * 0.94, 0.72) * (0.86 + 0.24 * Math.sin(k * 2.3 + t.x));
    for (const side of [-1, 1, 0] as const) {
      if (side && rng.next() < 0.16) continue; // a bough lost to snow
      const r = reach * (side ? rng.range(0.6, 1.25) : 0.55);
      const o = at(v + rng.range(-0.025, 0.025));
      const drop = r * rng.range(0.28, 0.6) + 1.2;
      const thick = 2.2 + r * 0.24;
      // the bough's dark underside
      const top: Pt[] = [];
      const low: Pt[] = [];
      for (let i = 0; i <= 5; i++) {
        const u = i / 5;
        const x = side ? o.x + side * r * u : o.x + r * (u * 2 - 1);
        const fall = side ? drop * u * u : drop * 0.5 * (u * 2 - 1) ** 2;
        const f = side ? Math.sin(Math.PI * (0.2 + 0.78 * u)) : Math.sin(Math.PI * (0.1 + 0.8 * u));
        top.push({ x, y: o.y + fall - thick * 0.45 * f });
        low.push({ x: x + rng.range(-0.8, 0.8), y: o.y + fall + thick * f * rng.range(0.55, 1.15) });
      }
      L.fill([...top, ...low.reverse()], tones[side > 0 ? 1 : 0]!, 0.72);
      const count = Math.round((r * (side ? 1 : 1.5) * thick * 2.1) / size);
      for (let i = 0; i < count; i++) {
        const u = side ? Math.sqrt(rng.next()) * 1.08 : rng.range(-1, 1);
        const q = rng.range(-0.6, 1.1);
        const x = side ? o.x + side * r * u : o.x + r * u;
        const y = o.y + (side ? drop * u * u : drop * 0.5 * u * u) + q * thick * (1 - 0.5 * Math.abs(u));
        const sun = side * 0.13 * Math.abs(u) + (side ? 0 : 0.05 + 0.1 * u);
        const light = 0.42 + sun - 0.3 * q + 0.1 * v + rng.range(-0.1, 0.1);
        const rot = Math.PI / 2 - (side || Math.sign(u)) * rng.range(0.25, 1.05);
        const len = size * rng.range(0.7, 1.35);
        leaves.add(light, (c) => leaf(c, x, y, len, len * 0.22, rot));
      }
      leaves.lay(L.ctx, 0.9);
    }
  }
  // the leader
  const tip = at(1);
  for (let i = 0; i < 5; i++) leaves.add(0.3 + i * 0.1, (c) => leaf(c, tip.x + (i - 2) * 0.5, tip.y + 1 + Math.abs(i - 2) * 1.6, size * 1.1, 0.45, -Math.PI / 2 + (i - 2) * 0.35));
  leaves.lay(L.ctx, 0.9);
}

/** A flat spray of leaves: half width and thickness, tilt and droop, the light it gets. */
interface Spray {
  x: number;
  y: number;
  w: number;
  h: number;
  tilt: number;
  droop: number;
  light: number;
}

/** A ragged mass under a spray's leaves, bumpy above and flatter below. */
function mass(t: Spray, k: number, rng: Rng, spike: number): Pt[] {
  const n = Math.max(12, Math.round((t.w + t.h) / 1.9));
  const ph = [rng.range(0, 6.3), rng.range(0, 6.3)];
  return Array.from({ length: n * 2 }, (_, i) => {
    const a = ((i + rng.range(-0.3, 0.3)) / (n * 2)) * Math.PI * 2;
    const r = k * (1 + 0.15 * Math.sin(a * 3 + ph[0]!) + 0.12 * Math.sin(a * 5 + ph[1]!)) ;
    const u = Math.cos(a) * r;
    const s = Math.sin(a) * r;
    const lift = i % 2 ? rng.range(0, 1) * spike : 0;
    return { x: t.x + u * t.w + Math.cos(a) * lift, y: t.y + s * t.h * (s > 0 ? 0.75 : 1) + t.w * t.tilt * u + t.droop * u * u + Math.sin(a) * lift };
  });
}

type LeafKind = 'plain' | 'maple' | 'needles' | 'plume';

/** One spray wet into the layer: a broken dark heart, then leaves whose tone follows the light in drifts. */
function laySpray(L: WetLayer, t: Spray, tones: readonly Pigment[], rng: Rng, size: number, kind: LeafKind): void {
  const drift = createSimplex2D(rng.fork('drift'));
  const leaves = new Leaves(tones);
  for (const k of kind === 'needles' || kind === 'maple' ? [0.8, 0.6] : [0.95, 0.74]) L.fill(mass(t, k * rng.range(0.93, 1.03), rng, size), tones[toneOf(t.light - 0.3, tones.length)]!, 0.62);
  const count = Math.round((Math.PI * t.w * t.h) / (size * size * (kind === 'needles' ? 0.85 : kind === 'maple' ? 0.55 : 0.8)));
  for (let i = 0; i < count; i++) {
    const u = rng.range(-1, 1);
    const rim = rng.next() < 0.28;
    const v = rim ? (rng.next() < 0.6 ? -1 : 1) * rng.range(0.85, 1.25) : rng.range(-1, 0.9);
    const x = t.x + u * t.w * (rim ? 1.07 : 1);
    const y = t.y + v * t.h * Math.sqrt(Math.max(0.05, 1 - u * u)) + t.w * t.tilt * u + t.droop * u * u;
    const light = t.light + 0.02 - 0.24 * v + 0.14 * u + 0.32 * drift(x / 10, y / 6) + rng.range(-0.08, 0.08);
    const r = size * rng.range(0.65, 1.15);
    if (kind === 'needles') {
      // a tuft of the pine's paired needles, fanning up off the twig
      const aim = -Math.PI / 2 + u * 0.7 + rng.range(-0.25, 0.25);
      leaves.add(light, (c) => {
        for (let k = -2; k <= 2; k++) leaf(c, x + Math.cos(aim + k * 0.42) * r * 0.8, y + Math.sin(aim + k * 0.42) * r * 0.8, r * 1.9, 0.42, aim + k * 0.42);
      });
    } else if (kind === 'maple') {
      const rot = Math.PI / 2 - u * 0.9 + rng.range(-0.7, 0.7);
      const squash = rng.range(0.55, 1);
      leaves.add(light, (c) => mapleLeaf(c, x, y, r, rot, squash));
    } else if (kind === 'plume') {
      // a cedar's cord-like shoots, upswept at their ends
      const rot = -Math.PI / 2 + u * 1.15 + rng.range(-0.45, 0.45);
      leaves.add(light, (c) => leaf(c, x, y, r * 2.3, r * 0.42, rot));
    } else {
      const rot = Math.PI / 2 - u * 1.1 + rng.range(-0.8, 0.8);
      const wid = r * rng.range(0.55, 0.95);
      leaves.add(light, (c) => leaf(c, x, y, r * 1.8, wid, rot));
    }
  }
  leaves.lay(L.ctx);
}

/** A cedar (sugi): a narrow column of rounded plumes, close on the trunk, its top blunt. */
function layCedar(L: WetLayer, t: WoodsTree, rng: Rng): void {
  const foot = skylineAt(t.x) + 3;
  const lean = t.lean ?? 0;
  const at = (v: number): Pt => ({ x: t.x + lean * v * v, y: foot - t.h * v });
  layWood(L, [grown([at(0), at(0.5), at(0.96)], rng.fork('trunk'), 0.3, t.h * 0.034, 0.5, 1)], BARK, rng, t.d);
  const tones = ramp(CONIFER, t.d);
  const n = Math.round(t.h / 4.4);
  for (let k = 0; k < n; k++) {
    const v = 0.2 + 0.77 * (k / (n - 1));
    const reach = (t.w / 2) * Math.sqrt(1 - Math.pow(Math.max(0, v - 0.18), 1.9)) * (1 - 0.35 * v);
    const side = k === n - 1 ? 0 : k % 3 === 2 ? rng.range(-0.25, 0.25) : k % 3 ? 1 : -1;
    const w = reach * rng.range(0.5, 0.74) + 1.2;
    const o = at(v);
    const u = side * (1 - w / (reach + 1.2)) * rng.range(0.9, 1.35);
    laySpray(L, { x: o.x + u * reach, y: o.y, w, h: w * rng.range(0.5, 0.68), tilt: u * 0.3, droop: w * 0.2, light: 0.4 + 0.16 * u + 0.08 * v }, tones, rng.fork(`plume-${k}`), 1.9 * (1 - t.d * 0.2), 'plume');
  }
}

/** A broadleaf crown: forked limbs under a dome of sprays, the low and left ones in shade, sky between them. */
function layBroadleaf(L: WetLayer, t: WoodsTree, rng: Rng): void {
  const foot = skylineAt(t.x) + 3;
  const rx = t.w / 2;
  const tones = ramp(BROADLEAF, t.d);
  const cy = foot - t.h * 0.6;
  const ry = t.h * 0.42;
  const sprays: Spray[] = [];
  const n = Math.max(5, Math.round(t.w / 5.4));
  for (let i = 0; i < n; i++) {
    // golden-angle placing: even over the dome, never in rows
    const a = i * 2.4 + rng.range(-0.3, 0.3);
    const r = Math.sqrt((i + 0.4) / n) * 0.8;
    const u = Math.cos(a) * r;
    const v = Math.sin(a) * r;
    const w = rx * rng.range(0.3, 0.46);
    sprays.push({ x: t.x + u * rx, y: cy + v * ry, w, h: w * rng.range(0.42, 0.58), tilt: u * 0.3, droop: w * 0.16, light: 0.5 - 0.2 * v + 0.13 * u });
  }
  sprays.sort((a, b) => b.y - a.y);
  const woods: Wood[] = [];
  const fork = { x: t.x + rng.range(-2, 2), y: foot - t.h * 0.26 };
  woods.push(grown([{ x: t.x, y: foot }, { x: (t.x + fork.x) / 2 + 0.8, y: foot - t.h * 0.12 }, fork], rng.fork('trunk'), 0.4, t.h * 0.042, t.h * 0.03));
  for (const [k, s] of sprays.entries()) {
    if (k % 2) continue;
    const mid = { x: fork.x + (s.x - fork.x) * 0.45, y: fork.y + (s.y - fork.y) * 0.62 };
    woods.push(grown([fork, mid, { x: s.x, y: s.y - s.h * 0.3 }], rng.fork(`limb-${k}`), 0.5, t.h * 0.022, 0.25));
  }
  const back = Math.ceil(sprays.length * 0.45);
  for (const [k, s] of sprays.slice(0, back).entries()) laySpray(L, { ...s, light: s.light - 0.14 }, tones, rng.fork(`back-${k}`), 1.65 * (1 - t.d * 0.2), 'plain');
  layWood(L, woods, BARK, rng, t.d);
  for (const [k, s] of sprays.slice(back).entries()) laySpray(L, s, tones, rng.fork(`front-${k}`), 1.65 * (1 - t.d * 0.2), 'plain');
}

/** The runs of the cliff top the woods stand on, either side of the notch. */
const RUNS: readonly (readonly [number, number])[] = [
  [-80, 546],
  [676, 884],
];
/** Plants grow here (slots.ts › back): the undergrowth stays off them. */
const CROWN_SLOTS = [300, 450, 790];

/** Undergrowth in clumps with gaps, and turf rolling over the edge: thin and broken here, a deep mossy tongue there. */
function* layLip(L: WetLayer, x0: number, x1: number, rng: Rng): Strokes {
  const noise = createSimplex2D(rng.fork('lip'));
  const slope = (x: number) => (skylineAt(x + 6) - skylineAt(x - 6)) / 12;
  const nearSlot = (x: number) => CROWN_SLOTS.some((s) => Math.abs(s - x) < 24);
  // turf first: tongues of moss down the rock, longest where water seeps
  for (let x = x0 + rng.range(4, 9); x < x1 - 3; x += rng.range(6, 15)) {
    const wet = noise(x / 31, 1.3);
    if (wet < -0.42) continue; // bare rock at the edge
    const w = rng.range(5, 9) * (1 + 0.3 * wet);
    const h = 1.8 + 3.6 * Math.max(0, wet + 0.3) * rng.range(0.5, 1.4);
    laySpray(L, { x, y: skylineAt(x) + 3 + h * 0.55, w, h, tilt: clamp(slope(x), -0.6, 0.6), droop: rng.range(-1, 1.5), light: 0.5 + 0.12 * noise(x / 13, 8) }, HANGING.slice(1), rng.fork(`turf-${Math.round(x * 8)}`), 1.25, 'plain');
  }
  L.flush();
  yield;
  // low shrubs and sasa, never a hedge: heights and tones change from clump to clump
  for (let x = x0 + rng.range(3, 12); x < x1 - 5; x += rng.range(8, 21)) {
    const thick = noise(x / 27, 4.4);
    if (thick < -0.3 || nearSlot(x)) continue;
    const w = rng.range(5, 10) * (1 + 0.35 * thick);
    const h = w * rng.range(0.42, 0.7);
    const sasa = rng.next() < 0.35;
    laySpray(L, { x, y: skylineAt(x) + 1.5 - h * 0.62, w, h, tilt: clamp(slope(x), -0.5, 0.5), droop: w * 0.12, light: rng.range(0.3, 0.5) }, sasa ? CONIFER : BROADLEAF, rng.fork(`shrub-${Math.round(x * 8)}`), rng.range(1.3, 1.65), sasa ? 'plume' : 'plain');
  }
}

/** Everything that hangs down the rock from the lip: roots, and trailing stems with small leaves. */
const ROOTS: readonly { x: number; run: number; dx: number; w: number }[] = [
  { x: 126, run: 30, dx: -7, w: 1.9 },
  { x: 134, run: 22, dx: 6, w: 1.6 },
  { x: 188, run: 26, dx: 5, w: 1.7 },
  { x: 243, run: 24, dx: 7, w: 1.8 },
  { x: 236, run: 17, dx: -5, w: 1.3 },
  { x: 363, run: 27, dx: -6, w: 1.7 },
  { x: 391, run: 34, dx: -4, w: 2 },
  { x: 399, run: 22, dx: 8, w: 1.6 },
  { x: 508, run: 34, dx: -7, w: 2.2 },
  { x: 515, run: 24, dx: 7, w: 1.9 },
  { x: 711, run: 26, dx: -6, w: 1.7 },
  { x: 741, run: 30, dx: 5, w: 1.8 },
  { x: 842, run: 34, dx: 4, w: 2.2 },
  { x: 849, run: 24, dx: 9, w: 1.8 },
];

const TRAILS: readonly { x: number; run: number }[] = [
  { x: 154, run: 30 },
  { x: 210, run: 22 },
  { x: 268, run: 26 },
  { x: 346, run: 32 },
  { x: 424, run: 20 },
  { x: 476, run: 28 },
  { x: 488, run: 38 },
  { x: 528, run: 22 },
  { x: 700, run: 34 },
  { x: 722, run: 24 },
  { x: 758, run: 26 },
  { x: 822, run: 30 },
  { x: 866, run: 26 },
];

function layRoots(L: WetLayer, x0: number, x1: number, rng: Rng): void {
  const woods: Wood[] = [];
  for (const [k, r] of ROOTS.entries()) {
    if (r.x < x0 || r.x >= x1) continue;
    const q = rng.fork(`root-${k}`);
    const y = skylineAt(r.x) + 2;
    // it feels its way down: out over the edge, then along the joints
    const bends = [0.3, 0.55, 0.78, 1].map((v) => ({ x: r.x + r.dx * v ** 0.7 + q.range(-2.4, 2.4) * (v < 1 ? 1 : 0.4), y: y + r.run * v }));
    const main = grown([{ x: r.x, y }, ...bends], q, 1.2, r.w, 0.2, 1);
    woods.push(main);
    for (let f = 0; f < k % 3; f++) {
      const from = main.path[Math.round(main.path.length * q.range(0.2, 0.7))]!;
      const side = q.next() < 0.7 ? -Math.sign(r.dx) : Math.sign(r.dx);
      const len = r.run * q.range(0.22, 0.55);
      woods.push(grown([from, { x: from.x + side * len * q.range(0.2, 0.6), y: from.y + len * 0.35 }, { x: from.x + side * len * q.range(0.3, 0.9), y: from.y + len }], q.fork(`fork-${f}`), 0.7, r.w * q.range(0.35, 0.6), 0.15));
    }
  }
  if (woods.length) layWood(L, woods, { body: ROOT.body, lit: ROOT.lit, shade: ROOT.deep, deep: ROOT.deep }, rng.fork('grain'));
  const leaves = new Leaves(HANGING);
  const stems: Pt[][] = [];
  for (const [k, t] of TRAILS.entries()) {
    if (t.x < x0 || t.x >= x1) continue;
    const q = rng.fork(`trail-${k}`);
    for (let s = q.int(1, 3); s > 0; s--) {
      const x = t.x + q.range(-6, 6);
      const y = skylineAt(x) + 3;
      const run = t.run * q.range(0.3, 1);
      const sway = q.range(-5, 5);
      const path = smoothPath([{ x, y }, { x: x + sway, y: y + run * 0.5 }, { x: x + sway * 0.4, y: y + run }], 2.4);
      stems.push(ribbon(path, () => 0.3));
      for (const [i, a] of path.entries()) {
        const u = i / path.length;
        for (const side of [-1, 1]) {
          if (q.next() < 0.38) continue;
          const len = 3 * (1 - u * 0.5) * q.range(0.5, 1.25);
          const turn = Math.PI / 2 - side * q.range(0.3, 1.2);
          leaves.add(0.7 - 0.2 * u + side * 0.1 + q.range(-0.15, 0.15), (c) => leaf(c, a.x + side * len * 0.45, a.y + 0.6, len, len * 0.42, turn));
        }
      }
    }
  }
  if (stems.length) fillTogether(L.ctx, stems, HANGING[1]!, 0.7);
  leaves.lay(L.ctx, 0.85);
}

/** The woods along the cliff top: the hazed row behind, the trees on the lip, then what grows over the edge. */
export function* paintCrownWoods(p: Painter, rng: Rng): Strokes {
  const box = (t: WoodsTree): Rect => ({ x: t.x - t.w * 0.75, y: skylineAt(t.x) - t.h - 6, w: t.w * 1.5, h: t.h + 14 });
  const rows = [WOODS_TREES.filter((t) => t.d > 0.3), WOODS_TREES.filter((t) => t.d <= 0.3)];
  // shade the woods throw on the rock under them, stepping out in three soft coats
  for (const [x0, x1] of RUNS) {
    const drop = createSimplex2D(rng.fork(`shade-${x0}`));
    const xs = Array.from({ length: Math.ceil((x1 - x0) / 4) + 1 }, (_, i) => Math.min(x1, x0 + i * 4));
    // dying out at the ends of the run and swelling under the thicker stands
    const deep = xs.map((x) => (10 + 8 * drop(x / 46, 1)) * Math.min(1, (x1 - x) / 40, (x - x0) / 40));
    const area = { x: x0 - 4, y: Math.min(...xs.map(skylineAt)), w: x1 - x0 + 8, h: 90 };
    yield* wetLayer(p, area, { opacity: 0.7, edge: 0.04, sharpness: 0.2, granulation: 0.4, granules: 0.1, flow: 0.4, flowScale: 30 }, function* (L) {
      for (const k of [1.5, 1, 0.55]) L.fill([...xs.map((x) => ({ x, y: skylineAt(x) + 4 })), ...xs.map((x, i) => ({ x, y: skylineAt(x) + 5 + deep[i]! * k })).reverse()], SHADE, 0.2);
      yield;
    });
  }
  for (const [r, row] of rows.entries()) {
    for (const [x0, x1] of [[-90, 110], [110, 300], [300, 560], [560, 900]] as const) {
      const own = row.filter((t) => t.x >= x0 && t.x < x1);
      if (!own.length) continue;
      const area = bounds(own.map(box).flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }]));
      yield* wetLayer(p, padRect(area, 3), LEAF_DRY, function* (L) {
        for (const t of own) {
          const q = rng.fork(`tree-${r}-${t.x}`);
          if (t.kind === 'fir') layFir(L, t, q);
          else if (t.kind === 'cedar') layCedar(L, t, q);
          else layBroadleaf(L, t, q);
          L.flush();
          yield;
        }
      });
    }
  }
  for (const [x0, x1] of [[-80, 140], [140, 340], [340, 546], [676, 884]] as const) {
    const ys = [x0, x1, (x0 + x1) / 2, ...ROOTS.map((t) => t.x)].filter((x) => x >= x0 && x <= x1).map(skylineAt);
    const top = Math.min(...ys, skylineAt(790 > x0 && 790 < x1 ? 790 : x0)) - 20;
    const q = rng.fork(`edge-${x0}`);
    yield* wetLayer(p, { x: x0 - 8, y: top, w: x1 - x0 + 16, h: Math.max(...ys) + 48 - top }, BARK_DRY, function* (L) {
      layRoots(L, x0, x1, q.fork('roots'));
      L.flush();
      yield;
      yield* layLip(L, x0, x1, q);
    });
  }
}

/** Trees leaning out over the drop: a pine left of the notch, a maple off the buttress. */
export const OVERHANG: readonly { kind: 'needles' | 'maple'; trunk: Pt[]; crowns: [number, number, number][] }[] = [
  {
    kind: 'needles',
    trunk: [
      { x: 512, y: 262 },
      { x: 520, y: 240 },
      { x: 538, y: 222 },
      { x: 566, y: 210 },
    ],
    crowns: [
      [566, 204, 30],
      [534, 214, 22],
      [598, 214, 20],
    ],
  },
  {
    kind: 'maple',
    trunk: [
      { x: 846, y: 238 },
      { x: 866, y: 226 },
      { x: 894, y: 222 },
      { x: 920, y: 230 },
    ],
    crowns: [
      [918, 222, 28],
      [884, 212, 22],
      [946, 240, 18],
    ],
  },
];

/** A leaning tree: its roots over the lip, a trunk lit along its upper side, a limb to every spray. */
export function* paintOverhang(p: Painter, rng: Rng): Strokes {
  for (const [k, tree] of OVERHANG.entries()) {
    const q = rng.fork(`lean-${k}`);
    const pine = tree.kind === 'needles';
    const tones = pine ? CONIFER : MAPLE;
    const sprays: Spray[] = [];
    for (const [x, y, r] of tree.crowns) {
      const n = pine ? 3 : 5;
      for (let i = 0; i < n; i++) {
        const v = (i + 0.5) / n - 0.5;
        const u = (i % 2 ? 1 : -1) * q.range(0.15, 0.42);
        const w = r * (pine ? q.range(0.52, 0.72) : q.range(0.4, 0.62));
        sprays.push({ x: x + u * r, y: y + v * r * (pine ? 0.75 : 1), w, h: w * (pine ? 0.3 : 0.27), tilt: u * 0.25, droop: w * (pine ? 0.08 : 0.22), light: 0.52 - 0.22 * v + 0.1 * u });
      }
    }
    sprays.sort((a, b) => b.y - a.y);
    const trunk = grown(tree.trunk, q.fork('trunk'), 1.1, 4.3, 1.3, 0.9);
    const woods: Wood[] = [trunk];
    for (const [i, s] of sprays.entries()) {
      const to = { x: s.x + s.w * 0.25 * Math.sign(s.x - tree.trunk[0]!.x), y: s.y + s.h * 0.2 };
      // the nearest wood behind it, so every limb runs outward
      const from = trunk.path.reduce((a, b) => (b.x <= s.x + 2 && Math.hypot(b.x - s.x, b.y - s.y) < Math.hypot(a.x - s.x, a.y - s.y) ? b : a));
      woods.push(grown([from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + 1.5 }, to], q.fork(`limb-${i}`), 0.7, 1.25, 0.3));
    }
    // a stub where a limb broke off
    const b = trunk.path[Math.round(trunk.path.length * 0.42)]!;
    woods.push(grown([b, { x: b.x - 2, y: b.y - 4 }, { x: b.x - 3, y: b.y - 8 }], q.fork('stub'), 0.2, 1.1, 0.5));
    const area = padRect(bounds([...tree.trunk, ...sprays.flatMap((s) => [{ x: s.x - s.w * 1.2, y: s.y - s.h * 2 }, { x: s.x + s.w * 1.2, y: s.y + s.h * 2 + s.droop }])]), 7);
    yield* wetLayer(p, area, LEAF_DRY, function* (L) {
      const back = Math.floor(sprays.length / 3);
      for (const [i, s] of sprays.entries()) {
        if (i === back) layWood(L, woods, BARK, q.fork('bark'));
        laySpray(L, i < back ? { ...s, light: s.light - 0.16 } : s, tones, q.fork(`spray-${i}`), pine ? 2.5 : 2.6, tree.kind);
        L.flush();
        yield;
      }
    });
  }
}

// ── ferns ────────────────────────────────────────────────────────────────────────────────

/** Fern tones: the fronds behind, the turned halves, the lit halves, the new tips. */
const FERN = { deep: '#4a5943', back: '#566748', shade: '#687c4a', body: '#849857', lit: '#a6b26b', tip: '#c5c98a', stalk: '#6b5a44', dead: '#93835f' } satisfies Record<string, Pigment>;
const FERN_DRY: DryOptions = { opacity: 0.96, edge: 0.26, edgeWidth: 0.6, sharpness: 0.5, centreLift: 0.04, granulation: 0.16, flow: 0.3, flowScale: 16, darken: 0.16, blend: 'source-over' };

export interface FernSpot {
  at: Pt;
  /** the longest frond */
  size: number;
  /** the open side: −1 left, 1 right */
  lean: number;
}

/** Fern crowns: past each ledge's ends, in clefts under the lip, and along the cliff's foot clear of its slots and the pool. */
export const FERN_SPOTS: readonly FernSpot[] = [
  ...LEDGES.flatMap((l, i) => [
    { at: { x: l.edge[0].x - 6, y: l.edge[0].y + 4 }, size: [50, 34, 56, 30, 44, 38][i]! * l.scale, lean: -1 },
    { at: { x: l.edge[1].x + 6, y: l.edge[1].y + 4 }, size: [32, 54, 40, 52, 36, 58][i]! * l.scale, lean: 1 },
  ]),
  { at: { x: 160, y: 640 }, size: 50, lean: -1 },
  { at: { x: 226, y: 636 }, size: 36, lean: 1 },
  { at: { x: 384, y: 634 }, size: 46, lean: 1 },
  { at: { x: 940, y: 614 }, size: 44, lean: 1 },
  { at: { x: 1034, y: 500 }, size: 34, lean: 1 },
  { at: { x: 278, y: 286 }, size: 20, lean: -1 },
  { at: { x: 872, y: 298 }, size: 24, lean: 1 },
  { at: { x: 690, y: 398 }, size: 20, lean: -1 },
];

/** A sword fern's frond: an arching stalk, close leaflets longest a third of the way up, both ends tapered. */
function layFrond(c: Ctx2D, base: Pt, angle: number, len: number, bend: number, face: number, tones: readonly [Pigment, Pigment, Pigment], rng: Rng): void {
  const n = Math.max(9, Math.round(len / 1.7));
  const spine: (Pt & { a: number })[] = [];
  let { x, y } = base;
  for (let i = 0; i <= n; i++) {
    const a = angle + bend * (i / n) ** 1.3;
    spine.push({ x, y, a });
    x += (Math.cos(a) * len) / n;
    y += (Math.sin(a) * len) / n;
  }
  const reach = (t: number) => len * 0.2 * face * Math.sin(Math.PI * Math.min(1, 0.08 + 0.94 * Math.pow(t, 0.72)));
  // the half turned up takes the light, the half under it stays dark
  const up = Math.cos(angle + bend * 0.5) >= 0 ? -1 : 1;
  for (const side of [-up, up]) {
    c.beginPath();
    for (let i = 2; i <= n; i++) {
      const q = spine[i]!;
      const l = reach(i / n) * rng.range(0.85, 1.1);
      if (l < 0.35) continue;
      const a = q.a + side * (1.22 - 0.45 * (i / n)) ;
      leaf(c, q.x + Math.cos(a) * l * 0.5, q.y + Math.sin(a) * l * 0.5 + l * 0.06, l * 1.06, Math.max(0.42, (len / n) * 0.62), a);
    }
    c.fillStyle = rgba(side === up ? tones[1] : tones[0], 0.95);
    c.fill();
  }
  newTip(c, spine, tones[2]);
  c.beginPath();
  const stalk = ribbon(spine, (t) => 0.42 * (1 - t * 0.75));
  stalk.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  c.closePath();
  c.fillStyle = rgba(mix(FERN.stalk, tones[1], 0.35), 0.85);
  c.fill();
}

/** The frond's newest leaflets, paler. */
function newTip(c: Ctx2D, spine: readonly (Pt & { a: number })[], pigment: Pigment): void {
  c.beginPath();
  for (const q of spine.slice(-4)) leaf(c, q.x, q.y, 1.7, 0.45, q.a);
  c.fillStyle = rgba(pigment, 0.9);
  c.fill();
}

/** One crown: old fronds hanging brown, dark fronds behind, lit ones arching out in front, a crozier or two. */
function layFern(L: WetLayer, f: FernSpot, rng: Rng): void {
  const c = L.ctx;
  const { at, size, lean } = f;
  // the dark it grows out of
  L.fill(mass({ x: at.x, y: at.y + 1, w: size * 0.13, h: size * 0.07, tilt: 0, droop: 0, light: 0 }, 1, rng, 0.8), HANGING[1]!, 0.7);
  const n = Math.max(3, Math.round(2 + size / 11));
  // rising from the crown, more of them toward the open side, then arching over so the tips hang
  const fan = (t: number) => -Math.PI / 2 + lean * (1.35 - 2 * t);
  const arch = (a: number) => (Math.cos(a) >= 0 ? 1 : -1) * rng.range(1, 2.1) * (0.6 + 0.5 * Math.abs(Math.cos(a)));
  if (size > 32) {
    const a = Math.PI / 2 - lean * rng.range(0.5, 0.8);
    layFrond(c, at, a, size * 0.42, -lean * 0.3, 0.5, [mix(FERN.dead, FERN.stalk, 0.4), FERN.dead, FERN.dead], rng);
  }
  for (let i = 0; i < n; i++) {
    const a = fan((i + rng.range(0, 1)) / n);
    layFrond(c, at, a, size * rng.range(0.5, 0.95), arch(a), rng.range(0.6, 0.9), [FERN.deep, FERN.back, FERN.shade], rng);
  }
  for (let i = 0; i < n; i++) {
    const a = fan((((i * 2) % n) + rng.range(0, 1)) / n);
    const sun = Math.cos(a) > 0;
    layFrond(c, at, a, size * rng.range(0.5, 1.08), arch(a), rng.range(0.6, 1.15), sun ? [FERN.shade, FERN.lit, FERN.tip] : [FERN.back, FERN.body, FERN.lit], rng);
  }
  if (size > 32) {
    const h = size * rng.range(0.24, 0.34);
    const x = at.x + rng.range(-0.08, 0.08) * size;
    const r = size * 0.024;
    const path: Pt[] = [{ x, y: at.y }, { x: x + lean * 0.6, y: at.y - h * 0.55 }, { x, y: at.y - h }];
    const curl = Array.from({ length: 9 }, (_, j) => ({ x: x + lean * (r - Math.cos(j * 0.75) * r * (1 - j * 0.08)), y: at.y - h - Math.sin(j * 0.75) * r * (1 - j * 0.08) }));
    L.fill(ribbon([...smoothPath(path, 1.5), ...curl], (t) => 0.5 - 0.2 * t), FERN.body, 0.9);
  }
}

/** The ferns, a small wet layer each: their fronds run together, and no drying pass reads the whole cliff. */
export function* paintFerns(p: Painter, rng: Rng): Strokes {
  for (const [i, f] of FERN_SPOTS.entries()) {
    const r = f.size * 1.1 + 3;
    yield* wetLayer(p, { x: f.at.x - r, y: f.at.y - r, w: r * 2, h: r * 1.8 }, FERN_DRY, function* (L) {
      layFern(L, f, rng.fork(`fern-${i}`));
    });
  }
}
