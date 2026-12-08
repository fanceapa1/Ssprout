/**
 * The Greek coast's composition (G1, ADR 0360): draft B's shapes moved onto the final layout. The
 * far hill and village, the sea, the temple promontory, the broken shoreline, the three terraces
 * and their walls, the path, the beach and the rock shelf; the skyline traced from the painted
 * silhouette, the terraces' lifts, the sky layout, the view and the ambience.
 * docs/systems/scenery.md › Coast.
 */
import type { SkyLayout } from '../../ambience/sky-layout';
import type { Habitat } from '../../plants/types';
import { WORLD_W, type Pt, type Rect } from '../../render/viewport';
import { perspectiveScale } from '../../scene/slots';
import type { SceneryAmbience } from '../types';

/** The sea's horizon: the far hill and the promontory stand on it. */
export const HORIZON = 400;

/** The far hill across the bay, upper left, down to the sea right of the village. */
export const FAR_HILL: readonly Pt[] = [
  { x: -20, y: 338 }, { x: 60, y: 320 }, { x: 150, y: 306 }, { x: 240, y: 300 }, { x: 320, y: 308 },
  { x: 390, y: 332 }, { x: 446, y: 362 }, { x: 490, y: 388 }, { x: 516, y: HORIZON },
  { x: -20, y: HORIZON },
];
/**
 * The village's house blocks on the hill's seaward slope (top-left corner, width, height): the
 * harbour row, the tiers above it climbing to the crest, and the thin outskirts behind the pine.
 * `VILLAGE_CUBES` (shapes.ts) fills each with houses.
 */
export const VILLAGE: readonly Rect[] = [
  { x: 232, y: 382, w: 65, h: 15.5 }, { x: 307, y: 382, w: 29, h: 15.5 }, { x: 341, y: 382, w: 37, h: 15.5 },
  { x: 236, y: 368, w: 46, h: 15 }, { x: 289, y: 368, w: 37, h: 15 }, { x: 332, y: 368, w: 38, h: 15 },
  { x: 240, y: 354, w: 40, h: 15 }, { x: 286, y: 354, w: 32, h: 15 }, { x: 324, y: 354, w: 38, h: 15 },
  { x: 246, y: 340, w: 32, h: 15 }, { x: 284, y: 340, w: 28, h: 15 }, { x: 318, y: 340, w: 32, h: 15 },
  { x: 252, y: 326, w: 46, h: 15 }, { x: 304, y: 326, w: 26, h: 15 },
  { x: 118, y: 340, w: 50, h: 14 }, { x: 150, y: 321, w: 40, h: 14 }, { x: 150, y: 360, w: 46, h: 16 }, { x: 96, y: 368, w: 44, h: 16 },
  { x: 200, y: 376, w: 28, h: 14 }, { x: 424, y: 376, w: 46, h: 10 }
];
/** The blue-domed chapel on the crest: the foot of its dome. */
export const CHAPEL: Pt = { x: 266, y: 301 };
/** The windmills on the ridge right of the chapel: foot, height and base width. */
export const WINDMILLS: readonly { x: number; y: number; h: number; w: number }[] = [
  { x: 304, y: 311, h: 10, w: 6.4 },
  { x: 341, y: 322, h: 8, w: 5.4 },
];

/** The near limestone promontory: its point on the left, rising to the right edge; its foot is the top terrace's back. */
export const PROMONTORY: readonly Pt[] = [
  { x: 636, y: 414 }, { x: 652, y: 400 }, { x: 680, y: 393 }, { x: 830, y: 393 }, { x: 870, y: 378 },
  { x: 930, y: 352 }, { x: 1010, y: 330 }, { x: 1110, y: 314 }, { x: 1250, y: 302 }, { x: 1400, y: 294 },
  { x: 1620, y: 298 }, { x: 1620, y: 500 }, { x: 1300, y: 502 }, { x: 1040, y: 504 }, { x: 900, y: 498 },
  { x: 800, y: 478 }, { x: 716, y: 450 }, { x: 664, y: 428 },
];
/** The temple's stylobate on the point, and its columns (x, height; the short ones broken). */
export const STYLOBATE = { x0: 680, x1: 830, y: 393 } as const;
export const COLUMN_W = 16;
export const COLUMNS: readonly { x: number; h: number }[] = [
  { x: 700, h: 92 }, { x: 738, h: 96 }, { x: 776, h: 58 }, { x: 810, h: 72 },
];
/** The architrave's fragment over the two tall columns, and the fallen drum. */
export const ARCHITRAVE = { x0: 688, x1: 752, h: 12 } as const;
export const DRUM: Pt = { x: 856, y: 388 };
/** Small far Aleppo pines along the promontory's back: foot x, height and lean (rad, + to the right). */
export const PROMONTORY_PINES: readonly { x: number; h: number; lean: number }[] = [
  { x: 948, h: 30, lean: 0.14 }, { x: 1006, h: 44, lean: -0.2 }, { x: 1084, h: 58, lean: 0.26 }, { x: 1166, h: 36, lean: -0.08 },
  { x: 1252, h: 50, lean: 0.3 }, { x: 1334, h: 64, lean: -0.22 }, { x: 1590, h: 46, lean: 0.12 },
];

/** The moored caique, its hull's waterline centre. */
export const CAIQUE: Pt = { x: 430, y: 500 };

/**
 * The shoreline, top to bottom (ADRs 0360, 0388): the top and middle terraces end in headlands
 * whose faces drop into the sea (the line runs along their feet), and steps come down to the beach.
 */
export const SHORE_EDGE: readonly Pt[] = [
  // the top terrace's back edge, its headland's west corner and the foot of its face
  { x: 900, y: 498 }, { x: 876, y: 507 }, { x: 850, y: 516 }, { x: 824, y: 527 }, { x: 800, y: 536 }, { x: 780, y: 544 },
  { x: 764, y: 552 }, { x: 760, y: 580 }, { x: 762, y: 620 }, { x: 786, y: 625 }, { x: 810, y: 629 }, { x: 834, y: 633 },
  { x: 848, y: 634 },
  // the middle terrace's back edge, broken by the ledge (GO8): its west corner, its low face's
  // foot over a sliver of water, then the rim in front of it on to the bastion's west corner
  { x: 822, y: 641 }, { x: 796, y: 648 }, { x: 772, y: 654 }, { x: 750, y: 660 },
  { x: 748, y: 676 }, { x: 751, y: 692 }, { x: 772, y: 691 }, { x: 792, y: 690 }, { x: 806, y: 690 },
  { x: 780, y: 698 }, { x: 752, y: 706 }, { x: 728, y: 712 }, { x: 706, y: 717 }, { x: 690, y: 726 },
  { x: 688, y: 752 }, { x: 691, y: 778 }, { x: 714, y: 782 }, { x: 738, y: 786 }, { x: 760, y: 789 },
  // the lower terrace's back edge down to the steps
  { x: 740, y: 797 }, { x: 716, y: 805 }, { x: 696, y: 810 }, { x: 684, y: 812 }, { x: 676, y: 846 },
];

/** The beach's waterline, left to right, ending at the foot of the steps (a point of the shoreline). */
export const WATERLINE_EDGE: readonly Pt[] = [
  { x: -20, y: 756 }, { x: 120, y: 742 }, { x: 300, y: 748 }, { x: 450, y: 762 }, { x: 560, y: 780 }, { x: 640, y: 800 }, { x: 684, y: 812 },
];
/** The pebble beach: the waterline, then its back where the rock shelf begins. */
export const BEACH: readonly Pt[] = [
  ...WATERLINE_EDGE, { x: 676, y: 846 }, { x: 636, y: 850 }, { x: 600, y: 842 }, { x: 540, y: 826 }, { x: 420, y: 810 }, { x: 220, y: 800 }, { x: 90, y: 830 }, { x: -20, y: 832 },
];
/** The beach's back, left to right: where the rock shelf rises out of the sand (GO8: 10–25 higher, so the pools clear the bottom dissolve). */
export const SHELF_TOP: readonly Pt[] = BEACH.slice(WATERLINE_EDGE.length).reverse();
/** The rock shelf below the beach with its pools, out to the bottom-left corner (the paper's margin fades its lower part). */
export const SHELF: readonly Pt[] = [...SHELF_TOP, { x: 650, y: 1020 }, { x: -20, y: 1020 }];
/**
 * A rock pool's basin: its bowl and the lobes that square its corners (centre offsets and radii), so
 * no pool is one oval (GO8). Each lobe stays inside the bowl's box, so the bowl is the basin's extent.
 */
export interface Pool {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  lobes: readonly { dx: number; dy: number; rx: number; ry: number }[];
}
export const POOLS: readonly Pool[] = [
  { cx: 240, cy: 818, rx: 56, ry: 12, lobes: [{ dx: 30, dy: 3, rx: 24, ry: 9 }, { dx: -32, dy: -3, rx: 22, ry: 9 }] },
  { cx: 396, cy: 828, rx: 52, ry: 13, lobes: [{ dx: 28, dy: 3, rx: 22, ry: 10 }, { dx: -26, dy: -4, rx: 24, ry: 9 }, { dx: -8, dy: 4, rx: 30, ry: 9 }] },
  { cx: 494, cy: 833.5, rx: 34, ry: 11, lobes: [{ dx: 16, dy: 2, rx: 16, ry: 8 }, { dx: -15, dy: -2, rx: 17, ry: 8 }] },
];
/** Rocks in the shallows the spray reaches: base centre x, y and width. */
export const SPLASH_ROCKS: readonly { x: number; y: number; w: number }[] = [
  { x: 190, y: 712, w: 46 }, { x: 384, y: 724, w: 62 }, { x: 590, y: 670, w: 74 }, { x: 630, y: 772, w: 52 },
];
/** Blocks fallen from the headlands' faces, in the water at their feet (and one by the beach steps, on the land). */
export const SHORE_BOULDERS: readonly { x: number; y: number; w: number }[] = [
  { x: 748, y: 618, w: 30 }, { x: 678, y: 770, w: 30 },
  { x: 694, y: 818, w: 40 },
];
export const SHORE_SCRUB: readonly { x: number; y: number; rx: number; ry: number }[] = [
  { x: 878, y: 540, rx: 36, ry: 16 }, { x: 812, y: 680, rx: 40, ry: 16 }, { x: 752, y: 806, rx: 36, ry: 14 },
  { x: 708, y: 836, rx: 24, ry: 12 },
];

/** The dry-stone walls: top edge (left to right) and face height; each holds the terrace above it. */
export interface Wall {
  edge: readonly Pt[];
  h: number;
}
export const WALLS: readonly Wall[] = [
  { edge: [{ x: 856, y: 578 }, { x: 1100, y: 572 }, { x: 1350, y: 566 }, { x: 1620, y: 560 }], h: 40 },
  { edge: [{ x: 772, y: 716 }, { x: 1000, y: 708 }, { x: 1300, y: 700 }, { x: 1620, y: 694 }], h: 44 },
  { edge: [{ x: 690, y: 855 }, { x: 900, y: 848 }, { x: 1250, y: 840 }, { x: 1620, y: 834 }], h: 48 },
];

/** All the land: the promontory's foot, the broken shoreline, the steps' foot, the bottom edge. */
export const LAND: readonly Pt[] = [
  { x: 1620, y: 496 }, { x: 1300, y: 498 }, { x: 1040, y: 500 }, ...SHORE_EDGE, { x: 650, y: 1020 }, { x: 1620, y: 1020 },
];

/** The big gnarled olive on the top terrace, right of the path. */
export const OLIVE = { base: { x: 1290, y: 540 }, crown: { x: 1290, y: 330 }, rx: 210, ry: 120 } as const;
/** The leaning Aleppo pine framing the left edge, on its rock at the beach's west end: its foot and its trunk's top. */
export const PINE = { base: { x: 166, y: 762 }, top: { x: 96, y: 420 } } as const;

/** The gravel path from the viewer's feet up the terraces to the olive, nearest first, and where it climbs a wall. */
export const PATH: readonly Pt[] = [
  { x: 900, y: 1000 }, { x: 906, y: 930 }, { x: 920, y: 870 }, { x: 944, y: 800 }, { x: 972, y: 740 },
  { x: 1008, y: 680 }, { x: 1050, y: 620 }, { x: 1090, y: 570 }, { x: 1130, y: 522 },
];
/** Stone flights: up each wall on the path, and down from the lower terrace to the beach. */
export const STEPS: readonly { x: number; y: number; n: number }[] = [
  { x: 924, y: 852, n: 3 }, { x: 990, y: 712, n: 3 }, { x: 1094, y: 574, n: 3 }, { x: 642, y: 811, n: 4 },
];

/** The top of a closed shape at x (its highest crossing), or null where it does not reach. */
function topAt(poly: readonly Pt[], x: number): number | null {
  let best: number | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    if ((x < a.x && x < b.x) || (x > a.x && x > b.x)) continue;
    const y = a.x === b.x ? Math.min(a.y, b.y) : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
    if (best === null || y < best) best = y;
  }
  return best;
}

/** Each column's outline (a broken one cut on a slant), with the architrave's fragment. */
export const TEMPLE_SHAPES: readonly (readonly Pt[])[] = [
  ...COLUMNS.map(({ x, h }) => {
    const top = STYLOBATE.y - h;
    return [{ x: x - COLUMN_W / 2, y: top }, { x: x + COLUMN_W / 2, y: top + (h < 80 ? 6 : 0) }, { x: x + COLUMN_W / 2, y: STYLOBATE.y }, { x: x - COLUMN_W / 2, y: STYLOBATE.y }];
  }),
  (() => {
    const top = STYLOBATE.y - Math.max(COLUMNS[0]!.h, COLUMNS[1]!.h) - ARCHITRAVE.h;
    return [{ x: ARCHITRAVE.x0, y: top }, { x: ARCHITRAVE.x1, y: top }, { x: ARCHITRAVE.x1 - 2, y: top + ARCHITRAVE.h }, { x: ARCHITRAVE.x0 + 2, y: top + ARCHITRAVE.h }];
  })(),
];

/**
 * The highest painted edge at x behind the garden: the far hill, the sea's horizon, the promontory
 * and the columns. The pines and the architrave are left out, so the sky runs between the columns
 * under it and multiplies over them (as over the oasis's palms) instead of leaving paper.
 */
export function silhouetteAt(x: number): number {
  let y = HORIZON;
  for (const poly of [FAR_HILL, PROMONTORY, ...TEMPLE_SHAPES.slice(0, COLUMNS.length)]) {
    const t = topAt(poly, x);
    if (t !== null && t < y) y = t;
  }
  // past the world's edges the hill and the promontory run on
  if (x < FAR_HILL[0]!.x) y = Math.min(y, FAR_HILL[0]!.y);
  if (x > WORLD_W + 20) y = Math.min(y, 298);
  return y;
}

/**
 * The open sky's lower edge, left → right, sampled from the painted silhouette. Each sample takes
 * the lowest edge within a step either side, so the sky runs between the columns rather than
 * leaving paper. The olive, the leaning pine, the promontory's pines and the architrave cross it.
 */
export const SKYLINE: readonly Pt[] = (() => {
  const step = 2;
  const out: Pt[] = [];
  for (let x = -80; x <= 1680; x += step) {
    let y = -Infinity;
    for (const dx of [-step, -step / 2, 0, step / 2, step]) y = Math.max(y, silhouetteAt(x + dx));
    out.push({ x, y: y + 1 });
  }
  return out.filter((q, i) => i === 0 || i === out.length - 1 || q.y !== out[i - 1]!.y || q.y !== out[i + 1]!.y);
})();

/** The skyline's height at x (linear between its points). */
export function skylineAt(x: number): number {
  const s = SKYLINE;
  if (x <= s[0]!.x) return s[0]!.y;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1]!;
    const b = s[i]!;
    if (b.x >= x) return b.x === a.x ? Math.max(a.y, b.y) : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return s[s.length - 1]!.y;
}

/** Top of the sky plates' band (as the other sceneries': paper above the world for tall phones). */
export const SKY_TOP = -240;

/** The open sky above the skyline, with `below` units hanging under it. */
export function openSky(below = 0): Pt[] {
  const line = SKYLINE.map((q) => ({ x: q.x, y: q.y + below }));
  return [{ x: -80, y: SKY_TOP - 40 }, { x: 1680, y: SKY_TOP - 40 }, ...line.reverse()];
}

/** The world band the coast's sky plates cover: down past the horizon. */
export const COAST_SKY_RECT: Rect = { x: 0, y: SKY_TOP, w: WORLD_W, h: 700 };

/**
 * How high each terrace stands above the foreground's ground: the drops of the walls in front of
 * it (ADR 0300, as the oasis). Raised ground takes `perspectiveScale(y + lift)`.
 */
export const LIFT = {
  /** the lower terrace, and the coping and face of the wall that holds it */
  lower: WALLS[2]!.h,
  /** the middle terrace, and its wall */
  middle: WALLS[2]!.h + WALLS[1]!.h,
  /** the top terrace with the olive, its wall, and the scrub at the promontory's foot */
  top: WALLS[2]!.h + WALLS[1]!.h + WALLS[0]!.h,
} as const;
export type Terrace = keyof typeof LIFT;
/** The terrace each wall holds, in `WALLS` order. */
export const WALL_TERRACE: readonly Terrace[] = ['top', 'middle', 'lower'];

/** The scale of what stands at world y on a terrace (or on the foreground, the beach and the sea edge without one). */
export function terraceScale(y: number, terrace?: Terrace): number {
  return perspectiveScale(y + (terrace ? LIFT[terrace] : 0));
}

/** A wall's coping height at x (linear along its edge), or null beyond its ends. */
export function copingAt(wall: Wall, x: number): number | null {
  const e = wall.edge;
  if (x < e[0]!.x || x > e[e.length - 1]!.x) return null;
  for (let i = 1; i < e.length; i++) {
    const a = e[i - 1]!;
    const b = e[i]!;
    if (b.x >= x) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return null;
}

/**
 * Where the light comes from (ADR 0360): the sea and the open sky are on the left, so both low
 * suns stand over the sea's horizon between the far hill and the temple's point; the moon arcs
 * over the bay, left of the temple.
 */
export const COAST_SKY_LAYOUT: SkyLayout = {
  horizonY: HORIZON,
  sunriseX: 636,
  sunsetX: 552,
  // inside a phone's crop (x 460–1060) the whole night (G5, devlogs 98 and 119)
  moonArc: [
    { x: 524, y: 296 },
    { x: 640, y: 240 },
    { x: 770, y: 284 },
  ],
  // high over the whole sky; none round the moon's arc
  stars: { top: 20, depth: 130, gap: { x: 610, halfW: 220, y0: 150, y1: 420 } },
  sunSide: { sunrise: -1, sunset: -1 },
};

/**
 * Where the eye rests: the sea edge under the temple. The portrait crop (600 wide) round it holds
 * the temple, the open sea, the shallows, splash rocks, beach and a pool, and the terraces' left
 * ends. A wide window gives up the empty foreground, not the sky: at 1470 × 750 (y 179–961) the
 * chapel, the cloud bank and the temple stand clear of the corner buttons (ADR 0384).
 */
export const FOCUS: Pt = { x: 760, y: 570 };

export const COAST_AMBIENCE: SceneryAmbience = {
  // the beach and the foreground either side of the path
  dew: [
    { x: 120, y: 770, w: 420, h: 60 },
    { x: 700, y: 910, w: 600, h: 80 },
  ],
  mistBands: [0, 1, 2],
  // the sea's near shallows; the veil stops above the beach
  veilTo: 780,
};

/** How the planting sheet names each habitat here (`COAST.habitatWords`, docs/research/coast-biome.md §5). */
export const COAST_HABITAT_WORDS: Readonly<Record<Habitat, string>> = {
  water: 'in the shallows',
  shore: 'on the beach',
  meadow: 'in the terrace beds',
  path: 'along the path',
  back: 'in the scrub',
  rock: 'on the walls and rocks',
};
