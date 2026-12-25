import type { Rng } from '../core/rng';

/**
 * How the sound never repeats (ADR 0451): instead of looping a texture, the backend wanders
 * through it in overlapping **takes** of random place, length and speed; every bed's level
 * **wanders** a little; one **breeze** moves all the wind; and **waves** come one by one. Pure and
 * seeded: these only decide what comes next. docs/systems/audio.md › Drift.
 */

export interface Take {
  /** where in the texture it starts, s */
  offset: number;
  /** playback speed (and pitch), close to 1 */
  rate: number;
  /** seconds until the next take begins to fade in over it */
  hold: number;
  /** seconds of that cross-fade */
  fade: number;
}

/** The next take of a texture `duration` seconds long; `playing` is where the current one is now. */
export function nextTake(rng: Rng, duration: number, playing: number | null, bend = 0.035): Take {
  // land at least a fifth of the texture away from what is sounding
  const offset = playing === null ? rng.range(0, duration) : (playing + duration * rng.range(0.2, 0.8)) % duration;
  return { offset, rate: 1 + rng.range(-bend, bend), hold: rng.range(8, 17), fade: rng.range(2.5, 4) };
}

export interface Step {
  value: number;
  /** seconds to stay before the next step */
  hold: number;
  /** time constant of the move, s */
  ease: number;
}

/** A bed's level drifting over a minute or so, within about ±`db`. */
export function nextWander(rng: Rng, db: number): Step {
  const hold = rng.range(6, 20);
  return { value: 10 ** ((db * rng.range(-1, 1)) / 20), hold, ease: hold * rng.range(0.25, 0.45) };
}

/** The breeze: 0.35 (a lull) to 1.3 (a fresh spell), rising quicker than it falls, never periodic. */
export function nextBreeze(rng: Rng, last: number): Step {
  const lull = rng.chance(last > 0.95 ? 0.65 : 0.3);
  const value = lull ? rng.range(0.35, 0.7) : Math.min(1.3, 0.65 + 0.65 * rng.next() ** 1.4);
  const up = value > last;
  return { value, hold: rng.range(3, up ? 9 : 13), ease: up ? rng.range(0.9, 2) : rng.range(1.8, 3.6) };
}

export interface NextWave {
  clip: number;
  /** seconds after the wave before it */
  gap: number;
  gain: number;
  rate: number;
  pan: number;
}

/** The next wave: 5.5–11 s on, never one of the last two, bigger and smaller in irregular sets. */
export function createWaves(rng: Rng, clips: number): () => NextWave {
  let last = -1, before = -1, set = 0.5;
  return () => {
    let clip = rng.int(0, clips - 1);
    while (clip === last || clip === before) clip = rng.int(0, clips - 1);
    before = last; last = clip;
    set = Math.min(1, Math.max(0, set + rng.range(-0.38, 0.38)));
    return { clip, gap: rng.range(5.5, 8.5) + 2.5 * rng.next() ** 3, gain: 0.62 + 0.38 * set + rng.range(-0.08, 0.08), rate: rng.range(0.9, 1.08), pan: rng.range(-0.25, 0.25) };
  };
}
