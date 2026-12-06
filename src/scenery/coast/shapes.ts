/**
 * The coast's shapes, data only so eager code can read them (devlog 149). The rock's (G2): the
 * splash rocks with their dry tops, the shoreline's blocks and the village's houses. The land's
 * and vegetation's (G4): the walls' faces and copings, the beds, the flights, the jars, the
 * scenery olive, the leaning pine, the promontory's pines and maquis, phrygana, grass and scrub.
 * Fixed seeds, so only the brushwork follows the art seed.
 */
import { createRng, type Rng } from '../../core/rng';
import { pointInPolygon, resample, smoothPath } from '../../paint/geometry';
import { createSimplex2D } from '../../paint/noise';
import type { Pt, Rect } from '../../render/viewport';
import {
  copingAt, LAND, OLIVE, PROMONTORY, PROMONTORY_PINES, SHORE_BOULDERS, SPLASH_ROCKS, STEPS, VILLAGE, WALLS, WALL_TERRACE, type Terrace, type Wall,
} from './layout';
import type { WoodPt } from './pine';
import { COAST_SLOTS } from './slots';

/** One column of a boulder's profile: its silhouette's top, the dry top's front edge, its foot. */
export interface RockColumn {
  x: number;
  top: number;
  front: number;
  base: number;
}

export interface RockShape {
  /** base centre on the water or the ground */
  x: number;
  y: number;
  w: number;
  /** the whole silhouette above the water */
  outline: Pt[];
  /** the broad dry top, seen a little from above: where a plant or a heron stands */
  top: Pt[];
  /** the top's front edge at the rock's centre */
  topY: number;
  /** the profile left to right, every 2 units */
  columns: RockColumn[];
  /** standing on the land (a cast shadow) rather than in the water (a wet foot, foam, a reflection) */
  ground?: boolean;
}

/**
 * A sea-worn limestone boulder seen a little from above: a squarish dome (rounded shoulders, a
 * broad flattish crown) whose crown is the dry top, foreshortened behind its front edge. `lean`
 * shifts the crown sideways. One shoulder is cut by a flat facet and the crown breaks in a small
 * step, so no two read as the same loaf.
 */
export function boulderShape(x: number, y: number, w: number, front: number, rng: Rng, lean = 0): RockShape {
  const hw = w / 2 + 3;
  const pd = Math.max(5, w * 0.2);
  const base0 = y + 3;
  const H = base0 - front + pd;
  const n = rng.range(2.2, 3.4);
  const ph = rng.range(0, 6);
  const amp = rng.range(0.6, 1.4);
  const side = rng.chance(0.5) ? 1 : -1;
  const chip = { from: rng.range(0.5, 0.7), depth: H * rng.range(0.12, 0.28) };
  const brk = { at: (rng.chance(0.5) ? 1 : -1) * rng.range(0.4, 0.6), d: rng.range(-1.6, 1.6) };
  const columns: RockColumn[] = [];
  const steps = Math.max(8, Math.round((hw * 2) / 2));
  for (let i = 0; i <= steps; i++) {
    const u = -1 + (2 * i) / steps;
    // the crown leans: its highest point moves off the centre, the far shoulder drops a little
    const v = Math.max(-1, Math.min(1, u - lean * (1 - u * u) * 0.35));
    const dome = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), n)), 1 / n);
    const wob = Math.sin(u * 4.1 + ph) * amp * dome;
    const base = base0 + 1.6 * (1 - u * u);
    const cut = u * side > chip.from ? ((u * side - chip.from) / (1 - chip.from)) * chip.depth : 0;
    const step = (u > brk.at ? brk.d : 0) * dome * Math.min(1, Math.abs(u - brk.at) * 8);
    const top = Math.min(base - 1, base0 - H * dome + wob + Math.min(cut, H * dome * 0.6) + step);
    const lens = pd * Math.pow(Math.max(0, 1 - u * u), 0.7);
    columns.push({ x: x + u * hw, top, front: Math.min(base - 1, top + lens), base });
  }
  const outline: Pt[] = [...columns.map((c) => ({ x: c.x, y: c.top })), ...columns.slice().reverse().map((c) => ({ x: c.x, y: c.base }))];
  const top: Pt[] = [...columns.map((c) => ({ x: c.x, y: c.top })), ...columns.slice().reverse().map((c) => ({ x: c.x, y: c.front }))];
  const mid = columns[Math.round(steps / 2)]!;
  return { x, y, w, outline, top, topY: mid.front, columns };
}

const slotOver = (x: number): number | null => COAST_SLOTS.find((s) => s.habitat === 'rock' && Math.abs(s.x - x) < 4)?.y ?? null;

/** The splash rocks: sea-worn boulders, the slot on the broad dry top. */
export const SPLASH_ROCK_SHAPES: readonly RockShape[] = SPLASH_ROCKS.map((r, i) => {
  const rng = createRng(`coast-splash-${i}`);
  const front = (slotOver(r.x) ?? r.y - r.w * 0.2) + 2;
  return boulderShape(r.x, r.y, r.w, front, rng, rng.range(-0.4, 0.4));
});

/** The beach flight's box: no boulder or stone of the shore's rock lies on it. */
export const BEACH_FLIGHT_BOX = { x: 638, y: 804, w: 80, h: 56 } as const;
const onFlight = (x: number, y: number, r: number): boolean =>
  x + r > BEACH_FLIGHT_BOX.x && x - r < BEACH_FLIGHT_BOX.x + BEACH_FLIGHT_BOX.w && y + r > BEACH_FLIGHT_BOX.y && y - r * 0.6 < BEACH_FLIGHT_BOX.y + BEACH_FLIGHT_BOX.h;

/**
 * Blocks fallen from the headlands' faces: the layout's dropped into the water at a face's foot
 * (or left on the land where that is land), and a few smaller ones at the feet (ADR 0388).
 */
export const SHORE_BOULDER_SHAPES: readonly RockShape[] = [
  ...SHORE_BOULDERS.map((b) => (pointInPolygon({ x: b.x, y: b.y + 14 }, LAND) ? { ...b, ground: true } : { ...b, y: b.y + 14, ground: false })),
  ...[{ x: 772, y: 636, w: 12 }, { x: 734, y: 793, w: 10 }].map((b) => ({ ...b, ground: false })),
]
  .filter((b) => !onFlight(b.x, b.y, b.w / 2))
  .map((b, i) => {
    const rng = createRng(`coast-boulder-${i}`);
    return { ...boulderShape(b.x, b.y, b.w, b.y - b.w * rng.range(0.2, 0.3), rng, rng.range(-0.6, 0.6)), ground: b.ground };
  });

/** Stones fallen from the cliff onto the top terrace: base x, y and width. */
export const CLIFF_STONES: readonly RockShape[] = [
  [946, 509, 22], [1012, 511, 9], [1088, 513, 24], [1176, 508, 11], [1352, 506, 16], [1418, 509, 8], [1530, 505, 13],
].map(([x, y, w], i) => {
  const rng = createRng(`coast-cliff-stone-${i}`);
  return { ...boulderShape(x!, y!, w!, y! - w! * 0.12, rng, rng.range(-0.5, 0.5)), ground: true };
});

export interface Cube extends Rect {
  /** the depth of the side face, as a share of the width: the side (shade) and the roof recede up and to the right */
  side: number;
  /** windows */
  holes: Rect[];
  /** the ground-floor door, when it shows */
  door?: Rect & { blue: boolean };
  /** blue shutters beside the windows */
  shutters: Rect[];
  roof: 'flat' | 'vault' | 'tile';
  /** a storey set back on a lower house's roof */
  upper: boolean;
  tint?: 'ochre' | 'rose';
}

/** The harbour row's baseline and the height between rows: every house stands on a row of this grid. */
export const VILLAGE_BASE = 397;
export const VILLAGE_STEP = 4.7;
/** The harbour's bell tower, its foot's centre, width and height: the houses leave a lane round it. */
export const CAMPANILE = { x: 302.5, y: 395, w: 4.6, h: 17 } as const;

/**
 * The village's houses (GO3): each block of `VILLAGE` filled with cubes on the row grid, bigger
 * and closer at the harbour, sparser uphill, some with an upper storey set back; lanes where a
 * gap is left. Back rows (highest) first, each row left to right.
 */
export const VILLAGE_CUBES: readonly Cube[][] = (() => {
  const rng = createRng('coast-village-3');
  const rows = new Map<number, Cube[]>();
  const room = (x: number, y: number, w: number, h: number) => x < CAMPANILE.x + 3.4 && x + w > CAMPANILE.x - 3.4 && y + h > CAMPANILE.y - 21;
  const house = (x: number, bottom: number, w: number, h: number, upper: boolean): Cube => {
    const holes: Rect[] = [];
    const shutters: Rect[] = [];
    const storeys = h > 8 ? 2 : 1;
    const cols = Math.max(1, Math.floor((w - 1) / 3.6));
    for (let s = 0; s < storeys; s++) {
      const wy = bottom - h + 1.2 + (h / storeys) * s + rng.range(0, 0.8);
      for (let c = 0; c < cols; c++) {
        if (rng.chance(0.28)) continue;
        const ww = rng.range(1.0, 1.5);
        const wx = x + ((c + 0.5) / cols) * (w - 1) + 0.5 - ww / 2 + rng.range(-0.3, 0.3);
        holes.push({ x: wx, y: wy, w: ww, h: rng.range(1.5, 2.1) });
        if (rng.chance(0.3)) shutters.push({ x: wx - 0.7, y: wy - 0.1, w: ww + 1.4, h: 2.2 });
      }
    }
    const door = !upper && rng.chance(0.5) ? { x: x + w * rng.range(0.2, 0.7), y: bottom - 2.9, w: 1.5, h: 2.9, blue: rng.chance(0.72) } : undefined;
    const roll = rng.next();
    const roof = upper ? 'flat' : roll < 0.02 ? 'tile' : roll < 0.13 && w > 7 ? 'vault' : 'flat';
    const tint = rng.chance(0.06) ? 'ochre' : rng.chance(0.05) ? 'rose' : undefined;
    return { x, y: bottom - h, w, h, side: rng.range(0.28, 0.4), holes, door, shutters, roof, upper, tint };
  };
  const put = (k: number, c: Cube) => {
    const list = rows.get(k) ?? [];
    list.push(c);
    rows.set(k, list);
  };
  for (const v of VILLAGE) {
    for (let k = 0; ; k++) {
      const b = VILLAGE_BASE - VILLAGE_STEP * k;
      if (b < v.y + 5) break;
      if (b > v.y + v.h + 0.5) continue;
      const near = Math.min(1, 1.3 - (VILLAGE_BASE - b) / 70);
      for (let x = v.x + rng.range(0, 2.5); x < v.x + v.w - 5; ) {
        const f = 1 + (b - 300) / 420;
        const w = rng.range(7, 12.5) * f;
        if (x + w > v.x + v.w + 1.5) break;
        const h = rng.range(5, 7.4) * f;
        const bottom = b + rng.range(-0.7, 0.7);
        if (rng.chance(0.07)) x += rng.range(5, 10);
        if (!rng.chance(near) || room(x, bottom - h, w, h)) {
          x += rng.range(3, 7);
          continue;
        }
        put(k, house(x, bottom, w, h, false));
        if (rng.chance(0.4)) {
          const uw = w * rng.range(0.45, 0.65);
          put(k, house(x + (rng.chance(0.5) ? 0.5 : w - uw - 0.5), bottom - h, uw, rng.range(3.4, 4.6), true));
        }
        x += w + (rng.chance(0.8) ? rng.range(-0.6, 1) : rng.range(2.6, 4.6));
      }
    }
  }
  return [...rows.keys()].sort((a, b) => b - a).map((k) => rows.get(k)!.sort((p, q) => p.x - q.x));
})();

// ── walls ────────────────────────────────────────────────────────────────────────────────

/** A wall's coping line, left to right, every 6 units, run `ext` past its right end (under the margin). */
export function copingLine(w: Wall, ext = 20): Pt[] {
  const e = w.edge.map((q) => ({ x: q.x, y: q.y }));
  const y = e[e.length - 1]!;
  const z = e[e.length - 2]!;
  const post = { x: y.x + ext, y: y.y + ((y.y - z.y) / (y.x - z.x)) * ext };
  return resample(smoothPath([...e, post], 8), 6);
}

/** Each wall's coping (the perch line along its top), in `WALLS` order. */
export const WALL_TOPS: readonly Pt[][] = WALLS.map((w) => copingLine(w));

/** A wall's drop at x: full height to its seaward end, where it meets a headland's face or the beach steps' rock (ADR 0388). */
export function wallDrop(i: number, _x: number): number {
  return WALLS[i]!.h;
}

/** Each wall's face, coping first then its foot right to left, for the painters and daylight. */
export const WALL_FACES: readonly Pt[][] = WALLS.map((_, i) => {
  const top = WALL_TOPS[i]!;
  return [...top, ...top.slice().reverse().map((q) => ({ x: q.x, y: q.y + wallDrop(i, q.x) }))];
});

/** The coping's height at x on wall `i`, run on flat past its ends. */
export function copingY(i: number, x: number): number {
  const w = WALLS[i]!;
  const e = w.edge;
  return copingAt(w, Math.min(e[e.length - 1]!.x, Math.max(e[0]!.x, x)))!;
}

// ── beds ─────────────────────────────────────────────────────────────────────────────────

/** A bed of darker tilled soil along a terrace's front, behind the coping of the wall that holds it. */
export interface Bed {
  terrace: Terrace;
  wall: number;
  poly: Pt[];
}

/** wall index, x from, x to, back and front (units behind the coping). */
const BED_SPECS: readonly [number, number, number, number, number][] = [
  [0, 940, 1066, 38, 3], [0, 1150, 1252, 34, 3], [0, 1340, 1500, 34, 3],
  [1, 820, 968, 48, 3], [1, 1040, 1180, 42, 3], [1, 1240, 1540, 44, 3],
  [2, 750, 888, 44, 3], [2, 958, 1040, 40, 3], [2, 1140, 1262, 42, 3], [2, 1490, 1610, 42, 3],
];

export const BEDS: readonly Bed[] = BED_SPECS.map(([wall, x0, x1, back, front], b) => {
  // each bed dug by hand: its back edge wanders, its ends are rounded unevenly
  const rng = createRng(`coast-bed-${b}`);
  const amp = rng.range(1.2, 3.2);
  const period = rng.range(28, 52);
  const phase = rng.range(0, 6);
  const swell = rng.range(-2.5, 2.5);
  const r = (back - front) / 2;
  const n = Math.max(4, Math.round((x1 - x0 - 2 * r) / 12));
  const far: Pt[] = [];
  const near: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = x0 + r + (x1 - x0 - 2 * r) * u;
    const k = Math.sin(Math.PI * u);
    far.push({ x, y: copingY(wall, x) - back + (amp * Math.sin(x / period + phase) + swell) * Math.sqrt(k) });
    near.push({ x, y: copingY(wall, x) - front });
  }
  // rounded ends, squashed by the low view, one fuller than the other
  const end = (cx: number, cy: number, from: number, k: number): Pt[] => Array.from({ length: 5 }, (_, j) => {
    const a = from + (Math.PI * (j + 1)) / 6;
    return { x: cx + Math.cos(a) * r * k, y: cy + Math.sin(a) * r };
  });
  const y0 = copingY(wall, x0 + r) - front - r;
  const y1 = copingY(wall, x1 - r) - front - r;
  const poly = [...far, ...end(x1 - r, y1, -Math.PI / 2, rng.range(0.7, 1.25)), ...near.reverse(), ...end(x0 + r, y0, Math.PI / 2, rng.range(0.7, 1.25))];
  return { terrace: WALL_TERRACE[wall]!, wall, poly };
});

// ── stone flights and jars ───────────────────────────────────────────────────────────────

/** One step of a flight: its lit tread (seen from above) and its riser below. */
export interface Step {
  tread: Pt[];
  riser: Pt[];
}

/** The flight down to the beach (`STEPS[3]`): it runs down to the left along the shoreline. */
export const BEACH_FLIGHT = 3;

/** Each flight in `STEPS` order, top step first: rough slabs widening downward, a little askew. */
export const FLIGHTS: readonly Step[][] = STEPS.map((s, f) =>
  Array.from({ length: s.n }, (_, k) => {
    if (f === BEACH_FLIGHT) {
      // narrow slabs stepping down and to the left, from the lower terrace onto the beach's tip
      const x = s.x + 58 - k * 14;
      const y = s.y - 1 + k * 11;
      const w = 13 + k;
      const tread = [{ x: x - w + 1, y: y + k * 0.4 }, { x: x + w - 1, y: y - 0.5 }, { x: x + w + 1, y: y + 5 }, { x: x - w - 1, y: y + 5.4 }];
      const riser = [tread[3]!, tread[2]!, { x: x + w + 0.5, y: y + 13 }, { x: x - w - 0.5, y: y + 13 }];
      return { tread, riser };
    }
    const y = s.y + k * 15;
    const w = 24 + k * 3;
    const skew = ((f * 7 + k * 3) % 5) - 2;
    const x = s.x + skew;
    const tread = [{ x: x - w + 1, y: y + skew * 0.4 }, { x: x + w - 1, y: y - skew * 0.3 }, { x: x + w + 2, y: y + 5.5 }, { x: x - w - 2, y: y + 5.5 + skew * 0.2 }];
    const riser = [tread[3]!, tread[2]!, { x: x + w + 1, y: y + 15 }, { x: x - w - 1, y: y + 15 }];
    return { tread, riser };
  }),
);

/** Terracotta pithos jars beside the path: foot x, y, height and lean (rad). */
export const JARS: readonly { x: number; y: number; h: number; lean: number }[] = [
  { x: 1074, y: 914, h: 54, lean: -0.04 },
  { x: 1322, y: 790, h: 40, lean: 0.05 },
];

// ── the scenery olive ────────────────────────────────────────────────────────────────────

/**
 * The big olive on the top terrace: the `olive` species' tree planned from `seed` at growth 1,
 * drawn `scale` × its box units with its base on `OLIVE.base` (ADR 0367).
 */
export const OLIVE_TREE = { seed: 4, scale: 1.12, base: OLIVE.base } as const;

export type { WoodPt } from './pine';

/**
 * Its trunk, scaffold limbs and thick boughs as painted (the cicada's bark, the perches), nine samples a limb from
 * the plan: `veg.test.ts` checks them against `treeWood()` (ADR 0382).
 */
export const OLIVE_LIMBS: readonly (readonly WoodPt[])[] = [
  [{ x: 1290, y: 540, hw: 51.6, leaves: 0 }, { x: 1289, y: 526, hw: 37, leaves: 0 }, { x: 1285, y: 510, hw: 27.6, leaves: 0 }, { x: 1281, y: 497, hw: 27.8, leaves: 0 }, { x: 1277, y: 484, hw: 28.5, leaves: 0 }, { x: 1271, y: 471, hw: 30.6, leaves: 0 }, { x: 1264, y: 456, hw: 34.8, leaves: 0 }, { x: 1258, y: 443, hw: 25.3, leaves: 0 }, { x: 1251, y: 432, hw: 20.7, leaves: 0 }],
  [{ x: 1248, y: 455, hw: 16.5, leaves: 0 }, { x: 1239, y: 441, hw: 9.5, leaves: 0 }, { x: 1233, y: 429, hw: 7, leaves: 0 }, { x: 1226, y: 413, hw: 6, leaves: 4 }, { x: 1217, y: 399, hw: 5, leaves: 22 }, { x: 1212, y: 386, hw: 4.3, leaves: 16 }, { x: 1207, y: 370, hw: 3.5, leaves: 14 }, { x: 1206, y: 357, hw: 2.8, leaves: 41 }, { x: 1202, y: 340, hw: 2, leaves: 14 }],
  [{ x: 1255, y: 455, hw: 16.5, leaves: 0 }, { x: 1260, y: 433, hw: 10.4, leaves: 0 }, { x: 1258, y: 409, hw: 7.5, leaves: 8 }, { x: 1255, y: 389, hw: 6.5, leaves: 8 }, { x: 1251, y: 365, hw: 5.5, leaves: 7 }, { x: 1244, y: 343, hw: 4.6, leaves: 40 }, { x: 1237, y: 320, hw: 3.6, leaves: 39 }, { x: 1234, y: 300, hw: 2.9, leaves: 66 }, { x: 1234, y: 276, hw: 2, leaves: 22 }],
  [{ x: 1263, y: 455, hw: 16.5, leaves: 0 }, { x: 1279, y: 443, hw: 9.6, leaves: 0 }, { x: 1289, y: 429, hw: 7.1, leaves: 0 }, { x: 1304, y: 416, hw: 6, leaves: 0 }, { x: 1318, y: 407, hw: 5.2, leaves: 0 }, { x: 1335, y: 394, hw: 4.3, leaves: 17 }, { x: 1350, y: 387, hw: 3.6, leaves: 5 }, { x: 1365, y: 374, hw: 2.7, leaves: 39 }, { x: 1381, y: 369, hw: 2, leaves: 66 }],
  [{ x: 1219, y: 403, hw: 3.3, leaves: 26 }, { x: 1214, y: 400, hw: 2.9, leaves: 24 }, { x: 1205, y: 395, hw: 2.5, leaves: 33 }, { x: 1200, y: 391, hw: 2.3, leaves: 25 }, { x: 1195, y: 386, hw: 2.1, leaves: 15 }, { x: 1190, y: 383, hw: 1.9, leaves: 15 }, { x: 1181, y: 378, hw: 1.5, leaves: 36 }, { x: 1176, y: 374, hw: 1.4, leaves: 27 }, { x: 1171, y: 370, hw: 1.2, leaves: 16 }],
  [{ x: 1254, y: 376, hw: 3.7, leaves: 2 }, { x: 1257, y: 366, hw: 3.2, leaves: 2 }, { x: 1260, y: 360, hw: 2.9, leaves: 23 }, { x: 1264, y: 350, hw: 2.6, leaves: 34 }, { x: 1270, y: 342, hw: 2.3, leaves: 46 }, { x: 1273, y: 336, hw: 2.1, leaves: 25 }, { x: 1279, y: 328, hw: 1.8, leaves: 7 }, { x: 1282, y: 322, hw: 1.6, leaves: 6 }, { x: 1286, y: 313, hw: 1.3, leaves: 5 }],
  [{ x: 1247, y: 351, hw: 3, leaves: 54 }, { x: 1239, y: 345, hw: 2.7, leaves: 64 }, { x: 1231, y: 337, hw: 2.4, leaves: 50 }, { x: 1226, y: 329, hw: 2.1, leaves: 35 }, { x: 1217, y: 320, hw: 1.9, leaves: 51 }, { x: 1210, y: 315, hw: 1.7, leaves: 26 }, { x: 1202, y: 310, hw: 1.5, leaves: 2 }, { x: 1193, y: 303, hw: 1.2, leaves: 7 }, { x: 1185, y: 297, hw: 1.1, leaves: 14 }],
  [{ x: 1240, y: 332, hw: 2.5, leaves: 45 }, { x: 1244, y: 322, hw: 2.2, leaves: 21 }, { x: 1248, y: 316, hw: 2, leaves: 36 }, { x: 1254, y: 308, hw: 1.8, leaves: 33 }, { x: 1262, y: 301, hw: 1.6, leaves: 41 }, { x: 1266, y: 295, hw: 1.4, leaves: 40 }, { x: 1271, y: 286, hw: 1.2, leaves: 17 }, { x: 1275, y: 280, hw: 1.1, leaves: 3 }, { x: 1281, y: 272, hw: 0.9, leaves: 0 }],
  [{ x: 1311, y: 410, hw: 3.6, leaves: 0 }, { x: 1315, y: 404, hw: 3.2, leaves: 0 }, { x: 1321, y: 396, hw: 2.8, leaves: 14 }, { x: 1326, y: 390, hw: 2.5, leaves: 15 }, { x: 1331, y: 382, hw: 2.2, leaves: 7 }, { x: 1335, y: 376, hw: 2, leaves: 5 }, { x: 1340, y: 371, hw: 1.8, leaves: 11 }, { x: 1348, y: 364, hw: 1.5, leaves: 17 }, { x: 1353, y: 360, hw: 1.3, leaves: 8 }],
  [{ x: 1334, y: 395, hw: 2.8, leaves: 15 }, { x: 1342, y: 396, hw: 2.4, leaves: 17 }, { x: 1350, y: 398, hw: 2.1, leaves: 9 }, { x: 1358, y: 401, hw: 1.9, leaves: 36 }, { x: 1366, y: 404, hw: 1.7, leaves: 42 }, { x: 1371, y: 406, hw: 1.6, leaves: 23 }, { x: 1379, y: 408, hw: 1.4, leaves: 1 }, { x: 1387, y: 411, hw: 1.2, leaves: 0 }, { x: 1395, y: 413, hw: 1, leaves: 4 }],
];

/** The olive's shadow on the gravel, cast right and a little toward the viewer (light from the left). */
export const OLIVE_SHADOW = { cx: OLIVE.base.x + 70, cy: OLIVE.base.y + 8, rx: 170, ry: 18 } as const;

// ── the leaning pine: its own data module (GO2, ADR 0389) ──────────────────────────────

export { PINE_BRANCHES, PINE_FORM, PINE_PADS, PINE_ROCK, PINE_TRUNK, type PineClump, type PineWood } from './pine';

// ── the promontory's back ────────────────────────────────────────────────────────────────

/** The promontory's top edge at x (its highest crossing), or null beyond it. */
export function promontoryTop(x: number): number | null {
  let best: number | null = null;
  const poly = PROMONTORY;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    if ((x < a.x && x < b.x) || (x > a.x && x > b.x) || a.x === b.x) continue;
    const y = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
    if (best === null || y < best) best = y;
  }
  return best;
}

// ── the promontory's face (G2b): its fissures and beds, read by the rock painter and the goats ──

/** y on a polyline sorted by x, held flat beyond its ends. */
function lineAt(line: readonly Pt[], x: number): number {
  if (x <= line[0]!.x) return line[0]!.y;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    if (b.x >= x) return b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return line[line.length - 1]!.y;
}

const TIP = PROMONTORY.findIndex((q) => q.x >= 1620);
/** The promontory's top (the skyline) and its foot (the sea, then the top terrace's back), by x. */
export const PROMONTORY_TOP_LINE: readonly Pt[] = [...PROMONTORY.slice(0, TIP + 1), { x: 1680, y: PROMONTORY[TIP]!.y }];
export const PROMONTORY_FOOT_LINE: readonly Pt[] = [PROMONTORY[0]!, ...PROMONTORY.slice(TIP + 1).reverse(), { x: 1680, y: 500 }].sort((a, b) => a.x - b.x);
export const topAt = (x: number): number => lineAt(PROMONTORY_TOP_LINE, x);
export const footAt = (x: number): number => lineAt(PROMONTORY_FOOT_LINE, x);

export interface Fissure {
  x: number;
  lean: number;
  /** how far down the face it runs, 0..1 */
  depth: number;
  /** how far the beds step down across it */
  drop: number;
  seed: number;
  /** where it opens below the rim, 0..1 down the face (0: from the rim) */
  start: number;
  /** where a side branch leaves it, 0..1 down the face (0: none) */
  branch: number;
}
export interface PromontoryBed {
  y: number;
  hard: boolean;
  /** its own tilt on the face's slope, and how far it wanders */
  tilt: number;
  wander: number;
}

/** The face's noise, fixed by name. */
export const FORM_NOISE = createSimplex2D(createRng('coast-promontory-noise'));
/** The face's form, fixed (seeded by name): only the brushwork follows the art seed. */
export const PROMONTORY_FORM = (() => {
  const rng = createRng('coast-promontory-form');
  const fissures: Fissure[] = [];
  for (let x = 668; x < 1660; ) {
    fissures.push({ x, lean: rng.range(-0.22, 0.3), depth: rng.chance(0.3) ? rng.range(0.3, 0.6) : rng.range(0.78, 1), drop: rng.range(-4.5, 4.5), seed: rng.range(0, 100), start: rng.chance(0.3) ? rng.range(0.15, 0.4) : 0, branch: rng.chance(0.4) ? rng.range(0.25, 0.6) : 0 });
    // some fissures come in pairs a joint's width apart, the rest at uneven spacing
    x += rng.chance(0.25) ? rng.range(12, 26) : x < 900 ? rng.range(34, 95) : rng.range(55, 210);
  }
  const beds: PromontoryBed[] = [];
  for (let y = 336; y < 580; y += rng.chance(0.3) ? rng.range(5, 9) : rng.range(12, 32)) beds.push({ y, hard: rng.chance(0.38), tilt: rng.range(-0.04, 0.04), wander: rng.range(1.5, 6) });
  return { fissures, beds };
})();

const SLOPE = -0.055;
/** A bed's height at x: tilted (each bed its own way), stepped across the deep fissures, wandering. */
export function bedAt(bed: PromontoryBed, x: number): number {
  let drop = 0;
  for (const f of PROMONTORY_FORM.fissures) if (f.depth > 0.75 && f.x < x) drop += f.drop;
  return bed.y + (SLOPE + bed.tilt) * (x - 636) + drop + FORM_NOISE(x / 90, bed.y) * bed.wander + FORM_NOISE(x / 23, bed.y + 9) * 1.2;
}
/** A fissure's x at depth y: zigzagging at two scales. */
export function fissureAt(f: Fissure, y: number): number {
  return f.x + f.lean * (y - topAt(f.x)) + FORM_NOISE(y / 40, f.seed) * 4 + FORM_NOISE(y / 11, f.seed + 5) * 1.6;
}
export const fissureFoot = (f: Fissure): number => topAt(f.x) + (footAt(f.x) - topAt(f.x)) * f.depth;

/** A way the goats walk on the promontory (GK6): the cliff top, or a hard bed's lip, between x0 and x1. */
export interface GoatTrack {
  id: string;
  /** index into `PROMONTORY_FORM.beds` (a hard one), or null for the cliff top */
  bed: number | null;
  x0: number;
  x1: number;
}

/**
 * The goats' ground (GK6, devlog 195): west of the olive the cliff top and three hard beds a short
 * hop apart, the lowest running out under the temple to the point above the sea's notch; east of the
 * olive two hard beds running off the right edge. The rock painter lays a lip
 * along each bed's span, so every ledge a goat walks is painted.
 */
export const GOAT_TRACKS: readonly GoatTrack[] = [
  { id: 'cliff-top-west', bed: null, x0: 884, x1: 1040 },
  { id: 'ledge-west-1', bed: 4, x0: 884, x1: 1050 },
  { id: 'ledge-west-2', bed: 5, x0: 892, x1: 1056 },
  { id: 'ledge-west-3', bed: 6, x0: 760, x1: 1060 },
  { id: 'ledge-east-1', bed: 4, x0: 1524, x1: 1594 },
  { id: 'ledge-east-2', bed: 5, x0: 1500, x1: 1594 },
];

/** Where a goat's feet go on a track at x: just inside the cliff top's edge, or on the bed's lip. */
export const goatTrackY = (t: GoatTrack, x: number): number => (t.bed === null ? topAt(x) + 1.5 : bedAt(PROMONTORY_FORM.beds[t.bed]!, x) - 0.2);

/**
 * Pockets of scrub caught on the cliff's hard ledges (GB1): where a deep fissure crosses one (soil
 * gathers there) and here and there along it; off the goats' ways, the maquis on the cliff top and
 * the cliff-top tree slot. Centre (on the ledge) and size.
 */
export const LEDGE_SCRUB: readonly { x: number; y: number; r: number }[] = (() => {
  const rng = createRng('coast-ledge-scrub');
  const out: { x: number; y: number; r: number }[] = [];
  const goat = (x: number, y: number) =>
    GOAT_TRACKS.some((t) => x > t.x0 - 14 && x < t.x1 + 14 && Math.abs((t.bed === null ? topAt(x) : bedAt(PROMONTORY_FORM.beds[t.bed]!, x)) - y) < 10);
  const beds = PROMONTORY_FORM.beds.filter((b) => b.hard);
  const tries: { x: number; bed: PromontoryBed }[] = [];
  for (const f of PROMONTORY_FORM.fissures) for (const bed of beds) if (f.depth > 0.75 && rng.chance(0.45)) tries.push({ x: f.x + rng.range(-3, 5), bed });
  for (let i = 0; i < 44; i++) tries.push({ x: i % 2 ? rng.range(660, 1100) : rng.range(1100, 1570), bed: rng.pick(beds) });
  for (const { x, bed } of tries) {
    const y = bedAt(bed, x) - 0.6;
    const r = rng.range(3, 5.6);
    if (x > 1580 || y < topAt(x) + (x > 880 ? 44 : 10) || y > footAt(x) - 18 || goat(x, y)) continue;
    if (COAST_SLOTS.some((s) => Math.hypot(x - s.x, y - s.y) < 50)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 26)) continue;
    out.push({ x, y, r });
  }
  return out;
})();

/** Within `pad` of a goat's way (its feet's line) between its ends. */
const onGoatWay = (x: number, y: number, pad: number): boolean =>
  GOAT_TRACKS.some((t) => x > t.x0 - pad && x < t.x1 + pad && Math.abs(goatTrackY(t, x) - y) < pad);

/**
 * Hollows weathered into the cliff behind the top terrace (GO2): dark pockets between the beds,
 * off the goats' ways, the ledges' scrub and the slots. Centre and half extents.
 */
export const CLIFF_HOLLOWS: readonly { x: number; y: number; rx: number; ry: number }[] = (() => {
  const rng = createRng('coast-cliff-hollows');
  const out: { x: number; y: number; rx: number; ry: number }[] = [];
  const hard = PROMONTORY_FORM.beds.filter((b) => b.hard);
  for (let i = 0; i < 80 && out.length < 9; i++) {
    const x = rng.range(890, 1610);
    const rx = rng.range(5, 12);
    const ry = rx * rng.range(0.35, 0.55);
    // weathered out along a bed, just under its lip
    const y = bedAt(rng.pick(hard), x) + ry + 1.5;
    if (y < topAt(x) + 16 || y > footAt(x) - 30) continue;
    if (onGoatWay(x, y, 16) || LEDGE_SCRUB.some((s) => Math.hypot(s.x - x, s.y - y) < 24)) continue;
    if (COAST_SLOTS.some((s) => Math.hypot(x - s.x, y - s.y) < 40) || out.some((o) => Math.hypot(o.x - x, o.y - y) < 70)) continue;
    out.push({ x, y, rx, ry });
  }
  return out;
})();

/**
 * Plants rooted in the cliff's fissures (GO2): caper-like cushions with sprigs hanging from the
 * crack, and dry grass. On a deep fissure's line, off the goats' ways, the scrub and the slots.
 */
export const CRACK_PLANTS: readonly { x: number; y: number; r: number; grass: boolean }[] = (() => {
  const rng = createRng('coast-crack-plants');
  const out: { x: number; y: number; r: number; grass: boolean }[] = [];
  for (const f of PROMONTORY_FORM.fissures) {
    if (f.depth < 0.75 || f.x < 880) continue;
    for (let k = rng.int(1, 2); k > 0; k--) {
      const y = rng.range(topAt(f.x) + 18, fissureFoot(f) - 20);
      const x = fissureAt(f, y);
      const r = rng.range(3.5, 6.5);
      if (onGoatWay(x, y, 14) || LEDGE_SCRUB.some((s) => Math.hypot(s.x - x, s.y - y) < 20)) continue;
      if (COAST_SLOTS.some((s) => Math.hypot(x - s.x, y - s.y) < 40) || CLIFF_HOLLOWS.some((h) => Math.hypot(h.x - x, h.y - y) < 20)) continue;
      if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 30)) continue;
      out.push({ x, y, r, grass: rng.chance(0.4) });
    }
  }
  return out;
})();

/** A far pine: its crown's centre and half extents, its trunk (foot to top), limbs and needle clouds. */
export interface FarPine {
  x: number;
  y: number;
  rx: number;
  ry: number;
  trunk: Pt[];
  limbs: Pt[][];
  clouds: { x: number; y: number; rx: number; ry: number }[];
}

/**
 * The promontory's far Aleppo pines, a few strokes each: a slender leaning stem forking into two
 * to four limbs, each ending in a small flat cloud, with sky between. The painter draws these.
 */
export const PROMONTORY_PINE_SHAPES: readonly FarPine[] = PROMONTORY_PINES.map(({ x, h, lean }, i) => {
  const rng = createRng(`coast-far-pine-${i}`);
  const foot = { x, y: (promontoryTop(x) ?? 300) + rng.range(7, 13) };
  const at = (f: number, a: number, from: Pt) => ({ x: from.x + Math.sin(a) * h * f, y: from.y - Math.cos(a) * h * f });
  const fork = at(rng.range(0.55, 0.7), lean, foot);
  const top = at(0.3, lean * 1.3, fork);
  const n = rng.int(2, 4);
  const limbs = Array.from({ length: n }, (_, k) => {
    const a = lean + (k / (n - 1) - 0.5) * rng.range(1.6, 2.2) + rng.range(-0.15, 0.15);
    const from = k === 0 ? fork : at(rng.range(0, 0.25), lean, fork);
    return [from, at(rng.range(0.28, 0.42), a, from)];
  });
  const clouds = [...limbs.map((l) => l[1]!), top].map((q, k) => {
    const rx = h * rng.range(0.17, 0.26) * (k === limbs.length ? 1.15 : 1);
    return { x: q.x, y: q.y - rx * 0.15, rx, ry: rx * rng.range(0.42, 0.58) };
  });
  const x0 = Math.min(...clouds.map((c) => c.x - c.rx));
  const x1 = Math.max(...clouds.map((c) => c.x + c.rx));
  const y0 = Math.min(...clouds.map((c) => c.y - c.ry));
  const y1 = Math.max(...clouds.map((c) => c.y + c.ry));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2, trunk: [foot, fork, top], limbs, clouds };
});

/** The tree slot on the promontory's cliff top (`scrub-1`): a pocket of soil under it, no maquis on its foot. */
export const CLIFF_TOP_SLOT = COAST_SLOTS.find((s) => s.id === 'scrub-1')!;

/**
 * Dark maquis (lentisk, kermes oak, myrtle) on the promontory's back, seen from below: a broken
 * band along the cliff's rim, most of each bush above it, thin over the goats' way west of the olive
 * (GO2). Centre and radius.
 */
export const MAQUIS: readonly { x: number; y: number; r: number }[] = (() => {
  const rng = createRng('coast-maquis');
  const out: { x: number; y: number; r: number }[] = [];
  // in thickets of two to six bushes of mixed size, with bare rim between; small and sparse over the goats' way
  for (let x = 884; x < 1640; ) {
    const goats = x < 1050;
    for (let n = rng.int(goats ? 1 : 2, goats ? 3 : 6); n > 0 && x < 1640; n--) {
      const top = promontoryTop(Math.min(1619, x)) ?? 300;
      const r = goats ? rng.range(5, 10) : rng.chance(0.25) ? rng.range(15, 21) : rng.range(7, 14);
      out.push({ x, y: top + r * rng.range(0.12, 0.4) + (rng.chance(0.2) ? r * 0.5 : 0), r });
      x += r * rng.range(0.9, 1.5);
    }
    x += goats ? rng.range(26, 60) : rng.range(8, 40);
  }
  // none on the cliff-top tree slot's foot: a pocket of soil is painted there instead
  return out.filter((m) => Math.abs(m.x - CLIFF_TOP_SLOT.x) > m.r + 14 || Math.abs(m.y - CLIFF_TOP_SLOT.y) > m.r + 10);
})();

// ── phrygana, dry grass and the shoreline scrub ──────────────────────────────────────────

/** Phrygana cushions (thorny burnet, thyme, spurge): low grey-green domes; centre x, foot y, radius. */
export const PHRYGANA: readonly { x: number; y: number; r: number; rust: boolean }[] = [
  { x: 902, y: 520, r: 18, rust: false }, { x: 1570, y: 514, r: 15, rust: true }, { x: 1330, y: 513, r: 14, rust: false },
  { x: 828, y: 550, r: 12, rust: true }, { x: 1590, y: 650, r: 16, rust: false },
  { x: 1060, y: 760, r: 12, rust: true },
  { x: 748, y: 812, r: 12, rust: false },
  { x: 664, y: 940, r: 22, rust: false }, { x: 1250, y: 1004, r: 26, rust: true }, { x: 1468, y: 980, r: 28, rust: false }, { x: 1610, y: 920, r: 22, rust: true },
];

/** Dry golden grass: base x, y and height. */
export const GRASS: readonly (readonly [number, number, number])[] = [
  [930, 512, 22], [1408, 506, 20],
  [800, 552, 16], [1560, 612, 18], [1240, 610, 16],
  [790, 742, 20], [1200, 752, 18], [1610, 746, 22],
  [748, 866, 22], [1450, 880, 24], [1590, 884, 22],
  [720, 940, 30], [1100, 1006, 40], [1390, 1010, 44], [1530, 1004, 40], [1604, 994, 46], [970, 1010, 34],
  // GA1: tufts at the painting's foot, so it ends in something
  [1012, 902, 22], [1252, 896, 20], [800, 962, 26], [1462, 952, 28], [1180, 980, 24],
];

/** Dry grass on the walls' faces, away from the wall-top and crack slots: wall index, x, depth below the coping. */
export const WALL_GRASS: readonly (readonly [number, number, number])[] = [
  [0, 960, 30], [0, 1200, 34], [0, 1560, 26], [1, 860, 36], [1, 1240, 30], [1, 1520, 38], [2, 800, 40], [2, 1290, 36], [2, 1540, 30],
];

/** Scrub clumps in pockets of soil behind the shoreline's ledge (not on it, not on the slots): centre, radii. */
export const SHORE_CLUMPS: readonly { x: number; y: number; rx: number; ry: number }[] = [
  { x: 866, y: 560, rx: 18, ry: 9 }, { x: 800, y: 672, rx: 12, ry: 6 },
];
