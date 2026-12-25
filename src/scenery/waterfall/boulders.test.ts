/**
 * The waterfall's boulders as cut stones (docs/systems/scenery.md › Waterfall › Painting › Boulders):
 * inside the outline their reflections, light and birds read, turned to the sun on the right.
 */
import { describe, expect, it } from 'vitest';
import { perchY } from '../../fauna/targets';
import { bounds, insetPolygon, pointInPolygon } from '../../paint';
import { cutBoulder } from '../../scene/boulder-forms';
import { rockOutline } from '../../scene/paint-pond';
import { WATERFALL_WILDLIFE } from './fauna';
import { ROCKS } from './geometry';
import { isWetRock, turnedForm, waterfallForm } from './sprites';

const cases = ROCKS.map((r) => [r.id, r] as const);

describe('waterfall boulders', () => {
  it.each(cases)('%s: the cut stone stays inside its outline and fills most of it', (_, r) => {
    for (const seed of [11, 1, 42]) {
      const outline = insetPolygon(rockOutline(r, seed), -0.8);
      const cut = cutBoulder(r, seed, turnedForm(waterfallForm(r)));
      for (const q of cut.shape) expect(pointInPolygon(q, outline), `seed ${seed}: ${q.x.toFixed(1)},${q.y.toFixed(1)}`).toBe(true);
      const [b, o] = [bounds(cut.shape), bounds(outline)];
      expect(b.w).toBeGreaterThan(o.w * 0.88);
      expect(b.h).toBeGreaterThan(o.h * 0.7);
    }
  });

  it('gives every boulder its own form, darkest on the side away from the sun, and turns it over and back', () => {
    const forms = ROCKS.map(waterfallForm);
    expect(new Set(forms).size).toBe(ROCKS.length);
    for (const f of forms) {
      expect(f.tones).toHaveLength(f.arris.length + 1);
      expect(f.tones[0]!).toBeGreaterThan(f.tones.at(-1)! + 0.3);
      expect(turnedForm(turnedForm(f))).toEqual(f);
    }
  });

  it('stands a stone in the water only where there is water', () => {
    for (const r of ROCKS) expect(waterfallForm(r).wet !== undefined, r.id).toBe(isWetRock(r));
  });

  it('keeps stone under the feet of a perched bird', () => {
    for (const perch of WATERFALL_WILDLIFE.perches!.filter((q) => q.kind === 'rock')) {
      const r = ROCKS.find((q) => q.id === perch.id);
      if (!r) continue;
      const cut = cutBoulder(r, 11, turnedForm(waterfallForm(r)));
      for (const u of [-0.5, 0, 0.5]) {
        const x = perch.x + u * perch.spread;
        expect(Math.abs(cut.crown(2 * r.x - x) - perchY(perch, x)), `${r.id} at ${u}`).toBeLessThan(r.h * 0.12);
      }
    }
  });
});
