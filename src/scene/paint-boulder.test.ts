/**
 * The garden's boulders as cut stones (docs/systems/scene.md › Boulders): they stay inside the outline
 * the reflections, the light and the birds read, and do the same work twice.
 * (The marks themselves are pinned in paint-slices.test.ts.)
 */
import { describe, expect, it } from 'vitest';
import { perchesOf, perchY } from '../fauna/targets';
import { bounds, insetPolygon, pointInPolygon } from '../paint';
import { boulderForm, cutBoulder } from './boulder-forms';
import { gardenScene, PAVILION, ROCKS } from './geometry';
import { paintBoulder } from './paint-boulder';
import { pavilionFrame } from './paint-pavilion';
import { rockOutline } from './paint-pond';
import { PaintRecorder } from './paint-record';
import { rockBox } from './sprite-boxes';

const SEEDS = [7, 1, 42];
const cases = ROCKS.map((r) => [r.id, r] as const);

describe('garden boulders', () => {
  it.each(cases)('%s: the cut stone stays inside its outline and fills most of it', (_, r) => {
    for (const seed of SEEDS) {
      const outline = insetPolygon(rockOutline(r, seed), -0.8);
      const cut = cutBoulder(r, seed);
      for (const q of cut.shape) expect(pointInPolygon(q, outline), `seed ${seed}: ${q.x.toFixed(1)},${q.y.toFixed(1)}`).toBe(true);
      const [b, o] = [bounds(cut.shape), bounds(outline)];
      expect(b.w).toBeGreaterThan(o.w * 0.88);
      // corners cut off the round top, and the foot in the ground
      expect(b.h).toBeGreaterThan(o.h * 0.7);
    }
  });

  it.each(cases)('%s: crown, lip and ground lie in that order, and it is about as wide at the ground as anywhere', (_, r) => {
    const cut = cutBoulder(r, 7);
    for (let x = cut.x0; x <= cut.x1; x += 2) {
      expect(cut.lip(x)).toBeGreaterThanOrEqual(cut.crown(x));
      expect(cut.ground(x)).toBeGreaterThanOrEqual(cut.lip(x));
    }
    const low = cut.shape.filter((q) => q.y > r.y - r.h * 0.3).map((q) => q.x);
    expect(Math.max(...low) - Math.min(...low)).toBeGreaterThan((cut.x1 - cut.x0) * 0.93);
  });

  it('gives every boulder its own form, both kinds of stone among them', () => {
    const forms = ROCKS.map(boulderForm);
    expect(new Set(forms).size).toBe(ROCKS.length);
    expect(new Set(forms.map((f) => f.stone)).size).toBe(2);
    for (const f of forms) expect(f.tones).toHaveLength(f.arris.length + 1);
  });

  it('keeps stone under the feet of a perched bird', () => {
    for (const perch of perchesOf(gardenScene).filter((q) => q.kind === 'rock')) {
      const r = ROCKS.find((q) => q.id === perch.id)!;
      const cut = cutBoulder(r, 7);
      for (const u of [-0.5, 0, 0.5]) {
        const x = perch.x + u * perch.spread;
        expect(Math.abs(cut.crown(x) - perchY(perch, x)), `${r.id} at ${u}`).toBeLessThan(r.h * 0.12);
      }
    }
  });

  it('stands clear of the engawa’s front post', () => {
    const lobe = ROCKS.find((r) => r.id === 'rock-lobe')!;
    expect(cutBoulder(lobe, 7).x1 + lobe.w * 0.02).toBeLessThan(pavilionFrame(PAVILION).post.x - 4);
  });

  it('paints in many parts, the same work twice, into the box the atlas keeps for it', () => {
    const r = ROCKS[0]!;
    // work, not a hash: the canvas pool, filled by the first run, shows in a hash
    const run = () => {
      const rec = new PaintRecorder({ hash: false });
      const uninstall = rec.install();
      try {
        const g = paintBoulder(r, 7, 1);
        let parts = 0;
        for (;;) {
          const q = g.next();
          if (q.done) return { work: rec.mark(), parts, box: q.value.box, depth: q.value.depth };
          parts++;
        }
      } finally {
        uninstall();
      }
    };
    run();
    const a = run();
    expect(a).toEqual(run());
    expect(a.parts).toBeGreaterThan(20);
    expect([a.box, a.depth]).toEqual([rockBox(r), r.y]);
  });
});
