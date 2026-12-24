/**
 * The Japanese garden's boulders as solids (AJ4): where each stone's planes, splits, moss and wet
 * foot lie, as data, and the cut of those planes inside `rockOutline`. docs/systems/scene.md › Boulders.
 */
import type { Pt } from '../render/viewport';
import type { Rock } from './geometry';
import { rockOutline } from './paint-pond';

/** [across the stone −1..1, a fraction]: what the fraction measures is said where it is used. */
type Knot = readonly [number, number];

export interface BoulderForm {
  stone: 'granite' | 'schist';
  /** the crown's corners, as a fraction of the outline's height there: 1 touches the outline */
  crown: readonly Knot[];
  /** the lip between the lit top and the faces under it: 0 at the crown, 1 at the ground */
  lip: readonly Knot[];
  /** edges between the faces, from the lip (across) to the ground (across) */
  arris: readonly (readonly [number, number])[];
  /** how dark each face is, left to right (one more than `arris`) */
  tones: readonly number[];
  /** splits right through the stone, [across at the crown, across at the ground] */
  splits: readonly (readonly [number, number])[];
  /** the tilt of its beds (schist) */
  dip: number;
  /** moss lying on the top: from, to, how thick */
  cap?: readonly [number, number, number];
  /** how far the moss creeps up from the foot at the left end and at the right end, 0..1 */
  creep: readonly [number, number];
  /** the part of the foot that stands in the pond */
  wet?: readonly [number, number];
}

const FORMS: Readonly<Record<string, BoulderForm>> = {
  'rock-left-big': {
    stone: 'granite',
    crown: [[-1, 0.9], [-0.62, 1], [0.1, 0.93], [0.62, 1], [1, 0.72]],
    lip: [[-1, 0.3], [-0.66, 0.2], [-0.3, 0.42], [0.36, 0.34], [0.62, 0.16], [1, 0.24]],
    arris: [[-0.44, -0.56], [0.42, 0.56]],
    tones: [0.2, 0.46, 0.76],
    splits: [[0.06, 0.2]],
    dip: 0.05,
    cap: [0.02, 0.62, 0.8],
    creep: [0.55, 0.15],
    wet: [0.42, 1],
  },
  'rock-left-small': {
    stone: 'schist',
    crown: [[-1, 0.86], [-0.56, 1], [0.44, 0.84], [1, 0.62]],
    lip: [[-1, 0.24], [-0.5, 0.36], [0.24, 0.56], [1, 0.3]],
    arris: [[0.2, 0.34]],
    tones: [0.36, 0.8],
    splits: [],
    dip: 0.16,
    creep: [0.3, 0.6],
  },
  'rock-left-edge': {
    stone: 'schist',
    crown: [[-1, 0.5], [-0.28, 1], [0.6, 0.97], [1, 0.9]],
    lip: [[-1, 0.4], [-0.2, 0.44], [0.42, 0.2], [1, 0.24]],
    arris: [[-0.16, -0.26], [0.5, 0.58]],
    tones: [0.3, 0.6, 0.9],
    splits: [],
    dip: -0.14,
    cap: [-0.62, 0.08, 0.6],
    creep: [0.7, 0.1],
    wet: [0.35, 1],
  },
  'rock-back-left': {
    stone: 'schist',
    crown: [[-1, 0.56], [-0.5, 0.95], [0.32, 1], [0.74, 0.92], [1, 0.7]],
    lip: [[-1, 0.2], [-0.5, 0.44], [0.16, 0.28], [0.52, 0.4], [1, 0.3]],
    arris: [[-0.5, -0.62], [0.2, 0.28], [0.68, 0.74]],
    tones: [0.24, 0.5, 0.72, 0.92],
    splits: [[-0.12, -0.24]],
    dip: 0.1,
    cap: [-0.3, 0.12, 0.45],
    creep: [0.5, 0.35],
    wet: [-0.6, 0.72],
  },
  'rock-back-left-small': {
    stone: 'granite',
    crown: [[-1, 0.94], [-0.4, 1], [0.56, 0.84], [1, 0.7]],
    lip: [[-1, 0.26], [-0.2, 0.46], [0.5, 0.36], [1, 0.4]],
    arris: [[0.1, 0.02]],
    tones: [0.34, 0.76],
    splits: [],
    dip: 0,
    creep: [0.7, 0.4],
    wet: [-0.5, 0.6],
  },
  'rock-back-right': {
    stone: 'granite',
    crown: [[-1, 0.66], [-0.7, 1], [0.04, 0.94], [0.7, 1], [1, 0.86]],
    lip: [[-1, 0.3], [-0.36, 0.26], [0.1, 0.44], [0.56, 0.24], [1, 0.3]],
    arris: [[-0.32, -0.42], [0.5, 0.62]],
    tones: [0.13, 0.5, 0.86],
    splits: [[0.3, 0.12]],
    dip: -0.04,
    cap: [0.26, 0.86, 0.7],
    creep: [0.3, 0.75],
    wet: [-0.75, 0.55],
  },
  'rock-back-right-small': {
    stone: 'schist',
    crown: [[-1, 0.94], [-0.3, 1], [0.66, 0.8], [1, 0.6]],
    lip: [[-1, 0.24], [0, 0.42], [0.5, 0.5], [1, 0.3]],
    arris: [[0.2, 0.34]],
    tones: [0.4, 0.84],
    splits: [],
    dip: 0.18,
    creep: [0.35, 0.7],
    wet: [-0.7, 0.3],
  },
  'rock-lobe': {
    stone: 'granite',
    crown: [[-1, 0.86], [-0.5, 0.98], [0.3, 0.95], [0.72, 1], [1, 0.84]],
    lip: [[-1, 0.3], [-0.3, 0.46], [0.16, 0.36], [0.6, 0.2], [1, 0.3]],
    arris: [[-0.24, -0.36], [0.5, 0.58]],
    tones: [0.26, 0.54, 0.88],
    splits: [],
    dip: 0.06,
    cap: [-0.34, 0.2, 0.5],
    creep: [0.1, 0.8],
    wet: [-1, 0.05],
  },
  'rock-front-right': {
    stone: 'schist',
    crown: [[-1, 0.92], [-0.66, 1], [0.1, 0.92], [0.5, 1], [1, 0.52]],
    lip: [[-1, 0.13], [-0.4, 0.42], [0.1, 0.5], [0.5, 0.26], [1, 0.34]],
    arris: [[-0.42, -0.52], [0.2, 0.26], [0.64, 0.74]],
    tones: [0.13, 0.46, 0.7, 0.92],
    splits: [[0.42, 0.52]],
    dip: -0.09,
    cap: [-0.66, -0.12, 0.7],
    creep: [0.6, 0.5],
  },
  'rock-front-right-small': {
    stone: 'granite',
    crown: [[-1, 0.7], [-0.5, 1], [0.4, 0.94], [1, 0.82]],
    lip: [[-1, 0.3], [-0.1, 0.3], [0.5, 0.5], [1, 0.3]],
    arris: [[0.13, 0.36]],
    tones: [0.32, 0.8],
    splits: [],
    dip: 0,
    creep: [0.4, 0.75],
  },
  'rock-path': {
    stone: 'schist',
    crown: [[-1, 0.8], [-0.5, 1], [0.3, 0.93], [1, 0.7]],
    lip: [[-1, 0.3], [-0.1, 0.5], [0.5, 0.3], [1, 0.4]],
    arris: [[-0.06, -0.14]],
    tones: [0.3, 0.7],
    splits: [],
    dip: -0.12,
    creep: [0.75, 0.2],
  },
};

const PLAIN = FORMS['rock-front-right-small']!;

/** The stone's authored form (a rock without one is a plain granite block). */
export const boulderForm = (r: Rock): BoulderForm => FORMS[r.id] ?? PLAIN;

/** y on a polyline sorted by x, held flat past its ends. */
export function lineAt(line: readonly Pt[], x: number): number {
  if (x <= line[0]!.x) return line[0]!.y;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    if (b.x >= x) return b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return line[line.length - 1]!.y;
}

/** Where a vertical line at `x` (inside the polygon's width) enters and leaves a polygon. */
function spanAt(poly: readonly Pt[], x: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    if (a.x === b.x || (a.x - x) * (b.x - x) > 0) return;
    const y = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  });
  return [lo, hi];
}

/** Corners worn once: each is cut a little way along its sides (the ends stay). */
function worn(line: readonly Pt[]): Pt[] {
  const out: Pt[] = [line[0]!];
  for (let i = 1; i < line.length - 1; i++) {
    const [a, q, b] = [line[i - 1]!, line[i]!, line[i + 1]!];
    out.push({ x: q.x + (a.x - q.x) * 0.13, y: q.y + (a.y - q.y) * 0.13 }, { x: q.x + (b.x - q.x) * 0.13, y: q.y + (b.y - q.y) * 0.13 });
  }
  return [...out, line[line.length - 1]!];
}

/** A boulder cut into planes: three lines over x (crown, lip, ground) between its two ends. */
export interface BoulderCut {
  x0: number;
  x1: number;
  crown(x: number): number;
  lip(x: number): number;
  /** the front of its foot, where moss or water hides the rest */
  ground(x: number): number;
  /** world x of a place across the stone (−1..1) */
  at(u: number): number;
  /** the stone that shows: crown, ends and foot, all inside `rockOutline` */
  shape: Pt[];
}

export function cutBoulder(r: Rock, seed: number, form: BoulderForm = boulderForm(r)): BoulderCut {
  const outline = rockOutline(r, seed);
  const xs = outline.map((q) => q.x);
  // blunt ends: the outline comes to a point there
  const inset = r.w * 0.035;
  const [x0, x1] = [Math.min(...xs) + inset, Math.max(...xs) - inset];
  const at = (u: number) => (x0 + x1) / 2 + (u * (x1 - x0)) / 2;
  const across = (x: number) => ((x - x0) / (x1 - x0)) * 2 - 1;
  const held = (x: number) => Math.max(x0, Math.min(x1, x));
  const ground = (q: number) => {
    const x = held(q);
    return Math.min(r.y - r.h * (0.04 + 0.12 * Math.abs(across(x)) ** 2.4), spanAt(outline, x)[1]);
  };
  const top = worn(
    form.crown.map(([u, v]) => {
      const x = at(u);
      return { x, y: r.y - v * (r.y - spanAt(outline, x)[0]) };
    }),
  );
  const crown = (q: number) => Math.min(Math.max(lineAt(top, q), spanAt(outline, held(q))[0]), ground(q));
  const lipLine = form.lip.map(([u, f]) => ({ x: at(u), y: f }));
  const lip = (x: number) => crown(x) + lineAt(lipLine, x) * (ground(x) - crown(x));
  const steps = Math.max(24, Math.round((x1 - x0) / 2));
  const along = Array.from({ length: steps + 1 }, (_, i) => x0 + ((x1 - x0) * i) / steps);
  // the two ends lean in a little toward the top, each in its own way
  const [lean0, lean1] = [form.crown[1]![1], form.crown.at(-2)![1]].map((v) => r.w * (0.012 + 0.05 * (1 - v)));
  const side = (x: number, y0: number, y1: number, lean: number) =>
    Array.from({ length: 6 }, (_, i) => ({ x: x + lean * ((i + 1) / 7) ** 1.6 + (i % 2 ? 0.35 : -0.1) * Math.sign(lean), y: y0 + ((y1 - y0) * (i + 1)) / 7 }));
  const inner = along.filter((x) => x > x0 + lean0! && x < x1 - lean1!);
  const shape = [
    { x: x0, y: ground(x0) },
    ...side(x0, ground(x0), crown(x0), lean0!),
    ...inner.map((x) => ({ x, y: crown(x) })),
    ...side(x1, ground(x1), crown(x1), -lean1!).reverse(),
    { x: x1, y: ground(x1) },
    ...along.slice(1, -1).reverse().map((x) => ({ x, y: ground(x) })),
  ];
  return { x0, x1, crown, lip, ground, at, shape };
}
