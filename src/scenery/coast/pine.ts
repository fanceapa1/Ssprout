/**
 * The leaning Aleppo pine at the beach's west end as data (GO2, ADR 0389): its trunk, limbs, dead
 * stubs, twigs and the needle clumps of its umbrella crown, fixed. The painter (`paint-veg.ts`),
 * the perches and the light read them by name. docs/systems/scenery.md › Coast › Vegetation.
 */
import { pathNormals, smoothPath } from '../../paint/geometry';
import type { Pt } from '../../render/viewport';
import { PINE } from './layout';

/** A sample of a tree's painted wood: the centreline, its half width and the leaves round a bird's body above it. */
export interface WoodPt extends Pt {
  hw: number;
  leaves: number;
}

/** A painted piece of wood: its centreline (foot to tip, every few units) and its half width at each point. */
export interface PineWood {
  path: Pt[];
  hw: number[];
}

/** A needle clump of the crown: centre, half extents, and how far it is lit (1 on the crown's top, 0 under it). */
export interface PineClump {
  x: number;
  y: number;
  rx: number;
  ry: number;
  lit: number;
}

/** A piece of wood through `ctrl`, its half width easing from `h0` to `h1`. */
function wood(ctrl: readonly Pt[], h0: number, h1: number, power = 0.8): PineWood {
  const path = smoothPath(ctrl, 4);
  const n = path.length - 1;
  return { path, hw: path.map((_, i) => h0 + (h1 - h0) * Math.pow(i / n, power)) };
}

/** The trunk: from the rock up and out to the left, easing back upright under the crown; a flared foot. */
const TRUNK: PineWood = (() => {
  const w = wood([PINE.base, { x: 161, y: 716 }, { x: 153, y: 668 }, { x: 146, y: 620 }, { x: 138, y: 574 }, { x: 127, y: 528 }, { x: 116, y: 486 }, { x: 105, y: 450 }, PINE.top], 26, 12.5, 0.7);
  const n = w.path.length - 1;
  return { path: w.path, hw: w.hw.map((h, i) => h + 15 * Math.max(0, 1 - i / n / 0.07) ** 2) };
})();

/** The limbs out of the fork, low to high: a flat bare one to the left (the birds' perch), then the crown's scaffold. */
const LIMBS: readonly PineWood[] = [
  wood([{ x: 106, y: 470 }, { x: 84, y: 458 }, { x: 62, y: 449 }, { x: 38, y: 437 }, { x: 12, y: 423 }, { x: -16, y: 411 }], 6.8, 2),
  wood([{ x: 101, y: 434 }, { x: 82, y: 408 }, { x: 62, y: 382 }, { x: 38, y: 362 }, { x: 10, y: 350 }, { x: -22, y: 342 }], 7.6, 2),
  wood([PINE.top, { x: 94, y: 386 }, { x: 88, y: 356 }, { x: 78, y: 326 }, { x: 64, y: 302 }], 8, 2.2),
  wood([{ x: 99, y: 416 }, { x: 116, y: 390 }, { x: 134, y: 366 }, { x: 156, y: 346 }, { x: 178, y: 332 }, { x: 200, y: 326 }], 6.4, 1.8),
  wood([{ x: 95, y: 392 }, { x: 108, y: 366 }, { x: 120, y: 338 }, { x: 134, y: 312 }], 4.6, 1.6),
];

/** The crown's needle clumps: flat pads in tiers, lit on top; the umbrella over the corner, off the chapel and the village's centre. */
const CLUMPS: readonly PineClump[] = [
  { x: 136, y: 298, rx: 54, ry: 21, lit: 1 },
  { x: 62, y: 288, rx: 60, ry: 24, lit: 1 },
  { x: -8, y: 302, rx: 52, ry: 22, lit: 0.9 },
  { x: 192, y: 318, rx: 36, ry: 17, lit: 0.85 },
  { x: 104, y: 330, rx: 56, ry: 22, lit: 0.6 },
  { x: 30, y: 338, rx: 54, ry: 21, lit: 0.6 },
  { x: 156, y: 352, rx: 40, ry: 17, lit: 0.45 },
  { x: 76, y: 364, rx: 46, ry: 19, lit: 0.4 },
  { x: -14, y: 372, rx: 44, ry: 19, lit: 0.45 },
  { x: -40, y: 408, rx: 40, ry: 18, lit: 0.55 },
  { x: 22, y: 402, rx: 32, ry: 14, lit: 0.4 },
];

/** Dead stubs on the lower trunk, where old branches were shed: height up the trunk (0..1), side, length, rise. */
const STUBS: readonly { t: number; side: number; len: number; rise: number }[] = [
  { t: 0.42, side: 1, len: 14, rise: 0.5 },
  { t: 0.56, side: -1, len: 11, rise: 0.7 },
  { t: 0.66, side: 1, len: 18, rise: 0.35 },
  { t: 0.78, side: 1, len: 9, rise: 0.6 },
];

const at = (w: PineWood, t: number): { q: Pt; hw: number; i: number } => {
  const i = Math.round(t * (w.path.length - 1));
  return { q: w.path[i]!, hw: w.hw[i]!, i };
};

/** The pine as painted: trunk, limbs, stubs and twigs (wood), and the crown's clumps. */
export const PINE_FORM: { trunk: PineWood; limbs: readonly PineWood[]; stubs: readonly PineWood[]; twigs: readonly PineWood[]; clumps: readonly PineClump[] } = (() => {
  const normals = pathNormals(TRUNK.path);
  const stubs = STUBS.map((s) => {
    const { q, hw, i } = at(TRUNK, s.t);
    const nm = normals[i]!;
    const out = { x: nm.x * s.side, y: nm.y * s.side };
    const from = { x: q.x + out.x * hw * 0.6, y: q.y + out.y * hw * 0.6 };
    return wood([from, { x: from.x + out.x * s.len, y: from.y + out.y * s.len - s.len * s.rise }], Math.max(1.6, hw * 0.22), 0.9, 1);
  });
  // a twig from the nearest limb into each clump's underside
  const twigs = CLUMPS.map((c) => {
    let best: Pt = TRUNK.path.at(-1)!;
    let d = Infinity;
    for (const l of LIMBS) {
      for (let i = Math.floor(l.path.length * 0.35); i < l.path.length; i++) {
        const q = l.path[i]!;
        const e = Math.hypot(q.x - c.x, (q.y - c.y) * 1.4);
        if (e < d) [d, best] = [e, q];
      }
    }
    const end = { x: c.x + c.rx * 0.15, y: c.y + c.ry * 0.25 };
    return wood([best, { x: (best.x + end.x) / 2, y: (best.y + end.y) / 2 + 3 }, end], 1.1, 0.4, 1);
  });
  return { trunk: TRUNK, limbs: LIMBS, stubs, twigs, clumps: CLUMPS };
})();

/** How many needle points of the crown lie round a bird's body standing at `top`. */
function needles(top: Pt): number {
  let n = 0;
  for (const c of CLUMPS) {
    for (let y = c.y - c.ry; y <= c.y + c.ry; y += 4) {
      for (let x = c.x - c.rx; x <= c.x + c.rx; x += 4) {
        if (((x - c.x) / c.rx) ** 2 + ((y - c.y) / c.ry) ** 2 > 1) continue;
        if (Math.hypot(x - top.x, y - (top.y - 9)) < 10) n++;
      }
    }
  }
  return n;
}

/** Nine samples of a piece of wood, each with its half width and the needles over its upper side. */
function sample(w: PineWood, n = 9): WoodPt[] {
  const normals = pathNormals(w.path);
  return Array.from({ length: n }, (_, k) => {
    const i = Math.round((k * (w.path.length - 1)) / (n - 1));
    const nm = normals[i]!;
    const up = nm.y <= 0 ? 1 : -1;
    const c = w.path[i]!;
    const top = { x: c.x + nm.x * w.hw[i]! * up, y: c.y + nm.y * w.hw[i]! * up };
    return { x: Math.round(c.x), y: Math.round(c.y), hw: Math.round(w.hw[i]! * 10) / 10, leaves: needles(top) };
  });
}

/** Its trunk as painted, foot to top (the cicada's bark). */
export const PINE_TRUNK: readonly WoodPt[] = sample(TRUNK);
/** Its limbs as painted, nine samples each (the perches). */
export const PINE_BRANCHES: readonly (readonly WoodPt[])[] = LIMBS.map((l) => sample(l));
/** Its crown's needle clumps. */
export const PINE_PADS: readonly { x: number; y: number; rx: number; ry: number }[] = CLUMPS.map(({ x, y, rx, ry }) => ({ x, y, rx, ry }));
/** The low rock its foot grips (centre x, foot y, width, height). */
export const PINE_ROCK = { x: 160, y: 778, w: 84, h: 26 } as const;
