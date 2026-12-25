import type { Rng } from '../core/rng';
import { biquad, chain } from './dsp';
import { addRing, blend, knee, noisePair, pinkSwell, shower, spread, type Pair } from './grains';

/** The Standard collection's fire, café and lo-fi: original, seeded, no recordings (ADRs 0213, 0451). */

export const LOFI_BEAT_S = 0.8;
export const LOFI_BARS = 16;

/** A low, restless flame, small crackles in clusters and now and then a deeper pop. */
export function fireTexture(rng: Rng, sr: number): Pair {
  const n = Math.round(26 * sr);
  const flame = noisePair(rng.fork('flame'), n, () => chain(biquad('highpass', 60, 0.7, sr), biquad('lowpass', 260, 0.6, sr)), 0.5);
  const breath = noisePair(rng.fork('breath'), n, () => chain(biquad('bandpass', 800, 0.4, sr), biquad('lowpass', 2600, 0.6, sr)), 0.3);
  const lick = pinkSwell(rng.fork('lick'), 6, 230, 2.6);
  const crackle = shower(rng.fork('crackle'), n, sr, 13, pinkSwell(rng.fork('cluster'), 3, 120, 5), (r) => ({ hz: 800 * Math.exp(r.next() * Math.log(6)), tau: r.range(0.0005, 0.0024), amp: spread(r, 6), pan: r.range(0.2, 0.8) }));
  const pops = shower(rng.fork('pops'), n, sr, 0.5, () => 1, (r) => ({ hz: r.range(240, 620), tau: r.range(0.004, 0.009), amp: spread(r, 2), pan: r.range(0.3, 0.7) }));
  return knee(blend([
    { pair: flame, at: 1, swell: lick },
    { pair: breath, at: 0.45, swell: lick },
    { pair: crackle, at: 0.5 },
    { pair: pops, at: 0.16 },
  ]), 6);
}

/** Relative loudness over a syllable. */
const SYLLABLE = Float32Array.from({ length: 257 }, (_, k) => Math.sin((Math.PI * k) / 256) ** 0.8);

/** One far talker: a buzzing voice through two moving vowel resonances, phrases and pauses, no words. */
function talker(rng: Rng, out: Pair, sr: number, amp: number, pan: number): void {
  const [l, r] = out, n = l.length;
  const pitch = rng.chance(0.5) ? rng.range(95, 130) : rng.range(170, 215);
  const gl = amp * Math.cos((pan * Math.PI) / 2), gr = amp * Math.sin((pan * Math.PI) / 2);
  let t = rng.range(0, 3);
  let phase = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0, f1 = 500, f2 = 1300;
  while (t < n / sr - 0.5) {
    const phraseEnd = Math.min(n / sr - 0.3, t + rng.range(1.2, 3.6)), from = t;
    while (t < phraseEnd) {
      const len = rng.range(0.13, 0.27), loud = rng.range(0.4, 1), to1 = rng.range(280, 720), to2 = rng.range(850, 1900);
      const f0 = pitch * (1.12 - 0.22 * ((t - from) / (phraseEnd - from))) * rng.range(0.93, 1.09);
      const count = Math.floor(len * sr), at = Math.floor(t * sr);
      let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < count && at + i < n; i++) {
        if (i % 48 === 0) {
          f1 += (to1 - f1) * 0.25; f2 += (to2 - f2) * 0.25;
          const ra = Math.exp((-Math.PI * 90) / sr), rb = Math.exp((-Math.PI * 130) / sr);
          a1 = 2 * ra * Math.cos((2 * Math.PI * f1) / sr); a2 = -ra * ra;
          b1 = 2 * rb * Math.cos((2 * Math.PI * f2) / sr); b2 = -rb * rb;
        }
        phase += f0 / sr;
        if (phase >= 1) phase -= 1;
        const buzz = phase < 0.4 ? Math.sin((Math.PI * phase) / 0.4) ** 2 - 0.2 : -0.2;
        const x = buzz * 0.05 + a1 * x1 + a2 * x2, y = buzz * 0.02 + b1 * y1 + b2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        const v = (x + y) * loud * SYLLABLE[Math.floor((256 * i) / count)]!;
        l[at + i] = l[at + i]! + v * gl;
        r[at + i] = r[at + i]! + v * gr;
      }
      t += len * rng.range(0.85, 1.05);
    }
    t += rng.range(0.7, 3.8);
  }
}

/** A room murmur: a dozen far talkers smeared by the walls, a little room tone, a cup set down now and then. */
export function cafeTexture(rng: Rng, sr: number): Pair {
  const n = Math.round(28 * sr);
  const voices: Pair = [new Float32Array(n), new Float32Array(n)];
  for (let k = 0; k < 12; k++) talker(rng.fork(`talker-${k}`), voices, sr, rng.range(0.5, 1), rng.range(0.08, 0.92));
  // the walls: short echoes that cross sides blur every word (circular, so the loop stays seamless)
  const dry: Pair = [voices[0].slice(), voices[1].slice()];
  for (const [seconds, g] of [[0.019, 0.6], [0.037, 0.55], [0.061, 0.5], [0.097, 0.42], [0.149, 0.32], [0.211, 0.22]] as const) {
    const d = Math.round(seconds * sr);
    for (let i = 0; i < n; i++) {
      const j = i >= d ? i - d : i - d + n;
      voices[0][i] = voices[0][i]! + g * dry[1][j]!;
      voices[1][i] = voices[1][i]! + g * dry[0][j]!;
    }
  }
  for (const d of voices) {
    const far = chain(biquad('highpass', 300, 0.7, sr), biquad('lowpass', 1900, 0.6, sr));
    for (let i = n - 2000; i < n; i++) far(d[i]!);
    for (let i = 0; i < n; i++) d[i] = far(d[i]!);
  }
  const room = noisePair(rng.fork('room'), n, () => chain(biquad('highpass', 90, 0.7, sr), biquad('lowpass', 420, 0.6, sr)), 0.4);
  const cups: Pair = [new Float32Array(n), new Float32Array(n)], c = rng.fork('cups');
  for (let k = 0; k < 6; k++) {
    const at = c.int(0, n - 1), hz = c.range(1700, 2900), pan = c.range(0.15, 0.85), amp = c.range(0.35, 1);
    for (const [ratio, g, tau] of [[1, 1, 0.07], [1.52, 0.5, 0.045], [2.31, 0.2, 0.025]] as const) addRing(cups, sr, at, { hz: hz * ratio, tau, amp: amp * g, pan });
  }
  return knee(blend([
    { pair: voices, at: 1, swell: pinkSwell(rng.fork('room-swell'), 1, 12, 1.2) },
    { pair: room, at: 0.32 },
    { pair: cups, at: 0.04 },
  ]), 5);
}

/** Am7 Fmaj7 Cmaj7 G6, then Dm7 Em7 Fmaj7 G6, as midi notes. */
const CHORDS = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 59, 64], [55, 59, 62, 64], [50, 57, 60, 65], [52, 55, 59, 62], [53, 57, 60, 64], [55, 59, 62, 64]];
const TUNE = [72, 74, 76, 79, 81];

/** Sixteen slow bars: soft keys, a round bass, brushes, and a few single notes that fall differently each time. */
export function lofiLoop(rng: Rng, sr: number): Pair {
  const beat = LOFI_BEAT_S, n = Math.round(LOFI_BARS * 4 * beat * sr);
  const out: Pair = [new Float32Array(n), new Float32Array(n)];
  const add = (at: number, duration: number, pan: number, sample: (t: number) => number) => {
    const offset = Math.round(at * sr), gl = Math.cos((pan * Math.PI) / 2), gr = Math.sin((pan * Math.PI) / 2);
    for (let j = 0; j < duration * sr; j++) {
      const k = (offset + j) % n, v = sample(j / sr);
      out[0][k] = out[0][k]! + v * gl;
      out[1][k] = out[1][k]! + v * gr;
    }
  };
  const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
  const key = (at: number, midi: number, amp: number, pan: number, decay: number) => {
    const f = hz(midi);
    add(at, 6, pan, (t) => Math.min(1, t / 0.025) * Math.exp(-t * decay) * (Math.sin(2 * Math.PI * f * t) + (0.1 + 0.3 * Math.exp(-t * 3)) * Math.sin(2 * Math.PI * f * 2.002 * t) + 0.1 * Math.exp(-t * 5) * Math.sin(2 * Math.PI * f * 3.005 * t)) * amp);
  };
  for (let bar = 0; bar < LOFI_BARS; bar++) {
    const chord = CHORDS[bar % 8]!, start = bar * 4 * beat;
    // the same chords, never voiced or struck quite alike
    const late = rng.chance(0.3) ? beat * rng.pick([1.5, 2]) : 0;
    for (const [i, midi] of chord.entries()) {
      if (i > 0 && rng.chance(0.12)) continue;
      const m = i > 0 && rng.chance(0.2) ? midi + 12 : midi;
      key(start + i * rng.range(0.008, 0.03), m, 0.12 * rng.range(0.75, 1.05), 0.3 + 0.13 * i, 0.75);
      if (late && i > 0) key(start + late + i * 0.02, m, 0.055, 0.3 + 0.13 * i, 1.1);
    }
    for (let k = rng.int(0, 2); k > 0; k--) key(start + beat * rng.pick([1, 1.5, 2.5, 3, 3.5]) + rng.range(0, 0.03), rng.pick(TUNE), rng.range(0.03, 0.055), rng.range(0.55, 0.8), 1.1);
    for (let b = 0; b < 4; b++) {
      const at = start + b * beat;
      if (b % 2 === 0) {
        const f = hz(chord[0]! - 12);
        add(at, beat * 1.6, 0.5, (t) => Math.min(1, t / 0.015) * Math.exp(-t * 3) * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * 0.09);
        add(at, 0.25, 0.5, (t) => Math.min(1, t / 0.01) * Math.exp(-t * 25) * Math.sin(2 * Math.PI * (48 * t + 2 * (1 - Math.exp(-t * 22)))) * 0.08);
      } else {
        add(at + 0.015 + rng.range(0, 0.012), 0.16, 0.45, (t) => Math.min(1, t / 0.012) * Math.exp(-t * 30) * rng.range(-0.05, 0.05));
      }
      for (let h = 0; h < 2; h++) if (!rng.chance(0.15)) add(at + h * beat * 0.56, 0.08, 0.62, (t) => Math.min(1, t / 0.006) * Math.exp(-t * 70) * rng.range(-0.02, 0.02));
    }
  }
  for (const d of out) {
    const warm = biquad('lowpass', 2300, 0.6, sr);
    for (let i = n - 4000; i < n; i++) warm(d[i]!);
    for (let i = 0; i < n; i++) d[i] = warm(d[i]!);
  }
  // a breath of tape, so the rests are never dead
  const tape = noisePair(rng.fork('tape'), n, () => chain(biquad('highpass', 200, 0.6, sr), biquad('lowpass', 1500, 0.6, sr)), 0.4);
  return blend([{ pair: out, at: 1 }, { pair: tape, at: 0.03 }]);
}
