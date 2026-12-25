import { describe, expect, it } from 'vitest';
import { isCompatible } from '../core/placement';
import { allSpecies } from '../plants/registry';
import { clampPose, composeView, type CameraPose } from '../render/camera';
import { createViewport, type Viewport } from '../render/viewport';
import type { Slot } from '../scene/geometry';
import { sceneries } from '../scenery/registry';
import { APART, bringPose, circlesAt, inView, nearestTo, SEEN, spotRoom, spotsPose } from './placement-view';

/** the painting's size on phones, upright (320, 360, 390, 430 wide) and on their side, and on a tablet */
const MOUNTS = [[296, 250], [336, 366], [366, 399], [406, 442], [506, 362], [452, 312], [244, 292], [776, 776]] as const;

const seen = (base: Viewport, pose: CameraPose): Viewport => composeView(base, clampPose(base, pose, undefined, spotRoom(base)));

function nearest(view: Viewport, at: ReadonlyArray<{ x: number; y: number }>): number {
  let least = Infinity;
  for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y) * view.scale);
  return least;
}

/** every set of spots a plant of this garden may have */
function sets(slots: readonly Slot[]): Slot[][] {
  const all = new Map<string, Slot[]>();
  for (const species of allSpecies()) {
    const spots = slots.filter((s) => isCompatible(species, s));
    if (spots.length) all.set(spots.map((s) => s.id).join(), spots);
  }
  return [...all.values()];
}

describe('choosing a spot with a finger, every plant and every spot', () => {
  const all = sceneries(new URLSearchParams()).map((s) => [s.id, sets(s.geometry.slots)] as const);

  it.each(all)('%s: the step opens with every target apart, and with free spots in view', (_id, plants) => {
    for (const [w, h] of MOUNTS) {
      const base = createViewport(w, h, 1);
      for (const spots of plants) {
        const view = seen(base, spotsPose(base, spots));
        const circles = circlesAt(base, spots, view.scale);
        const what = `${spots.map((s) => s.id).join(' ')} at ${w}x${h}`;
        expect(nearest(view, circles), what).toBeGreaterThanOrEqual(APART - 1e-6);
        expect(circles.flatMap((c) => c.of)).toHaveLength(spots.length);
        const shown = circles.filter((c) => inView(view, c, SEEN)).length;
        expect(shown, what).toBeGreaterThanOrEqual(Math.min(circles.length, spots.length > 6 ? 3 : spots.length > 3 ? 2 : 1));
      }
    }
  });

  it.each(all)('%s: every spot is one or two circles away, in view, and the finger on it means it', (_id, plants) => {
    for (const [w, h] of MOUNTS) {
      const base = createViewport(w, h, 1);
      for (const spots of plants) {
        const first = seen(base, spotsPose(base, spots));
        for (const spot of spots) {
          let view = first;
          let presses = 0;
          let circle = circlesAt(base, spots, view.scale).find((c) => c.of.includes(spot))!;
          while (circle.of.length > 1) {
            view = seen(base, spotsPose(base, circle.of, { apart: true }));
            circle = circlesAt(base, spots, view.scale).find((c) => c.of.includes(spot))!;
            presses++;
            expect(presses, `${spot.id} at ${w}x${h}`).toBeLessThanOrEqual(2);
          }
          // a drag, or the mark at the edge, brings it in
          view = seen(base, bringPose(base, view.scale / base.scale, spot));
          expect(inView(view, spot, SEEN), `${spot.id} at ${w}x${h}`).toBe(true);
          const marks = circlesAt(base, spots, view.scale).map((c) => ({ at: view.worldToScreen(c), of: c.of }));
          // the closest view of a small phone on its side leaves the two nearest spots 29.6 px
          expect(nearest(view, spots.length > 1 ? circlesAt(base, spots, view.scale) : [])).toBeGreaterThanOrEqual(29);
          const p = view.worldToScreen(spot);
          expect(nearestTo(marks, { x: p.x + 9, y: p.y - 9 })?.of).toEqual([spot]);
        }
      }
    }
  });

  it('keeps the chosen spot in view, and counts free ones before taken ones', () => {
    const base = createViewport(366, 399, 1);
    const spots = all[0]![1].reduce((a, b) => (b.length > a.length ? b : a));
    for (const keep of spots) {
      const view = seen(base, spotsPose(base, spots, { keep }));
      const circle = circlesAt(base, spots, view.scale).find((c) => c.of.includes(keep))!;
      expect(inView(view, circle, SEEN), keep.id).toBe(true);
    }
    const free = [spots.reduce((a, b) => (b.x > a.x ? b : a))];
    const view = seen(base, spotsPose(base, spots, { free }));
    expect(inView(view, free[0]!, SEEN)).toBe(true);
  });
});
