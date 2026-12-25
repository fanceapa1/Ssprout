import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { BEDS, createBeds } from './beds';
import type { TextureSource } from './texture-source';
import type { Texture } from './textures';

/** Just enough of an audio graph to see what the beds schedule: sources with their starts and stops, and every param move. */
function fakeContext() {
  let now = 0;
  const sources: { buffer: { duration: number } | null; loop: boolean; rate: number; from: number; offset: number; to: number; onended: (() => void) | null }[] = [];
  const param = () => ({ value: 1, setValueAtTime() {}, setTargetAtTime() {}, setValueCurveAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {} });
  const node = (extra: object = {}) => ({ connect: (to: unknown) => to, disconnect() {}, ...extra });
  const ctx = {
    get currentTime() { return now; },
    sampleRate: 16000,
    createGain: () => node({ gain: param() }),
    createStereoPanner: () => node({ pan: param() }),
    createBiquadFilter: () => node({ type: '', frequency: param(), Q: param() }),
    createBuffer: (_: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => ({ set() {} }) }),
    createBufferSource() {
      const s = { buffer: null, loop: false, rate: 1, from: NaN, offset: 0, to: Infinity, onended: null, playbackRate: { set value(v: number) { s.rate = v; } },
        connect: (to: unknown) => to, disconnect() {},
        start(at: number, offset = 0) { s.from = at; s.offset = offset; }, stop(at = now) { s.to = at; } };
      sources.push(s);
      return s;
    },
  };
  return { ctx: ctx as unknown as BaseAudioContext, sources, go: (t: number) => { now = t; } };
}

const texture = (clips: number, seconds: number): Texture => ({ rate: 8000, clips: Array.from({ length: clips }, () => [new Float32Array(8000 * seconds), new Float32Array(8000 * seconds)] as [Float32Array, Float32Array]) });
const textures = (asked: string[] = []): TextureSource => ({ get: (id, done) => { asked.push(id); done(id === 'waves' || id === 'swash' ? texture(6, 12) : texture(1, 25)); }, close: () => undefined });

function play(layer: 'water' | 'sea' | 'lofi' | 'wind', seconds: number, step = 0.25) {
  const f = fakeContext(), asked: string[] = [];
  const beds = createBeds(f.ctx, {} as AudioNode, createRng('beds'), textures(asked));
  beds.setLevel(layer, 1, 0.5);
  for (let t = 0; t <= seconds; t += step) { f.go(t); beds.advance(); }
  return { ...f, beds, asked };
}

describe('the beds (ADR 0451)', () => {
  it('a bed is never silent and never repeats: takes overlap, each from another place', () => {
    for (const step of [0.25, 1]) {
      const { sources } = play('water', 600, step);
      expect(sources.length).toBeGreaterThan(25);
      for (let i = 1; i < sources.length; i++) {
        expect(sources[i]!.from).toBeLessThan(sources[i - 1]!.to - 2);
        expect(sources[i]!.offset).not.toBeCloseTo(sources[i - 1]!.offset, 1);
      }
      // two takes at most: one going, one coming
      for (let t = 1; t < 600; t += 1) expect(sources.filter((s) => s.from <= t && s.to > t).length).toBeLessThanOrEqual(2);
      // and each would loop on by itself if the page stopped calling
      expect(sources.every((s) => s.loop)).toBe(true);
    }
  });

  it('music plays straight: one source, at its own speed', () => {
    const { sources } = play('lofi', 300);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.rate).toBe(1);
  });

  it('the sea lays single waves over its surf, always one planned ahead', () => {
    const { sources } = play('sea', 300);
    const waves = sources.filter((s) => !s.loop);
    expect(waves.length).toBeGreaterThan(30);
    for (let i = 1; i < waves.length; i++) expect(waves[i]!.from - waves[i - 1]!.from).toBeLessThanOrEqual(12.1);
    expect(waves[waves.length - 1]!.from).toBeGreaterThan(295);
  });

  it('a silent layer costs nothing: never built until wanted, let go a while after it fades', () => {
    const f = fakeContext(), asked: string[] = [];
    const beds = createBeds(f.ctx, {} as AudioNode, createRng(1), textures(asked));
    beds.setLevel('rain', 0, 0.5);
    beds.advance();
    expect(asked).toEqual([]);
    beds.setLevel('rain', 1, 0.5);
    beds.advance();
    expect(f.sources).toHaveLength(1);
    f.go(5); beds.setLevel('rain', 0, 0.5); beds.advance();
    expect(f.sources[0]!.to).toBe(Infinity);
    f.go(25); beds.advance();
    expect(f.sources.every((s) => s.to < Infinity)).toBe(true);
    // and it comes back when the rain does, built anew: its samples were let go too
    beds.setLevel('rain', 1, 0.5); beds.advance();
    expect(asked).toEqual(['rain', 'rain']);
    expect(f.sources[f.sources.length - 1]!.from).toBeGreaterThan(25);
  });

  it('a change of garden never leaves a hole: the old bed holds until the new one’s texture is there', () => {
    const f = fakeContext(), late: (() => void)[] = [];
    const slow: TextureSource = { get: (id, done) => (id === 'pond' ? done(texture(1, 25)) : void late.push(() => done(texture(1, 25)))), close: () => undefined };
    const beds = createBeds(f.ctx, {} as AudioNode, createRng('switch'), slow);
    beds.setLevel('water', 1, 0.5); beds.settle(); beds.advance();
    const pond = f.sources[0]!;
    const tick = (from: number, to: number) => { for (let t = from; t <= to; t += 0.25) { f.go(t); beds.advance(); } };
    f.go(5); beds.setLevel('water', 0, 0.5); beds.setLevel('palms', 1, 0.5); beds.settle();
    expect(late).toHaveLength(1); // asked for at once, not at the next tick
    tick(5, 7);
    expect(f.sources).toHaveLength(1);
    late[0]!();
    tick(7.25, 7.5);
    expect(f.sources).toHaveLength(2);
    tick(7.75, 30);
    expect(pond.to).toBeLessThan(Infinity);
    // one that never comes holds the old bed only a few seconds
    const g = fakeContext(), stuck = createBeds(g.ctx, {} as AudioNode, createRng(2), { get: (id, done) => { if (id === 'pond') done(texture(1, 25)); }, close: () => undefined });
    stuck.setLevel('water', 1, 0.5); stuck.settle(); stuck.advance();
    stuck.setLevel('water', 0, 0.5); stuck.setLevel('palms', 1, 0.5); stuck.settle();
    for (let t = 0; t <= 25; t += 0.25) { g.go(t); stuck.advance(); }
    expect(g.sources.every((s) => s.to < Infinity)).toBe(true);
  });

  it('every bed’s level leaves room for the others', () => {
    for (const bed of Object.values(BEDS)) { expect(bed.lufs).toBeLessThan(-30); expect(bed.lufs).toBeGreaterThan(-50); }
  });
});
