import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { SCENERIES, type SoundSceneryId } from '../core/soundscape';
import { RECIPES } from './recipes';
import { atDistance, impulse, SPACES } from './spaces';

const energy = (d: Float32Array, from: number, to: number) => { let s = 0; for (let i = from; i < to; i++) s += d[i]! ** 2; return s; };

describe('spaces and distance (ADR 0452)', () => {
  it('every garden has a space: stereo, seeded, silent at first, dying away', () => {
    for (const id of Object.keys(SCENERIES) as SoundSceneryId[]) {
      const [l, r] = impulse(createRng(1), 16000, SPACES[id]);
      expect(impulse(createRng(1), 16000, SPACES[id])[0]).toEqual(l);
      expect(l).not.toEqual(r);
      expect(l.length).toBe(Math.round(16000 * SPACES[id].decay));
      expect(energy(l, 0, 100)).toBe(0);
      expect(energy(l, 0, l.length / 2)).toBeGreaterThan(energy(l, l.length / 2, l.length) * 20);
    }
  });

  it('the gorge rings longest, the oasis court shortest', () => {
    const decays = Object.values(SPACES).map((s) => s.decay);
    expect(SPACES.waterfall.decay).toBe(Math.max(...decays));
    expect(SPACES.oasis.decay).toBe(Math.min(...decays));
  });

  it('a far voice is quieter, duller, more of the space and nearer the middle; its notes stay the same', () => {
    const spec = RECIPES.chirp(createRng(4), 0.8), near = atDistance(spec, 0), far = atDistance(spec, 1);
    expect(near.gain).toBe(spec.gain);
    expect(20 * Math.log10(far.gain / near.gain)).toBeCloseTo(-9);
    expect(far.lowpass!).toBeLessThan(near.lowpass! * 0.6);
    expect(far.reverb).toBeGreaterThan(near.reverb);
    expect(Math.abs(far.pan)).toBeLessThan(Math.abs(near.pan));
    expect(far.voices).toEqual(spec.voices);
    expect(atDistance(RECIPES.rin(createRng(1)), 5).reverb).toBeLessThanOrEqual(1);
  });
});
