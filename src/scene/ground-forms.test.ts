import { describe, expect, it } from 'vitest';
import { PATH, POND, gardenScene } from './geometry';
import { MOUNDS, bareAt, calmAt, crestAt, lightAt, stepStones } from './ground-forms';

describe("the garden's ground", () => {
  it('lights a mound on its crest and shades the hollow behind it', () => {
    for (const m of MOUNDS) {
      const xs = Array.from({ length: 9 }, (_, i) => m.x + (i - 4) * m.rx * 0.08).filter((x) => x > 0 && x < 1600);
      const mean = (dy: number) => xs.reduce((a, x) => a + lightAt(x, crestAt(m, x) + dy), 0) / xs.length;
      expect(mean(2), `mound ${m.x},${m.y}`).toBeGreaterThan(mean(-2) + 0.08);
    }
  });

  it('keeps the light in 0..1 everywhere, and the ground has both sun and shade', () => {
    const all: number[] = [];
    for (let y = 410; y < 1000; y += 9) for (let x = 0; x <= 1600; x += 17) all.push(lightAt(x, y));
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...all)).toBeLessThanOrEqual(1);
    expect(Math.min(...all)).toBeLessThan(0.35);
    expect(Math.max(...all)).toBeGreaterThan(0.75);
  });

  it('is calm where a plant may stand, and free elsewhere', () => {
    for (const s of gardenScene.slots) expect(calmAt(s.x, s.y), s.id).toBeGreaterThan(0.9);
    expect(calmAt(270, 480)).toBe(0);
  });

  it('wears the path bare under every stone, down to the water, and leaves the lawn', () => {
    for (const s of PATH) expect(bareAt(s.x, s.y), `${s.x},${s.y}`).toBeGreaterThan(0.95);
    for (const [x, y] of [[300, 850], [1300, 850], [560, 760], [1060, 800]] as const) expect(bareAt(x, y)).toBe(0);
    expect(bareAt(800, POND[16]!.y - 20)).toBe(0);
  });

  it('cuts each stepping stone inside the ellipse the slots are kept clear of', () => {
    for (const s of stepStones(PATH)) {
      for (const q of s.top) {
        for (const y of [q.y, q.y + s.thick]) expect(Math.hypot((q.x - s.at.x) / s.at.rx, (y - s.at.y) / s.at.ry)).toBeLessThan(1.12);
      }
      expect(s.thick).toBeGreaterThan(3);
    }
  });
});
