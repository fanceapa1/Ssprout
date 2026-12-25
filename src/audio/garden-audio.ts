import type { Clock } from '../core/clock';
import type { EventBus } from '../core/events';
import { faunaSeenKey } from '../core/fauna-unlocks';
import { createRng, type Rng } from '../core/rng';
import { copySoundscape, defaultSoundscape, SCENERIES, type SoundSceneryId } from '../core/soundscape';
import { sessionPhase } from '../core/session';
import type { GardenState, Weather } from '../core/state';
import { createWebAudioBackend, type AudioBackend, type BackendFactory } from './backend';
import { gateStep, initialGate, isAudible, type GateCommand, type GateInput } from './gate';
import { BREATHE_S, eventLayer, FADE_S, localHour, MASTER_LEVEL, mixParams, sameMix, type AudioActivity, type MixParams } from './params';
import { createPlanner, type PlannedEvent } from './planner';
import { RECIPES, pour, type RecipeName, type SoundSpec } from './recipes';
import { atDistance } from './spaces';

/**
 * The garden soundscape controller. Owns gating (muted by default, nothing starts before a
 * user-gesture unlock), listens to the event bus, runs the pure planner on a timer and drives
 * an AudioBackend. See docs/systems/audio.md.
 */
export interface GardenAudio {
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** Call from a user gesture (click/keydown/pointerdown): creates/resumes the AudioContext. */
  unlock(): void;
  getScenery(): SoundSceneryId;
  setScenery(id: SoundSceneryId): void;
  onSceneryChange(fn: () => void): () => void;
  /** Session weather; `null` = none (clear garden outside sessions). */
  setWeather(weather: Weather | null): void;
  setActivity(activity: AudioActivity): void;
  /** Unlocked creature ids ('small-birds', 'swallows', …) — more birds as fauna arrives. */
  setFauna(ids: readonly string[]): void;
  /** Override the local hour (0–24) used for time-of-day; `null` follows the clock again. */
  setTimeOfDay(hour: number | null): void;
  /** Soft rin-bowl chime (a plant blooms in). No-op while muted. */
  playBloom(): void;
  /** Ring the bell's "done" now, whatever its switch says. */
  playComplete(): void;
  /** Any cue of the family (ADR 0453): the bell's ring once audio is unlocked, the garden's only unmuted. */
  playCue(cue: Cue): void;
  /** Soft watering trickle (also on every `session:water`). No-op while muted. */
  playPour(): void;
  dispose(): void;
}

/** The session bell: a break begins, back to focus, done. It has its own switch (`settings.bell`). */
export type Bell = 'rest' | 'resume' | 'completion';
/** Every cue: the bell's three, and the garden's own two: a planned session is due, a plant blooms. */
export type Cue = Bell | 'due' | 'rin';

/** What the page tells the audio: it came back into view, or the gardener touched it. */
export interface PageSignals {
  /** returns an unsubscribe function */
  onReturn(fn: () => void): () => void;
  onGesture(fn: () => void): () => void;
}

export interface Timers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface GardenAudioOptions {
  bus: EventBus;
  getState: () => GardenState;
  clock: Clock;
  /** seed for the soundscape's randomness (default: a fixed label) */
  seed?: number | string;
  /** defaults to the Web Audio backend */
  createBackend?: BackendFactory;
  /** defaults to the global timers */
  timers?: Timers;
  /** scheduler tick (default 250 ms) */
  tickMs?: number;
  scenery?: SoundSceneryId;
  /** defaults to the document's own events (nothing where there is no document) */
  page?: PageSignals;
  /** defaults to the phone's motor, where there is one */
  vibrate?: (pattern: number[]) => void;
}

/** Events are scheduled this far ahead of the audio clock so timer jitter never clips them. */
export const LOOKAHEAD_S = 0.12;
/** At most this many chimes overlap (repeated blooms never pile up). */
export const MAX_CHIMES = 2;
/** The bloom's bowl waits for the "done" phrase it comes with, so they make one gesture. */
export const BLOOM_AFTER_S = 1.9;
/** After a call or a locked phone the sound comes back this gently, s. */
export const RETURN_FADE_S = 1.5;
/** Longest audio-clock gap a tick may cover (after throttling we skip, never burst). */
const MAX_STEP_S = 1;

const globalTimers: Timers = {
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (h) => globalThis.clearInterval(h as ReturnType<typeof setInterval>),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** What the hand feels with the bell: one long for a break, two short for focus, three for done (ms). */
export const BELL_VIBRATION: Readonly<Record<Bell, number[]>> = { rest: [180], resume: [70, 90, 70], completion: [80, 90, 80, 90, 200] };
/** With the garden silent nothing lifts the bell out of a room's noise, so it rings 6 dB fuller. */
export const BELL_ALONE = 2;
/** A bell later than this has missed its moment (a phone that slept) and stays silent, ms. */
export const BELL_LATE_MS = 3000;
const isBell = (cue: Cue): cue is Bell => cue !== 'due' && cue !== 'rin';

/**
 * A bell at the level it rings: it follows the garden's volume but never down to nothing, for it
 * has something to say; `null` is a garden that is off.
 */
export function bellSpec(kind: Bell, rng: Rng, volume: number | null): SoundSpec {
  const spec = RECIPES[kind](rng, 0);
  return { ...spec, gain: spec.gain * MASTER_LEVEL * (volume === null ? BELL_ALONE : Math.max(0.4, volume / 100)) };
}

const domVibrate = (pattern: number[]): void => {
  try {
    globalThis.navigator?.vibrate?.(pattern);
  } catch {
    // no motor, or not allowed: the bell still rings
  }
};

const domSignals: PageSignals = {
  onReturn(fn) {
    if (typeof document === 'undefined') return () => undefined;
    const seen = () => { if (document.visibilityState === 'visible') fn(); };
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('pageshow', seen);
    return () => { document.removeEventListener('visibilitychange', seen); window.removeEventListener('pageshow', seen); };
  },
  onGesture(fn) {
    if (typeof document === 'undefined') return () => undefined;
    // a touch only counts as the gesture browsers ask for when the finger lifts, so pointerdown is not enough
    const names = ['pointerup', 'click', 'keydown'] as const;
    for (const n of names) window.addEventListener(n, fn, { capture: true, passive: true });
    return () => { for (const n of names) window.removeEventListener(n, fn, true); };
  },
};

export const RECIPE_FOR: Record<Exclude<PlannedEvent['kind'], 'gust'>, RecipeName> = {
  plip: 'plip',
  drip: 'drip',
  chirp: 'chirp',
  warbler: 'warbler',
  swallow: 'swallow',
  cricket: 'cricket',
  splash: 'splash',
  dipper: 'dipper',
  kajika: 'kajika',
  dove: 'dove',
  bunting: 'bunting',
  beeeater: 'beeeater',
  cicada: 'cicada',
  gecko: 'gecko',
  frogs: 'frogs',
  caique: 'caique',
  gull: 'gull',
  goatbell: 'goatbell',
  chapel: 'chapel',
  scops: 'scops',
  wren: 'wren',
  bellcricket: 'bellcricket',
  treecricket: 'treecricket',
};

/** The sound of a planned event, standing where the planner put it. */
export function voiceOf(ev: PlannedEvent): SoundSpec | null {
  return ev.kind === 'gust' ? null : atDistance(RECIPES[RECIPE_FOR[ev.kind]](createRng(ev.seed), ev.pan), ev.far);
}

/** The weather bed belongs to the active session only; none active → a clear garden. */
function activeWeather(state: GardenState): Weather | null {
  return state.session?.weather ?? null;
}

/** Activity of the active session; waiting sessions (always paused) never count. */
function activeActivity(state: GardenState, now: number): AudioActivity {
  const phase = sessionPhase(state, now);
  return { sessionActive: phase !== 'idle', paused: phase === 'paused', resting: phase === 'break' };
}

export function createGardenAudio(options: GardenAudioOptions): GardenAudio {
  const { bus, getState, clock } = options;
  const factory = options.createBackend ?? (() => createWebAudioBackend(options.seed));
  const timers = options.timers ?? globalTimers;
  const tickMs = options.tickMs ?? 250;
  const rng = createRng(options.seed ?? 'garden-audio');
  const planner = createPlanner({ rng: rng.fork('planner') });
  const chimeRng = rng.fork('chimes');
  const pourRng = rng.fork('pour');

  const initial = getState();
  let gate = initialGate(initial.settings.muted);
  let bellOn = !!initial.settings.bell;
  /** the audio clock has run once: the browser lets sound out from here on */
  let primed = false;
  const vibrate = options.vibrate ?? domVibrate;
  let backend: AudioBackend | null = null;
  let unsupported = false;
  let weather: Weather | null = activeWeather(initial);
  let activity: AudioActivity = activeActivity(initial, clock.now());
  let fauna = new Set<string>(initial.faunaSeen);
  let hourOverride: number | null = null;
  let soundscape = copySoundscape(initial.settings.soundscape ?? defaultSoundscape());
  let scenery = options.scenery ?? 'pond';
  const sceneryListeners = new Set<() => void>();

  let interval: unknown = null;
  let suspendTimer: unknown = null;
  let lastNow: number | null = null;
  let lastMix: MixParams | null = null;
  let chimeEnds: number[] = [];

  const currentMix = () =>
    mixParams({ hour: hourOverride ?? localHour(clock.now()), weather, activity, fauna, soundscape, scenery });

  const pushMix = (seconds: number) => {
    if (!backend) return;
    const mix = currentMix();
    if (seconds > 0 && sameMix(lastMix, mix)) return;
    backend.applyMix(mix, seconds);
    lastMix = mix;
  };

  function tick() {
    if (!backend || !isAudible(gate)) return;
    const now = backend.now();
    const dt = lastNow === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, now - lastNow));
    lastNow = now;
    backend.advance();
    pushMix(1.5);
    const mix = lastMix ?? currentMix();
    for (const ev of planner.step(dt, mix.rates, now)) {
      const when = now + LOOKAHEAD_S + ev.at;
      if (ev.kind === 'gust') {
        const g = createRng(ev.seed);
        backend.gust(when, g.range(5, 8), g.range(1.5, 2.3));
      } else {
        backend.play(voiceOf(ev)!, when, 'events', eventLayer(ev.kind, scenery));
      }
    }
  }

  const stopTicking = () => {
    if (interval !== null) timers.clearInterval(interval);
    interval = null;
  };
  const cancelSuspend = () => {
    if (suspendTimer !== null) timers.clearTimeout(suspendTimer);
    suspendTimer = null;
  };

  /** Stop the clock in a while, unless the garden sounds by then. */
  function suspendAfter(ms: number) {
    cancelSuspend();
    suspendTimer = timers.setTimeout(() => {
      suspendTimer = null;
      if (!isAudible(gate)) void backend?.suspend().catch(() => undefined);
    }, ms);
  }

  function run(command: GateCommand) {
    if (command === 'ensure-context') {
      if (!backend && !unsupported) {
        backend = factory();
        unsupported = backend === null;
        backend?.onStateChange(followClock);
      }
      return;
    }
    if (!backend) return;
    const b = backend;
    switch (command) {
      case 'resume':
        cancelSuspend();
        void b.resume().catch(() => undefined);
        break;
      case 'fade-in':
        cancelSuspend();
        b.startBeds();
        pushMix(0);
        silenced = false;
        b.setMaster(MASTER_LEVEL * soundscape.volume / 100, FADE_S);
        lastNow = null;
        planner.reset();
        stopTicking();
        interval = timers.setInterval(tick, tickMs);
        tick();
        break;
      case 'fade-out':
        stopTicking();
        b.setMaster(0, FADE_S);
        break;
      case 'suspend-after-fade':
        suspendAfter(FADE_S * 1000 + 250);
        break;
      case 'close':
        stopTicking();
        cancelSuspend();
        b.close();
        backend = null;
        break;
    }
  }

  const send = (input: GateInput) => {
    const { state, commands } = gateStep(gate, input);
    gate = state;
    for (const c of commands) run(c);
  };

  /** the audio clock stopped by itself (a call, a locked phone): come back from silence, not with a jump */
  let silenced = false;
  function followClock() {
    if (backend?.running()) primed = true;
    if (!backend || !isAudible(gate)) return;
    if (!backend.running()) {
      silenced = true;
      backend.setMaster(0, 0);
    } else if (silenced) {
      silenced = false;
      lastNow = null;
      backend.setMaster(MASTER_LEVEL * soundscape.volume / 100, RETURN_FADE_S);
    }
  }
  /** Wake a clock that stopped by itself; harmless when it runs, or when the browser still says no. */
  function wake() {
    if (!backend || backend.running() || !(isAudible(gate) || (bellOn && !primed))) return;
    void backend.resume().then(followClock, () => undefined);
    if (!isAudible(gate)) suspendAfter(FADE_S * 1000 + 250);
  }
  /** A gesture is the moment to be let in: for the garden, and for the bell while the garden is off. */
  function touched() {
    if (!gate.unlocked && (!gate.muted || bellOn)) send({ type: 'unlock' });
    else wake();
  }

  /** The bell rings whether the garden sounds or not: it wakes the clock for itself and lets it rest again. */
  function ring(kind: Bell) {
    const b = backend;
    if (!b || gate.disposed) return;
    const due = clock.now();
    const go = () => {
      if (backend !== b || !b.running() || clock.now() - due > BELL_LATE_MS) return;
      const now = b.now(), alone = !isAudible(gate);
      chimeEnds = chimeEnds.filter((end) => end > now);
      if (chimeEnds.length >= MAX_CHIMES) return;
      const spec = bellSpec(kind, chimeRng, alone ? null : soundscape.volume);
      chimeEnds.push(now + spec.duration);
      b.play(spec, now + (alone ? 0.12 : 0.05), 'bell');
      if (alone) suspendAfter(spec.duration * 1000 + 1500);
    };
    if (b.running()) return go();
    cancelSuspend();
    void b.resume().then(go, () => undefined);
  }
  /** A state change, told by the bell when it is on. */
  function tell(kind: Bell) {
    if (!bellOn) return;
    vibrate(BELL_VIBRATION[kind]);
    ring(kind);
  }

  function chime(kind: 'due' | 'rin', after = 0) {
    if (!backend || !isAudible(gate)) return;
    const now = backend.now();
    chimeEnds = chimeEnds.filter((end) => end > now);
    if (chimeEnds.length >= MAX_CHIMES) return;
    const spec = RECIPES[kind](chimeRng, kind === 'rin' ? chimeRng.range(-0.15, 0.15) : 0);
    const when = now + 0.05 + after;
    chimeEnds.push(when + spec.duration);
    backend.play(spec, when, 'chime');
  }

  /** The soft watering trickle (ADR 0182); one at a time, a second pour while one sounds is dropped. */
  let pourEnd = -Infinity;
  function playPour(): void {
    if (!backend || !isAudible(gate)) return;
    const now = backend.now();
    if (now < pourEnd) return;
    const spec = pour(pourRng, pourRng.range(-0.2, 0.2));
    const when = now + 0.05;
    pourEnd = when + spec.duration;
    backend.play(spec, when, 'events');
  }

  const setActivity = (a: AudioActivity) => {
    const before = activity;
    activity = { sessionActive: a.sessionActive, paused: a.sessionActive && a.paused, resting: a.sessionActive && !a.paused && !!a.resting };
    // a pause answers at once; drawing back for focus or opening up for a break takes its time
    const breathe = !activity.paused && !before.paused && (activity.sessionActive !== before.sessionActive || activity.resting !== before.resting);
    pushMix(breathe ? BREATHE_S : 1.5);
  };
  const setWeather = (w: Weather | null) => {
    weather = w;
    pushMix(1.5);
  };
  /** Weather and activity of the active session (ADR 0150: `state.session`; waiting ones are silent). */
  const followActive = () => {
    const state = getState();
    weather = activeWeather(state);
    setActivity(activeActivity(state, clock.now()));
  };

  const offs = [
    bus.on('settings:changed', ({ settings }) => {
      const volume = soundscape.volume;
      soundscape = copySoundscape(settings.soundscape ?? defaultSoundscape());
      bellOn = !!settings.bell;
      send({ type: 'mute', muted: settings.muted });
      pushMix(1.5);
      if (backend && isAudible(gate) && volume !== soundscape.volume) {
        backend.setMaster(MASTER_LEVEL * soundscape.volume / 100, 1.5);
      }
    }),
    // Every session event re-reads the active session from state (the controller emits after the
    // store has changed), so the ambience follows `state.session` whichever session the event
    // names: a switch brings the new active one's weather, and ending a waiting one changes nothing.
    bus.on('session:start', followActive),
    bus.on('session:pause', followActive),
    bus.on('session:resume', followActive),
    bus.on('session:switch', followActive),
    bus.on('session:cancel', followActive),
    bus.on('session:break', () => {
      followActive();
      tell('rest');
    }),
    bus.on('session:focus', () => {
      followActive();
      tell('resume');
    }),
    bus.on('schedule:due', () => chime('due')),
    bus.on('session:complete', () => {
      followActive();
      tell('completion');
    }),
    bus.on('plant:placed', () => chime('rin', bellOn ? BLOOM_AFTER_S : 0)),
    // every watering pours, in focus and in breaks
    bus.on('session:water', () => playPour()),
    // keyed as in `state.faunaSeen`: a creature seen at the falls is `waterfall:<id>` (ADR 0240)
    bus.on('fauna:arrived', ({ id, sceneryId }) => {
      fauna.add(faunaSeenKey(sceneryId, id));
      pushMix(1.5);
    }),
  ];

  const page = options.page ?? domSignals;
  offs.push(page.onReturn(wake), page.onGesture(touched));

  return {
    setMuted: (muted) => send({ type: 'mute', muted }),
    isMuted: () => gate.muted,
    unlock: () => send({ type: 'unlock' }),
    getScenery: () => scenery,
    setScenery(id) {
      if (gate.disposed || !Object.hasOwn(SCENERIES, id) || id === scenery) return;
      scenery = id;
      pushMix(2);
      for (const fn of sceneryListeners) fn();
    },
    onSceneryChange(fn) {
      sceneryListeners.add(fn);
      return () => { sceneryListeners.delete(fn); };
    },
    setWeather,
    setActivity,
    setFauna(ids) {
      fauna = new Set(ids);
      pushMix(1.5);
    },
    setTimeOfDay(hour) {
      hourOverride = hour === null || !Number.isFinite(hour) ? null : hour;
      pushMix(1.5);
    },
    playBloom: () => chime('rin'),
    playComplete: () => ring('completion'),
    playCue: (cue) => (isBell(cue) ? ring(cue) : chime(cue)),
    playPour,
    dispose() {
      sceneryListeners.clear();
      for (const off of offs) off();
      send({ type: 'dispose' });
    },
  };
}
