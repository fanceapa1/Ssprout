import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { CUE_NOTES, EPS, RECIPES, type Point, type RecipeName, type SoundSpec, type ToneVoice } from './recipes';

const names = Object.keys(RECIPES) as RecipeName[];

/** The notes of a one-voice song: [onset, attack seconds, peak] of each rise out of silence. */
function notes(env: readonly Point[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 1; i < env.length; i++) {
    if (env[i - 1]![1] <= EPS && env[i]![1] > EPS) out.push([env[i - 1]![0], env[i]![0] - env[i - 1]![0], env[i]![1]]);
  }
  return out;
}
const only = (spec: SoundSpec): ToneVoice => {
  expect(spec.voices).toHaveLength(1);
  const v = spec.voices[0]!;
  if (v.kind !== 'tone') throw new Error('expected a tone');
  return v;
};

function checkSpec(spec: SoundSpec) {
  expect(spec.voices.length).toBeGreaterThan(0);
  expect(spec.gain).toBeGreaterThan(0);
  expect(spec.gain).toBeLessThanOrEqual(0.12); // never loud
  expect(Math.abs(spec.pan)).toBeLessThanOrEqual(1);
  expect(spec.reverb).toBeGreaterThanOrEqual(0);
  expect(spec.reverb).toBeLessThanOrEqual(1);
  for (const v of spec.voices) {
    const pts = v.kind === 'tone' ? [...v.env, ...v.freq] : v.env;
    for (let i = 1; i < v.env.length; i++) expect(v.env[i]![0]).toBeGreaterThanOrEqual(v.env[i - 1]![0]);
    for (const [t, x] of pts) {
      expect(Number.isFinite(t) && t >= 0).toBe(true);
      expect(Number.isFinite(x) && x > 0).toBe(true); // exponential ramps need > 0
    }
    expect(v.env[0]![1]).toBeLessThan(0.01); // every voice starts silent (no clicks)
    expect(v.env[v.env.length - 1]![1]).toBeLessThan(0.01); // and ends silent
    expect(Math.max(...v.env.map((p) => p[1]))).toBeLessThanOrEqual(1);
    if (v.kind === 'tone') {
      for (const [, f] of v.freq) {
        expect(f).toBeGreaterThan(100);
        expect(f).toBeLessThan(12000);
      }
    }
  }
  expect(spec.duration).toBeCloseTo(Math.max(...spec.voices.map((v) => v.env[v.env.length - 1]![0])));
}

describe('sound recipes', () => {
  it.each(names)('%s produces a valid, quiet spec for many seeds', (name) => {
    for (let seed = 1; seed <= 40; seed++) checkSpec(RECIPES[name](createRng(seed), 0.3));
  });

  it('is deterministic per seed and varies between seeds', () => {
    for (const name of names) {
      expect(RECIPES[name](createRng(5))).toEqual(RECIPES[name](createRng(5)));
      expect(RECIPES[name](createRng(5))).not.toEqual(RECIPES[name](createRng(6)));
    }
  });

  it('keeps short sounds short and the chimes long and reverberant', () => {
    const rng = createRng(1);
    expect(RECIPES.plip(rng).duration).toBeLessThan(0.35);
    expect(RECIPES.warbler(rng).duration).toBeLessThan(2.6);
    expect(RECIPES.rin(rng).duration).toBeGreaterThan(3);
    expect(RECIPES.rin(rng).reverb).toBeGreaterThan(0.4);
  });

  it('the watering pour is a gentle two-second trickle: soft swell, no spike, rising bubbles', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.pour(createRng(seed));
      expect(spec.duration).toBeGreaterThan(1.6);
      expect(spec.duration).toBeLessThan(2.8);
      expect(spec.gain).toBeLessThanOrEqual(0.07);
      const noise = spec.voices.filter((v) => v.kind === 'noise');
      const tones = spec.voices.filter((v) => v.kind === 'tone');
      // the stream swells in over a quarter second or more: no click, no burst
      for (const v of noise) expect(v.env[1]![0]).toBeGreaterThanOrEqual(0.25);
      const stream = Math.max(...noise[0]!.env.map((p) => p[1]));
      expect(tones.length).toBeGreaterThanOrEqual(10);
      for (const v of tones) {
        if (v.kind !== 'tone') continue;
        // each bubble stays under the stream and rises in pitch
        expect(Math.max(...v.env.map((p) => p[1]))).toBeLessThan(stream);
        expect(v.freq[v.freq.length - 1]![1]).toBeGreaterThan(v.freq[0]![1]);
        // and only once the stream has swelled in
        expect(v.env[0]![0]).toBeGreaterThanOrEqual(0.28);
      }
    }
  });

  it('the plip’s pitch falls fast', () => {
    const tone = RECIPES.plip(createRng(3)).voices[0]!;
    if (tone.kind !== 'tone') throw new Error('expected a tone');
    const [start, end] = [tone.freq[0]!, tone.freq[tone.freq.length - 1]!];
    expect(end[1]).toBeLessThan(start[1] * 0.6);
    expect(end[0]).toBeLessThan(0.15);
  });

  it('the warbler opens with a long held note, then three quick ones', () => {
    const spec = RECIPES.warbler(createRng(2));
    const lengths = spec.voices.map((v) => v.env[v.env.length - 1]![0] - v.env[0]![0]);
    expect(lengths[0]).toBeGreaterThan(0.9);
    expect(lengths.slice(1).every((l) => l < 0.5)).toBe(true);
    expect(spec.voices).toHaveLength(4);
  });

  /** Seconds an envelope takes from a tenth to nine tenths of its first peak (exponential ramps). */
  const rise = (env: readonly Point[]): number => {
    let peak = 1;
    while (peak + 1 < env.length && env[peak + 1]![1] >= env[peak]![1]) peak++;
    const top = env[peak]![1];
    const when = (level: number) => {
      for (let i = 1; i <= peak; i++) {
        const [t0, v0] = env[i - 1]!, [t1, v1] = env[i]!;
        if (v1 >= level) return t0 + ((t1 - t0) * Math.log(level / v0)) / Math.log(v1 / v0);
      }
      return env[peak]![0];
    };
    return when(0.9 * top) - when(0.1 * top);
  };
  const CUES = ['rest', 'resume', 'completion', 'due', 'rin'] as const;

  it('the cues are one family on the yo scale from D, each with its own shape (ADR 0453)', () => {
    const yo = [0, 2, 5, 7, 9];
    for (const notes of Object.values(CUE_NOTES)) for (const hz of notes) {
      const semis = 12 * Math.log2(hz / 587.33);
      expect(Math.abs(semis - Math.round(semis))).toBeLessThan(0.02);
      expect(yo).toContain(((Math.round(semis) % 12) + 12) % 12);
    }
    const [r1, r2] = CUE_NOTES.rest, [f1, f2] = CUE_NOTES.resume, [d1, d2] = CUE_NOTES.due;
    expect(r2).toBeLessThan(r1);
    expect(f2).toBeGreaterThan(f1);
    expect(d2).toBe(d1);
    for (let i = 1; i < CUE_NOTES.completion.length; i++) expect(CUE_NOTES.completion[i]!).toBeGreaterThan(CUE_NOTES.completion[i - 1]!);
  });

  it('no cue can startle: every tone eases in over 12 ms or more, and the state cues are short', () => {
    for (const name of CUES) for (let seed = 1; seed <= 20; seed++) {
      const spec = RECIPES[name](createRng(seed));
      for (const v of spec.voices) {
        const drop = v.kind === 'tone' && v.freq[0]![1] < v.freq[v.freq.length - 1]![1];
        expect(rise(v.env), name).toBeGreaterThan(drop ? 0.006 : 0.012);
      }
    }
    expect(RECIPES.resume(createRng(1)).duration).toBeLessThan(1.5);
    for (const name of ['rest', 'due'] as const) expect(RECIPES[name](createRng(1)).duration).toBeLessThan(3.5);
  });

  it('small birds sing in bouts from one perch: a few strophes with real pauses between them', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const song = notes(only(RECIPES.chirp(createRng(seed))).env);
      const gaps = song.slice(1).map((n, i) => n[0] - song[i]![0]);
      const pauses = gaps.filter((g) => g > 1.5);
      expect(pauses.length).toBeGreaterThanOrEqual(1);
      expect(pauses.length).toBeLessThanOrEqual(3);
      expect(song.length).toBeGreaterThan(12);
      // the first of the attack's two steps; the whole takes 12 ms or more
      for (const [, attack] of song) expect(attack).toBeGreaterThanOrEqual(0.0047);
    }
  });

  it('the wren strings quick notes together for five seconds or so', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.wren(createRng(seed)), song = notes(only(spec).env);
      expect(spec.duration).toBeGreaterThan(4.5);
      expect(song.length / spec.duration).toBeGreaterThan(8);
      expect(song.length / spec.duration).toBeLessThan(20);
    }
  });

  it('the bell cricket rings 5–9 times near 4.3 kHz at about thirty strokes a second, each ring swelling', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const v = only(RECIPES.bellcricket(createRng(seed)));
      expect(v.freq[0]![1]).toBeGreaterThan(4000);
      expect(v.freq[0]![1]).toBeLessThan(4700);
      const rings = notes(v.env);
      expect(rings.length).toBeGreaterThanOrEqual(5);
      expect(rings.length).toBeLessThanOrEqual(9);
      for (let i = 1; i < rings.length; i++) expect(rings[i]![0] - rings[i - 1]![0]).toBeGreaterThan(0.7);
      const strokes = v.env.filter(([, x], i) => i > 0 && i < v.env.length - 1 && x > v.env[i - 1]![1] && x > v.env[i + 1]![1]);
      const first = strokes.filter(([t]) => t < rings[1]![0]);
      expect((first.length - 1) / (first[first.length - 1]![0] - first[0]![0])).toBeGreaterThan(26);
      expect(first[first.length - 1]![1]).toBeGreaterThan(first[0]![1] * 2);
    }
  });

  it('the tree cricket trills low and soft, about once a second', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const v = only(RECIPES.treecricket(createRng(seed))), trills = notes(v.env);
      expect(v.freq[0]![1]).toBeGreaterThan(2300);
      expect(v.freq[0]![1]).toBeLessThan(2750);
      const every = (trills[trills.length - 1]![0] - trills[0]![0]) / (trills.length - 1);
      expect(every).toBeGreaterThan(0.75);
      expect(every).toBeLessThan(1.3);
    }
  });

  it('a splash is short and soft: rounded attack, low bubbles under the slap', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.splash(createRng(seed));
      expect(spec.duration).toBeLessThan(0.45);
      expect(spec.gain).toBeLessThanOrEqual(0.08);
      for (const v of spec.voices) expect(v.env[1]![0]).toBeGreaterThanOrEqual(0.008);
      for (const v of spec.voices) if (v.kind === 'tone') expect(Math.max(...v.freq.map((p) => p[1]))).toBeLessThan(1200);
    }
  });

  it('the dipper warbles: 9–15 quick eased notes rippling around 3 kHz, swelling then fading', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.dipper(createRng(seed));
      const v = only(spec);
      const song = notes(v.env);
      expect(spec.duration).toBeGreaterThan(0.8);
      expect(spec.duration).toBeLessThan(2.2);
      expect(song.length).toBeGreaterThanOrEqual(9);
      for (const [, attack] of song) expect(attack).toBeGreaterThanOrEqual(0.0079);
      const pitches = v.freq.map((p) => p[1]);
      expect(Math.min(...pitches)).toBeGreaterThan(1900);
      expect(Math.max(...pitches)).toBeLessThan(4800);
      // rippling: the pitch turns up and down many times, not one sweep
      let turns = 0;
      for (let i = 2; i < pitches.length; i++) if ((pitches[i]! - pitches[i - 1]!) * (pitches[i - 1]! - pitches[i - 2]!) < 0) turns++;
      expect(turns).toBeGreaterThanOrEqual(6);
      const peaks = song.map((n) => n[2]);
      expect(Math.max(...peaks)).toBeGreaterThan(peaks[0]!);
      expect(Math.max(...peaks)).toBeGreaterThan(peaks[peaks.length - 1]!);
    }
  });

  it('the kajika trills: notes come faster and climb, softly, then thin away', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.kajika(createRng(seed));
      const v = only(spec);
      const song = notes(v.env);
      expect(song.length).toBeGreaterThanOrEqual(7);
      expect(song.length).toBeLessThanOrEqual(10);
      expect(spec.duration).toBeLessThan(4.6);
      const gaps = song.slice(1).map((n, i) => n[0] - song[i]![0]);
      for (let i = 1; i < gaps.length; i++) expect(gaps[i]!).toBeLessThan(gaps[i - 1]!);
      expect(gaps[0]! / gaps[gaps.length - 1]!).toBeGreaterThan(2);
      for (const [, attack] of song) expect(attack).toBeGreaterThanOrEqual(0.02);
      const onsetPitch = (t: number) => v.freq.find((p) => p[0] >= t - 1e-9)![1];
      expect(onsetPitch(song[song.length - 1]![0])).toBeGreaterThan(onsetPitch(song[0]![0]) * 1.04);
      expect(song[song.length - 1]![2]).toBeLessThan(Math.max(...song.map((n) => n[2])));
    }
  });

  it('the laughing dove: five low, eased notes climbing to the third and sinking on a long last one', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.dove(createRng(seed));
      const hoot = spec.voices[0] as ToneVoice;
      const song = notes(hoot.env);
      expect([5, 10]).toContain(song.length);
      for (const [, attack] of song) expect(attack).toBeGreaterThanOrEqual(0.0299);
      const pitches = hoot.freq.map((p) => p[1]);
      expect(Math.min(...pitches)).toBeGreaterThan(380);
      expect(Math.max(...pitches)).toBeLessThan(700);
      const pitchAt = (t: number) => hoot.freq.find((p) => p[0] >= t - 1e-9)![1];
      const first = song.slice(0, 5);
      const onsets = first.map((n) => pitchAt(n[0]));
      expect(onsets[2]!).toBeGreaterThan(onsets[0]!);
      expect(onsets[4]!).toBeLessThan(onsets[2]!);
      expect(first[2]![2]).toBe(Math.max(...first.map((n) => n[2])));
      expect(spec.duration).toBeLessThan(3.6);
    }
  });

  it('the house bunting: a quick bright phrase of 5–8 down-slurred notes, stepping down', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.bunting(createRng(seed));
      const v = only(spec);
      const song = notes(v.env);
      expect(song.length).toBeGreaterThanOrEqual(5);
      expect(song.length).toBeLessThanOrEqual(8);
      expect(spec.duration).toBeLessThan(1.4);
      for (const [, attack] of song) expect(attack).toBeGreaterThanOrEqual(0.012);
      const pitches = v.freq.map((p) => p[1]);
      expect(Math.min(...pitches)).toBeGreaterThan(2000);
      expect(Math.max(...pitches)).toBeLessThan(5000);
      expect(v.freq[v.freq.length - 2]![1]).toBeLessThan(v.freq[1]![1]);
    }
  });

  it('the insect shimmer is long, faint and high, swelling in and out', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.cicada(createRng(seed));
      expect(spec.gain).toBeLessThanOrEqual(0.015);
      expect(spec.duration).toBeGreaterThan(4);
      expect(spec.duration).toBeLessThan(7.5);
      for (const v of spec.voices) expect(v.env[1]![0]).toBeGreaterThanOrEqual(1.2);
      const tone = spec.voices.find((v) => v.kind === 'tone') as ToneVoice;
      expect(tone.freq[0]![1]).toBeGreaterThan(4500);
    }
  });

  it('the gecko clicks 3–8 times; the frogs rattle in slow low pulses, two or three overlapping; the bee-eater burrs', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = RECIPES.gecko(createRng(seed));
      const clicks = g.voices.filter((v) => v.kind === 'tone');
      expect(clicks.length).toBeGreaterThanOrEqual(3);
      expect(clicks.length).toBeLessThanOrEqual(8);
      expect(g.duration).toBeLessThan(1.3);
      const f = RECIPES.frogs(createRng(seed));
      expect(f.voices.length).toBeGreaterThanOrEqual(2);
      expect(f.duration).toBeLessThan(3);
      for (const v of f.voices as ToneVoice[]) {
        const pulses = notes(v.env);
        expect(pulses.length).toBeGreaterThanOrEqual(6);
        const rate = (pulses.length - 1) / (pulses[pulses.length - 1]![0] - pulses[0]![0]);
        expect(rate).toBeGreaterThan(10);
        expect(rate).toBeLessThan(14);
        expect(Math.max(...v.freq.map((p) => p[1]))).toBeLessThan(1100);
      }
      // the burr dips between pulses but never stops inside a call: one rise out of silence per call
      const calls = notes(only(RECIPES.beeeater(createRng(seed))).env);
      expect(calls.length).toBeGreaterThanOrEqual(1);
      expect(calls.length).toBeLessThanOrEqual(3);
    }
  });

  it('the Scops owl: one soft clear note around 1.2 kHz every 2.3–2.9 s, 8–15 times, easing in and out (ADR 0376)', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.scops(createRng(seed));
      const [note] = spec.voices as ToneVoice[];
      const calls = notes(note!.env);
      expect(calls.length).toBeGreaterThanOrEqual(8);
      expect(calls.length).toBeLessThanOrEqual(15);
      for (let i = 1; i < calls.length; i++) {
        expect(calls[i]![0] - calls[i - 1]![0]).toBeGreaterThan(2.2);
        expect(calls[i]![0] - calls[i - 1]![0]).toBeLessThan(3);
      }
      // soft onsets (no peck), the first and last notes quieter than the middle
      for (const [, attack] of calls) expect(attack).toBeGreaterThanOrEqual(0.04);
      expect(calls[0]![2]).toBeLessThan(calls[Math.floor(calls.length / 2)]![2]);
      expect(calls[calls.length - 1]![2]).toBeLessThan(calls[Math.floor(calls.length / 2)]![2]);
      for (const [, f] of note!.freq) {
        expect(f).toBeGreaterThan(1000);
        expect(f).toBeLessThan(1350);
      }
      expect(spec.lowpass).toBeLessThanOrEqual(2500);
    }
  });

  it('the gull calls 2–4 mewing notes; the goat bells clank 2–3 times, dull and far; the caique slaps and creaks once', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const gull = RECIPES.gull(createRng(seed));
      const mews = notes((gull.voices[0] as ToneVoice).env);
      expect(mews.length).toBeGreaterThanOrEqual(2);
      expect(mews.length).toBeLessThanOrEqual(4);
      expect(gull.gain).toBeLessThanOrEqual(0.025);
      expect(gull.lowpass).toBeLessThanOrEqual(3000);
      const bells = RECIPES.goatbell(createRng(seed), 0);
      const clanks = bells.voices.filter((v) => v.kind === 'noise').length;
      expect(clanks).toBeGreaterThanOrEqual(2);
      expect(clanks).toBeLessThanOrEqual(3);
      expect(bells.lowpass).toBeLessThanOrEqual(2400);
      expect(bells.pan).toBeGreaterThan(0);
      // dull: every partial dies within ~0.6 s
      for (const v of bells.voices) expect(v.env[v.env.length - 1]![0] - v.env[0]![0]).toBeLessThan(0.65);
      const boat = RECIPES.caique(createRng(seed), 0);
      const creak = boat.voices.find((v) => v.kind === 'tone' && v.wave === 'triangle') as ToneVoice;
      const ticks = notes(creak.env).length + creak.env.filter(([, x]) => x > 0.1).length;
      expect(ticks).toBeGreaterThan(20);
      expect(boat.voices.filter((v) => v.kind === 'noise').length).toBeGreaterThanOrEqual(2);
      expect(boat.pan).toBeLessThan(0);
      expect(boat.lowpass).toBeLessThanOrEqual(2000);
    }
  });

  it('the chapel bell: three slow strokes, soft at the attack and far away, never above 1.8 kHz', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const spec = RECIPES.chapel(createRng(seed), 0);
      const onsets = [...new Set(spec.voices.map((v) => v.env[0]![0].toFixed(3)))];
      expect(onsets).toHaveLength(3);
      for (const v of spec.voices) expect(v.env[1]![0] - v.env[0]![0]).toBeGreaterThanOrEqual(0.01);
      expect(spec.gain).toBeLessThanOrEqual(0.02);
      expect(spec.lowpass).toBeLessThanOrEqual(1800);
      expect(spec.reverb).toBeGreaterThanOrEqual(0.5);
      expect(spec.pan).toBeLessThan(0);
    }
  });
});

