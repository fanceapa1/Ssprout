import { describe, expect, it } from 'vitest';
import { level, loudness } from './loudness';

const sine = (hz: number, amp: number, rate = 48000, seconds = 2) => Float32Array.from({ length: rate * seconds }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

describe('loudness (ITU-R BS.1770)', () => {
  it('reads a full-scale 997 Hz tone on one channel as −3.01 LUFS, the standard’s own check', () => {
    expect(loudness([sine(997, 1)], 48000)).toBeCloseTo(-3.01, 1);
    expect(loudness([sine(997, 1), sine(997, 1)], 48000)).toBeCloseTo(0, 1);
  });
  it('hears bass as quieter and holds at other rates', () => {
    expect(loudness([sine(40, 0.5)], 48000)).toBeLessThan(loudness([sine(997, 0.5)], 48000) - 3);
    expect(loudness([sine(997, 0.5, 16000)], 16000)).toBeCloseTo(loudness([sine(997, 0.5)], 48000), 0);
  });
  it('levels a signal to its target', () => {
    const d = level([sine(500, 0.9), sine(700, 0.2)], 48000, -20);
    expect(loudness(d, 48000)).toBeCloseTo(-20, 3);
  });
});
