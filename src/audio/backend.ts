import { createRng } from '../core/rng';
import { SOUND_LAYERS, type SoundLayer, type SoundSceneryId } from '../core/soundscape';
import { BEDS, createBeds, type Beds } from './beds';
import { whiteNoise } from './noise';
import { BED, type MixParams } from './params';
import { EPS, type Point, type SoundSpec, type Voice } from './recipes';
import { impulse, SPACES } from './spaces';
import { directTextures, workerTextures } from './texture-source';

/**
 * The only module, with beds.ts, that touches Web Audio. The controller (garden-audio.ts) talks
 * to this narrow facade, so everything above it is testable with a fake backend.
 *
 *   beds (beds.ts: takes of the textures) → bed (gain) → warmth (low-shelf) ─┐
 *   events (voices → distance LP → panner → layer dry) ──────────────────────┤
 *                              └→ layer wet → the garden's space (reverb) ───┤
 *                                                                            ▼
 *                                            air (LP: mist, focus) → duck (a cue leans in)
 *   garden cues (bowl, due) ─────────────────────────────────────────→ master (fade) → limiter → destination
 *   session bell → panner (+ its own send to the space) ─────────────────────────────────↑ never through master
 */

/** `chime`: the garden's own cues, clear of mist and focus; `bell`: the session bell, which sounds with the garden off. */
export type SoundBus = 'events' | 'chime' | 'bell';

export interface AudioBackend {
  /** audio clock, seconds */
  now(): number;
  /** is the audio clock running? false while suspended, or interrupted by a call or a locked phone */
  running(): boolean;
  /** called whenever that may have changed */
  onStateChange(fn: () => void): void;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  /** let the looping beds sound (idempotent) */
  startBeds(): void;
  /** plan the beds' next few seconds; call on every tick */
  advance(): void;
  /** ramp the master gain to `level` over `seconds` (from wherever it currently is) */
  setMaster(level: number, seconds: number): void;
  /** smoothly move bed levels and filters; `seconds` ≈ time constant */
  applyMix(mix: MixParams, seconds: number): void;
  /** schedule a one-shot sound at audio time `when` */
  play(spec: SoundSpec, when: number, bus: SoundBus, layer?: SoundLayer): void;
  /** swell the wind for `duration` seconds by factor `amount` */
  gust(when: number, duration: number, amount: number): void;
  close(): void;
}

export type BackendFactory = () => AudioBackend | null;

/** Hard safety cap on simultaneously scheduled sounds (the planner normally stays far below); cues are never dropped. */
const MAX_LIVE_SOUNDS = 12;
/** While a cue sounds the garden leans back this much, dB. */
const DUCK_DB = -3;

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

/** On an iPhone, play along with the gardener's own music instead of stopping it (Audio Session API, where present). */
function mixWithOthers(): void {
  const session = (globalThis.navigator as unknown as { audioSession?: { type: string } } | undefined)?.audioSession;
  try {
    if (session) session.type = 'ambient';
  } catch {
    // an older engine: it keeps its own default
  }
}

/**
 * Web Audio implementation; returns null where Web Audio is unavailable. Pass `context` (e.g.
 * an OfflineAudioContext) to render into it instead of creating a real-time AudioContext —
 * used to measure levels offline.
 */
export function createWebAudioBackend(
  seed: number | string = 'garden-audio',
  options: { context?: BaseAudioContext } = {},
): AudioBackend | null {
  let ctx: BaseAudioContext;
  if (options.context) {
    ctx = options.context;
  } else {
    const Ctor = audioContextCtor();
    if (!Ctor) return null;
    mixWithOthers();
    try {
      ctx = new Ctor({ latencyHint: 'playback' });
    } catch {
      return null;
    }
  }
  /** the real-time context we own (null when rendering into a provided one) */
  const live = options.context ? null : (ctx as AudioContext);
  const rng = createRng(seed);
  const sr = ctx.sampleRate;

  const buffer = (channels: Float32Array[], rate = sr): AudioBuffer => {
    const b = ctx.createBuffer(channels.length, channels[0]!.length, rate);
    channels.forEach((data, i) => b.getChannelData(i).set(data));
    return b;
  };
  /** one second of noise shared by every one-shot voice */
  const white = buffer([whiteNoise(rng.fork('white'), Math.round(sr))]);

  // --- output chain --------------------------------------------------------------------------
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -18;
  limiter.knee.value = 12;
  limiter.ratio.value = 3;
  limiter.attack.value = 0.01;
  limiter.release.value = 0.4;
  limiter.connect(ctx.destination);

  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(limiter);
  // the garden's sends fade like the garden, before the space: the space itself also serves the bell
  const wetMaster = ctx.createGain();
  wetMaster.gain.value = 0;

  const duck = ctx.createGain();
  duck.connect(master);

  const air = ctx.createBiquadFilter();
  air.type = 'lowpass';
  air.frequency.value = 16000;
  air.Q.value = 0.5;
  air.connect(duck);
  const wetAir = ctx.createBiquadFilter();
  wetAir.type = 'lowpass';
  wetAir.frequency.value = 16000;
  wetAir.Q.value = 0.5;
  wetAir.connect(wetMaster);

  // --- the garden's space: one reverb per place, built when first needed ------------------------
  const wet = ctx.createGain();
  wet.connect(wetAir);
  const bellWet = ctx.createGain();
  const spaces = new Map<SoundSceneryId, GainNode[]>();
  let space: SoundSceneryId | null = null;
  function enter(next: SoundSceneryId, tc: number) {
    if (next === space) return;
    space = next;
    if (!spaces.has(next)) {
      const reverb = ctx.createConvolver(), back = ctx.createGain();
      reverb.normalize = true;
      reverb.buffer = buffer(impulse(rng.fork(`space-${next}`), sr, SPACES[next]));
      back.gain.value = SPACES[next].level;
      const sends = [wetMaster, bellWet].map((from) => {
        const send = ctx.createGain();
        send.gain.value = 0;
        from.connect(send).connect(reverb);
        return send;
      });
      reverb.connect(back).connect(limiter);
      spaces.set(next, sends);
    }
    for (const [id, sends] of spaces) for (const s of sends) s.gain.setTargetAtTime(id === next ? 1 : 0, ctx.currentTime, tc);
  }

  const eventsBus = ctx.createGain();
  eventsBus.connect(air);
  // Both direct sound and its reverb fade with the selected layer, including sounds in flight.
  const layerBuses = Object.fromEntries(SOUND_LAYERS.map((id) => {
    const dry = ctx.createGain();
    const send = ctx.createGain();
    dry.connect(eventsBus);
    send.connect(wet);
    return [id, { dry, wet: send }];
  })) as Record<SoundLayer, { dry: GainNode; wet: GainNode }>;
  // cues stay clear of the mist's muffling so they always read
  const chimeBus = ctx.createGain();
  chimeBus.connect(master);
  const bellBus = ctx.createGain();
  bellBus.connect(limiter);

  const warmth = ctx.createBiquadFilter();
  warmth.type = 'lowshelf';
  warmth.frequency.value = 250;
  warmth.gain.value = 0;
  warmth.connect(air);
  const bed = ctx.createGain();
  bed.connect(warmth);

  let beds: Beds | null = null;

  const filter = (type: BiquadFilterType, freq: number, q = 0.7) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  };

  // --- one-shots ------------------------------------------------------------------------------
  let playing = 0;

  const ramp = (param: AudioParam, pts: readonly Point[], t0: number) => {
    const [first, ...rest] = pts;
    if (!first) return;
    param.setValueAtTime(Math.max(EPS, first[1]), t0 + first[0]);
    for (const [t, v] of rest) param.exponentialRampToValueAtTime(Math.max(EPS, v), t0 + t);
  };

  function voice(v: Voice, t0: number, out: AudioNode): AudioScheduledSourceNode {
    const env = ctx.createGain();
    env.gain.value = 0;
    ramp(env.gain, v.env, t0);
    env.connect(out);
    const end = t0 + (v.env[v.env.length - 1]?.[0] ?? 0) + 0.05;
    if (v.kind === 'tone') {
      const osc = ctx.createOscillator();
      osc.type = v.wave;
      ramp(osc.frequency, v.freq, t0);
      if (v.fm) {
        const mod = ctx.createOscillator();
        mod.frequency.value = (v.freq[0]?.[1] ?? 440) * v.fm.ratio;
        const depth = ctx.createGain();
        depth.gain.value = v.fm.depth;
        mod.connect(depth).connect(osc.frequency);
        mod.start(t0);
        mod.stop(end);
      }
      if (v.am) {
        // a sine between the floor and 1, on the note's way to its envelope
        const wing = ctx.createOscillator(), depth = ctx.createGain(), dips = ctx.createGain();
        wing.frequency.value = v.am.hz;
        depth.gain.value = (1 - v.am.floor) / 2;
        dips.gain.value = (1 + v.am.floor) / 2;
        wing.connect(depth).connect(dips.gain);
        osc.connect(dips).connect(env);
        wing.start(t0);
        wing.stop(end);
      } else osc.connect(env);
      osc.start(t0);
      osc.stop(end);
      return osc;
    }
    const src = ctx.createBufferSource();
    src.buffer = white;
    const f = filter(v.filter.type, v.filter.freq, v.filter.q);
    src.connect(f).connect(env);
    src.start(t0, rng.range(0, white.duration - 0.2));
    src.stop(end);
    return src;
  }

  function play(spec: SoundSpec, when: number, bus: SoundBus, layer?: SoundLayer) {
    const cue = bus !== 'events';
    if ((playing >= MAX_LIVE_SOUNDS && !cue) || spec.voices.length === 0) return;
    playing++;
    if (space === null) enter('pond', 0.01);
    const t0 = Math.max(when, ctx.currentTime);
    const out = ctx.createGain();
    out.gain.value = spec.gain;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, spec.pan));
    let head: AudioNode = out;
    if (spec.lowpass) head = out.connect(filter('lowpass', spec.lowpass));
    head.connect(pan).connect(bus === 'bell' ? bellBus : cue ? chimeBus : layer ? layerBuses[layer].dry : eventsBus);
    if (spec.reverb > 0) {
      const send = ctx.createGain();
      send.gain.value = spec.reverb;
      pan.connect(send).connect(bus === 'bell' ? bellWet : !cue && layer ? layerBuses[layer].wet : wet);
    }
    if (cue) {
      duck.gain.setTargetAtTime(10 ** (DUCK_DB / 20), t0, 0.25);
      duck.gain.setTargetAtTime(1, t0 + Math.min(2.2, spec.duration * 0.6), 1.1);
    }
    const nodes = spec.voices.map((v) => voice(v, t0, out));
    let remaining = nodes.length;
    for (const n of nodes) {
      n.onended = () => {
        n.disconnect();
        if (--remaining === 0) {
          playing--;
          out.disconnect();
          pan.disconnect();
        }
      };
    }
  }

  const glide = (param: AudioParam, value: number, seconds: number) => {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(value, t + Math.max(0.01, seconds));
  };

  return {
    now: () => ctx.currentTime,
    running: () => ctx.state === 'running',
    onStateChange: (fn) => ctx.addEventListener('statechange', fn),
    resume: () => (live && live.state !== 'closed' ? live.resume() : Promise.resolve()),
    suspend: () => (live && live.state === 'running' ? live.suspend() : Promise.resolve()),
    startBeds() {
      beds ??= createBeds(ctx, bed, rng.fork('beds'), live ? workerTextures(seed, sr) : directTextures(seed, sr));
    },
    advance: () => beds?.advance(),
    setMaster(level, seconds) {
      glide(master.gain, level, seconds);
      glide(wetMaster.gain, level, seconds);
    },
    applyMix(mix, seconds) {
      const t = ctx.currentTime;
      const tc = Math.max(0.01, seconds / 3);
      const levels: Partial<Record<SoundLayer, number>> = { water: mix.water / BED.water, wind: mix.wind / BED.wind, rain: mix.rain / BED.rain };
      for (const id of SOUND_LAYERS) {
        layerBuses[id].dry.gain.setTargetAtTime(mix.eventLevels[id] / 100, t, tc);
        layerBuses[id].wet.gain.setTargetAtTime(mix.eventLevels[id] / 100, t, tc);
        if (BEDS[id]) beds?.setLevel(id, levels[id] ?? mix.extra[id] / 100, tc);
      }
      beds?.settle();
      beds?.setWind(mix.leaves, mix.windHz, tc);
      enter(mix.space, tc);
      bed.gain.setTargetAtTime(mix.bed, t, tc);
      warmth.gain.setTargetAtTime(mix.warmthDb, t, tc);
      air.frequency.setTargetAtTime(mix.airHz, t, tc);
      wetAir.frequency.setTargetAtTime(mix.airHz, t, tc);
    },
    play,
    gust: (when, duration, amount) => beds?.gust(when, duration, amount),
    close() {
      beds?.close();
      void live?.close().catch(() => undefined);
    },
  };
}
