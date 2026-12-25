import type { Rng } from '../core/rng';
import type { Filter } from './dsp';

/**
 * Building blocks for natural textures: 1/f swells, circular filtered noise and showers of tiny
 * damped rings (bubbles, drops, crackles). Everything wraps around the loop, so a texture has no
 * seam to hide. Pure and seeded; docs/systems/audio.md › Textures.
 */

export type Pair = [Float32Array, Float32Array];

/**
 * A slow, irregular swell around 1 with equal power in every octave (1/f, as measured for running
 * water): whole cycles from `from` to `to` per loop, `sd` dB of deviation.
 */
export function pinkSwell(rng: Rng, from: number, to: number, sd: number): (u: number) => number {
  const cycles = new Set<number>();
  for (let c = from; c <= to; c *= 2 ** (1 / 3)) cycles.add(Math.max(1, Math.round(c * rng.range(0.92, 1.08))));
  const parts = [...cycles].map((c) => [c, rng.range(0, Math.PI * 2)] as const);
  const depth = sd * Math.sqrt(2 / parts.length);
  const n = 8192, table = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    let x = 0;
    for (const [c, p] of parts) x += Math.sin((2 * Math.PI * c * i) / n + p);
    table[i] = 10 ** ((depth * x) / 20);
  }
  return (u) => {
    const x = (u - Math.floor(u)) * n, i = Math.floor(x);
    return table[i]! + (table[i + 1]! - table[i]!) * (x - i);
  };
}

/** `n` samples of filtered noise that loop exactly: the filter first runs over the loop's own end. */
export function loopNoise(rng: Rng, n: number, filter: Filter): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rng.next() * 2 - 1;
  for (let i = Math.max(0, n - 12000); i < n; i++) filter(out[i]!);
  for (let i = 0; i < n; i++) out[i] = filter(out[i]!);
  return out;
}

/** Scale to unit RMS (both channels together). */
export function unit<T extends readonly Float32Array[]>(channels: T): T {
  let s = 0, n = 0;
  for (const d of channels) { for (const v of d) s += v * v; n += d.length; }
  const k = 1 / (Math.sqrt(s / Math.max(1, n)) || 1);
  for (const d of channels) for (let i = 0; i < d.length; i++) d[i] = d[i]! * k;
  return channels;
}

/** A stereo pair of the same filtered noise, correlated by `same` (0 = wide, 1 = mono). */
export function noisePair(rng: Rng, n: number, make: () => Filter, same: number): Pair {
  const l = loopNoise(rng.fork('l'), n, make()), r = loopNoise(rng.fork('r'), n, make());
  const other = Math.sqrt(1 - same * same);
  for (let i = 0; i < n; i++) r[i] = same * l[i]! + other * r[i]!;
  return unit([l, r] as Pair);
}

export interface Ring {
  hz: number;
  /** decay time constant, s */
  tau: number;
  amp: number;
  /** 0 left … 1 right */
  pan: number;
  /** relative pitch rise per time constant (a bubble nearing the surface) */
  rise?: number;
}

/** Add one damped ring at sample `at`, wrapping past the end. */
export function addRing(out: Pair, sr: number, at: number, g: Ring): void {
  const [l, r] = out, n = l.length;
  const length = Math.min(n, Math.ceil(g.tau * 6 * sr));
  const gl = Math.cos((g.pan * Math.PI) / 2), gr = Math.sin((g.pan * Math.PI) / 2);
  const decay = Math.exp(-1 / (g.tau * sr)), attack = Math.exp(-1 / (Math.min(0.0012, g.tau * 0.18) * sr));
  let hz = g.hz, c = 1, s = 0, cw = 0, sw = 0, env = g.amp, on = 1;
  const grow = g.rise ? 1 + (g.rise * 16) / (g.tau * sr) : 1;
  for (let i = 0; i < length; i++) {
    if (i % 16 === 0) {
      const w = (2 * Math.PI * Math.min(hz, sr * 0.45)) / sr;
      cw = Math.cos(w); sw = Math.sin(w);
      hz *= grow;
    }
    const nc = c * cw - s * sw;
    s = s * cw + c * sw;
    c = nc;
    env *= decay; on *= attack;
    const v = s * env * (1 - on), j = at + i < n ? at + i : at + i - n;
    l[j] = l[j]! + v * gl;
    r[j] = r[j]! + v * gr;
  }
}

/** A Poisson shower of rings: `perSecond` on average, thickened and thinned by `density` (around 1). */
export function shower(rng: Rng, n: number, sr: number, perSecond: number, density: (u: number) => number, make: (rng: Rng) => Ring): Pair {
  const out: Pair = [new Float32Array(n), new Float32Array(n)];
  // thinning: candidates at three times the mean rate, kept in proportion to the density
  const rate = perSecond * 3;
  for (let t = -Math.log(1 - rng.next()) / rate; t * sr < n; t += -Math.log(1 - rng.next()) / rate) {
    const at = Math.floor(t * sr);
    if (rng.next() * 3 < density(at / n)) addRing(out, sr, at, make(rng));
  }
  return out;
}

/** A level spread the way natural drops and crackles are: many faint, few strong (`sd` in dB, capped at 2.2 sd). */
export const spread = (rng: Rng, sd: number): number => 10 ** ((sd * Math.min(2.2, rng.gaussian())) / 20);

/**
 * An air bubble of radius `mm` in water: it rings at about 3.26 / r Hz (Minnaert) and dies away
 * by radiation and heat (after van den Doel 2005); one near the surface rises in pitch.
 */
export function bubble(rng: Rng, mm: number, amp: number, pan: number, ringing = 1): Ring {
  const r = mm / 1000;
  const damping = 0.13 / r + 0.0072 * r ** -1.5;
  return { hz: 3.26 / r, tau: ringing / damping, amp, pan, rise: rng.chance(0.4) ? rng.range(0.06, 0.16) : 0 };
}

/** Mix parts at the given levels (each first brought to unit RMS), times an optional swell. */
export function blend(parts: readonly { pair: Pair; at: number; swell?: (u: number) => number; swellR?: (u: number) => number }[]): Pair {
  const n = parts[0]!.pair[0].length;
  const out: Pair = [new Float32Array(n), new Float32Array(n)];
  for (const p of parts) {
    unit(p.pair);
    for (let i = 0; i < n; i++) {
      const g = p.swell ? p.at * p.swell(i / n) : p.at, h = p.swellR ? p.at * p.swellR(i / n) : g;
      out[0][i] = out[0][i]! + p.pair[0][i]! * g;
      out[1][i] = out[1][i]! + p.pair[1][i]! * h;
    }
  }
  return out;
}

/** A soft knee at `crest` times the RMS, so no single grain ticks out of the texture. */
export function knee(pair: Pair, crest: number): Pair {
  unit(pair);
  for (const d of pair) for (let i = 0; i < d.length; i++) d[i] = crest * Math.tanh(d[i]! / crest);
  return pair;
}
