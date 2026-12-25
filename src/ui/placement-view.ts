import { clampPose, composeView, FULL_REACH_ZOOM, maxZoomOf, minZoomOf, type CameraPose } from '../render/camera';
import { uprightPhone, type Pt, type Viewport } from '../render/viewport';

/** The view a finger chooses a spot in, and which spots share a circle there (docs/systems/ui.md › Choosing a spot). Pure. */

/** circles stand at least `APART` CSS px from each other, `CLEAR` where the view may come that close */
export const APART = 36;
export const CLEAR = 44;
/** the closest the step opens, in CSS px per world unit */
const CLOSEST = 0.8;
/** CSS px kept free round the spots of a view that shows them all */
const SPOTS = { side: 30, top: 34, bottom: 30 };
/** a circle this near the painting's edge, in CSS px, is still whole; nearer, the spot counts as beyond it */
export const SEEN = 12;

/** an upright phone's painting runs on past the world: its lowest spots stand clear of the edge */
export const SPOT_ROOM = { bottom: 24 };
export const spotRoom = (base: Viewport): { bottom?: number } => (uprightPhone(base.cssW, base.cssH) ? SPOT_ROOM : {});

export interface Circle<T extends Pt = Pt> extends Pt {
  of: T[];
}

const between = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** the two nearest circles and how far apart they are, in world units */
function nearestPair(all: readonly Pt[]): { d: number; i: number; j: number } {
  let best = { d: Infinity, i: 0, j: 0 };
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const d = between(all[i]!, all[j]!);
      if (d < best.d) best = { d, i, j };
    }
  }
  return best;
}

/** One circle a spot, or one for spots too close to tell apart at this scale. At the closest view all stand alone. */
export function circlesAt<T extends Pt>(base: Viewport, spots: readonly T[], scale: number): Circle<T>[] {
  const all: Circle<T>[] = spots.map((s) => ({ x: s.x, y: s.y, of: [s] }));
  if (scale >= base.scale * maxZoomOf(base) - 1e-6) return all;
  for (;;) {
    const { d, i, j } = nearestPair(all);
    if (d * scale >= APART) return all;
    const of = [...all[i]!.of, ...all[j]!.of];
    all.splice(j, 1);
    all[i] = { x: of.reduce((n, s) => n + s.x, 0) / of.length, y: of.reduce((n, s) => n + s.y, 0) / of.length, of };
  }
}

export interface SpotsView<T extends Pt> {
  /** the spots worth most in view: the free ones */
  free?: readonly T[];
  /** a spot that has to be in view: the chosen one */
  keep?: T;
  /** as close as it takes to tell them apart, for a circle that was opened */
  apart?: boolean;
}

/** As far out as keeps the circles apart; then all of them, or as many as fit round a good one. */
export function spotsPose<T extends Pt>(base: Viewport, spots: readonly T[], o: SpotsView<T> = {}): CameraPose {
  const most = base.scale * maxZoomOf(base);
  // a wide painting crops some spots away at rest, and only from `FULL_REACH_ZOOM` a drag reaches them
  const cropped = !uprightPhone(base.cssW, base.cssH) && spots.some((s) => !inView(base, s, SEEN));
  const least = base.scale * (cropped ? FULL_REACH_ZOOM : minZoomOf(base));
  const closest = o.apart ? most : Math.max(least, Math.min(most, CLOSEST));
  const xs = spots.map((s) => s.x);
  const ys = spots.map((s) => s.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = base.cssW - 2 * SPOTS.side;
  const h = base.cssH - SPOTS.top - SPOTS.bottom;
  const all = Math.min(w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0), Math.max(least, Math.min(most, CLOSEST)));
  const apart = nearestPair(circlesAt(base, spots, closest)).d;
  const need = Math.min(closest, CLEAR / apart);
  const scale = Math.max(least, all, need);
  const zoom = scale / base.scale;
  const low = (SPOTS.top - SPOTS.bottom) / 2 / scale;
  const at = (x: number, y: number): CameraPose => clampPose(base, { zoom, x, y }, undefined, spotRoom(base));
  if (scale <= Math.max(least, all) + 1e-9 && all >= least) return at((x0 + x1) / 2, (y0 + y1) / 2 - low);

  const free = new Set<Pt>(o.free ?? spots);
  const circles = circlesAt(base, spots, scale);
  const middle = { x: base.visible.x + base.visible.w / 2, y: (y0 + y1) / 2 };
  let best = at(middle.x, middle.y);
  let top = -Infinity;
  for (const a of circles) {
    for (const b of circles) {
      const pose = at((a.x + b.x) / 2, (a.y + b.y) / 2 - low);
      const view = composeView(base, pose);
      // the middle of the garden is worth a spot or two
      let score = -between(pose, middle) / 3;
      const shown = circles.filter((c) => inView(view, c, SEEN));
      const good = shown.filter((c) => c.of.some((s) => free.has(s))).length;
      score += good * 100 + shown.length;
      if (good > 0) score += 1e4;
      if (o.keep && shown.some((c) => c.of.includes(o.keep!))) score += 1e5;
      if (score > top) [best, top] = [pose, score];
    }
  }
  return best;
}

/** The view that brings this point in: as close as now, or closer where its edge would still hide it. */
export function bringPose(base: Viewport, zoom: number, to: Pt): CameraPose {
  const most = maxZoomOf(base);
  for (let z = zoom; ; z = Math.min(most, z * 1.15)) {
    const pose = clampPose(base, { zoom: z, x: to.x, y: to.y }, undefined, spotRoom(base));
    if (z >= most || inView(composeView(base, pose), to, SEEN)) return pose;
  }
}

/** Whether a world point is on the stage, at least `margin` CSS px from its edge. */
export function inView(view: Viewport, at: Pt, margin: number): boolean {
  const p = view.worldToScreen(at);
  return p.x >= margin && p.y >= margin && p.x <= view.cssW - margin && p.y <= view.cssH - margin;
}

/** What a finger means where several targets overlap: the nearest on the screen. */
export const nearestTo = <T extends { at: Pt }>(marks: readonly T[], p: Pt): T | undefined =>
  marks.reduce<T | undefined>((best, m) => (best && between(best.at, p) <= between(m.at, p) ? best : m), undefined);
