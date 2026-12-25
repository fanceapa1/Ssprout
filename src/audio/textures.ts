import { createRng, type Rng } from '../core/rng';
import { biquad, chain, halfRate, thirdRate } from './dsp';
import { blend, bubble, knee, loopNoise, noisePair, pinkSwell, shower, spread, unit, type Pair } from './grains';
import { level, TEXTURE_LUFS } from './loudness';
import { cicadaLoops, waveClips } from './coast-bed';
import { murmurPair, palmsLoops, trickleLoops } from './oasis-bed';
import { cafeTexture, fireTexture, lofiLoop } from './standard-loops';

/**
 * Every continuous sound as seeded stereo PCM that loops without a seam, at one loudness
 * (`TEXTURE_LUFS`). The backend never loops them plainly: it wanders through them in overlapping
 * takes (drift.ts), so nothing comes round again. docs/systems/audio.md › Textures, ADR 0451.
 */
export const TEXTURE_IDS = ['pond', 'air', 'leaves', 'rain', 'plunge', 'spray', 'trickle', 'murmur', 'palms', 'surf', 'waves', 'swash', 'cicadas', 'fire', 'cafe', 'lofi', 'white', 'brown'] as const;
export type TextureId = (typeof TEXTURE_IDS)[number];

export interface Texture {
  /** one stereo loop, or for `waves` and `swash` several single waves that start and end in silence */
  clips: Pair[];
  rate: number;
}

/** Water slipping into a pond: round, unhurried bubbles over a thin skin of water and slow low laps. */
function pond(rng: Rng, sr: number): Pair {
  const n = Math.round(26 * sr);
  const flow = pinkSwell(rng.fork('flow'), 2, 110, 2.6);
  const drops = shower(rng.fork('drops'), n, sr, 38, flow, (r) => {
    const mm = 1.4 * Math.exp(r.next() ** 1.15 * Math.log(4.2));
    return bubble(r, mm, spread(r, 3.2) * (mm / 3) ** 0.35, r.range(0.08, 0.92), 1.6);
  });
  const skin = noisePair(rng.fork('skin'), n, () => chain(biquad('bandpass', 760, 0.55, sr), biquad('lowpass', 2400, 0.6, sr)), 0.25);
  const lap = noisePair(rng.fork('lap'), n, () => chain(biquad('highpass', 110, 0.7, sr), biquad('lowpass', 330, 0.6, sr)), 0.35);
  const quick = pinkSwell(rng.fork('quick'), 8, 220, 2.4), slow = pinkSwell(rng.fork('slow'), 2, 16, 2.2), slowR = pinkSwell(rng.fork('slow-r'), 2, 16, 2.2);
  return knee(blend([
    { pair: drops, at: 1 },
    { pair: skin, at: 0.42, swell: (u) => quick(u) * flow(u) },
    { pair: lap, at: 0.5, swell: slow, swellR: slowR },
  ]), 4.5);
}

/** The body of the wind: a soft low rush round the trunks and over open ground. */
function air(rng: Rng, sr: number): Pair {
  const n = Math.round(23 * sr);
  const low = noisePair(rng.fork('low'), n, () => chain(biquad('highpass', 90, 0.6, sr), biquad('lowpass', 420, 0.5, sr)), 0.3);
  const mid = noisePair(rng.fork('mid'), n, () => chain(biquad('bandpass', 620, 0.45, sr), biquad('lowpass', 1500, 0.6, sr)), 0.15);
  return blend([
    { pair: low, at: 1, swell: pinkSwell(rng.fork('a'), 1, 24, 1.4), swellR: pinkSwell(rng.fork('b'), 1, 24, 1.4) },
    { pair: mid, at: 0.62, swell: pinkSwell(rng.fork('c'), 2, 60, 1.8), swellR: pinkSwell(rng.fork('d'), 2, 60, 1.8) },
  ]);
}

/** Leaves touching one another: a broad band around 1–4 kHz that flutters irregularly, with fine ticks in it. */
function leaves(rng: Rng, sr: number): Pair {
  const n = Math.round(27 * sr);
  const hush = noisePair(rng.fork('hush'), n, () => chain(biquad('highpass', 700, 0.5, sr), biquad('bandpass', 2300, 0.42, sr), biquad('lowpass', 5200, 0.6, sr)), 0.12);
  const flock = pinkSwell(rng.fork('flock'), 3, 60, 2.4);
  const ticks = shower(rng.fork('ticks'), n, sr, 420, flock, (r) => ({ hz: 1500 * Math.exp(r.next() * Math.log(3.6)), tau: r.range(0.0003, 0.0012), amp: spread(r, 5), pan: r.range(0.02, 0.98) }));
  return knee(blend([
    { pair: hush, at: 1, swell: pinkSwell(rng.fork('l'), 4, 260, 2.1), swellR: pinkSwell(rng.fork('r'), 4, 260, 2.1) },
    { pair: ticks, at: 0.55 },
  ]), 4);
}

/** Soft rain: a far, even fall under near drops on leaves and the small plinks of drops in water. */
function rain(rng: Rng, sr: number): Pair {
  const n = Math.round(29 * sr);
  const even = pinkSwell(rng.fork('even'), 1, 80, 1.1);
  const far = noisePair(rng.fork('far'), n, () => chain(biquad('highpass', 320, 0.5, sr), biquad('lowpass', 2900, 0.5, sr)), 0.15);
  const top = noisePair(rng.fork('top'), n, () => chain(biquad('highpass', 2600, 0.6, sr), biquad('lowpass', 7000, 0.6, sr)), 0.1);
  const drops = shower(rng.fork('drops'), n, sr, 300, even, (r) => {
    const hz = 700 * Math.exp(r.next() * Math.log(8));
    return { hz, tau: r.range(0.6, 1.4) * (0.0006 + 1.6 / hz), amp: spread(r, 6) * (1400 / hz) ** 0.35, pan: r.next() };
  });
  const pats = shower(rng.fork('pats'), n, sr, 7, even, (r) => ({ hz: r.range(330, 900), tau: r.range(0.004, 0.009), amp: spread(r, 3), pan: r.range(0.08, 0.92) }));
  const plinks = shower(rng.fork('plinks'), n, sr, 11, even, (r) => bubble(r, r.range(1.3, 3.2), spread(r, 4), r.range(0.15, 0.85), 1.5));
  return knee(blend([
    { pair: far, at: 1, swell: even },
    { pair: top, at: 0.2, swell: even },
    { pair: drops, at: 0.8 },
    { pair: pats, at: 0.24 },
    { pair: plinks, at: 0.26 },
  ]), 4.5);
}

/** The fall landing in its pool: rumble and roar, and the churn of thousands of bubbles that makes it water. */
function plunge(rng: Rng, sr: number): Pair {
  const n = Math.round(23 * sr);
  const rumble = noisePair(rng.fork('rumble'), n, () => chain(biquad('highpass', 45, 0.7, sr), biquad('lowpass', 190, 0.6, sr)), 0.6);
  const roar = noisePair(rng.fork('roar'), n, () => chain(biquad('bandpass', 480, 0.4, sr), biquad('lowpass', 1900, 0.6, sr)), 0.2);
  const surge = pinkSwell(rng.fork('surge'), 1, 40, 1.6);
  const churn = shower(rng.fork('churn'), n, sr, 420, surge, (r) => {
    const mm = 1.5 * Math.exp(r.next() * Math.log(4.6));
    return bubble(r, mm, spread(r, 5) * (mm / 3) ** 0.4, r.range(0.05, 0.95), 1.2);
  });
  return knee(blend([
    { pair: rumble, at: 0.7, swell: surge },
    { pair: roar, at: 1, swell: pinkSwell(rng.fork('breath-l'), 1, 60, 1.3), swellR: pinkSwell(rng.fork('breath-r'), 1, 60, 1.3) },
    { pair: churn, at: 0.75 },
  ]), 4.5);
}

/** The mist of the fall: a soft wide hiss, nothing sharp above it. */
function spray(rng: Rng, sr: number): Pair {
  const n = Math.round(19 * sr);
  const hiss = noisePair(rng.fork('hiss'), n, () => chain(biquad('highpass', 1700, 0.6, sr), biquad('lowpass', 5200, 0.5, sr)), 0.05);
  return blend([{ pair: hiss, at: 1, swell: pinkSwell(rng.fork('l'), 1, 130, 1.5), swellR: pinkSwell(rng.fork('r'), 1, 130, 1.5) }]);
}

/** The far surf between the waves, with small laps at the rocks. */
function surf(rng: Rng, sr: number): Pair {
  const n = Math.round(21 * sr);
  const far = noisePair(rng.fork('far'), n, () => chain(biquad('highpass', 70, 0.7, sr), biquad('lowpass', 420, 0.5, sr)), 0.3);
  const wash = noisePair(rng.fork('wash'), n, () => chain(biquad('bandpass', 900, 0.5, sr), biquad('lowpass', 2200, 0.6, sr)), 0.1);
  const laps = shower(rng.fork('laps'), n, sr, 9, pinkSwell(rng.fork('set'), 2, 20, 4), (r) => bubble(r, r.range(2.2, 7), spread(r, 4), r.range(0.1, 0.9), 1.4));
  return knee(blend([
    { pair: far, at: 1, swell: pinkSwell(rng.fork('l'), 1, 9, 1.8), swellR: pinkSwell(rng.fork('r'), 1, 9, 1.8) },
    { pair: wash, at: 0.4, swell: pinkSwell(rng.fork('wl'), 2, 20, 2.4), swellR: pinkSwell(rng.fork('wr'), 2, 20, 2.4) },
    { pair: laps, at: 0.28 },
  ]), 4.5);
}

function brown(rng: Rng, sr: number): Pair {
  const n = Math.round(20 * sr);
  return noisePair(rng, n, () => {
    let y = 0;
    const cut = biquad('highpass', 40, 0.7, sr);
    return (x) => { y = (y + 0.02 * x) * 0.996; return cut(y); };
  }, 0.4);
}

function white(rng: Rng, sr: number): Pair {
  const n = Math.round(11 * sr);
  const make = (label: string) => loopNoise(rng.fork(label), n, biquad('lowpass', 9500, 0.6, sr));
  return unit([make('l'), make('r')] as Pair);
}

type Maker = (rng: Rng, sampleRate: number) => { clips: Pair[]; rate: number };
const loop = (make: (rng: Rng, sr: number) => Pair, rateOf: (sr: number) => number): Maker => (rng, sampleRate) => {
  const rate = rateOf(sampleRate);
  return { clips: [make(rng, rate)], rate };
};

const MAKERS: Record<TextureId, Maker> = {
  pond: loop(pond, thirdRate),
  air: loop(air, thirdRate),
  leaves: loop(leaves, halfRate),
  rain: loop(rain, halfRate),
  plunge: loop(plunge, thirdRate),
  spray: loop(spray, halfRate),
  trickle: loop(trickleLoops, thirdRate),
  murmur: loop(murmurPair, thirdRate),
  palms: loop(palmsLoops, halfRate),
  surf: loop(surf, thirdRate),
  waves: (rng, sr) => ({ clips: waveClips(rng, halfRate(sr), 'pebbles'), rate: halfRate(sr) }),
  swash: (rng, sr) => ({ clips: waveClips(rng, halfRate(sr), 'sand'), rate: halfRate(sr) }),
  cicadas: loop(cicadaLoops, thirdRate),
  fire: loop(fireTexture, halfRate),
  cafe: loop(cafeTexture, thirdRate),
  lofi: loop(lofiLoop, halfRate),
  white: loop(white, (sr) => sr),
  brown: loop(brown, thirdRate),
};

/** Build one texture; the same seed and rate always give the same samples (here or in the worker). */
export function makeTexture(id: TextureId, seed: number | string, sampleRate: number): Texture {
  const { clips, rate } = MAKERS[id](createRng(seed).fork(id), sampleRate);
  // single waves are levelled together over their own loudest stretch, so their weights survive
  if (clips.length === 1) level(clips[0]!, rate);
  else level(clips.flat(), rate, TEXTURE_LUFS + 10 * Math.log10(clips.length));
  return { clips, rate };
}
