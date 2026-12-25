/** The waterfall's ground as a solid: its light, its trail, and what keeps clear of the plants. */
import { describe, expect, it } from 'vitest';
import { stepStones } from '../../scene/ground-forms';
import { TRAIL } from './geometry';
import { BANKS, LAND_TOP, TUFTS, bareAt, calmAt, crestAt, lightAt, waterDist } from './land-forms';
import { WATERFALL_SLOTS } from './slots';
import { inWater } from './water-form';

describe("the waterfall's ground", () => {
  it('lights a bank on its crest and shades the hollow behind it', () => {
    for (const m of BANKS) {
      const xs = Array.from({ length: 9 }, (_, i) => m.x + (i - 4) * m.rx * 0.08).filter((x) => x > 0 && x < 1600);
      const mean = (dy: number) => xs.reduce((a, x) => a + lightAt(x, crestAt(m, x) + dy), 0) / xs.length;
      expect(mean(12), `bank ${m.x},${m.y}`).toBeGreaterThan(mean(-12) + 0.06);
    }
  });

  it('keeps the light in 0..1, with both sun and shade, darker by the water', () => {
    const all: number[] = [];
    for (let y = LAND_TOP; y < 1000; y += 9) for (let x = 0; x <= 1600; x += 17) all.push(lightAt(x, y));
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...all)).toBeLessThanOrEqual(1);
    expect(Math.min(...all)).toBeLessThan(0.3);
    expect(Math.max(...all)).toBeGreaterThan(0.72);
    expect(waterDist(700, 742)).toBeLessThan(12);
    expect(waterDist(200, 900)).toBe(60);
  });

  it('is calm where a plant may stand', () => {
    for (const s of WATERFALL_SLOTS.filter((q) => q.y > 640)) expect(calmAt(s.x, s.y), s.id).toBeGreaterThan(0.85);
  });

  it('wears the trail bare under every stone and leaves the banks', () => {
    for (const s of TRAIL) expect(bareAt(s.x, s.y), `${s.x},${s.y}`).toBeGreaterThan(0.75);
    for (const [x, y] of [[300, 850], [1400, 850], [900, 850]] as const) expect(bareAt(x, y)).toBe(0);
  });

  it('cuts each trail stone inside the ellipse the slots are kept clear of', () => {
    for (const s of stepStones(TRAIL)) for (const q of s.top) for (const y of [q.y, q.y + s.thick]) expect(Math.hypot((q.x - s.at.x) / s.at.rx, (y - s.at.y) / s.at.ry)).toBeLessThan(1.12);
  });

  it('roots its tufts on dry ground, off the slots', () => {
    for (const t of TUFTS) {
      expect(inWater(t), `${t.x},${t.y}`).toBe(false);
      for (const s of WATERFALL_SLOTS) expect(Math.hypot(s.x - t.x, s.y - t.y), `${t.x},${t.y} ${s.id}`).toBeGreaterThan(24);
    }
  });
});
