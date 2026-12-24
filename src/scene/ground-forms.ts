/**
 * The Japanese garden's ground as a solid (AJ5): where its low moss mounds rise, how much light
 * falls at a point, where the worn path runs and how each stepping stone is cut. Data and plain
 * functions; `paint-garden-ground.ts` paints from them. docs/systems/scene.md › Ground.
 */
import { createRng } from '../core/rng';
import { closedResample, createSimplex2D, smoothPolygon } from '../paint';
import type { Pt } from '../render/viewport';
import { GARDEN_SLOTS } from './slots';
import { PATH, type Stone } from './geometry';
import { SHRUBS, TREES } from './layout';

/** Top of the painted ground (the far bank's lip), world y. */
export const GROUND_TOP = 408;

export interface Mound {
  /** the middle of its crest */
  x: number;
  y: number;
  /** half its width */
  rx: number;
  /** how far the crest drops toward its ends */
  drop: number;
  /** how far down its lit side turns into shade */
  fall: number;
  /** how strongly it stands out, 0..1 */
  k: number;
}

/** Far to near. Their crests are lit and stand against the hollow behind; both ends are lost. */
export const MOUNDS: readonly Mound[] = [
  { x: 120, y: 440, rx: 330, drop: 14, fall: 34, k: 0.6 },
  { x: 1250, y: 440, rx: 330, drop: 14, fall: 34, k: 0.6 },
  { x: 330, y: 462, rx: 210, drop: 26, fall: 44, k: 0.8 },
  { x: 120, y: 540, rx: 400, drop: 34, fall: 84, k: 0.75 },
  { x: 780, y: 424, rx: 420, drop: 8, fall: 26, k: 0.5 },
  { x: 1400, y: 520, rx: 300, drop: 22, fall: 60, k: 0.85 },
  { x: 290, y: 632, rx: 330, drop: 44, fall: 100, k: 0.8 },
  { x: 1400, y: 668, rx: 330, drop: 34, fall: 92, k: 1 },
  { x: 90, y: 716, rx: 320, drop: 40, fall: 110, k: 0.7 },
  { x: 470, y: 752, rx: 250, drop: 48, fall: 120, k: 0.95 },
  { x: 1150, y: 748, rx: 270, drop: 50, fall: 120, k: 0.95 },
  { x: 1500, y: 792, rx: 280, drop: 40, fall: 120, k: 0.7 },
  { x: 230, y: 826, rx: 360, drop: 54, fall: 140, k: 0.8 },
  { x: 1300, y: 850, rx: 370, drop: 54, fall: 140, k: 0.85 },
  { x: 560, y: 884, rx: 150, drop: 40, fall: 100, k: 0.75 },
  { x: 1040, y: 890, rx: 160, drop: 42, fall: 100, k: 0.75 },
];

const noise = createSimplex2D(createRng('garden-ground'));
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** 0 far (the far bank) … 1 near (the bottom of the sheet). */
export const nearness = (y: number): number => clamp01((y - GROUND_TOP) / (980 - GROUND_TOP));

/** A mound's crest at world x (hand-cut: it wanders). */
export function crestAt(m: Mound, x: number): number {
  const u = (x - m.x) / m.rx;
  return m.y + m.drop * u * u + (3.4 * noise(x / 46, m.y) + 1.3 * noise(x / 13, m.y + 9)) * (0.5 + nearness(m.y));
}

/** The far bank's lip at world x. */
export const lipAt = (x: number): number => GROUND_TOP + 8 * noise(x / 230, 3) + 3 * noise(x / 60, 9) + 1.2 * noise(x / 14, 5);

/** How much light the moss holds at (x, y): 0 in a deep hollow … 1 on a sunny crest. */
export function lightAt(x: number, y: number): number {
  let v = 0.56 + 0.1 * noise(x / 210, y / 80) + 0.05 * noise(x / 60 + 7, y / 24);
  for (const m of MOUNDS) {
    const u = (x - m.x) / m.rx;
    if (Math.abs(u) >= 1) continue;
    const d = y - crestAt(m, x);
    if (d > m.fall * 1.6 || d < -m.fall) continue;
    // both ends lost, the crest found and lost along its length (slanted: no upright edges in the shade)
    const k = m.k * (1 - u ** 4) ** 2 * (0.72 + 0.5 * noise((x + d * 2.4) / 95, m.y + 67 + d / 60));
    if (d >= 0) v += k * (0.34 * Math.exp((-d / m.fall) * 2.8) - 0.2 * smooth(0.45, 0.95, d / m.fall) * smooth(1.6, 1, d / m.fall) - 0.09 * smooth(0, 0.8, u));
    else v -= k * 0.5 * Math.exp((d / m.fall) * 3.6);
  }
  // under the trees: a broken shade
  for (const t of TREES) {
    const r = 26 + t.width * 13;
    const q = Math.hypot((x - t.base.x - r * 0.2) / (r * 1.5), (y - t.base.y - 6) / (r * 0.42));
    if (q < 1) v -= 0.3 * (1 - q) * (1 - t.distance * 0.5) * smooth(-0.35, 0.25, noise(x / 17, y / 7));
  }
  for (const s of SHRUBS) {
    const q = Math.hypot((x - s.x - s.r * 0.2) / (s.r * 1.4), (y - s.y - 2) / (s.r * 0.4));
    if (q < 1) v -= 0.25 * (1 - q) * (1 - s.distance * 0.5);
  }
  return clamp01(v);
}

/** 1 where a plant may stand: fewer and softer marks there, so that it reads. */
export function calmAt(x: number, y: number): number {
  let v = 0;
  for (const s of GARDEN_SLOTS) {
    if (Math.abs(s.x - x) > 90 || Math.abs(s.y - y) > 60) continue;
    const r = 58 * s.scale;
    v = Math.max(v, 1 - Math.hypot(s.x - x, (s.y - 6 - y) * 1.8) / r);
  }
  return clamp01(v * 1.6);
}

/** The path's middle and half width at world y: it follows the stones and opens toward the viewer. */
function pathAt(y: number): { x: number; w: number } {
  const s = PATH;
  let i = 0;
  while (i < s.length - 2 && s[i + 1]!.y > y) i++;
  const [a, b] = [s[i]!, s[i + 1]!];
  const t = Math.max(-0.6, Math.min(1.6, (y - a.y) / (b.y - a.y)));
  const x = a.x + (b.x - a.x) * t;
  const rx = a.rx + (b.rx - a.rx) * t;
  // less swing than the stones themselves, wider at the beach
  return { x: 796 + (x - 796) * 0.55, w: rx * 1.18 + 14 + 40 * smooth(752, 722, y) };
}

/** 1 on the worn path, 0 on the moss, between them where the moss creeps in (ragged). */
export function bareAt(x: number, y: number): number {
  if (y < 712) return 0;
  const { x: cx, w } = pathAt(y);
  const d = Math.abs(x - cx) + (13 * noise(x / 34, y / 22) + 6 * noise(x / 11, y / 8)) * (0.6 + 0.5 * nearness(y));
  return smooth(w + 7, w - 7, d) * smooth(712, 722, y);
}

/** One stepping stone as cut: its top face, how thick it stands and what it is made of. */
export interface StepStone {
  top: Pt[];
  thick: number;
  granite: boolean;
  at: Stone;
}

/** Each stone's corners: turn (in turns) and reach (1 touches its ellipse), split by hand. */
const CUTS: readonly (readonly (readonly [number, number])[])[] = [
  [[0.03, 1.0], [0.1, 1.12], [0.24, 0.9], [0.36, 1.1], [0.46, 1.04], [0.55, 1.0], [0.63, 1.12], [0.79, 0.9], [0.9, 1.1]],
  [[0.99, 0.92], [0.08, 1.12], [0.27, 0.96], [0.38, 1.12], [0.5, 0.96], [0.62, 1.14], [0.74, 0.94], [0.87, 1.02]],
  [[0.04, 1.08], [0.16, 1.02], [0.3, 0.92], [0.4, 1.12], [0.52, 1.0], [0.6, 1.1], [0.82, 0.96], [0.93, 1.12]],
  [[0.0, 1.02], [0.11, 1.12], [0.21, 0.98], [0.37, 1.04], [0.47, 1.1], [0.61, 1.0], [0.7, 1.02], [0.88, 1.14]],
  [[0.05, 1.1], [0.2, 0.94], [0.35, 1.12], [0.49, 0.92], [0.6, 1.14], [0.77, 0.94], [0.9, 1.12]],
  [[0.02, 1.0], [0.12, 1.14], [0.32, 0.96], [0.42, 1.08], [0.54, 1.04], [0.66, 1.08], [0.84, 0.98], [0.94, 1.1]],
];

/** The path's stones, near to far, inside the ellipses the slots are kept clear of. */
export function stepStones(path: readonly Stone[]): StepStone[] {
  return path.map((s, i) => {
    const thick = 2 + s.ry * 0.18;
    const cut = CUTS[i % CUTS.length]!;
    const corners = cut.map(([a, r]) => ({ x: s.x + Math.cos(a * Math.PI * 2) * s.rx * r * 0.93, y: s.y - thick * 0.45 + Math.sin(a * Math.PI * 2) * s.ry * r * 0.88 }));
    return { at: s, thick, granite: i % 3 !== 1, top: closedResample(smoothPolygon(corners, 1), 3).map((q) => ({ x: q.x + noise(q.x / 9, q.y / 9 + i) * 1.5, y: q.y + noise(q.x / 9 + 30, q.y / 9 + i) * 0.6 })) };
  });
}
