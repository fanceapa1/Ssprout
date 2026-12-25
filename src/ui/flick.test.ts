import { describe, expect, it } from 'vitest';
import { createFlick } from './flick';

describe('createFlick', () => {
  const swipe = (step: number, n = 8) => {
    const f = createFlick();
    for (let i = 0; i < n; i++) f.add(1000 + i * 16, { x: i * step, y: -i * step });
    return { f, end: 1000 + (n - 1) * 16 };
  };

  it('is the speed of the last moments, in CSS px a second', () => {
    const { f, end } = swipe(8);
    expect(f.speed(end + 4)).toEqual({ x: expect.closeTo(500, 6), y: expect.closeTo(-500, 6) });
    // it slowed down before it lifted: the slow part counts
    for (let i = 1; i <= 7; i++) f.add(end + i * 16, { x: 56 + i, y: -56 });
    expect(f.speed(end + 112).x).toBeLessThan(200);
  });

  it('is nothing after a rest, a single move or a new start', () => {
    const { f, end } = swipe(8);
    expect(f.speed(end + 120)).toEqual({ x: 0, y: 0 });
    f.reset();
    f.add(end, { x: 0, y: 0 });
    expect(f.speed(end)).toEqual({ x: 0, y: 0 });
  });
});
