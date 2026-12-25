import { beforeAll, describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { backShape, WAVE_CLIPS, WAVE_S, washShape, wave } from './coast-bed';
import { biquad } from './dsp';
import { loudness, TEXTURE_LUFS } from './loudness';
import { frondGust } from './oasis-bed';
import { makeTexture, TEXTURE_IDS, type Texture, type TextureId } from './textures';

// a 32 kHz context: dark textures render at 10.7 kHz, bright ones at 16 kHz
const SR = 32000;
const all = {} as Record<TextureId, Texture>;
beforeAll(() => { for (const id of TEXTURE_IDS) all[id] = makeTexture(id, 'texture-test', SR); }, 240_000);

const LOOPS = TEXTURE_IDS.filter((id) => id !== 'waves' && id !== 'swash');
const left = (id: TextureId) => all[id].clips[0]![0];
const rms = (d: Float32Array, from = 0, to = d.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += d[i]! ** 2;
  return Math.sqrt(s / Math.max(1, to - from));
};
/** Level of one octave around `hz`, dB. */
const octave = (id: TextureId, hz: number, d = left(id)) => {
  const a = biquad('bandpass', hz, 1.41, all[id].rate), b = biquad('bandpass', hz, 1.41, all[id].rate);
  return 20 * Math.log10(rms(d.map((v) => b(a(v))), 2000));
};
const windows = (d: Float32Array, rate: number, seconds: number) => {
  const w = Math.floor(rate * seconds), out: number[] = [];
  for (let i = 0; i + w <= d.length; i += w) out.push(20 * Math.log10(rms(d, i, i + w) + 1e-9));
  return out;
};
const sd = (v: number[]) => { const m = v.reduce((s, x) => s + x, 0) / v.length; return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length); };

describe('sound textures (ADR 0451)', () => {
  it('are the same samples for the same seed, others for another', () => {
    expect(makeTexture('pond', 'texture-test', SR).clips[0]![1]).toEqual(all.pond.clips[0]![1]);
    expect(makeTexture('pond', 'another', SR).clips[0]![0]).not.toEqual(left('pond'));
  });

  it('all meet at one loudness, finite, with headroom', () => {
    for (const id of LOOPS) expect(loudness(all[id].clips[0]!, all[id].rate), id).toBeCloseTo(TEXTURE_LUFS, 1);
    for (const id of TEXTURE_IDS) for (const d of all[id].clips.flat()) {
      let peak = 0;
      for (const v of d) peak = Math.max(peak, Math.abs(v));
      expect(peak, id).toBeLessThan(1);
      expect(peak, id).toBeGreaterThan(0.02);
    }
  });

  it('are long enough to wander in, and loop without a click', () => {
    for (const id of LOOPS) {
      const { clips, rate } = all[id];
      expect(clips[0]![0].length / rate, id).toBeGreaterThan(10);
      for (const d of clips[0]!) {
        const steps = Float64Array.from({ length: d.length - 1 }, (_, i) => Math.abs(d[i + 1]! - d[i]!)).sort();
        expect(Math.abs(d[0]! - d[d.length - 1]!), id).toBeLessThanOrEqual(steps[Math.floor(steps.length * 0.9995)]!);
      }
    }
  });

  it('are wide: no two ears hear the same signal', () => {
    for (const id of LOOPS.filter((x) => x !== 'lofi')) {
      const [l, r] = all[id].clips[0]!;
      let dot = 0;
      for (let i = 0; i < l.length; i++) dot += l[i]! * r[i]!;
      expect(dot / l.length / (rms(l) * rms(r)), id).toBeLessThan(0.8);
    }
  });

  it('water has its voice where a phone can play it, not only in the bass', () => {
    // a small stream's energy sits around 0.5–2 kHz; the old pond had almost nothing over 500 Hz
    for (const id of ['pond', 'trickle', 'plunge', 'rain'] as const) expect(octave(id, 1000) - octave(id, 125), id).toBeGreaterThan(-9);
    for (const id of ['pond', 'plunge'] as const) expect(octave(id, 500), id).toBeGreaterThan(octave(id, 4000) + 9);
  });

  it('leaves are a broad band over 1 kHz, the wind’s body is low, spray is bright but never sharp', () => {
    expect(octave('leaves', 2500)).toBeGreaterThan(octave('leaves', 400) + 8);
    expect(octave('air', 300)).toBeGreaterThan(octave('air', 2500) + 12);
    expect(octave('spray', 3000)).toBeGreaterThan(octave('spray', 500) + 10);
    expect(octave('rain', 1000)).toBeGreaterThan(octave('rain', 6000) + 3);
  });

  it('nothing holds still like static: levels move irregularly, yet never jump', () => {
    for (const id of ['pond', 'air', 'leaves', 'plunge', 'spray', 'trickle', 'palms', 'surf', 'fire', 'cafe'] as const) {
      const w = windows(left(id), all[id].rate, 0.25);
      expect(sd(w), id).toBeGreaterThan(0.35);
      expect(sd(w), id).toBeLessThan(4);
      for (let i = 1; i < w.length; i++) expect(Math.abs(w[i]! - w[i - 1]!), id).toBeLessThan(7);
    }
  });

  it('the cicadas are a narrow band around 4 kHz, pulsing', () => {
    expect(octave('cicadas', 4000)).toBeGreaterThan(octave('cicadas', 1000) + 18);
    expect(sd(windows(left('cicadas'), all.cicadas.rate, 0.03))).toBeGreaterThan(0.8);
  });

  it('single waves begin and end in silence, swell slowly and draw back after they break', () => {
    for (const id of ['waves', 'swash'] as const) {
      expect(all[id].clips).toHaveLength(WAVE_CLIPS);
      for (const [l, r] of all[id].clips) {
        for (const d of [l, r]) { expect(Math.abs(d[0]!)).toBe(0); expect(Math.abs(d[d.length - 1]!)).toBeLessThan(1e-3); }
        const w = windows(l, all[id].rate, 0.25);
        const top = w.indexOf(Math.max(...w)) * 0.25;
        expect(top).toBeGreaterThan(0.9);
        expect(top).toBeLessThan(6);
        expect(w[w.length - 1]!).toBeLessThan(Math.max(...w) - 25);
      }
    }
    for (let seed = 0; seed < 20; seed++) {
      const w = wave(createRng(seed));
      const peakAt = (f: (d: number) => number) => { let best = 0, at = 0; for (let d = 0; d < WAVE_S; d += 0.02) if (f(d) > best) { best = f(d); at = d; } return at; };
      expect(peakAt((d) => backShape(w, d)) - peakAt((d) => washShape(w, d))).toBeGreaterThan(1.5);
    }
  });

  it('the fronds’ restlessness stays between a lull and a gust', () => {
    const g = frondGust(createRng(3));
    for (let u = 0; u < 1; u += 0.001) { expect(g(u)).toBeGreaterThanOrEqual(0.2); expect(g(u)).toBeLessThanOrEqual(1); }
  });

  it('the lo-fi loop keeps its bars and never falls silent between chords', () => {
    const w = windows(left('lofi'), all.lofi.rate, 0.4);
    expect(Math.min(...w)).toBeGreaterThan(Math.max(...w) - 30);
  });
});
