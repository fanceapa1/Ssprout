/** The waterfall's shores as data: the stones, gravel and sedge keep clear of the plants and the cliff. */
import { describe, expect, it } from 'vitest';
import { STREAM_LINE } from './geometry';
import { WATERFALL_SLOTS } from './slots';
import { POOL_SEDGE, POOL_SHORE, POOL_STONES, STREAM_SEDGE, STREAM_SHORE, STREAM_STONES, gravelAt, inWater, streamAt } from './water-form';

describe('waterfall shores', () => {
  it('points every shore away from the water, and has none where the cliff stands in the pool', () => {
    for (const q of [...POOL_SHORE, ...STREAM_SHORE]) expect(Math.hypot(q.nx, q.ny)).toBeCloseTo(1);
    const dry = [...POOL_SHORE, ...STREAM_SHORE].filter((q) => !inWater({ x: q.x + q.nx * 8, y: q.y + q.ny * 8 }));
    expect(dry.length).toBeGreaterThan((POOL_SHORE.length + STREAM_SHORE.length) * 0.95);
    expect(POOL_SHORE.some((q) => q.x > 480 && q.x < 900 && q.y < 640)).toBe(false);
  });

  it('sets stones of uneven size along both, none under a plant', () => {
    for (const stones of [POOL_STONES, STREAM_STONES]) {
      expect(stones.length).toBeGreaterThan(12);
      const w = stones.map((s) => s.w);
      expect(Math.max(...w)).toBeGreaterThan(Math.min(...w) * 2);
      for (const s of stones) for (const p of WATERFALL_SLOTS) expect(Math.hypot(p.x - s.x, p.y - s.y), `${p.id}`).toBeGreaterThan(8 + s.w * 0.4);
    }
  });

  it('roots no sedge on a slot', () => {
    for (const t of [...POOL_SEDGE, ...STREAM_SEDGE]) for (const p of WATERFALL_SLOTS) expect(Math.hypot(p.x - t.x, p.y - t.y), `${t.x},${t.y} ${p.id}`).toBeGreaterThan(14);
  });

  it('lays gravel where the trail meets the pool, and follows the stream down its line', () => {
    expect(gravelAt(664, 752)).toBeGreaterThan(0.9);
    expect(gravelAt(300, 800)).toBe(0);
    STREAM_LINE.slice(0, -1).forEach((q, s) => expect(Math.hypot(streamAt(s, 0).x - q.x, streamAt(s, 0).y - q.y)).toBeLessThan(0.01));
    const [l, r] = [streamAt(4, -1), streamAt(4, 1)];
    expect(Math.hypot(l.x - r.x, l.y - r.y)).toBeCloseTo(2 * STREAM_LINE[4]!.half, 0);
  });
});
