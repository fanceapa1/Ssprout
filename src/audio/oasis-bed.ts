import type { Rng } from '../core/rng';
import { biquad, chain } from './dsp';
import { blend, knee, loopNoise, noisePair, pinkSwell, shower, unit, type Pair } from './grains';

/**
 * The Ksar oasis's textures (ADR 0303): the **trickle** (water slipping over the terrace walls: a
 * dense patter of small rising bubbles over a thin sheet of water), the **murmur** (the oued's slow
 * flow) and the **palms** (a papery crackle of dry fronds that thickens in gusts over a soft
 * whoosh). docs/systems/audio.md › Oasis.
 */

export function trickleLoops(rng: Rng, sr: number): Pair {
  const n = Math.round(24 * sr);
  const flow = pinkSwell(rng.fork('flow'), 1, 70, 1.5);
  const pop = shower(rng.fork('bubbles'), n, sr, 160, flow, (r) => {
    const f = 600 * Math.exp(r.next() * Math.log(4));
    return { hz: f, tau: r.range(0.7, 1.1) * (0.01 + 8 / f), amp: r.range(0.6, 1) * Math.sqrt(900 / f), pan: r.range(0.08, 0.92), rise: r.range(0.1, 0.25) };
  });
  const sheet = noisePair(rng.fork('sheet'), n, () => chain(biquad('bandpass', 1100, 0.6, sr), biquad('lowpass', 3500, 0.7, sr)), 0.15);
  const top = noisePair(rng.fork('air'), n, () => chain(biquad('highpass', 2600, 0.7, sr), biquad('lowpass', 6000, 0.7, sr)), 0.05);
  const flick = pinkSwell(rng.fork('flick'), 30, 280, 1.8), flickR = pinkSwell(rng.fork('flick-r'), 30, 280, 1.8);
  return knee(blend([
    { pair: pop, at: 1 },
    { pair: sheet, at: 0.65, swell: (u) => flick(u) * flow(u), swellR: (u) => flickR(u) * flow(u) },
    { pair: top, at: 0.12, swell: flow },
  ]), 4);
}

export function murmurPair(rng: Rng, sr: number): Pair {
  const n = Math.round(19 * sr);
  const low = noisePair(rng.fork('low'), n, () => chain(biquad('highpass', 90, 0.7, sr), biquad('lowpass', 380, 0.6, sr), biquad('lowpass', 380, 0.6, sr)), 0.35);
  const gurgle = noisePair(rng.fork('gurgle'), n, () => chain(biquad('bandpass', 520, 1.2, sr), biquad('lowpass', 1200, 0.7, sr)), 0.2);
  return blend([
    { pair: low, at: 1, swell: pinkSwell(rng.fork('drift'), 1, 20, 1.2) },
    { pair: gurgle, at: 0.4, swell: pinkSwell(rng.fork('turn'), 2, 60, 3), swellR: pinkSwell(rng.fork('turn-r'), 2, 60, 3) },
  ]);
}

/** The fronds' own restlessness over the loop, 0.2 (a lull) to 1; the breeze moves the whole bed on top. */
export function frondGust(rng: Rng): (u: number) => number {
  const raw = pinkSwell(rng, 1, 14, 2.2);
  return (u) => Math.min(1, Math.max(0.2, 0.55 * raw(u) ** 1.2));
}

export function palmsLoops(rng: Rng, sr: number): Pair {
  const n = Math.round(23 * sr);
  const gust = frondGust(rng.fork('gust'));
  // grains: tiny decaying ticks of noise, two lengths; a gust brings more of them, not louder ones
  const short = Math.exp(-1 / (0.0008 * sr)), long = Math.exp(-1 / (0.003 * sr));
  const crackle = (label: string): Float32Array => {
    const g = rng.fork(`grains-${label}`), noise = loopNoise(rng.fork(`crackle-${label}`), n, (x) => x);
    let es = 0, el = 0;
    for (let i = 0; i < n; i++) {
      if (g.next() < (500 + 2000 * gust(i / n) ** 2) / sr) {
        if (g.chance(0.6)) es += g.range(0.3, 1); else el += g.range(0.2, 0.7);
      }
      es *= short; el *= long;
      noise[i] = noise[i]! * (es + el);
    }
    const papery = chain(biquad('highpass', 1300, 0.7, sr), biquad('bandpass', 3000, 0.5, sr), biquad('lowpass', 6000, 0.7, sr));
    for (let i = n - 3000; i < n; i++) papery(noise[i]!);
    return noise.map((v) => papery(v));
  };
  const dry = unit([crackle('l'), crackle('r')] as Pair);
  const whoosh = noisePair(rng.fork('whoosh'), n, () => chain(biquad('highpass', 600, 0.7, sr), biquad('lowpass', 3600, 0.6, sr)), 0.15);
  return knee(blend([{ pair: dry, at: 1 }, { pair: whoosh, at: 0.7, swell: (u) => gust(u) ** 1.2 }]), 4);
}
