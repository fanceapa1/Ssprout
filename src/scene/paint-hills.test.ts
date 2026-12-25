/**
 * The garden's borrowed scenery and what stands before the sky (docs/systems/scene.md › Borrowed
 * scenery): the same seed paints the same hills, and trunks, crowns and hills keep the sky off them.
 */
import { describe, expect, it } from 'vitest';
import { stars } from '../ambience/sky-layout';
import { createRng } from '../core/rng';
import { bounds, createPainter } from '../paint';
import { makeCanvas } from '../paint/canvas';
import { GARDEN_SKY_LAYOUT } from '../scenery/japanese-garden/sky';
import { TREES } from './layout';
import { paintHills } from './paint-hills';
import { PaintRecorder } from './paint-record';
import { trunksInFront } from './paint-sky';

describe('borrowed scenery', () => {
  it('paints the same hills twice, in parts', () => {
    const run = () => {
      const rec = new PaintRecorder({ exact: true });
      const uninstall = rec.install();
      try {
        const p = createPainter(makeCanvas(1600, 500), { seed: 'hills' });
        let parts = 0;
        for (const _ of paintHills(p, createRng('h'))) parts++;
        expect(parts).toBeGreaterThan(40);
        return rec.hash;
      } finally {
        uninstall();
      }
    };
    run();
    expect(run()).toBe(run());
  }, 60_000);

  it('keeps the sky off every trunk that stands before it', () => {
    const cut = trunksInFront();
    for (const t of TREES) {
      const [foot, up] = [t.stems[0]![0]!, t.stems[0]![2]!];
      const own = cut.map(bounds).find((b) => foot.x > b.x - 6 && foot.x < b.x + b.w + 6 && b.y < up.y);
      expect(own, t.id).toBeDefined();
    }
  });

  it('hangs no star on a crown', () => {
    for (const s of stars(30, 'stars', GARDEN_SKY_LAYOUT)) {
      for (const t of TREES) for (const [x, y, r] of t.pads) expect(Math.hypot((s.x - x) / r, (s.y - y) / (r * 0.6)), `${t.id} ${s.x},${s.y}`).toBeGreaterThan(1);
    }
  });
});
