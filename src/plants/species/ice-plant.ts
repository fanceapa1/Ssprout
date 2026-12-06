import type { Rng } from '../../core/rng';
import { PIGMENTS, mix, type Painter } from '../../paint';
import {
  lobeBody,
  lobeFlowers,
  spill,
  type Bloom,
  type Bloomlet,
  type Colourway,
  type Finger,
  type Greens,
  type Lobe,
  type RimFinger,
} from '../lib/ice-plant-paint';
import { clamp01, ease, lerp } from '../lib/small-growth';
import { groundShadow, plantFrame, seedMound } from '../lib/small-paint';
import { SMALL_DESIGN, SMALL_SIZE } from '../lib/small-size';
import type { SpeciesDef } from '../types';

/**
 * Ice plant (Lampranthus): a low, spreading mat of fat three-sided finger leaves in tufts, with
 * satin-rayed daisies gathered in drifts over it. Magenta or hot pink, or red-crimson by seed.
 */

const GREENS: Greens = { leaf: '#86a888', deep: '#4f735f', pale: '#bcd0aa' };
const EYE = '#f2d24a';
const BUD = '#b3a98e';

export type ColourwayName = 'magenta' | 'hot-pink' | 'crimson';

const COLOURWAYS: Record<ColourwayName, Colourway> = {
  magenta: { shade: '#6c4664', mid: '#c0489a', pale: '#f0b8da', eye: EYE, bud: BUD },
  'hot-pink': { shade: '#74505f', mid: '#d2569f', pale: '#f7c6e0', eye: EYE, bud: BUD },
  crimson: { shade: '#6a3f43', mid: '#c23a58', pale: '#f4b4c0', eye: EYE, bud: BUD },
};

export interface IcePlantPlan {
  colourway: ColourwayName;
  lobes: { lobe: Lobe; window: [number, number]; fingers: Finger[]; flowers: Bloomlet[] }[];
  rim: RimFinger[];
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function pickColourway(rng: Rng): ColourwayName {
  const t = rng.next();
  return t < 0.5 ? 'magenta' : t < 0.72 ? 'hot-pink' : 'crimson';
}

function makeLobe(rng: Rng, cx: number, cy: number, rx: number, rd: number, h: number): Lobe {
  const blooms: Bloom[] = [];
  const n = rng.int(5, 8);
  for (let i = 0; i < n; i++) {
    const t = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * 0.85;
    blooms.push({ a: Math.cos(t) * d, b: Math.sin(t) * d, r: rng.range(0.3, 0.55), shift: rng.chance(0.42) ? rng.range(0.5, 1) : -rng.range(0.5, 1) });
  }
  const wobble = Array.from({ length: 40 }, () => rng.gaussian(0, 0.05));
  for (let t = rng.int(2, 3); t > 0; t--) {
    const at = rng.int(0, 39);
    const bump = rng.range(0.1, 0.17);
    for (const [d, w] of [[0, 1], [1, 0.6], [-1, 0.6]] as const) wobble[(at + d + 40) % 40]! += bump * w;
  }
  return { cx, cy, rx, rd, h, q: rng.range(0.5, 0.65), blooms, wobble };
}

const FLOWER_R = [2.4, 3.4] as const;
/** A low mat: the small class's scale in a box cut down to it, so its flower target sits on the flowers. */
export const ICE_PLANT_BOX = { w: SMALL_SIZE, h: 48 } as const;
const DESIGN = { w: SMALL_DESIGN.w, h: (SMALL_DESIGN.w * ICE_PLANT_BOX.h) / SMALL_SIZE };

interface Drift {
  a: number;
  b: number;
  s: number;
  w: number;
}

function makeFlowers(rng: Rng, l: Lobe, window: readonly [number, number], cap: number): Bloomlet[] {
  const drifts: Drift[] = Array.from({ length: rng.int(3, 4) }, () => {
    const t = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * 0.7;
    return { a: Math.cos(t) * d, b: Math.sin(t) * d, s: rng.range(0.13, 0.26), w: rng.range(0.7, 1) };
  });
  const density = (a: number, b: number) => {
    let v = 0.015;
    for (const d of drifts) v += d.w * Math.exp(-(((a - d.a) ** 2 + (b - d.b) ** 2) / (2 * d.s * d.s)));
    return Math.min(1, v);
  };
  const out: Bloomlet[] = [];
  for (let tries = 0; tries < 2400 && out.length < cap; tries++) {
    const t = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * 0.95;
    const a = Math.cos(t) * d;
    const b = Math.sin(t) * d;
    const dens = density(a, b);
    if (rng.next() > dens) continue;
    const r = rng.range(FLOWER_R[0], FLOWER_R[1]) * (0.72 + 0.4 * dens);
    if (out.some((f) => Math.hypot((f.a - a) * l.rx, (f.b - b) * l.rd) < (f.r + r) * rng.range(0.3, 0.5))) continue;
    const first = Math.max(0.4, window[1] - 0.14);
    const start = lerp(first, 0.88, rng.next() ** 0.9);
    out.push({
      a,
      b,
      r,
      rot: rng.range(0, Math.PI * 2),
      rays: rng.int(17, 25),
      tips: Array.from({ length: 8 }, () => rng.next()),
      jit: rng.gaussian(0, 0.07),
      open: [start, start + 0.12],
      tilt: rng.chance(0.22) ? rng.range(0.05, 0.2) : rng.range(0.3, 1),
      lean: rng.gaussian(0, 0.35),
      maxOpen: rng.chance(0.34) ? rng.range(0.3, 0.75) : 1,
      key: `f-${out.length}`,
    });
  }
  return out;
}

export function planIcePlant(rng: Rng): IcePlantPlan {
  const colourway = pickColourway(rng.fork('colour'));
  const mainRx = rng.range(17, 19.5);
  const specs: { cx: number; cy: number; rx: number; rd: number; h: number; window: [number, number] }[] = [
    { cx: rng.gaussian(0, 1.5), cy: rng.range(-2.5, -0.5), rx: mainRx, rd: mainRx * rng.range(0.8, 0.9), h: rng.range(6, 7.5), window: [0, 0.5] },
  ];
  const side = rng.chance(0.5) ? 1 : -1;
  const sat = (cx: number, cy: number, rx: number, h: number, w: [number, number]) => specs.push({ cx, cy, rx, rd: rx * rng.range(0.7, 0.85), h, window: w });
  sat(side * rng.range(13, 15), rng.range(0, 3), rng.range(10.5, 12), rng.range(3.5, 4.5), [0.12, 0.56]);
  sat(-side * rng.range(13, 15), rng.range(-1, 3), rng.range(10, 11.5), rng.range(3, 4), [0.16, 0.6]);
  sat(rng.gaussian(0, 4), rng.range(8, 10), rng.range(11, 13), rng.range(2.5, 3.5), [0.2, 0.64]);
  if (rng.chance(0.6)) sat(rng.range(-11, 11), rng.range(-9, -7), rng.range(8, 10), rng.range(4, 5), [0.1, 0.5]);

  const lobes = specs.map((s, i) => {
    const r = rng.fork(`lobe-${i}`);
    const lobe = makeLobe(r.fork('shape'), s.cx, s.cy, s.rx, s.rd, s.h);
    const fingers: Finger[] = [];
    const tufts = Math.round(s.rx * 1.25);
    for (let j = 0; j < tufts; j++) {
      const t = r.range(0, Math.PI * 2);
      const d = Math.sqrt(r.next()) * 0.93;
      const rim = d * d;
      const start = clamp01(d * 0.15 + r.next() * 0.25);
      const nf = r.int(4, 6);
      const spread = lerp(Math.PI, 0.95, rim);
      for (let q = 0; q < nf; q++) {
        fingers.push({
          a: Math.cos(t) * d + r.gaussian(0, 0.02),
          b: Math.sin(t) * d + r.gaussian(0, 0.02),
          turn: r.range(-spread, spread),
          pitch: clamp(lerp(1.0, 0.3, rim) + r.gaussian(0, 0.2), 0.12, 1.25),
          len: r.range(3.6, 5.8),
          wid: r.range(1.5, 2.3),
          tone: r.next(),
          tip: r.chance(0.4) ? r.range(0.3, 1) : 0,
          start: clamp01(start + r.range(0, 0.06)),
          key: `fg-${j}-${q}`,
        });
      }
    }
    const flowers = makeFlowers(r.fork('flowers'), lobe, s.window, Math.round(s.rx * 2.7));
    return { lobe, window: s.window, fingers, flowers };
  });
  const order = lobes.map((l, i) => i).sort((x, y) => lobes[x]!.lobe.cy - lobes[y]!.lobe.cy);
  const sorted = order.map((i) => lobes[i]!);

  const rim: RimFinger[] = [];
  sorted.forEach((l, li) => {
    const r = rng.fork(`rim-${li}`);
    const groups = Array.from({ length: r.int(3, 5) }, () => ({ t: r.range(0.02, 0.98) * Math.PI, w: r.range(0.1, 0.3), reach: r.range(0.5, 1.5) }));
    const n = Math.round(l.lobe.rx * 1.1);
    for (let j = 0; j < n; j++) {
      const grp = groups[r.int(0, groups.length - 1)]!;
      const t = clamp(grp.t + r.gaussian(0, grp.w), 0.02, Math.PI - 0.02);
      const d = r.range(0.78, 0.95);
      rim.push({
        lobe: li,
        a: Math.cos(t) * d,
        b: Math.sin(t) * d,
        turn: r.gaussian(0, 0.4),
        pitch: r.range(-0.25, 0.3),
        len: r.range(2.6, 4.2) * grp.reach * r.range(0.7, 1.15),
        wid: r.range(1.3, 2),
        tone: r.next(),
        tip: r.chance(0.5) ? r.range(0.3, 1) : 0,
        start: r.range(0.3, 0.62),
        key: `rim-${li}-${j}`,
      });
    }
  });
  return { colourway, lobes: sorted, rim };
}

const icePlant: SpeciesDef = {
  id: 'ice-plant',
  name: 'Ice Plant',
  nativeName: 'Lampranthus',
  nativeLang: 'la',
  // a South African garden plant, planted in Mediterranean coastal gardens and wild nowhere in the vocabulary
  range: { realms: [], biomes: [], climates: [], cultivatedIn: ['mediterranean'] },
  tier: 1,
  habitats: ['meadow', 'rock', 'path'], sites: ['wall'],
  sizeClass: 'small',
  size: { w: ICE_PLANT_BOX.w, h: ICE_PLANT_BOX.h },
  anchor: { x: 0.5, y: 0.55 },
  description: 'Ice plant — a wall spilling over with satin daisies that close at dusk.',
  bloomColor: '#c42b93',
  pollinators: true,
  draw(p: Painter, rng: Rng, opts) {
    const plan = planIcePlant(rng.fork('plan'));
    const g = clamp01(opts.growth);
    const end = plantFrame(p, this, opts, DESIGN);
    try {
      const r = rng.fork('paint');
      const colour = COLOURWAYS[plan.colourway];
      seedMound(p, r.fork('seed'), g, { rx: 9 });
      groundShadow(p, r, { rx: 30, ry: 6, k: ease(g, 0.08, 0.5), opacity: 0.1, pigment: mix(PIGMENTS.shadow, PIGMENTS.stoneWarm, 0.4) });
      const grown = plan.lobes.map((o) => ({ l: o.lobe, k: ease(g, o.window[0], o.window[1]) ** 0.5 }));
      const wash = ease(g, 0.55, 0.9);
      plan.lobes.forEach((o, i) => {
        const { l, k } = grown[i]!;
        if (k < 0.02) return;
        const outline = lobeBody(p, r.fork(`body-${i}`), l, k, o.fingers, GREENS, { opacity: 0.95 * clamp01(k * 10), cover: wash }, o.flowers, g);
        lobeFlowers(p, r.fork(`flowers-${i}`), l, k, outline, o.flowers, g, colour, { wash, opacity: 0.95 });
      });
      spill(p, r.fork('spill'), grown, plan.rim, g, GREENS);
    } finally {
      end();
    }
  },
};

export default icePlant;
