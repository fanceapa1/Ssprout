import { describe, expect, it } from 'vitest';
import { EVERYWHERE } from '../plants/biomes';
import { createManualClock } from '../core/clock';
import { createEventBus } from '../core/events';
import { createSessionController, type StartOptions, type Ticker } from '../core/controller';
import {
  createDefaultState,
  createReducer,
  createStore,
  type ActiveSession,
  type GardenState,
  type PlantInstance,
  type Weather,
} from '../core/state';
import type { SpeciesDef } from '../plants/types';
import type { Slot } from '../scene/geometry';
import type { AudioBackend } from './backend';
import { BELL_VIBRATION, BLOOM_AFTER_S, createGardenAudio, MAX_CHIMES, RETURN_FADE_S, type Timers } from './garden-audio';
import { FADE_S, MASTER_LEVEL, type MixParams } from './params';
import type { SoundSpec } from './recipes';
import { defaultSoundscape, levelsWith, type SoundscapeSettings } from '../core/soundscape';

/** Records every call; the audio clock only moves when the test says so. */
function fakeBackend() {
  const calls: string[] = [];
  const played: { spec: SoundSpec; when: number; bus: string }[] = [];
  const mixes: MixParams[] = [];
  const masters: [number, number][] = [];
  let t = 0, running = true;
  let changed: () => void = () => undefined;
  const backend: AudioBackend = {
    now: () => t,
    running: () => running,
    onStateChange: (fn) => void (changed = fn),
    advance: () => undefined,
    resume: async () => void calls.push('resume'),
    suspend: async () => void calls.push('suspend'),
    startBeds: () => void calls.push('startBeds'),
    setMaster: (level, seconds) => void masters.push([level, seconds]),
    applyMix: (mix) => void mixes.push(mix),
    play: (spec, when, bus) => void played.push({ spec, when, bus }),
    gust: () => void calls.push('gust'),
    close: () => void calls.push('close'),
  };
  /** the audio clock stops or starts by itself (a call, a locked phone) */
  const clock = (on: boolean) => { running = on; changed(); };
  return { backend, calls, played, mixes, masters, clock, advance: (s: number) => (t += s) };
}

/** Manual timers: run intervals/timeouts explicitly. */
function fakeTimers() {
  let id = 0;
  const intervals = new Map<number, () => void>();
  const timeouts = new Map<number, { fn: () => void; ms: number }>();
  const timers: Timers = {
    setInterval: (fn) => (intervals.set(++id, fn), id),
    clearInterval: (h) => void intervals.delete(h as number),
    setTimeout: (fn, ms) => (timeouts.set(++id, { fn, ms }), id),
    clearTimeout: (h) => void timeouts.delete(h as number),
  };
  return {
    timers,
    intervals,
    timeouts,
    tick: () => [...intervals.values()].forEach((fn) => fn()),
    flushTimeouts: () => {
      const all = [...timeouts.values()];
      timeouts.clear();
      all.forEach((t) => t.fn());
    },
  };
}

function setup(state: Partial<GardenState> = {}, settings: Partial<GardenState['settings']> = {}) {
  const felt: number[][] = [];
  const clock = createManualClock(new Date(2026, 4, 1, 12, 0).getTime());
  const base = createDefaultState(0);
  const garden: GardenState = { ...base, ...state, settings: { ...base.settings, ...settings } };
  const bus = createEventBus();
  const fake = fakeBackend();
  const t = fakeTimers();
  let created = 0;
  const page = { back: () => undefined as void, touch: () => undefined as void };
  const audio = createGardenAudio({
    bus,
    getState: () => garden,
    clock,
    vibrate: (pattern) => void felt.push(pattern),
    seed: 1,
    createBackend: () => (created++, fake.backend),
    timers: t.timers,
    page: {
      onReturn: (fn) => { page.back = fn; return () => void (page.back = () => undefined); },
      onGesture: (fn) => { page.touch = fn; return () => void (page.touch = () => undefined); },
    },
  });
  return { audio, bus, fake, t, created: () => created, garden, page, felt, clock };
}

const session = (patch: Partial<ActiveSession> = {}): ActiveSession => ({
  id: 's1',
  taskName: 'Task',
  goalMs: 25 * 60_000,
  plan: { id: 'unbroken', name: 'Unbroken', blocks: [{ kind: 'focus', minutes: 25 }] },
  speciesId: 'x',
  sceneryId: 'japanese-garden',
  slotId: 'a',
  seed: 1,
  displacedPlantId: null,
  startedAt: 0,
  pausedAt: null,
  pausedTotalMs: 0,
  skippedMs: 0,
  weather: 'sun',
  waterings: [],
  focusWaterings: 0,
  activeSince: 0,
  ...patch,
});
const plant: PlantInstance = {
  id: 'p',
  speciesId: 'x',
  sceneryId: 'japanese-garden',
  slotId: 'a',
  seed: 1,
  plantedAt: 0,
  sessionMinutes: 25,
  taskName: 'Task',
  completedAt: 0,
};

/** Run the scheduler for `seconds` of audio time. */
function runFor(s: ReturnType<typeof setup>, seconds: number) {
  for (let i = 0; i < seconds * 4; i++) {
    s.fake.advance(0.25);
    s.t.tick();
  }
}

describe('personal soundscapes', () => {
  it('loads the saved master level and updates volume without restarting the context', () => {
    const prefs = defaultSoundscape(); prefs.volume = 35;
    const s = setup({}, { muted: false, soundscape: prefs });
    s.audio.unlock();
    expect(s.fake.masters.at(-1)![0]).toBeCloseTo(MASTER_LEVEL * 0.35);
    expect(s.fake.masters.at(-1)![1]).toBe(FADE_S);
    const next = { ...prefs, volume: 60 };
    s.bus.emit('settings:changed', { settings: { ...s.garden.settings, soundscape: next } });
    expect(s.fake.masters.at(-1)).toEqual([MASTER_LEVEL * 0.6, 1.5]);
    expect(s.created()).toBe(1);
    s.audio.setMuted(true);
    s.audio.setMuted(false);
    expect(s.fake.masters.at(-1)).toEqual([MASTER_LEVEL * 0.6, FADE_S]);
  });
  it('switches scenery mixes, notifies the UI and keeps Standard sounds across scenery changes', () => {
    const prefs = defaultSoundscape();
    prefs.sceneries.pond = { mode: 'custom', levels: levelsWith({ water: 85 }) };
    prefs.sceneries.coast = { mode: 'custom', levels: levelsWith({ sea: 60 }) };
    const s = setup({}, { muted: false, soundscape: prefs });
    let changes = 0;
    const off = s.audio.onSceneryChange(() => changes++);
    s.audio.unlock();
    expect(s.fake.mixes.at(-1)!.water).toBeGreaterThan(0);
    s.audio.setScenery('coast');
    expect(s.audio.getScenery()).toBe('coast');
    expect(s.fake.mixes.at(-1)!.water).toBe(0);
    expect(s.fake.mixes.at(-1)!.extra.sea).toBe(60);
    prefs.collection = 'standard'; prefs.standard = levelsWith({ cafe: 40 });
    s.bus.emit('settings:changed', { settings: { ...s.garden.settings, soundscape: prefs } });
    s.audio.setScenery('pond');
    expect(s.fake.mixes.at(-1)!.extra.cafe).toBe(40);
    expect(changes).toBe(2);
    off(); s.audio.setScenery('coast');
    expect(changes).toBe(2);
    s.audio.dispose(); s.audio.setScenery('pond');
    expect(s.audio.getScenery()).toBe('coast');
  });
  it('editing a mix while muted never creates or starts the audio backend', () => {
    const s = setup();
    const prefs = defaultSoundscape(); prefs.collection = 'standard';
    prefs.standard = levelsWith({ lofi: 50 });
    s.bus.emit('settings:changed', { settings: { ...s.garden.settings, soundscape: prefs } });
    s.audio.setScenery('coast');
    expect(s.created()).toBe(0);
    expect(s.fake.calls).toEqual([]);
    s.audio.setMuted(false); s.audio.unlock();
    expect(s.fake.mixes.at(-1)!.extra.lofi).toBe(50);
  });
});

describe('createGardenAudio gating', () => {
  it('is muted by default and creates nothing until unlocked', () => {
    const s = setup();
    expect(s.audio.isMuted()).toBe(true);
    s.audio.playBloom();
    s.audio.setMuted(false);
    expect(s.created()).toBe(0);
    expect(s.t.intervals.size).toBe(0);
  });

  it('unlock while muted wakes the context then suspends it without playing anything', () => {
    const s = setup();
    s.audio.unlock();
    expect(s.created()).toBe(1);
    expect(s.fake.calls).toEqual(['resume']);
    s.t.flushTimeouts();
    expect(s.fake.calls).toEqual(['resume', 'suspend']);
    expect(s.fake.masters).toEqual([]);
    expect(s.t.intervals.size).toBe(0);
  });

  it('unmuted + unlocked: beds start and the master fades in over ~2 s', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    expect(s.fake.calls).toEqual(['resume', 'startBeds']);
    expect(s.fake.masters).toEqual([[MASTER_LEVEL, FADE_S]]);
    expect(s.t.intervals.size).toBe(1);
  });

  it('muting fades out, stops scheduling and suspends after the fade', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setMuted(true);
    expect(s.fake.masters.at(-1)).toEqual([0, FADE_S]);
    expect(s.t.intervals.size).toBe(0);
    expect([...s.t.timeouts.values()][0]!.ms).toBeGreaterThan(FADE_S * 1000);
    s.t.flushTimeouts();
    expect(s.fake.calls.at(-1)).toBe('suspend');
  });

  it('unmuting again before the suspend fires cancels it', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setMuted(true);
    s.audio.setMuted(false);
    expect(s.t.timeouts.size).toBe(0);
    expect(s.fake.masters.at(-1)).toEqual([MASTER_LEVEL, FADE_S]);
  });

  it('follows settings:changed from the bus', () => {
    const s = setup();
    s.audio.unlock();
    s.bus.emit('settings:changed', { settings: { ...s.garden.settings, muted: false } });
    expect(s.audio.isMuted()).toBe(false);
    expect(s.t.intervals.size).toBe(1);
  });

  it('dispose closes the backend and unsubscribes', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.dispose();
    expect(s.fake.calls.at(-1)).toBe('close');
    expect(s.t.intervals.size).toBe(0);
    s.bus.emit('plant:placed', { plant });
    s.audio.unlock();
    expect(s.fake.played).toEqual([]);
    expect(s.created()).toBe(1);
  });

  it('survives a missing Web Audio implementation', () => {
    const bus = createEventBus();
    const audio = createGardenAudio({
      bus,
      getState: () => ({ ...createDefaultState(0), settings: { ...createDefaultState(0).settings, muted: false } }),
      clock: createManualClock(0),
      createBackend: () => null,
      timers: fakeTimers().timers,
    });
    expect(() => {
      audio.unlock();
      audio.playBloom();
      audio.setMuted(true);
      audio.dispose();
    }).not.toThrow();
  });
});

describe('createGardenAudio soundscape', () => {
  it('schedules sparse one-shots ahead of the audio clock', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    runFor(s, 600);
    const events = s.fake.played.filter((p) => p.bus === 'events');
    // noon, no fauna: ~4 events a minute
    expect(events.length).toBeGreaterThan(15);
    expect(events.length).toBeLessThan(80);
    expect(events.every((p) => p.when > 0)).toBe(true);
  });

  it('plays nothing while muted even if ticks happen', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    const tick = [...s.t.intervals.values()][0]!;
    s.audio.setMuted(true);
    const before = s.fake.played.length;
    for (let i = 0; i < 100; i++) {
      s.fake.advance(0.25);
      tick();
    }
    expect(s.fake.played.length).toBe(before);
  });

  it('a bloom plays its bowl with the garden; the end rings only with the bell', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.bus.emit('plant:placed', { plant });
    s.bus.emit('session:complete', { sessionId: 's1', plant });
    expect(s.fake.played.filter((p) => p.bus !== 'events').map((p) => [p.spec.name, p.bus])).toEqual([['rin', 'chime']]);
  });

  it('an unplaced completion (no plant:placed) still rings the bell', () => {
    const s = setup({}, { muted: false, bell: true });
    s.audio.unlock();
    s.bus.emit('session:complete', { sessionId: 'u1', plant: null, unplaced: true });
    expect(s.fake.played.filter((p) => p.bus === 'bell').map((p) => p.spec.name)).toEqual(['completion']);
  });

  it('pours softly on every watering (in focus and in breaks), only when unmuted, one at a time', () => {
    const muted = setup();
    muted.audio.unlock();
    muted.bus.emit('session:water', { blockIndex: 0, sessionId: 's1', auto: true });
    expect(muted.fake.played).toHaveLength(0);

    const s = setup({}, { muted: false });
    s.audio.unlock();
    const pours = () => s.fake.played.filter((p) => p.spec.name === 'pour');
    s.bus.emit('session:water', { blockIndex: 0, sessionId: 's1', auto: true });
    expect(pours()).toHaveLength(1);
    expect(pours()[0]!.bus).toBe('events');
    // a second watering while the first still pours is dropped, never stacked into a louder one
    s.bus.emit('session:water', { blockIndex: 1, sessionId: 's1', auto: false });
    expect(pours()).toHaveLength(1);
    s.fake.advance(5);
    s.bus.emit('session:water', { blockIndex: 1, sessionId: 's1', auto: false });
    expect(pours()).toHaveLength(2);

    // muted again: silent
    s.audio.setMuted(true);
    s.fake.advance(5);
    s.bus.emit('session:water', { blockIndex: 2, sessionId: 's1', auto: true });
    expect(pours()).toHaveLength(2);
  });

  const rung = (s: ReturnType<typeof setup>) => s.fake.played.filter((p) => p.bus === 'bell');
  const aSession = (s: ReturnType<typeof setup>) => {
    s.bus.emit('session:break', { blockIndex: 1, sessionId: 's1' });
    s.fake.advance(60);
    s.bus.emit('session:focus', { blockIndex: 2, sessionId: 's1' });
    s.fake.advance(60);
    s.bus.emit('plant:placed', { plant });
    s.bus.emit('session:complete', { sessionId: 's1', plant });
  };

  it('the bell tells a break, back to focus and the end apart, and the bloom waits for its phrase (ADR 0453)', () => {
    const s = setup({}, { muted: false, bell: true });
    s.audio.unlock();
    aSession(s);
    expect(rung(s).map((p) => p.spec.name)).toEqual(['rest', 'resume', 'completion']);
    expect(s.felt).toEqual([BELL_VIBRATION.rest, BELL_VIBRATION.resume, BELL_VIBRATION.completion]);
    const bowl = s.fake.played.find((p) => p.spec.name === 'rin')!;
    expect(bowl.when - rung(s).at(-1)!.when).toBeCloseTo(BLOOM_AFTER_S);
  });

  it('off, it neither rings nor vibrates, whether the garden sounds or not', () => {
    for (const muted of [false, true]) {
      const s = setup({}, { muted });
      s.audio.unlock();
      aSession(s);
      expect(rung(s)).toEqual([]);
      expect(s.felt).toEqual([]);
    }
  });

  it('it rings with the garden off: the clock wakes for it, fuller, and rests again after', async () => {
    const s = setup({}, { muted: true, bell: true });
    s.audio.unlock();
    s.t.flushTimeouts();
    expect(s.fake.calls).toEqual(['resume', 'suspend']);
    s.fake.clock(false);
    s.bus.emit('session:break', { blockIndex: 1, sessionId: 's1' });
    expect(rung(s)).toEqual([]);
    s.fake.clock(true);
    await Promise.resolve();
    expect(rung(s)).toHaveLength(1);
    expect(s.fake.played).toHaveLength(1); // the bell and nothing of the garden
    expect(s.fake.masters).toEqual([]);
    expect([...s.t.timeouts.values()].at(-1)!.ms).toBeGreaterThan(rung(s)[0]!.spec.duration * 1000);
    s.t.flushTimeouts();
    expect(s.fake.calls.at(-1)).toBe('suspend');
    const both = setup({}, { muted: false, bell: true });
    both.audio.unlock();
    both.bus.emit('session:break', { blockIndex: 1, sessionId: 's1' });
    expect(rung(s)[0]!.spec.gain).toBeGreaterThan(rung(both)[0]!.spec.gain * 1.8);
  });

  it('a bell that missed its moment (a phone that slept) stays silent', async () => {
    const s = setup({}, { muted: true, bell: true });
    s.audio.unlock();
    s.fake.clock(false);
    s.bus.emit('session:break', { blockIndex: 1, sessionId: 's1' });
    s.clock.advance(20 * 60_000);
    s.fake.clock(true);
    await Promise.resolve();
    expect(rung(s)).toEqual([]);
  });

  it('it follows the volume, but never down to nothing', () => {
    const at = (volume: number) => {
      const s = setup({}, { muted: false, bell: true, soundscape: { ...defaultSoundscape(), volume } });
      s.audio.unlock();
      s.bus.emit('session:break', { blockIndex: 1, sessionId: 's1' });
      return rung(s)[0]!.spec.gain;
    };
    expect(at(70)).toBeLessThan(at(100));
    expect(at(0)).toBeCloseTo(at(40));
    expect(at(0)).toBeGreaterThan(0);
  });

  it('with only the bell on, the first gesture lets it in; turning it on later works at once', () => {
    const s = setup({}, { muted: true, bell: true });
    expect(s.created()).toBe(0);
    s.page.touch();
    expect(s.created()).toBe(1);
    const off = setup({}, { muted: true });
    off.page.touch();
    expect(off.created()).toBe(0);
    off.bus.emit('settings:changed', { settings: { ...off.garden.settings, bell: true } });
    off.audio.unlock();
    off.audio.playCue('rest');
    expect(rung(off)).toHaveLength(1);
  });

  it('a planned session’s bell belongs to the garden’s sounds: only while they are on', () => {
    for (const muted of [false, true]) {
      const s = setup({}, { muted, bell: true });
      s.audio.unlock();
      s.bus.emit('schedule:due', { occurrence: {} as never });
      expect(s.fake.played.filter((p) => p.spec.name === 'due')).toHaveLength(muted ? 0 : 1);
    }
  });

  it('the garden keeps back in focus and opens up in a break', () => {
    const plan = { id: 'pomodoro', name: 'Pomodoro', blocks: [{ kind: 'focus' as const, minutes: 25 }, { kind: 'break' as const, minutes: 5 }, { kind: 'focus' as const, minutes: 25 }] };
    const start = new Date(2026, 4, 1, 12, 0).getTime();
    const s = setup({ session: session({ goalMs: 55 * 60_000, plan, startedAt: start - 10 * 60_000, activeSince: start - 10 * 60_000 }) }, { muted: false });
    s.audio.unlock();
    const focus = s.fake.mixes.at(-1)!;
    s.garden.session!.startedAt = start - 26 * 60_000;
    s.bus.emit('session:break', { blockIndex: 1, sessionId: 's1' });
    const rest = s.fake.mixes.at(-1)!;
    expect(focus.bed).toBeLessThan(1);
    expect(rest.bed).toBeGreaterThan(1);
    expect(rest.airHz).toBeGreaterThan(focus.airHz);
    expect(rest.rates.chirp).toBeGreaterThan(focus.rates.chirp * 1.5);
  });

  it('a call or a locked phone: silent at once, woken on return or at a touch, faded back in', async () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    const resumes = () => s.fake.calls.filter((c) => c === 'resume').length;
    s.page.touch();
    expect(resumes()).toBe(1); // running: a touch changes nothing
    s.fake.clock(false);
    expect(s.fake.masters.at(-1)).toEqual([0, 0]);
    s.page.back();
    expect(resumes()).toBe(2);
    s.page.touch(); // the browser wanted a gesture after all
    expect(resumes()).toBe(3);
    s.fake.clock(true);
    expect(s.fake.masters.at(-1)).toEqual([MASTER_LEVEL, RETURN_FADE_S]);
    await Promise.resolve();
    expect(s.fake.masters.filter(([, seconds]) => seconds === RETURN_FADE_S)).toHaveLength(1);
  });

  it('muted, nothing wakes the clock', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setMuted(true);
    s.fake.clock(false);
    s.page.back();
    s.page.touch();
    expect(s.fake.calls.filter((c) => c === 'resume')).toHaveLength(1);
  });

  it('limits overlapping chimes', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    for (let i = 0; i < 5; i++) s.audio.playBloom();
    expect(s.fake.played.filter((p) => p.bus === 'chime')).toHaveLength(MAX_CHIMES);
  });

  it('reacts to session events: rain during a session, thinner when paused, clear afterwards', () => {
    const p = parallel();
    const a = p.start('rain');
    expect(p.heard()).toEqual({ weather: 'rain', bed: 'running' });
    p.controller.pause();
    expect(p.heard()).toEqual({ weather: 'rain', bed: 'paused' });
    const held = p.fake.mixes.at(-1)!.bed;
    p.controller.resume();
    // focus: a little held back, but fuller than a pause
    expect(p.fake.mixes.at(-1)!.bed).toBeLessThan(1);
    expect(p.fake.mixes.at(-1)!.bed).toBeGreaterThan(held);
    p.controller.cancel(a);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'idle' });
    expect(p.fake.mixes.at(-1)!.bed).toBe(1);
  });

  it('picks up a session already running at load (reload mid-session)', () => {
    const s = setup({ session: session({ weather: 'mist', pausedAt: 5 }) }, { muted: false });
    s.audio.unlock();
    const mix = s.fake.mixes.at(-1)!;
    expect(mix.airHz).toBeLessThan(5000);
    expect(mix.bed).toBeLessThan(1);
  });

  it('waiting sessions alone are silent at load: nothing active, a clear garden', () => {
    const s = setup({ session: null, waiting: [session({ weather: 'rain', pausedAt: 5 })] }, { muted: false });
    s.audio.unlock();
    const mix = s.fake.mixes.at(-1)!;
    expect(mix.rain).toBe(0);
    expect(mix.bed).toBe(1);
  });

  it('explicit setters drive the mix (weather, time of day, fauna)', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setWeather('mist');
    expect(s.fake.mixes.at(-1)!.airHz).toBeLessThan(5000);
    s.audio.setWeather(null);
    s.audio.setTimeOfDay(23);
    expect(s.fake.mixes.at(-1)!.rates.cricket).toBeGreaterThan(0);
    s.audio.setTimeOfDay(7);
    const before = s.fake.mixes.at(-1)!.rates.chirp;
    s.audio.setFauna(['small-birds', 'swallows']);
    expect(s.fake.mixes.at(-1)!.rates.chirp).toBeGreaterThan(before);
    expect(s.fake.mixes.at(-1)!.rates.swallow).toBeGreaterThan(0);
    s.audio.setActivity({ sessionActive: true, paused: false });
    expect(s.fake.mixes.at(-1)!.warmthDb).toBeGreaterThan(0);
  });

  it('fauna:arrived adds birds', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setTimeOfDay(10);
    s.bus.emit('fauna:arrived', { id: 'swallows', sceneryId: 'japanese-garden' });
    expect(s.fake.mixes.at(-1)!.rates.swallow).toBeGreaterThan(0);
  });

  it('a creature arriving at the falls sounds there, not in the garden', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setTimeOfDay(20);
    s.bus.emit('fauna:arrived', { id: 'kajika', sceneryId: 'waterfall' });
    expect(s.fake.mixes.at(-1)!.rates.kajika).toBe(0); // the pond has no kajika
    s.audio.setScenery('waterfall');
    expect(s.fake.mixes.at(-1)!.rates.kajika).toBeGreaterThan(0);
    expect(s.fake.mixes.at(-1)!.extra.falls).toBeGreaterThan(0);
    expect(s.fake.mixes.at(-1)!.water).toBe(0);
  });

  it('the oasis plays its own bed and voices, and a gecko seen there clicks there (ADR 0303)', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setTimeOfDay(22);
    s.audio.setScenery('oasis');
    const before = s.fake.mixes.at(-1)!;
    expect(before.extra.seguia).toBeGreaterThan(0);
    expect(before.extra.palms).toBeGreaterThan(0);
    expect(before.water).toBe(0);
    expect(before.rates.gecko).toBeGreaterThan(0);
    s.bus.emit('fauna:arrived', { id: 'gecko', sceneryId: 'oasis' });
    expect(s.fake.mixes.at(-1)!.rates.gecko).toBeGreaterThan(before.rates.gecko);
    s.audio.setScenery('pond');
    expect(s.fake.mixes.at(-1)!.rates.gecko).toBe(0);
    expect(s.fake.mixes.at(-1)!.extra.seguia).toBe(0);
  });

  it('the coast plays its own bed and voices, and an owl seen there calls there (ADR 0376)', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.audio.setTimeOfDay(22);
    s.audio.setScenery('coast');
    const night = s.fake.mixes.at(-1)!;
    expect(night.extra.sea).toBeGreaterThan(0);
    expect(night.extra.cicadas).toBe(0);
    expect(night.water).toBe(0);
    expect(night.rates.scops).toBeGreaterThan(0);
    s.bus.emit('fauna:arrived', { id: 'scops-owl', sceneryId: 'coast' });
    expect(s.fake.mixes.at(-1)!.rates.scops).toBeGreaterThan(night.rates.scops);
    s.audio.setTimeOfDay(14);
    expect(s.fake.mixes.at(-1)!.extra.cicadas).toBeGreaterThan(0);
    expect(s.fake.mixes.at(-1)!.rates.scops).toBe(0);
    s.audio.setScenery('oasis');
    expect(s.fake.mixes.at(-1)!.extra.sea + s.fake.mixes.at(-1)!.extra.cicadas).toBe(0);
  });

  it('caps the step after a long stall instead of bursting', () => {
    const s = setup({}, { muted: false });
    s.audio.unlock();
    s.fake.advance(3600);
    s.t.tick();
    expect(s.fake.played.length).toBeLessThan(4);
  });
});

/**
 * The real session controller and store drive the audio, so the events arrive exactly as in the
 * app (after the state changed). The weather is chosen by the controller's rng; `start` pins it.
 */
function parallel(soundscape?: SoundscapeSettings) {
  const T = new Date(2026, 4, 1, 12, 0).getTime();
  const clock = createManualClock(T);
  const species: SpeciesDef = {
    id: 'violet',
    name: 'violet',
    range: EVERYWHERE,
    tier: 1,
    habitats: ['meadow'],
    sizeClass: 'small',
    size: { w: 10, h: 10 },
    anchor: { x: 0.5, y: 1 },
    description: '',
    bloomColor: '#fff',
    pollinators: true,
    draw: () => {},
  };
  const slots: Slot[] = ['meadow-1', 'meadow-2', 'meadow-3'].map((id) => ({ id, x: 0, y: 0, habitat: 'meadow', maxSize: 'large', scale: 1 }));
  const reducer = createReducer({ getSpecies: (id) => (id === species.id ? species : undefined), getSlot: (sc, id) => (sc === 'japanese-garden' ? slots.find((x) => x.id === id) : undefined) });
  const base = createDefaultState(T);
  const store = createStore<GardenState>({ ...base, settings: { ...base.settings, muted: false, ...(soundscape ? { soundscape } : {}) } }, reducer);
  const bus = createEventBus();
  let tick: (() => void) | null = null;
  const ticker: Ticker = {
    start(fn) {
      tick = fn;
      return () => void (tick = null);
    },
  };
  const controller = createSessionController({ store, clock, bus, species: [species], slots, ticker, seed: 1 });
  const fake = fakeBackend();
  const t = fakeTimers();
  const audio = createGardenAudio({ bus, getState: store.get, clock, seed: 1, createBackend: () => fake.backend, timers: t.timers });
  audio.unlock();
  let started = 0;

  /** Start a session with this weather (the active one becomes a waiting one); returns its id. */
  const start = (weather: Weather): string => {
    const opts: StartOptions = { taskName: weather, goalMinutes: 25, speciesId: 'violet', slotId: slots[started++ % slots.length]!.id };
    expect(controller.start(opts)).toBe(true);
    const st = store.get();
    // replace the weather the rng picked (state/replace emits nothing); the audio re-reads the
    // state on the next session event, here a pause and resume of the new session
    store.dispatch({ type: 'state/replace', state: { ...st, session: { ...st.session!, weather } } });
    controller.pause();
    controller.resume();
    return st.session!.id;
  };
  /** What the garden sounds like now: the weather bed and the session activity of the mix. */
  const heard = () => {
    const m = fake.mixes.at(-1)!;
    return {
      weather: m.rain > 0 ? 'rain' : m.airHz < 5000 ? 'mist' : 'clear',
      bed: m.bed === 1 ? 'idle' : m.bed < 0.7 ? 'paused' : 'running',
    };
  };
  /** Finish the active session (its 25 minutes have passed). */
  const completeActive = () => {
    clock.advance(26 * 60_000);
    tick?.();
  };
  return { controller, store, fake, audio, start, heard, completeActive };
}

describe('createGardenAudio follows the active session (SPEC §2 › Parallel sessions, ADR 0150)', () => {
  it('a switch brings the weather of the session switched to', () => {
    const p = parallel();
    const a = p.start('rain');
    const b = p.start('mist');
    expect(p.heard()).toEqual({ weather: 'mist', bed: 'running' });
    p.controller.switchTo(a);
    expect(p.heard()).toEqual({ weather: 'rain', bed: 'running' });
    p.controller.switchTo(b);
    expect(p.heard()).toEqual({ weather: 'mist', bed: 'running' });
  });

  it('a switch from nothing active (after a bloom) brings that session back, running', () => {
    const p = parallel();
    const a = p.start('rain');
    p.start('sun');
    p.completeActive();
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'idle' });
    p.controller.switchTo(a);
    expect(p.heard()).toEqual({ weather: 'rain', bed: 'running' });
  });

  it('cancelling a waiting session leaves the active one sounding as it was', () => {
    const p = parallel();
    const a = p.start('rain');
    const c = p.start('sun');
    p.start('mist');
    const mixes = p.fake.mixes.length;
    p.controller.cancel(a);
    p.controller.cancel(c);
    expect(p.store.get().waiting).toHaveLength(0);
    expect(p.heard()).toEqual({ weather: 'mist', bed: 'running' });
    expect(p.fake.mixes).toHaveLength(mixes); // nothing re-applied, not even a fade
  });

  it('cancelling a waiting session while the active one is paused keeps it paused', () => {
    const p = parallel();
    const a = p.start('rain');
    p.start('mist');
    p.controller.pause();
    p.controller.cancel(a);
    expect(p.heard()).toEqual({ weather: 'mist', bed: 'paused' });
  });

  it('cancelling the active one with others waiting goes quiet: the waiting ones never sound', () => {
    const p = parallel();
    p.start('rain');
    const b = p.start('mist');
    p.controller.cancel(b);
    expect(p.store.get().waiting).toHaveLength(1);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'idle' });
  });

  it('completing the active one with others waiting goes quiet; the waiting ones never sound', () => {
    const p = parallel();
    p.start('rain');
    p.start('mist');
    p.start('sun');
    p.completeActive();
    expect(p.store.get().session).toBeNull();
    expect(p.store.get().waiting).toHaveLength(2);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'idle' });
  });

  it('pause and resume follow the active session, also across a switch', () => {
    const p = parallel();
    const a = p.start('rain');
    p.start('mist');
    p.controller.pause();
    expect(p.heard()).toEqual({ weather: 'mist', bed: 'paused' });
    p.controller.resume();
    expect(p.heard()).toEqual({ weather: 'mist', bed: 'running' });
    p.controller.pause();
    // switching away from a paused session resumes the chosen one: it runs, in its own weather
    p.controller.switchTo(a);
    expect(p.heard()).toEqual({ weather: 'rain', bed: 'running' });
  });

  it('stays muted by default: session events change nothing audible until unmuted', () => {
    const p = parallel();
    p.audio.setMuted(true);
    const masters = p.fake.masters.length;
    const played = p.fake.played.length;
    p.start('rain');
    p.start('mist');
    p.completeActive();
    expect(p.fake.masters).toHaveLength(masters);
    expect(p.fake.played).toHaveLength(played);
    // unmuting fades in with the state as it is now: nothing active, a clear garden
    p.audio.setMuted(false);
    expect(p.fake.masters.at(-1)).toEqual([MASTER_LEVEL, FADE_S]);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'idle' });
  });
});

describe('the sound mixes follow the active session too (ADRs 0150, 0213)', () => {
  it('a Standard mix stays chosen across a switch, a cancel and a bloom; the activity is the active session’s', () => {
    const prefs = defaultSoundscape();
    prefs.collection = 'standard';
    prefs.standard = levelsWith({ cafe: 40 });
    const p = parallel(prefs);
    const a = p.start('rain');
    const b = p.start('mist');
    // the chosen sounds, not the session's weather: no rain bed, no mist muffling
    expect(p.fake.mixes.at(-1)!.extra.cafe).toBe(40);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'running' });
    p.controller.pause();
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'paused' });
    p.controller.switchTo(a);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'running' });
    expect(p.fake.mixes.at(-1)!.extra.cafe).toBe(40);
    const mixes = p.fake.mixes.length;
    p.controller.cancel(b); // a waiting one: nothing changes
    expect(p.fake.mixes).toHaveLength(mixes);
    p.start('sun');
    p.completeActive(); // a bloom with one still waiting: quiet activity, the mix plays on
    expect(p.store.get().waiting).toHaveLength(1);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'idle' });
    expect(p.fake.mixes.at(-1)!.extra.cafe).toBe(40);
  });

  it('a custom scenery mix holds across a switch; Follow the garden brings back the active session’s weather', () => {
    const prefs = defaultSoundscape();
    prefs.sceneries.pond = { mode: 'custom', levels: levelsWith({ water: 60, rain: 80 }) };
    const p = parallel(prefs);
    const a = p.start('sun');
    p.start('mist');
    expect(p.heard()).toEqual({ weather: 'rain', bed: 'running' }); // the chosen rain, not the mist
    p.controller.switchTo(a);
    expect(p.heard()).toEqual({ weather: 'rain', bed: 'running' });
    const follow = defaultSoundscape();
    follow.sceneries.pond = { mode: 'garden', levels: prefs.sceneries.pond.levels };
    expect(p.controller.updateSettings({ soundscape: follow })).toBe(true);
    expect(p.heard()).toEqual({ weather: 'clear', bed: 'running' }); // a's sun
    p.controller.switchTo(p.store.get().waiting[0]!.id);
    expect(p.heard()).toEqual({ weather: 'mist', bed: 'running' });
  });
});
