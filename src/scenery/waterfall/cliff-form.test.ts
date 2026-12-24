/** The waterfall cliff's form (AW1): columns of blocks that carry the ledges exactly where the slots stand. */
import { describe, expect, it } from 'vitest';
import { BUTTRESS_FACE, cliffBody, depthAt, footAt, jointAt, LEFT_FACE, ledgeLine, rimAt, wetAt } from './cliff-form';
import { LEDGES, SKYLINE, skylineAt } from './layout';
import { WATERFALL_SLOTS } from './slots';

const FACES = { left: LEFT_FACE, buttress: BUTTRESS_FACE };

describe('waterfall cliff form (AW1)', () => {
  it.each(Object.entries(FACES))('stacks each column of the %s face from the rim to the foot without gaps', (_, face) => {
    for (const c of face.columns) {
      const x = (c.a.x + c.b.x) / 2;
      expect(c.rows[0]!.y0(x)).toBeLessThan(rimAt(x));
      expect(c.rows.at(-1)!.y1(x)).toBeGreaterThan(footAt(x));
      c.rows.forEach((r, i) => {
        expect(r.y1(x)).toBeGreaterThan(r.y0(x));
        if (i) expect(r.y0).toBe(c.rows[i - 1]!.y1);
        expect(r.depth).toBeGreaterThan(0);
        expect(r.depth).toBeLessThanOrEqual(1);
      });
    }
  });

  it.each(Object.entries(FACES))('never lets two joints of the %s face cross', (_, face) => {
    for (const c of face.columns) for (let y = 200; y < 650; y += 5) expect(jointAt(c.b, y)).toBeGreaterThan(jointAt(c.a, y));
  });

  it('carries every ledge as a slab standing out on its own line', () => {
    for (const l of LEDGES) {
      const face = l.edge[0].x < 612 ? LEFT_FACE : BUTTRESS_FACE;
      const on = face.columns.filter((c) => (c.a.x + c.b.x) / 2 > l.edge[0].x && (c.a.x + c.b.x) / 2 < l.edge[1].x);
      expect(on.length).toBeGreaterThan(1);
      for (const c of on) {
        const x = (c.a.x + c.b.x) / 2;
        const slab = c.rows.find((r) => r.slab && Math.abs(r.y0(x) - ledgeLine(l, x)) < 0.01);
        expect(slab, l.id).toBeDefined();
        expect(depthAt(c, x, ledgeLine(l, x) + 2)).toBeGreaterThan(depthAt(c, x, ledgeLine(l, x) - 2));
      }
    }
    // the rock slots stand on those lines
    for (const s of WATERFALL_SLOTS.filter((q) => q.habitat === 'rock')) {
      expect(Math.min(...LEDGES.filter((l) => s.x >= l.edge[0].x && s.x <= l.edge[1].x).map((l) => Math.abs(ledgeLine(l, s.x) - s.y)))).toBeLessThan(6);
    }
  });

  it('keeps the skyline the sky, the light and the woods read', () => {
    const body = cliffBody();
    for (const q of SKYLINE.filter((s) => s.x <= 1010 && (s.x <= 530 || s.x >= 700))) expect(body).toContain(q);
    expect(rimAt(300)).toBe(skylineAt(300));
    expect(rimAt(612)).toBe(291);
  });

  it('is wet by the falls and dry at both outer ends', () => {
    expect(wetAt(550, 420)).toBeGreaterThan(0.6);
    expect(wetAt(690, 420)).toBeGreaterThan(0.6);
    expect(wetAt(100, 420)).toBeLessThan(0.05);
    expect(wetAt(980, 420)).toBeLessThan(0.05);
  });
});
