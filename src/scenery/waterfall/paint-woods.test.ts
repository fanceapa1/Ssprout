/**
 * The waterfall's woods (AW2): low over the crown slots, rooted on the lip, ferns clear of what
 * grows on the ledges, opaque on the painting. Costs and hash pins are in `veg.test.ts`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { WATERFALL_ART } from '.';
import { paintJob } from '../../scene/background';
import { PaintRecorder } from '../../scene/paint-record';
import { LEDGES, skylineAt } from './layout';
import { FERN_SPOTS, OVERHANG, WOODS_TREES } from './paint-woods';
import { WATERFALL_SLOTS } from './slots';

beforeAll(() => WATERFALL_ART.painters.load());

const crownSlots = WATERFALL_SLOTS.filter((s) => s.habitat === 'back' && s.y < 300);

describe('the waterfall’s woods', () => {
  it('stands no tree of the lip on a crown slot, and keeps the hazed ones behind it low', () => {
    expect(crownSlots.map((s) => s.id)).toEqual(['cliff-3', 'cliff-4', 'cliff-5']);
    for (const s of crownSlots) {
      for (const t of WOODS_TREES) {
        if (Math.abs(t.x - s.x) - t.w / 2 > 12) continue;
        expect(t.d, `${t.kind} at ${t.x} by ${s.id}`).toBeGreaterThan(0.4);
        expect(t.h, `${t.kind} at ${t.x} by ${s.id}`).toBeLessThanOrEqual(40);
      }
    }
  });

  it('mixes conifers and broadleaves, hazed behind and clear on the lip, off the notch', () => {
    expect(new Set(WOODS_TREES.map((t) => t.kind))).toEqual(new Set(['fir', 'cedar', 'broadleaf']));
    expect(WOODS_TREES.some((t) => t.d > 0.4) && WOODS_TREES.some((t) => t.d === 0)).toBe(true);
    for (const t of WOODS_TREES) expect(t.x < 520 || t.x > 680, `${t.kind} at ${t.x}`).toBe(true);
  });

  it('roots the leaning trees on the cliff’s edge', () => {
    for (const o of OVERHANG) expect(Math.abs(o.trunk[0]!.y - skylineAt(o.trunk[0]!.x))).toBeLessThan(12);
  });

  it('gives the ferns uneven sizes, one past each end of every ledge', () => {
    for (const l of LEDGES) for (const q of l.edge) expect(FERN_SPOTS.some((f) => Math.hypot(f.at.x - q.x, f.at.y - q.y) < 10)).toBe(true);
    const sizes = FERN_SPOTS.map((f) => f.size);
    expect(Math.max(...sizes)).toBeGreaterThan(Math.min(...sizes) * 2);
  });

  it('paints nothing of the woods in a view of the meadow', () => {
    const rec = new PaintRecorder();
    const uninstall = rec.install();
    try {
      const job = paintJob(WATERFALL_ART, { rect: { x: 1200, y: 760, w: 300, h: 200 }, scale: 2 }, { only: ['woods', 'ferns'], now: () => 0 });
      rec.mark();
      const pixels: Record<string, number> = {};
      for (let r = job.next(); !r.done; r = job.next()) pixels[r.value] = (pixels[r.value] ?? 0) + rec.mark().pixels;
      // a one-pixel read may settle the canvas, but no layer is painted
      for (const step of ['crown-woods', 'overhang', 'ferns']) expect(pixels[step] ?? 0, step).toBeLessThan(100);
    } finally {
      uninstall();
    }
  });
});
