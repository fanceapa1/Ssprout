/**
 * The oasis's water as data (O3, AO2): its palette, the falls' sheets, the oued's banks and bars, and the
 * boxes daylight and motion read. The painters are `paint-basin.ts`, `paint-seguia.ts` and
 * `paint-oued.ts`. docs/systems/scenery.md › Oasis › Water.
 */
import { bounds, resample, smoothPath, type Pigment } from '../../paint';
import type { Pt, Rect } from '../../render/viewport';
import { BASIN_STONE, BASIN_WATER, OUED_WATER, SEGUIA, SLUICE_WATER } from './geometry';
import { BAR, BASIN, BASIN_RIM, OUED, SEGUIA_FALLS, towardVp } from './layout';
import { BASIN_STEPS, SLUICE_GATE } from './shapes';

/** The water's palette: turquoise-teal shading to green-brown in the basin, milky in the oued. */
export const WATER = {
  light: '#9fd3c8',
  turquoise: '#5fb3ad',
  teal: '#3f8f8f',
  deep: '#2f6a68',
  // the basin's depths, where the teal goes green-brown
  murk: '#5e6a48',
  milk: '#c6e2df',
  milkMid: '#98c8ca',
  foam: '#d9eee8',
} satisfies Record<string, Pigment>;

/** The basin's dressed stone and lime-washed pisé, and the wet clay of the channels. */
export const STONE = {
  coping: '#ecd8b0',
  face: '#c99c78',
  faceShade: '#9e7a76',
  near: '#d2a983',
  joint: '#9a6a52',
  wet: '#6a5546',
  algae: '#7d8452',
  clay: '#c08a62',
  clayWet: '#8a5c46',
  sand: '#e6c88e',
  sandWet: '#b98f68',
  wood: '#7a5a42',
  woodLit: '#b48d64',
} satisfies Record<string, Pigment>;

const NL = BASIN[3]!;
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Where the seguia's last fall enters the basin: a notch through the left coping. */
export const BASIN_INLET = { from: { x: 514, y: 604 }, to: { x: towardVp(NL.x + BASIN_RIM.side, 602) + 10, y: 602 } };

/** A fall's half-width `k` down it: the channel's water at the lip, spreading as the sheet breaks into strands. */
export const fallHalf = (k: number): number => 6.5 + 3 * k * k;

/** A small fall's sheet over a terrace wall: a little wider at its foot. */
export function fallSheet(f: (typeof SEGUIA_FALLS)[number]): Pt[] {
  const { x, y } = f.top;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const w = fallHalf(t) + Math.sin(t * 9) * 0.6;
    left.push({ x: x - w, y: y - 1 + (f.drop + 1) * t });
    right.push({ x: x + w + Math.sin(t * 7 + 1) * 0.6, y: y - 1 + (f.drop + 1) * t });
  }
  return [...left, ...right.reverse()];
}

/** The oued's two banks, resampled to the same count, upstream first: left (outer) and right. */
const BANKS = (() => {
  const left = resample(smoothPath(OUED.slice(0, 8), 6), 6);
  const right = resample(smoothPath(OUED.slice(8).reverse(), 6), 6);
  const n = 48;
  const at = (path: readonly Pt[], t: number) => path[Math.min(path.length - 1, Math.round(t * (path.length - 1)))]!;
  return Array.from({ length: n + 1 }, (_, i) => [at(left, i / n), at(right, i / n)] as const);
})();

/** A point in the oued: `s` along it (0 upstream … 1 at the viewer's feet), `u` across (0 left bank, 1 right). */
export function ouedAt(s: number, u: number): Pt {
  const f = Math.max(0, Math.min(1, s)) * (BANKS.length - 1);
  const i = Math.min(BANKS.length - 2, Math.floor(f));
  const k = f - i;
  const [l0, r0] = BANKS[i]!;
  const [l1, r1] = BANKS[i + 1]!;
  return lerp(lerp(l0, r0, u), lerp(l1, r1, u), k);
}

/** A strip of the oued between `u0(s)` and `u1(s)`, from `s0` to `s1`. */
function ouedStrip(s0: number, s1: number, u0: (s: number) => number, u1: (s: number) => number): Pt[] {
  const a: Pt[] = [];
  const b: Pt[] = [];
  for (let s = s0; s <= s1 + 1e-6; s += 0.025) {
    a.push(ouedAt(s, u0(s)));
    b.push(ouedAt(s, u1(s)));
  }
  return [...a, ...b.reverse()];
}

/** The oued's sand bars: the big one on the inside of the bend, a sliver upstream, one near the viewer. */
export const OUED_BARS: readonly Pt[][] = [
  // the layout's bar (the slots keep off it), its head blunt upstream and its tail drawn out
  Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2;
    const k = 0.96 + 0.04 * Math.sin(a * 5) - 0.06 * Math.max(0, -Math.sin(a));
    return { x: BAR.cx + BAR.rx * k * Math.cos(a) * (1 - 0.3 * Math.max(0, Math.sin(a)) ** 2), y: BAR.cy + BAR.ry * k * Math.sin(a) * (1 + 0.12 * Math.max(0, Math.sin(a))) };
  }),
  ouedStrip(0.14, 0.3, (s) => 0.58 + 0.9 * (s - 0.22) ** 2 * 10, (s) => 0.7 - 0.9 * (s - 0.22) ** 2 * 10),
  ouedStrip(0.84, 1.02, (s) => 0.7 + 1.2 * (s - 0.94) ** 2 * 10, (s) => 0.92 - 0.5 * (s - 0.94) ** 2 * 10),
];

/** The boxes later tasks plate and animate: the basin, each fall, the oued (O5 daylight, O6 motion). */
export const WATER_BOXES: { basin: Rect; falls: Rect[]; oued: Rect; gate: Rect } = {
  basin: bounds(BASIN_STONE),
  falls: SEGUIA_FALLS.map((f) => {
    const b = bounds(fallSheet(f));
    return { x: b.x - 6, y: b.y, w: b.w + 12, h: b.h + 10 };
  }),
  oued: bounds(OUED_WATER),
  gate: bounds(SLUICE_GATE.cut),
};

/** The shapes daylight and motion read: the water inside the coping, the rim, the falls, the oued and its bars. */
export const WATER_SHAPES = {
  basin: BASIN_WATER,
  rim: BASIN_STONE,
  steps: BASIN_STEPS,
  gate: SLUICE_GATE,
  falls: SEGUIA_FALLS.map(fallSheet),
  seguia: SEGUIA,
  sluice: SLUICE_WATER,
  oued: OUED_WATER,
  bars: OUED_BARS,
} as const;
