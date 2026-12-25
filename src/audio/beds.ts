import type { Rng } from '../core/rng';
import type { SoundLayer } from '../core/soundscape';
import { WAVE_CLIPS } from './coast-bed';
import { createWaves, nextBreeze, nextTake, nextWander, type NextWave } from './drift';
import { TEXTURE_LUFS } from './loudness';
import type { TextureSource } from './texture-source';
import type { Texture, TextureId } from './textures';

/**
 * The continuous beds in Web Audio (ADR 0451). Each layer is one or two textures played as
 * overlapping takes, under a level that wanders; `advance` plans the next few seconds and is
 * called by the controller's tick. If ticks stop, the current takes simply loop on.
 */

interface Part {
  texture: TextureId;
  /** level against the layer's own, dB */
  db?: number;
  /** follows the breeze: gain = breeze ^ power */
  breeze?: number;
  /** how far takes may bend the pitch */
  bend?: number;
  /** plays straight through as one exact loop (music) */
  straight?: boolean;
}
interface Bed {
  /** loudness of the layer at 100 %, LUFS before the master */
  lufs: number;
  parts: readonly Part[];
  /** single waves laid over the parts, one by one */
  waves?: TextureId;
  /** how far the level drifts, dB */
  wander?: number;
}

/** Every bed at 100 %. The gardens' own mixes meet at one loudness: docs/systems/audio.md › Levels. */
export const BEDS: Readonly<Partial<Record<SoundLayer, Bed>>> = {
  water: { lufs: -42.3, parts: [{ texture: 'pond' }], wander: 1.6 },
  wind: { lufs: -47, parts: [{ texture: 'air', breeze: 0.8 }, { texture: 'leaves', db: -1, breeze: 1.5 }], wander: 0.8 },
  rain: { lufs: -41.3, parts: [{ texture: 'rain' }], wander: 1.6 },
  falls: { lufs: -38, parts: [{ texture: 'plunge' }, { texture: 'spray', db: -9 }], wander: 1.1 },
  seguia: { lufs: -39, parts: [{ texture: 'trickle' }, { texture: 'murmur', db: -5 }], wander: 1.4 },
  palms: { lufs: -39.2, parts: [{ texture: 'palms', breeze: 1.1 }], wander: 0.8 },
  sea: { lufs: -39, parts: [{ texture: 'surf', db: -4.5 }], waves: 'waves', wander: 0.8 },
  cicadas: { lufs: -44, parts: [{ texture: 'cicadas', bend: 0.02 }], wander: 1.6 },
  waves: { lufs: -43.4, parts: [{ texture: 'surf', db: -4.5 }], waves: 'swash', wander: 0.8 },
  fire: { lufs: -41.5, parts: [{ texture: 'fire' }], wander: 1.2 },
  cafe: { lufs: -42, parts: [{ texture: 'cafe', bend: 0.02 }], wander: 1.2 },
  lofi: { lufs: -41.7, parts: [{ texture: 'lofi', straight: true }] },
  white: { lufs: -42.3, parts: [{ texture: 'white' }] },
  brown: { lufs: -41.5, parts: [{ texture: 'brown' }] },
};

const db = (x: number) => 10 ** (x / 20);
/** Seconds planned ahead: a throttled tab's one-second ticks never leave a gap. */
const AHEAD_S = 2.5;
/** A bed rises this much quicker than another falls, so a change of garden never dips between the two. */
const RISE = 0.45;
/** Outgoing beds wait at most this long for the incoming ones' textures, s. */
const WAIT_S = 4;
/** A bed whose textures come after its level has risen fades in by itself, s. */
const LATE_FADE_S = 1.5;
/** A silent bed keeps its sources this long before it lets them go. */
const REST_S = 14;

const FADE_POINTS = 32;
const fadeIn = Float32Array.from({ length: FADE_POINTS + 1 }, (_, i) => Math.sin((Math.PI / 2) * (i / FADE_POINTS)));
const fadeOut = Float32Array.from({ length: FADE_POINTS + 1 }, (_, i) => Math.cos((Math.PI / 2) * (i / FADE_POINTS)));

interface Playing { src: AudioBufferSourceNode; gain: GainNode; startedAt: number; offset: number; rate: number; nextAt: number }

export interface Beds {
  /** glide a layer to `level` (1 = 100 %) with time constant `tc`; then `settle()` */
  setLevel(id: SoundLayer, level: number, tc: number): void;
  /** all levels are given: let the outgoing beds fall, once the incoming ones can sound */
  settle(): void;
  /** the wind's colour: how leafy, and how bright (the mix's `windHz`) */
  setWind(leaves: number, hz: number, tc: number): void;
  gust(when: number, duration: number, amount: number): void;
  /** plan what sounds in the next few seconds */
  advance(): void;
  close(): void;
}

export function createBeds(ctx: BaseAudioContext, out: AudioNode, rng: Rng, textures: TextureSource): Beds {
  const buffers = new Map<TextureId, AudioBuffer[] | null>();
  /** beds awake on each texture; one that no bed plays is let go (several MB each) */
  const players = new Map<TextureId, number>();
  /** every windy part, moved by the one breeze */
  const windy: { gain: GainNode; power: number }[] = [];
  const breezeRng = rng.fork('breeze');
  let breeze = 0.8, breezeAt = 0;
  let leafGain: GainNode | null = null;
  const leafTone = ctx.createBiquadFilter();
  leafTone.type = 'lowpass';
  leafTone.frequency.value = 4500;
  leafTone.Q.value = 0.5;
  let leafHz = 4500, leaves = 1;
  /** the planned gusts swell every windy part, on top of the breeze */
  const swells: GainNode[] = [];

  function buffersOf(id: TextureId): AudioBuffer[] | null {
    const known = buffers.get(id);
    if (known !== undefined) return known;
    buffers.set(id, null);
    textures.get(id, (texture: Texture) => {
      if (!players.get(id)) return void buffers.delete(id);
      buffers.set(id, texture.clips.map((pair) => {
        const b = ctx.createBuffer(2, pair[0].length, texture.rate);
        pair.forEach((data, i) => b.getChannelData(i).set(data));
        return b;
      }));
    });
    return buffers.get(id) ?? null;
  }

  function hold(ids: readonly TextureId[], by: 1 | -1): void {
    for (const id of ids) {
      const n = (players.get(id) ?? 0) + by;
      players.set(id, n);
      if (n === 0 && buffers.get(id)) buffers.delete(id);
    }
  }

  function part(p: Part, r: Rng, into: AudioNode) {
    const level = ctx.createGain();
    level.gain.value = db(p.db ?? 0);
    let head: AudioNode = level;
    if (p.breeze) {
      const g = ctx.createGain(), swell = ctx.createGain();
      g.gain.value = breeze ** p.breeze;
      windy.push({ gain: g, power: p.breeze });
      swells.push(swell);
      head = level.connect(g).connect(swell);
    }
    if (p.texture === 'leaves') {
      leafGain = ctx.createGain();
      leafGain.gain.value = leaves;
      head = head.connect(leafTone).connect(leafGain);
    }
    head.connect(into);
    let now: Playing | null = null;

    const start = (buffer: AudioBuffer, at: number, first = 0) => {
      const elapsed = now ? (at - now.startedAt) * now.rate : 0;
      const take = nextTake(r, buffer.duration, now ? (now.offset + elapsed) % buffer.duration : null, p.bend);
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      if (!p.straight) src.playbackRate.value = take.rate;
      const fade = first || take.fade;
      gain.gain.setValueAtTime(0, 0);
      gain.gain.setValueCurveAtTime(fadeIn, at, fade);
      src.connect(gain).connect(level);
      src.start(at, p.straight ? 0 : take.offset);
      if (now) {
        const old = now;
        old.gain.gain.setValueCurveAtTime(fadeOut, at, take.fade);
        old.src.stop(at + take.fade + 0.05);
        old.src.onended = () => { old.src.disconnect(); old.gain.disconnect(); };
      }
      now = { src, gain, startedAt: at, offset: take.offset, rate: take.rate, nextAt: p.straight ? Infinity : at + take.fade + take.hold };
    };
    return {
      advance(t: number, first: number) {
        const ready = buffersOf(p.texture);
        if (!ready) return;
        if (!now) start(ready[0]!, t + 0.02, first);
        else if (now.nextAt < t + AHEAD_S) start(ready[0]!, Math.max(t + 0.02, now.nextAt));
      },
      rest() {
        if (!now) return;
        now.src.stop();
        now.src.disconnect(); now.gain.disconnect();
        now = null;
      },
    };
  }

  function surfOf(id: TextureId, r: Rng, into: AudioNode) {
    const next = createWaves(r, WAVE_CLIPS);
    let at = -1, coming: NextWave = next();
    const live = new Set<AudioBufferSourceNode>();
    return {
      advance(t: number, first: number) {
        const clips = buffersOf(id);
        if (!clips) return;
        let breaking = 0;
        // begin as a wave breaks, never on an empty shore
        if (at < 0 || at < t - 3) { at = t + 0.02; breaking = 1.6; }
        while (at < t + AHEAD_S) {
          const src = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
          src.buffer = clips[coming.clip]!;
          src.playbackRate.value = coming.rate;
          gain.gain.value = coming.gain;
          if (breaking) { gain.gain.setValueAtTime(0, 0); gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(coming.gain, at + first); }
          pan.pan.value = coming.pan;
          src.connect(gain).connect(pan).connect(into);
          src.start(at, breaking);
          live.add(src);
          src.onended = () => { live.delete(src); src.disconnect(); gain.disconnect(); pan.disconnect(); };
          coming = next();
          at += coming.gap - breaking;
          breaking = 0;
        }
      },
      rest() {
        for (const src of live) src.stop();
        live.clear();
        at = -1;
      },
    };
  }

  function build(id: SoundLayer, bed: Bed) {
    const r = rng.fork(`bed-${id}`);
    const level = ctx.createGain(), wander = ctx.createGain();
    level.gain.value = 0;
    wander.connect(level).connect(out);
    const parts = bed.parts.map((p, i) => part(p, r.fork(`part-${i}`), wander));
    const waves = bed.waves ? surfOf(bed.waves, r.fork('waves'), wander) : null;
    const ids = [...bed.parts.map((p) => p.texture), ...(bed.waves ? [bed.waves] : [])];
    const full = db(bed.lufs - TEXTURE_LUFS);
    let target = 0, silentSince = -Infinity, wanderAt = 0, awake = false, raisedAt = -Infinity;
    const wake = () => { if (!awake) hold(ids, 1); awake = true; };
    return {
      /** wanted, but its textures are still being made */
      waiting: () => target > 0 && ids.some((x) => !buffers.get(x)),
      set(value: number, tc: number) {
        const t = ctx.currentTime;
        if (value === target && value === 0) return;
        if (value === 0) silentSince = t;
        if (target === 0 && value > 0) { raisedAt = t; wake(); ids.forEach(buffersOf); }
        level.gain.setTargetAtTime(value * full, t, value > target ? tc * RISE : tc);
        target = value;
      },
      advance(t: number) {
        if (target === 0 && t - silentSince > REST_S) {
          if (awake) { for (const p of parts) p.rest(); waves?.rest(); hold(ids, -1); }
          awake = false;
          return;
        }
        wake();
        // the level is still rising from nothing: it does the fading
        const first = t - raisedAt < 0.3 ? 0.05 : LATE_FADE_S;
        for (const p of parts) p.advance(t, first);
        waves?.advance(t, first);
        if (bed.wander && t >= wanderAt) {
          const s = nextWander(r, bed.wander);
          wander.gain.setTargetAtTime(s.value, t, s.ease);
          wanderAt = t + s.hold;
        }
      },
      stop() { for (const p of parts) p.rest(); waves?.rest(); },
    };
  }

  const beds = new Map<SoundLayer, ReturnType<typeof build>>();
  /** beds told to fall silent, held until those that replace them can sound */
  const falling = new Map<SoundLayer, { tc: number; by: number }>();
  function settle(): void {
    if (falling.size === 0) return;
    const t = ctx.currentTime, wait = [...beds.values()].some((b) => b.waiting());
    for (const [id, f] of falling) if (!wait || t >= f.by) { falling.delete(id); beds.get(id)!.set(0, f.tc); }
  }

  return {
    setLevel(id, level, tc) {
      const known = beds.get(id), bed = BEDS[id];
      if (!bed || (!known && level === 0)) return;
      const b = known ?? build(id, bed);
      beds.set(id, b);
      if (level > 0) { falling.delete(id); b.set(level, tc); }
      else if (!falling.has(id)) falling.set(id, { tc, by: ctx.currentTime + WAIT_S });
    },
    settle,
    setWind(nextLeaves, hz, tc) {
      leaves = nextLeaves;
      leafHz = hz * 5;
      leafGain?.gain.setTargetAtTime(leaves, ctx.currentTime, tc);
      leafTone.frequency.setTargetAtTime(leafHz * (0.7 + 0.35 * breeze), ctx.currentTime, tc);
    },
    gust(when, duration, amount) {
      const t0 = Math.max(when, ctx.currentTime);
      for (const s of swells) {
        s.gain.cancelScheduledValues(t0);
        s.gain.setTargetAtTime(1 + (amount - 1) * 0.5, t0, duration * 0.18);
        s.gain.setTargetAtTime(1, t0 + duration * 0.45, duration * 0.3);
      }
    },
    advance() {
      const t = ctx.currentTime;
      if (t >= breezeAt) {
        const s = nextBreeze(breezeRng, breeze);
        breeze = s.value;
        breezeAt = t + s.hold;
        for (const w of windy) w.gain.gain.setTargetAtTime(breeze ** w.power, t, s.ease);
        // a fresher breeze is a brighter one
        leafTone.frequency.setTargetAtTime(leafHz * (0.7 + 0.35 * breeze), t, s.ease);
      }
      settle();
      for (const b of beds.values()) b.advance(t);
    },
    close() {
      for (const b of beds.values()) b.stop();
      textures.close();
    },
  };
}
