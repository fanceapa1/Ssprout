/**
 * The Japanese garden's trees and shrubs (AJ1): opened-up crowns of leaf tiers with the branch line
 * showing through, trunks with a lit and a shaded side gripping a mossy rise, clipped azalea domes.
 * Lit from the upper left; far trees paler and quieter. docs/systems/scene.md › Trees.
 */
import type { Rng } from '../core/rng';
import { PIGMENTS, blob, bounds, createSimplex2D, lighten, mix, padRect, ribbon, rgba, smoothPath, type Ctx2D, type DryOptions, type FoliagePigments, type Painter, type Pigment, type WetLayer } from '../paint';
import { pathNormals } from '../paint/geometry';
import type { Pt } from '../render/viewport';
import type { ShrubSpec, TreeSpec } from './layout';
import { atmos, type Strokes } from './paint-land';
import { fillUnder } from './pavilion-kit';

/** Spring-pale foliage greens pushed back by `distance`. */
export function foliageFor(distance: number): FoliagePigments {
  return {
    light: atmos(lighten(PIGMENTS.sageLight, 0.04), distance),
    mid: atmos(mix(PIGMENTS.sap, PIGMENTS.sageLight, 0.35), distance),
    shadow: atmos(mix(PIGMENTS.sage, PIGMENTS.sap, 0.4), distance),
    dark: atmos(mix(PIGMENTS.olive, PIGMENTS.sage, 0.5), distance),
  };
}

/** Leaf tones from the inner dark to the sun, mixed light and yellow: the sky plate is multiplied over them. */
const LEAVES: readonly Pigment[] = ['#4d6350', '#6f8850', '#9dae58', '#c9cf70', '#e9e692', '#f8f2ba'];
/** Clipped azalea: tighter, cooler and a little darker than the trees. */
const AZALEA: readonly Pigment[] = ['#45543f', '#617248', '#808f55', '#a0aa66', '#c0c47e', '#d9d89c'];
const WOOD = { body: '#8f7d6a', lit: '#cdbb9f', shade: '#5f5459', deep: '#3d353a', moss: '#86934f' } satisfies Record<string, Pigment>;
const MOSS = { lit: '#b9bf6c', body: '#8b9a52', shade: '#5f7350', deep: '#46553f', litter: '#c2a063' } satisfies Record<string, Pigment>;

/** Pigments at a distance: paler, cooler, and closer to each other in value. */
const ramp = (tones: readonly Pigment[], d: number): Pigment[] => tones.map((t) => atmos(mix(t, tones[3]!, d * 0.5), d));

const LEAF_DRY: DryOptions = { opacity: 0.97, edge: 0.3, edgeWidth: 0.9, sharpness: 0.4, centreLift: 0.06, granulation: 0.22, granules: 0.06, flow: 0.32, flowScale: 26, darken: 0.25, blend: 'source-over' };
const BARK_DRY: DryOptions = { opacity: 0.98, edge: 0.35, edgeWidth: 1, sharpness: 0.38, centreLift: 0.05, granulation: 0.3, granules: 0.08, flow: 0.25, flowScale: 18, darken: 0.3, blend: 'source-over' };
const GROUND_DRY: DryOptions = { opacity: 0.8, edge: 0.12, edgeWidth: 2, sharpness: 0.3, centreLift: 0.05, granulation: 0.35, granules: 0.15, flow: 0.45, flowScale: 22 };

// ── leaves ───────────────────────────────────────────────────────────────────────────────

/** A small maple leaf: five pointed lobes fanning from the stalk, tipped toward or away from us. */
function mapleLeaf(c: Ctx2D, x: number, y: number, r: number, rot: number, squash: number): void {
  const at = (a: number, d: number, first = false) => {
    const px = x + Math.cos(rot + a) * r * d;
    const py = y + Math.sin(rot + a) * r * d * squash;
    if (first) c.moveTo(px, py);
    else c.lineTo(px, py);
  };
  at(Math.PI, 0.2, true);
  for (let k = -2; k <= 2; k++) {
    at(k * 0.88, 1 - Math.abs(k) * 0.16);
    if (k < 2) at(k * 0.88 + 0.44, 0.4);
  }
  c.closePath();
}

/** A plain pointed leaf, or a clipped azalea's when it is tiny. */
function ovalLeaf(c: Ctx2D, x: number, y: number, len: number, wid: number, rot: number): void {
  const dx = Math.cos(rot) * len * 0.5;
  const dy = Math.sin(rot) * len * 0.5;
  const nx = -Math.sin(rot) * wid;
  const ny = Math.cos(rot) * wid;
  c.moveTo(x - dx, y - dy);
  c.quadraticCurveTo(x + nx, y + ny, x + dx, y + dy);
  c.quadraticCurveTo(x - nx, y - ny, x - dx, y - dy);
  c.closePath();
}

interface LeafMark {
  x: number;
  y: number;
  r: number;
  rot: number;
  k: number;
}

/** Leaves gathered by tone, laid dark to light: one path a tone, so like leaves merge into a mass. */
function layLeaves(c: Ctx2D, byTone: readonly LeafMark[][], tones: readonly Pigment[], maple: boolean): void {
  for (const [i, marks] of byTone.entries()) {
    if (!marks.length) continue;
    c.beginPath();
    for (const m of marks) {
      if (maple) mapleLeaf(c, m.x, m.y, m.r, m.rot, m.k);
      else ovalLeaf(c, m.x, m.y, m.r * 1.9, m.r * 0.95 * m.k, m.rot);
    }
    c.fillStyle = rgba(tones[i]!, 0.86);
    c.fill();
  }
}

const toneOf = (light: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(light * n)));

/** A spray of foliage: half width, half thickness, tilt, the droop of its ends, how much light it gets. */
interface Tier {
  x: number;
  y: number;
  w: number;
  h: number;
  tilt: number;
  droop: number;
  light: number;
  front: boolean;
  /** its pad's index in the layout */
  pad: number;
  id: string;
}

/** Each pad as a few thinned sprays inside its old extent, no two alike, the lower ones shaded by the upper. */
export function tiersOf(tree: TreeSpec, rng: Rng): Tier[] {
  const b = bounds(tree.pads.map(([x, y]) => ({ x, y })));
  const out: Tier[] = [];
  for (const [i, [x, y, r]] of tree.pads.entries()) {
    const q = rng.fork(`pad-${i}`);
    const n = Math.max(3, Math.min(8, Math.round(r / 9.5)));
    const sun = 0.17 * (1 - (2 * (y - b.y)) / Math.max(1, b.h)) + 0.07 * (1 - (2 * (x - b.x)) / Math.max(1, b.w));
    let side = q.next() < 0.5 ? -1 : 1;
    for (let k = 0; k < n; k++) {
      const v = ((k + q.range(0.2, 0.8)) / n) * 2 - 1;
      const u = side * q.range(0.05, 0.5) * (1 - 0.5 * Math.abs(v));
      const w = r * q.range(0.42, 0.76) * (1 - 0.3 * Math.abs(v));
      side = -side;
      out.push({
        x: x + u * r,
        y: y + v * r * 0.5,
        w,
        h: Math.max(5, w * q.range(0.22, 0.36) + 2),
        tilt: u * q.range(0.1, 0.35),
        droop: w * q.range(0.06, 0.24),
        light: 0.53 + sun - 0.15 * v,
        front: q.next() > 0.28,
        pad: i,
        id: `${i}-${k}`,
      });
    }
  }
  return out;
}

/** A ragged mass: a tilted, arched lens, bumpy above and flatter below, its rim broken into leaf tips. */
function mass(t: Pick<Tier, 'x' | 'y' | 'w' | 'h' | 'tilt' | 'droop'>, kx: number, ky: number, dy: number, rng: Rng, spike: number): Pt[] {
  const w = t.w * kx;
  const h = t.h * ky;
  const n = Math.max(14, Math.round((w * 2 + h * 2) / 3.4));
  const ph = [rng.range(0, 6.3), rng.range(0, 6.3), rng.range(0, 6.3)];
  const out: Pt[] = [];
  const rim = (a: number, lift: number): Pt => {
    const k = 1 + 0.14 * Math.sin(a * 3 + ph[0]!) + 0.13 * Math.sin(a * 5 + ph[1]!) + 0.1 * Math.sin(a * 9 + ph[2]!);
    const u = Math.cos(a) * k;
    const s = Math.sin(a) * k;
    return { x: t.x + u * w + Math.cos(a) * lift, y: t.y + dy + s * h * (s > 0 ? 0.75 : 1) + t.w * t.tilt * u + t.droop * u * u + Math.sin(a) * lift * 0.8 };
  };
  for (let i = 0; i < n; i++) {
    const a = ((i + rng.range(-0.35, 0.35)) / n) * Math.PI * 2;
    out.push(rim(a, 0), rim(a + (Math.PI / n) * 0.8, rng.range(-0.2, 1) * spike));
  }
  return out;
}

/** One spray wet into the layer: a broken dark mass, then leaves whose tone follows the light in drifts, then gaps. */
function layTier(L: WetLayer, t: Tier, tones: readonly Pigment[], rng: Rng, bias: number, size: number, maple: boolean): void {
  const drift = createSimplex2D(rng.fork('drift'));
  const n = tones.length;
  const light = t.light + bias;
  // the dark heart in three uneven coats, so its edge steps down like a wash; neighbouring tones run into it
  for (const k of [0.92, 0.8, 0.64]) L.fill(mass(t, k * rng.range(0.92, 1.04), k * 0.86, t.h * 0.1, rng, size), tones[toneOf(light - 0.33, n)]!, 0.62);
  for (let i = 0; i < 4; i++) {
    const u = rng.range(-0.7, 0.7);
    const v = rng.range(-0.5, 0.5);
    const at = { x: t.x + u * t.w, y: t.y + v * t.h + t.w * t.tilt * u + t.droop * u * u };
    L.fill(blob(at.x, at.y, t.w * rng.range(0.14, 0.3), t.h * rng.range(0.25, 0.45), rng, { points: 12, irregularity: 0.4 }), tones[toneOf(light - 0.28 - v * 0.4, n)]!, 0.45);
  }
  const marks: LeafMark[][] = tones.map(() => []);
  const count = Math.round((Math.PI * t.w * t.h) / (size * size * 0.85));
  for (let i = 0; i < count; i++) {
    const u = rng.range(-1, 1);
    const edge = rng.next() < 0.26;
    const v = edge ? (rng.next() < 0.5 ? -1 : 1) * rng.range(0.85, 1.25) : rng.range(-1, 0.9);
    const reach = Math.sqrt(Math.max(0.05, 1 - u * u));
    const x = t.x + u * t.w * (edge ? 1.06 : 1);
    const y = t.y + v * t.h * reach + t.w * t.tilt * u + t.droop * u * u;
    const l = light + 0.03 - 0.26 * v - 0.12 * u + 0.34 * drift(x / 13, y / 7) + rng.range(-0.08, 0.08);
    // leaves hang outward and down from the spray
    const rot = Math.PI / 2 - u * 1.1 + rng.range(-0.8, 0.8);
    marks[toneOf(l, n)]!.push({ x, y, r: size * rng.range(0.65, 1.15), rot, k: rng.range(0.55, 1) });
  }
  layLeaves(L.ctx, marks, tones, maple);
}

/** Tiers in side-by-side groups, each one wet layer, so no part dries a whole crown. */
function* paintTiers(p: Painter, tiers: readonly Tier[], tones: readonly Pigment[], rng: Rng, bias: number, size: number, maple: boolean): Strokes {
  if (!tiers.length) return;
  const xs = [...tiers].sort((a, b) => a.x - b.x);
  const span = xs[xs.length - 1]!.x - xs[0]!.x;
  const groups = Math.max(1, Math.round(span / 190));
  for (let g = 0; g < groups; g++) {
    const own = xs.slice(Math.round((g * xs.length) / groups), Math.round(((g + 1) * xs.length) / groups)).sort((a, b) => b.y - a.y);
    if (!own.length) continue;
    const L = p.layer(padRect(bounds(own.flatMap((t) => [{ x: t.x - t.w, y: t.y - t.h - t.w * Math.abs(t.tilt) }, { x: t.x + t.w, y: t.y + t.h + t.w * Math.abs(t.tilt) + t.droop }])), size * 2 + 6));
    if (!L.empty) {
      for (const [i, t] of own.entries()) {
        layTier(L, t, tones, rng.fork(`tier-${t.id}`), bias, size, maple);
        if (i % 4 === 3) {
          L.flush();
          yield;
        }
      }
      L.flush();
      yield;
    }
    yield* L.dryParts(LEAF_DRY);
    yield;
  }
}

// ── wood ─────────────────────────────────────────────────────────────────────────────────

/** A piece of wood: its centreline from foot to tip and its half width at each point. */
interface Wood {
  path: Pt[];
  hw: number[];
}

const woodShape = (w: Wood): Pt[] => ribbon(w.path, (_, i) => w.hw[i]!);

/** A centreline through `ctrl` with the small bends a living branch has. */
function grown(ctrl: readonly Pt[], rng: Rng, amp: number): Pt[] {
  const path = smoothPath(ctrl, 4);
  const nm = pathNormals(path);
  const noise = createSimplex2D(rng);
  const n = path.length - 1;
  return path.map((q, i) => {
    const k = amp * Math.min(1, i / 3, (n - i) / 3) * (noise(i / 5, 3) + 0.5 * noise(i / 2.2, 9));
    return { x: q.x + nm[i]!.x * k, y: q.y + nm[i]!.y * k };
  });
}

/** The wood nearest to `q`: which piece, and where along it. */
function nearest(woods: readonly Wood[], q: Pt): { w: Wood; i: number; d: number } {
  let best = { w: woods[0]!, i: 0, d: Infinity };
  for (const w of woods) {
    for (const [i, r] of w.path.entries()) {
      const d = Math.hypot(r.x - q.x, r.y - q.y);
      if (d < best.d) best = { w, i, d };
    }
  }
  return best;
}

/** Everything the tree stands on: roots, stems, limbs, and the twigs that carry the leaf tiers. */
export function woodOf(tree: TreeSpec, tiers: readonly Tier[], rng: Rng): { roots: Wood[]; stems: Wood[]; limbs: Wood[]; twigs: Wood[] } {
  const w = tree.width;
  const stems = tree.stems.map((s, k): Wood => {
    const path = grown(s, rng.fork(`stem-${k}`), w * 0.085);
    const size = w * (k ? 0.7 : 0.86);
    const n = path.length - 1;
    // a stem that carries no limb at its tip thins out into the crown
    const tip = s[s.length - 1]!;
    const bare = !tree.limbs.some((l) => Math.hypot(l[0]!.x - tip.x, l[0]!.y - tip.y) < 4);
    return { path, hw: path.map((_, i) => size * (1 - 0.56 * Math.pow(i / n, 0.8)) * (bare ? Math.min(1, 0.15 + ((n - i) / n) * 2.4) : 1) + w * 0.5 * Math.max(0, 1 - (i * 4) / (w * 3.2)) ** 2) };
  });
  const limbs: Wood[] = [];
  for (const [k, l] of tree.limbs.entries()) {
    const from = nearest([...stems, ...limbs], l[0]!);
    // it leaves the parent along its grain, thickened at the collar
    const back = from.w.path[Math.max(0, from.i - Math.max(1, Math.round(w / 4)))]!;
    const on = { x: l[0]!.x + (l[1]!.x - l[0]!.x) * 0.3, y: l[0]!.y + (l[1]!.y - l[0]!.y) * 0.3 };
    const path = grown([back, on, ...l.slice(1)], rng.fork(`limb-${k}`), w * 0.16);
    const h0 = Math.max(w * 0.27, Math.min(from.w.hw[from.i]! * 0.84, w * 0.5));
    const n = path.length - 1;
    limbs.push({ path, hw: path.map((_, i) => 0.7 + (h0 - 0.7) * Math.pow(1 - i / n, 0.75) - h0 * 0.3 * Math.max(0, 1 - i / 3)) });
  }
  const thin = Math.max(0.5, w * 0.11);
  const twigs: Wood[] = [];
  // one bough a pad, from the nearest wood toward its middle; the pad's sprays branch off that bough
  for (const [k, [x, y, r]] of tree.pads.entries()) {
    const q = rng.fork(`bough-${k}`);
    const carrier = [...stems, ...limbs];
    const near = nearest(carrier, { x, y: y + r * 0.2 });
    // at a stem's or limb's tip the bough carries it on; elsewhere it forks off lower down
    const tip = near.i > near.w.path.length - 4;
    const at = tip ? near.w.path.length - 2 : Math.max(0, near.i - Math.round(near.d / 7));
    const from = near.w.path[at]!;
    const reach = { x: x + (x - from.x) * 0.12, y: y - r * 0.05 };
    const bow = { x: from.x + (reach.x - from.x) * 0.55 + q.range(-3, 3), y: from.y + (reach.y - from.y) * 0.42 + q.range(-3, 3) };
    const path = grown([from, bow, reach], q.fork('bend'), thin * 1.8);
    const n = path.length - 1;
    const h0 = tip ? near.w.hw[at]! : Math.min(near.w.hw[at]! * 0.8, thin * 2.2);
    const bough: Wood = { path, hw: path.map((_, i) => h0 * (1 - 0.72 * (i / n))) };
    twigs.push(bough);
    for (const t of tiers.filter((v) => v.pad === k)) {
      const m = rng.fork(`twig-${t.id}`);
      const side = Math.sign(t.x - x) || 1;
      const end = { x: t.x + side * t.w * 0.5, y: t.y + t.w * t.tilt * side * 0.5 + t.droop * 0.25 };
      const own = nearest([bough, ...(near.d < r ? [near.w] : [])], { x: t.x - side * t.w * 0.4, y: t.y + t.h });
      const a = own.w.path[Math.max(0, own.i - 2)]!;
      const main = grown([a, { x: a.x + (end.x - a.x) * 0.45, y: a.y + (end.y - a.y) * 0.75 }, end], m.fork('bend'), thin * 1.2);
      const l = main.length - 1;
      const g = Math.min(own.w.hw[own.i]! * 0.75, thin * 1.15);
      twigs.push({ path: main, hw: main.map((_, i) => g * (1 - 0.75 * (i / l))) });
      for (let j = 0; j < 4; j++) {
        const s0 = main[Math.round(l * m.range(0.4, 0.95))]!;
        const len = t.w * m.range(0.15, 0.4) * (m.next() < 0.75 ? side : -side);
        const tip = { x: s0.x + len, y: s0.y + m.range(-0.7, 0.3) * t.h };
        twigs.push({ path: [s0, { x: (s0.x + tip.x) / 2, y: (s0.y + tip.y) / 2 - Math.abs(len) * 0.12 }, tip], hw: [thin * 0.5, thin * 0.38, thin * 0.18] });
      }
    }
  }
  const roots: Wood[] = [];
  for (const [dx, dy, k] of [[-4.6, 0.55, 0.5], [-2.6, 1.05, 0.42], [2.4, 1.1, 0.44], [4.4, 0.45, 0.5], [6.1, 0.8, 0.3]] as const) {
    const r = rng.fork(`root-${dx}`);
    const b = tree.base;
    const reach = w * r.range(0.85, 1.15) * (1 - tree.distance * 0.3);
    const path = grown([{ x: b.x + dx * w * 0.12, y: b.y - w * 0.9 }, { x: b.x + dx * reach * 0.42, y: b.y - w * 0.05 + dy * w * 0.3 }, { x: b.x + dx * reach, y: b.y + dy * w }], r, w * 0.12);
    const n = path.length - 1;
    roots.push({ path, hw: path.map((_, i) => w * k * (1 - 0.97 * (i / n))) });
  }
  return { roots, stems, limbs, twigs };
}

/** A band along one side of a piece of wood, `from`..`to` across it (−1 its lit edge, 1 its shaded edge). */
function flank(w: Wood, from: number, to: number, wob: (i: number) => number = () => 0, i0 = 0, i1 = w.path.length - 1): Pt[] {
  const nm = pathNormals(w.path);
  const a: Pt[] = [];
  const b: Pt[] = [];
  for (let i = i0; i <= i1; i++) {
    const q = w.path[i]!;
    const s = nm[i]!.x * 0.8 + nm[i]!.y * 0.6 >= 0 ? 1 : -1;
    const h = w.hw[i]! * s;
    const f = h * (from + wob(i));
    a.push({ x: q.x + nm[i]!.x * f, y: q.y + nm[i]!.y * f });
    b.push({ x: q.x + nm[i]!.x * h * to, y: q.y + nm[i]!.y * h * to });
  }
  return [...a, ...b.reverse()];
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

/** Trunk, limbs and twigs in one wet layer: body, turned side, lit edge, grain, knots and moss. */
function* paintWood(p: Painter, tree: TreeSpec, form: ReturnType<typeof woodOf>, rng: Rng): Strokes {
  const d = tree.distance;
  const tone = (pig: Pigment) => atmos(mix(pig, WOOD.body, d * 0.35), d * 0.9);
  const { roots, stems, limbs, twigs } = form;
  const thick = [...roots, ...stems, ...limbs];
  const L = p.layer(padRect(bounds([...thick, ...twigs].flatMap((w) => w.path)), tree.width + 6));
  if (!L.empty) {
    const c = L.ctx;
    fillTogether(c, twigs.map(woodShape), tone(mix(WOOD.body, WOOD.deep, 0.55)), 0.9);
    fillTogether(c, thick.map(woodShape), tone(WOOD.body), 1);
    // the crown's shade on the limbs
    fillTogether(c, limbs.map(woodShape), tone(WOOD.shade), 0.3);
    for (const [k, w] of thick.entries()) {
      const wave = (i: number) => 0.16 * Math.sin(i * 0.55 + k) + 0.08 * Math.sin(i * 1.7 + k * 2);
      L.fill(flank(w, 0.02, 1, wave), tone(WOOD.shade), 0.62);
      L.fill(flank(w, 0.55, 1, wave), tone(WOOD.deep), 0.5);
      L.fill(flank(w, -0.98, -0.5, wave), tone(WOOD.lit), w.hw[0]! > tree.width * 0.6 ? 0.75 : 0.5);
    }
    L.flush();
    yield;
    for (const [k, w] of stems.entries()) {
      const r = rng.fork(`grain-${k}`);
      const nm = pathNormals(w.path);
      const n = w.path.length - 1;
      const on = (i: number, u: number): Pt => ({ x: w.path[i]!.x + nm[i]!.x * w.hw[i]! * u, y: w.path[i]!.y + nm[i]!.y * w.hw[i]! * u });
      // grain: long broken lines that follow the stem and part round the knots
      for (let m = 0; m < tree.width * 3.4; m++) {
        const u = r.range(-0.8, 0.8);
        const i0 = r.int(0, Math.max(1, n - 6));
        const seg: Pt[] = [];
        for (let i = i0; i <= Math.min(n, i0 + r.int(4, 13)); i++) seg.push(on(i, u + 0.07 * Math.sin(i * 0.8 + m)));
        if (seg.length < 3) continue;
        const fat = r.range(0.3, 0.75) * Math.min(1, tree.width / 7);
        L.fill(ribbon(seg, (t) => fat * Math.sin(Math.PI * Math.min(1, t + 0.05)) ** 0.7), tone(r.next() < 0.72 ? WOOD.deep : WOOD.lit), r.range(0.35, 0.7) * (1 - d * 0.6));
      }
      // a knot where a limb was taken off: a dark eye, a lit lower lip
      const at = on(Math.round(n * r.range(0.22, 0.6)), r.range(-0.35, 0.1));
      const size = tree.width * r.range(0.2, 0.28);
      const eye = Array.from({ length: 12 }, (_, i) => ({ x: at.x + Math.cos((i / 12) * 6.283) * size * 0.62, y: at.y + Math.sin((i / 12) * 6.283) * size }));
      L.fill(eye.map((e) => ({ x: e.x, y: e.y + size * 0.35 })), tone(WOOD.lit), 0.55);
      L.fill(eye, tone(WOOD.deep), 0.6);
      // moss up the damp side of the foot
      const top = Math.max(3, Math.round((tree.width * 4.5) / 4));
      for (let m = 0; m < tree.width * 7; m++) {
        const i = Math.min(n, Math.floor(top * r.next() ** 1.6));
        const q = on(i, r.range(-0.95, 0.75));
        c.beginPath();
        ovalLeaf(c, q.x + r.range(-1, 1), q.y + r.range(-2.5, 2.5), r.range(1.4, 3), r.range(0.8, 1.6), r.range(0.4, 2.6));
        c.fillStyle = rgba(tone(r.next() < 0.4 ? MOSS.lit : WOOD.moss), r.range(0.4, 0.75));
        c.fill();
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts(BARK_DRY);
  yield;
}

// ── the ground at a tree's foot ──────────────────────────────────────────────────────────

/** A low mossy rise with a dark grip under the roots, and leaves that fell on it. */
function* paintFoot(p: Painter, tree: TreeSpec, form: ReturnType<typeof woodOf>, rng: Rng, after: boolean): Strokes {
  const d = tree.distance;
  const w = tree.width;
  const b = tree.base;
  const rx = 24 + w * 4.8;
  const ry = 5 + w * 0.9;
  const tone = (pig: Pigment) => atmos(pig, d);
  if (!after) {
    // two soft coats with lost edges: moss thickening toward the trunk, never a disc
    for (const [k, h, a] of [[1.15, 1.25, 0.3], [0.62, 0.8, 0.42]] as const) {
      yield* p.parts.glaze(blob(b.x + w * 0.4, b.y + ry * 0.25, rx * k, ry * h, rng, { points: 30, irregularity: 0.35 }), tone(k > 1 ? MOSS.body : MOSS.shade), { rng, opacity: a, deform: 0.6, spread: 0.7, edge: 0.02, sharpness: 0.1 });
      yield;
    }
  }
  const L = p.layer({ x: b.x - rx * 1.3, y: b.y - ry * 2.2, w: rx * 2.6, h: ry * 5 });
  if (!L.empty) {
    const c = L.ctx;
    const dab = (x: number, y: number, len: number, wid: number, rot: number, pig: Pigment, a: number) => {
      c.beginPath();
      ovalLeaf(c, x, y, len, wid, rot);
      c.fillStyle = rgba(tone(pig), a);
      c.fill();
    };
    if (!after) {
      // a dark grip along the roots, a little to the right of each
      for (const r of form.roots) L.fill(ribbon(r.path.map((q) => ({ x: q.x + w * 0.12, y: q.y + w * 0.1 })), (t, i) => r.hw[i]! * 1.2 * (1 - t * 0.5) + 0.8 * (1 - t)), tone(MOSS.shade), 0.55);
    }
    for (let i = 0; i < rx * (after ? 1.4 : 3); i++) {
      const u = rng.gaussian(0, after ? 0.26 : 0.4);
      const v = rng.gaussian(0.1, 0.42);
      if (u * u + v * v > 1.1) continue;
      const x = b.x + u * rx;
      const y = b.y + (after ? 0.3 + Math.abs(v) * 0.7 : v) * ry + ry * 0.3 * u * u;
      const lit = (after ? 0.45 : 0.3) - v * 0.6 - u * 0.5 + rng.range(-0.5, 0.5);
      const far = Math.hypot(u, v);
      dab(x, y, rng.range(1.8, 3.6), rng.range(0.9, 1.7), -Math.PI / 2 + u * 0.9 + rng.range(-0.9, 0.9), lit > 0.3 ? MOSS.lit : lit > -0.35 ? MOSS.body : MOSS.shade, (after ? 0.8 : 0.42) * (1 - far * 0.7));
    }
    if (after) {
      for (let i = 0; i < 4 + w; i++) {
        c.beginPath();
        mapleLeaf(c, b.x + rng.gaussian(0, 0.6) * rx, b.y + rng.range(0.1, 1.6) * ry, rng.range(1.7, 2.4), rng.range(0, 6.3), 0.5);
        c.fillStyle = rgba(tone(rng.next() < 0.35 ? MOSS.litter : LEAVES[3]!), 0.85);
        c.fill();
      }
    }
    L.flush();
    yield;
  }
  yield* L.dryParts(after ? { ...LEAF_DRY, opacity: 0.9 } : GROUND_DRY);
  yield;
}

/** A tree: its rise, the tiers behind the branches, the wood, then the tiers in front. */
export function* paintTree(p: Painter, rng: Rng, tree: TreeSpec): Strokes {
  const d = tree.distance;
  const maple = tree.width > 8;
  const size = maple ? 3.4 : 2.5;
  const tones = ramp(LEAVES, d);
  const tiers = tiersOf(tree, rng.fork('tiers'));
  const form = woodOf(tree, tiers, rng.fork('wood'));
  yield* paintFoot(p, tree, form, rng.fork('foot'), false);
  yield* paintTiers(p, tiers.filter((t) => !t.front), tones, rng.fork('leaves'), -0.2, size, maple);
  yield* paintWood(p, tree, form, rng.fork('bark'));
  yield* paintFoot(p, tree, form, rng.fork('moss'), true);
  yield* paintTiers(p, tiers.filter((t) => t.front), tones, rng.fork('leaves'), 0, size, maple);
}

// ── shrubs ───────────────────────────────────────────────────────────────────────────────

interface Dome {
  x: number;
  y: number;
  rx: number;
  h: number;
}

/** A clipped dome: widest a third of the way up, tucked in at the foot. */
function domeShape(o: Dome, rng: Rng, k = 1): Pt[] {
  const out: Pt[] = [];
  const n = Math.max(40, Math.round(o.rx * 2.6));
  for (let i = 0; i <= n; i++) {
    const a = Math.PI * (1.12 - (1.24 * i) / n);
    const s = Math.sin(a);
    out.push({ x: o.x + Math.cos(a) * o.rx * k + rng.range(-0.9, 0.9), y: o.y - o.h * (0.3 + 0.7 * (s < 0 ? s * 0.75 : s ** 0.85) * k) + rng.range(-1.1, 0.7) });
  }
  out.push({ x: o.x + o.rx * 0.72, y: o.y + 0.5 }, { x: o.x - o.rx * 0.72, y: o.y + 0.5 });
  return out;
}

/** A clipped azalea (karikomi): low tight domes, light on their crowns, dark at a foot where the stems show. */
export function* paintShrub(p: Painter, rng: Rng, s: ShrubSpec): Strokes {
  const d = s.distance;
  const tones = ramp(AZALEA, d * 0.7);
  yield* p.parts.glaze({ cx: s.x + s.r * 0.16, cy: s.y + s.r * 0.04, rx: s.r * 1.18, ry: s.r * 0.15 }, atmos(MOSS.deep, d), { rng, opacity: 0.32, edge: 0, deform: 0.4, spread: 0.6, sharpness: 0.05 });
  yield;
  const flip = rng.next() < 0.5 ? -1 : 1;
  const domes: Dome[] = [
    { x: s.x + flip * s.r * 0.5, y: s.y - s.r * 0.05, rx: s.r * 0.5, h: s.r * 0.62 },
    { x: s.x - flip * s.r * 0.24, y: s.y, rx: s.r * 0.74, h: s.r * 0.88 },
    { x: s.x + flip * s.r * 0.42, y: s.y + s.r * 0.05, rx: s.r * 0.42, h: s.r * 0.4 },
  ];
  const L = p.layer({ x: s.x - s.r * 1.2, y: s.y - s.r * 1.1, w: s.r * 2.4, h: s.r * 1.35 });
  if (!L.empty) {
    for (const [k, o] of domes.entries()) {
      // opaque first: a trunk behind must not show through the leaves
      fillUnder(p, domeShape(o, rng.fork(`under-${k}`), 0.94).filter((q) => q.y < o.y - o.h * 0.2), tones[2]!);
      const r = rng.fork(`dome-${k}`);
      const drift = createSimplex2D(r.fork('drift'));
      const c = L.ctx;
      for (const k of [0.99, 0.92]) L.fill(domeShape(o, r, k), tones[2]!, 0.75);
      L.fill(mass({ x: o.x + o.rx * 0.14, y: o.y - o.h * 0.26, w: o.rx * 0.68, h: o.h * 0.28, tilt: -0.08, droop: 0 }, 1, 1, 0, r, 1.6), tones[1]!, 0.8);
      // the shaded foot and the stems in it
      L.fill(mass({ x: o.x + o.rx * 0.08, y: o.y - o.h * 0.1, w: o.rx * 0.6, h: o.h * 0.16, tilt: 0, droop: -o.h * 0.03 }, 1, 1, 0, r, 1.6), tones[0]!, 0.85);
      for (let i = 0; i < o.rx / 6; i++) {
        const x = o.x + r.range(-0.6, 0.6) * o.rx;
        L.fill(ribbon([{ x, y: o.y + 0.5 }, { x: x + r.range(-3, 3), y: o.y - o.h * r.range(0.16, 0.26) }], () => 0.55), atmos(WOOD.lit, d), 0.55);
      }
      const marks: LeafMark[][] = tones.map(() => []);
      const count = Math.round((o.rx * o.h * 1.6) / 2.6);
      for (let i = 0; i < count; i++) {
        const u = r.range(-1, 1);
        const top = 0.3 + 0.7 * Math.sqrt(1 - u * u);
        const v = r.range(0.1, 0.98);
        const x = o.x + u * o.rx * 0.98;
        const y = o.y - o.h * top * v;
        const l = 0.1 + 0.72 * v * (0.75 + 0.25 * top) - 0.2 * u + 0.18 * drift(x / 12, y / 7) + r.range(-0.07, 0.07);
        marks[toneOf(l, tones.length)]!.push({ x, y, r: r.range(0.9, 1.45), rot: -Math.PI / 2 + u * 1.1 + r.range(-0.8, 0.8), k: r.range(0.9, 1.4) });
      }
      layLeaves(c, marks, tones, false);
      L.flush();
      yield;
    }
  }
  yield* L.dryParts({ ...LEAF_DRY, edge: 0.14 });
  yield;
}
