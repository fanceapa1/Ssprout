import type { Rng } from '../core/rng';
import { biquad, chain } from './dsp';
import { addRing, knee, loopNoise, noisePair, pinkSwell, spread, unit, type Pair } from './grains';

/**
 * The Greek coast's textures (ADR 0376): single **waves** breaking and drawing back over a shore,
 * laid in the sea one by one by the wave planner (drift.ts), and the **cicadas**, a far, dry,
 * pulsing chorus. docs/systems/audio.md › Coast.
 */

export const WAVE_CLIPS = 6;
/** Length of one wave, from its first swell to the last pebble, s. */
export const WAVE_S = 12.5;
export const CICADAS_S = 29;
export const CICADA_SINGERS = 9;

export interface Wave {
  /** 0.6–1 */
  weight: number;
  /** seconds the wash takes to run up */
  rise: number;
  /** seconds the backwash and its rattle last */
  back: number;
  /** how much later it breaks on the right than on the left, s (the wave runs along the shore) */
  lag: number;
}

export function wave(rng: Rng): Wave {
  return { weight: rng.range(0.6, 1), rise: rng.range(1.6, 2.6), back: rng.range(2.8, 4.4), lag: rng.range(0.12, 0.45) * (rng.chance(0.5) ? 1 : -1) };
}

const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));

/** The wash running up the shore `d` seconds after a wave starts: a slow rise, a long fall. */
export function washShape(w: Wave, d: number): number {
  if (d < 0 || d > WAVE_S) return 0;
  const fall = d < w.rise ? ease(d / w.rise) : Math.exp(-(d - w.rise) / 2.1);
  return fall * ease((WAVE_S - d) / 2.5);
}

/** The backwash drawing the pebbles down, from just after the wash's peak. */
export function backShape(w: Wave, d: number): number {
  const from = w.rise + 0.9, up = 1.4;
  if (d < from || d > from + up + w.back) return 0;
  return d < from + up ? ease((d - from) / up) : ease(1 - (d - from - up) / w.back);
}

/** What a shore does to a wave: pebbles rattle as it draws back, sand only hisses. */
const SHORES = {
  pebbles: { foam: 0.3, body: 0.55, hiss: 0.3, rattle: 2600 },
  sand: { foam: 0.42, body: 0.8, hiss: 0.34, rattle: 0 },
} as const;

/** `WAVE_CLIPS` different waves, each a stereo clip that starts and ends in silence. */
export function waveClips(rng: Rng, sr: number, shore: keyof typeof SHORES): Pair[] {
  const kind = SHORES[shore], n = Math.round(WAVE_S * sr), K = 32;
  const band = (label: string, seconds: number, make: () => (x: number) => number, same: number) => noisePair(rng.fork(label), Math.round(seconds * sr), make, same);
  const wash = band('wash', 9.7, () => chain(biquad('bandpass', 620, 0.42, sr), biquad('lowpass', 2300, 0.6, sr)), 0.2);
  const foam = band('foam', 8.3, () => chain(biquad('highpass', 1500, 0.6, sr), biquad('lowpass', 4600, 0.6, sr)), 0.1);
  const hiss = band('hiss', 7.9, () => chain(biquad('highpass', 1900, 0.6, sr), biquad('lowpass', 5600, 0.6, sr)), 0.1);
  const body = band('body', 10.3, () => chain(biquad('highpass', 50, 0.7, sr), biquad('lowpass', 210, 0.6, sr)), 0.5);
  const clips = Array.from({ length: WAVE_CLIPS }, (_, k) => {
    const r = rng.fork(`wave-${k}`), w = wave(r);
    // the water itself is restless: small irregular surges on every part of the wave
    const ripple = pinkSwell(r.fork('ripple'), 6, 120, 1.7), start = r.int(0, 60000);
    const out: Pair = [new Float32Array(n), new Float32Array(n)];
    for (const [side, d] of out.entries()) {
      const shift = side === 0 ? Math.max(0, -w.lag) : Math.max(0, w.lag);
      let a = 0, b = 0, c = 0, e = 0;
      for (let i = 0; i < n; i++) {
        if (i % K === 0) {
          const s = i / sr - shift, rush = washShape(w, s) * ripple(i / n);
          a = rush * w.weight; b = rush ** 1.5 * kind.foam * w.weight ** 1.5; c = washShape(w, s + 0.5) * kind.body * w.weight; e = backShape(w, s) * kind.hiss * w.weight;
        }
        const j = start + i;
        d[i] = wash[side]![j % wash[0].length]! * a + foam[side]![j % foam[0].length]! * b + body[side]![j % body[0].length]! * c + hiss[side]![j % hiss[0].length]! * e;
      }
    }
    if (kind.rattle > 0) {
      const g = r.fork('stones');
      for (let t = 0; t < WAVE_S - 0.1; t += -Math.log(1 - g.next()) / kind.rattle) {
        if (g.next() > backShape(w, t) * w.weight) continue;
        addRing(out, sr, Math.floor(t * sr), { hz: 1300 * Math.exp(g.next() * Math.log(3.4)), tau: g.range(0.0004, 0.0016), amp: 0.32 * spread(g, 5), pan: g.range(0.05, 0.95) });
      }
    }
    const last = Math.round(0.05 * sr);
    for (const d of out) for (let i = 0; i < last; i++) { d[i] = (d[i]! * i) / last; d[n - 1 - i] = (d[n - 1 - i]! * i) / last; }
    return out;
  });
  // rounded together, so a big wave stays bigger than a small one
  let s = 0;
  for (const d of clips.flat()) for (const v of d) s += v * v;
  const top = 3.6 * Math.sqrt(s / (2 * n * WAVE_CLIPS));
  for (const d of clips.flat()) for (let i = 0; i < n; i++) d[i] = top * Math.tanh(d[i]! / top);
  return clips;
}

/** sin^1.5 over half a cycle, the shape of a cicada's pulse (a table: it is read millions of times). */
const PULSE = Float32Array.from({ length: 1025 }, (_, k) => Math.sin((Math.PI * k) / 1024) ** 1.5);

interface Singer {
  pan: number;
  band: Float32Array;
  offset: number;
  amp: number;
  /** buzz phasor (the tymbals, ~90–170 Hz) */
  c: number; s: number; cw: number; sw: number;
  pulse: number; pulseStep: number; duty: number;
  bout: (u: number) => number;
}

export function cicadaLoops(rng: Rng, sr: number): Pair {
  const n = Math.round(CICADAS_S * sr);
  // three bands of noise shared by the singers, each read from its own place
  const bands = [3600, 4100, 4600].map((fc, k) => unit([loopNoise(rng.fork(`band-${k}`), Math.round((5.3 + 0.7 * k) * sr), biquad('bandpass', fc, 3, sr))] as [Float32Array])[0]);
  const singers: Singer[] = Array.from({ length: CICADA_SINGERS }, (_, k) => {
    const r = rng.fork(`singer-${k}`);
    const band = bands[k % 3]!, fb = r.range(90, 170);
    return {
      pan: (k + 0.5) / CICADA_SINGERS, band, offset: r.int(0, band.length - 1), amp: r.range(0.4, 1),
      c: 1, s: 0, cw: Math.cos((2 * Math.PI * fb) / sr), sw: Math.sin((2 * Math.PI * fb) / sr),
      pulse: r.next(), pulseStep: r.range(3.5, 7) / sr, duty: r.range(0.55, 0.75),
      bout: pinkSwell(r.fork('bout'), 1, 9, 4),
    };
  });
  const shapes = [0, 1].map(() => chain(biquad('highpass', 2500, 0.7, sr), biquad('lowpass', 5800, 0.7, sr)));
  const out: Pair = [new Float32Array(n), new Float32Array(n)];
  // the pulse and buzz run on past the end, so the first half second is faded over it
  const fade = Math.round(0.5 * sr);
  for (let i = -fade; i < n; i++) {
    let l = 0, r = 0;
    for (const v of singers) {
      const c = v.c * v.cw - v.s * v.sw;
      v.s = v.s * v.cw + v.c * v.sw;
      v.c = c;
      v.pulse += v.pulseStep;
      if (v.pulse >= 1) v.pulse -= 1;
      const p = v.pulse < v.duty ? PULSE[Math.floor((1024 * v.pulse) / v.duty)]! : 0;
      const buzz = 0.5 + 0.5 * v.s;
      const bout = Math.min(1.6, Math.max(0, v.bout(i / n) - 0.6));
      const x = v.band[(i + fade + v.offset) % v.band.length]! * (0.3 + 0.7 * buzz * buzz) * (0.2 + 0.8 * p) * bout * v.amp;
      l += x * Math.cos((v.pan * Math.PI) / 2); r += x * Math.sin((v.pan * Math.PI) / 2);
    }
    l = shapes[0]!(l); r = shapes[1]!(r);
    if (i < 0) { const a = Math.sin(((i + fade) / fade) * (Math.PI / 2)); out[0][n + i] = l * a; out[1][n + i] = r * a; continue; }
    const g = i >= n - fade ? Math.cos(((i - n + fade) / fade) * (Math.PI / 2)) : 1;
    out[0][i] = out[0][i]! + l * g; out[1][i] = out[1][i]! + r * g;
  }
  return knee(out, 4);
}
