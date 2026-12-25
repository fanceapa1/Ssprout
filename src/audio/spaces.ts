import type { Rng } from '../core/rng';
import type { SoundSceneryId } from '../core/soundscape';
import type { SoundSpec } from './recipes';

/**
 * The shared space of each garden (its reverb) and how far a voice stands in it. Pure and seeded;
 * docs/systems/audio.md › Space, ADR 0452.
 */

export interface Space {
  /** seconds to −60 dB */
  decay: number;
  /** first reflections: [ms, level], from the nearest walls, trunks or rocks */
  early: readonly (readonly [ms: number, level: number])[];
  /** 0 bright … 1 dull */
  dull: number;
  /** return level */
  level: number;
}

export const SPACES: Readonly<Record<SoundSceneryId, Space>> = {
  /** hedges, a bank and a wooden wall: soft and short */
  pond: { decay: 1.3, early: [[17, 0.4], [29, 0.32], [43, 0.26], [61, 0.2]], dull: 0.6, level: 0.6 },
  /** rock on both sides: long and even */
  waterfall: { decay: 2.1, early: [[23, 0.45], [38, 0.42], [57, 0.36], [83, 0.3], [112, 0.22]], dull: 0.45, level: 0.6 },
  /** a court of rammed earth: close early walls, a dry tail */
  oasis: { decay: 0.9, early: [[9, 0.6], [15, 0.5], [22, 0.42], [34, 0.3]], dull: 0.7, level: 0.7 },
  /** an open cove: little but the cliff's answer */
  coast: { decay: 1.1, early: [[48, 0.35], [96, 0.3], [141, 0.2]], dull: 0.65, level: 0.5 },
};

/** The space's stereo impulse: a few early reflections, then a tail that thickens in, darkens and dies away. */
export function impulse(rng: Rng, sampleRate: number, space: Space): [Float32Array, Float32Array] {
  const n = Math.max(1, Math.round(sampleRate * space.decay)), pre = Math.round(sampleRate * 0.012);
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  for (const d of out) {
    let low = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sampleRate, u = t / space.decay;
      const k = (0.62 - 0.4 * space.dull) * (1 - 0.82 * Math.min(1, u * 1.4)) + 0.02;
      low += k * (rng.next() * 2 - 1 - low);
      d[i] = low * Math.exp(-6.9 * u) * Math.min(1, t / 0.05);
    }
    for (const [ms, level] of space.early) {
      const at = Math.round(((ms * rng.range(0.88, 1.12)) / 1000) * sampleRate), width = Math.max(2, Math.round(sampleRate * 0.0006));
      const sign = rng.chance(0.5) ? 1 : -1;
      // a reflection off leaves or stone is a small smear, not a click
      for (let i = 0; i < width * 2 && at + i < n; i++) d[at + i] = d[at + i]! + sign * level * 0.5 * Math.sin((Math.PI * i) / (width * 2));
    }
    let peak = 0;
    for (const v of d) peak = Math.max(peak, Math.abs(v));
    for (let i = 0; i < n; i++) d[i] = (d[i]! * 0.5) / (peak || 1);
  }
  return out;
}

/**
 * Stand a voice `far` away (0 near … 1 at the edge of hearing): quieter, duller, more of the
 * space and less of itself, a little closer to the middle.
 */
export function atDistance(spec: SoundSpec, far: number): SoundSpec {
  const f = Math.min(1, Math.max(0, far));
  return {
    ...spec,
    gain: spec.gain * 10 ** ((-9 * f) / 20),
    lowpass: (spec.lowpass ?? 9000) * (1 - 0.5 * f),
    reverb: Math.min(1, spec.reverb + 0.4 * f),
    pan: spec.pan * (1 - 0.25 * f),
  };
}
