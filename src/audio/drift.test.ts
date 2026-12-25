import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { createWaves, nextBreeze, nextTake, nextWander } from './drift';

describe('drift: what sounds next (ADR 0451)', () => {
  it('a take lands well away from what is playing, close to its own speed, and always overlaps the next', () => {
    const r = createRng('takes');
    for (let i = 0; i < 500; i++) {
      const playing = r.range(0, 25), t = nextTake(r, 25, playing);
      const away = Math.abs(t.offset - playing);
      expect(Math.min(away, 25 - away)).toBeGreaterThanOrEqual(25 * 0.2 - 1e-9);
      expect(Math.abs(t.rate - 1)).toBeLessThanOrEqual(0.035);
      expect(t.hold).toBeGreaterThan(t.fade * 1.9);
      expect(t.fade).toBeGreaterThanOrEqual(2.5);
    }
  });

  it('no span of an hour repeats: offsets and lengths never line up again', () => {
    const r = createRng('hour'), seen = new Set<string>();
    let playing: number | null = null, at = 0;
    while (at < 3600) {
      const t = nextTake(r, 25, playing);
      const key = `${t.offset.toFixed(2)}|${t.rate.toFixed(3)}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      at += t.hold + t.fade;
      playing = (t.offset + (t.hold + t.fade) * t.rate) % 25;
    }
    expect(seen.size).toBeGreaterThan(180);
  });

  it('the wander stays within its few dB and moves slowly', () => {
    const r = createRng('wander');
    for (let i = 0; i < 300; i++) {
      const s = nextWander(r, 1.5);
      expect(Math.abs(20 * Math.log10(s.value))).toBeLessThanOrEqual(1.5 + 1e-9);
      expect(s.ease).toBeGreaterThan(1.4);
    }
  });

  it('the breeze lulls and freshens without a period, rising quicker than it falls', () => {
    const r = createRng('breeze');
    const values: number[] = [], holds = new Set<string>();
    let last = 0.8, up = 0, ups = 0, down = 0, downs = 0;
    for (let i = 0; i < 600; i++) {
      const s = nextBreeze(r, last);
      expect(s.value).toBeGreaterThanOrEqual(0.35);
      expect(s.value).toBeLessThanOrEqual(1.3);
      if (s.value > last) { up += s.ease; ups++; } else { down += s.ease; downs++; }
      last = s.value; values.push(last); holds.add(s.hold.toFixed(2));
    }
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean).toBeGreaterThan(0.6);
    expect(mean).toBeLessThan(0.95);
    expect(up / ups).toBeLessThan(down / downs);
    expect(holds.size).toBeGreaterThan(300);
  });

  it('waves come 5.5–11 s apart, never the same as either of the last two, bigger and smaller', () => {
    const next = createWaves(createRng('sea'), 6);
    const w = Array.from({ length: 400 }, next);
    for (let i = 2; i < w.length; i++) {
      expect(w[i]!.clip).not.toBe(w[i - 1]!.clip);
      expect(w[i]!.clip).not.toBe(w[i - 2]!.clip);
    }
    for (const x of w) {
      expect(x.gap).toBeGreaterThanOrEqual(5.5);
      expect(x.gap).toBeLessThanOrEqual(11);
      expect(x.gain).toBeGreaterThan(0.5);
      expect(x.gain).toBeLessThan(1.1);
    }
    expect(createWaves(createRng('sea'), 6)()).toEqual(w[0]);
  });
});
