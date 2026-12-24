import { realClock } from '../core/clock';
import { createEventBus } from '../core/events';
import { createRng, type Rng } from '../core/rng';
import { createDefaultState, type Weather } from '../core/state';
import { defaultSoundscape, levelsWith } from '../core/soundscape';
import type { StudioEntry, StudioRenderContext, StudioSection } from '../studio/types';
import { createWebAudioBackend, type AudioBackend, type SoundBus } from './backend';
import { createGardenAudio, type GardenAudio } from './garden-audio';
import { fallsLoops } from './falls';
import { palmsLoops, SEGUIA_BLEND, seguiaLoops } from './oasis-bed';
import { CICADAS_S, cicadaLoops, SEA_S, seaLoops, WAVES_PER_LOOP } from './coast-bed';
import { BIRD_CURVE, CHORUS_CURVE, CRICKET_CURVE, DIPPER_CURVE, DOVE_CURVE, GECKO_CURVE, KAJIKA_CURVE, MASTER_LEVEL, mixParams, sampleCurve, SCOPS_CURVE, SWALLOW_CURVE, WARBLER_CURVE, type MixParams } from './params';
import { standardLoop } from './standard-loops';
import { brownNoise, pinkNoise, whiteNoise } from './noise';
import { EPS, RECIPES, type Point, type RecipeName, type SoundSpec, type Voice } from './recipes';

/**
 * Studio · Audio. Each entry draws its sound as an ink sketch — pitch contours as brush strokes
 * whose weight follows loudness, noise as stipple, the summed envelope as a pale wash — and
 * plays it when the canvas is clicked (the click is the user gesture that unlocks audio).
 */

const W = 360;
const H = 150;
const PAD = { l: 12, r: 12, t: 14, b: 24 };
const F_LO = 150;
const F_HI = 9000;

const ink = (a: number) =>
  typeof document !== 'undefined' && document.body?.dataset.bg === 'dark' ? `rgba(232,224,210,${a})` : `rgba(40,35,30,${a})`;

// ---------------------------------------------------------------------------------------------
// click handling (one listener per canvas; the latest render decides what a click plays)
// ---------------------------------------------------------------------------------------------

const bound = new WeakSet<HTMLCanvasElement>();
const onClick = new WeakMap<HTMLCanvasElement, () => void>();

function clickable(canvas: HTMLCanvasElement, action: () => void) {
  onClick.set(canvas, action);
  if (bound.has(canvas)) return;
  bound.add(canvas);
  canvas.style.cursor = 'pointer';
  canvas.title = 'Click to play';
  canvas.addEventListener('click', () => onClick.get(canvas)?.());
}

let player: AudioBackend | null | undefined;
function play(spec: SoundSpec, bus: SoundBus) {
  if (player === undefined) player = createWebAudioBackend('studio');
  if (!player) return;
  void player.resume();
  player.setMaster(MASTER_LEVEL, 0.05);
  player.play(spec, player.now() + 0.05, bus);
}

// ---------------------------------------------------------------------------------------------
// ink sketch of a SoundSpec
// ---------------------------------------------------------------------------------------------

/** Value of an envelope at time t (exponential interpolation, like the Web Audio ramps). */
export function envAt(pts: readonly Point[], t: number): number {
  const first = pts[0];
  if (!first || t < first[0]) return 0;
  for (let i = 1; i < pts.length; i++) {
    const [t1, v1] = pts[i]!;
    const [t0, v0] = pts[i - 1]!;
    if (t <= t1) {
      if (t1 === t0) return v1;
      const a = Math.max(EPS, v0);
      const b = Math.max(EPS, v1);
      return a * (b / a) ** ((t - t0) / (t1 - t0));
    }
  }
  return 0;
}

/** Pitch at time t, held flat before the first and after the last contour point. */
function freqAt(pts: readonly Point[], t: number): number {
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  return envAt(pts, t);
}

function sketch(canvas: HTMLCanvasElement, spec: SoundSpec, { pixelRatio, seed }: StudioRenderContext) {
  const ctx = canvas.getContext('2d')!;
  ctx.scale(pixelRatio, pixelRatio);
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const dur = Math.max(0.3, spec.duration);
  const x = (t: number) => PAD.l + (t / dur) * pw;
  const y = (f: number) => PAD.t + (1 - Math.log(f / F_LO) / Math.log(F_HI / F_LO)) * ph;
  const base = H - PAD.b;
  const rng = createRng(seed).fork('stipple');

  // summed envelope as a pale wash rising from the baseline
  const steps = 240;
  const sum = (t: number) => spec.voices.reduce((s, v) => s + envAt(v.env, t) * (v.kind === 'tone' ? 1 : 0.6), 0);
  let peak = 0;
  for (let i = 0; i <= steps; i++) peak = Math.max(peak, sum((i / steps) * dur));
  ctx.beginPath();
  ctx.moveTo(x(0), base);
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * dur;
    ctx.lineTo(x(t), base - (sum(t) / (peak || 1)) * ph * 0.45);
  }
  ctx.lineTo(x(dur), base);
  ctx.closePath();
  ctx.fillStyle = ink(0.08);
  ctx.fill();

  // baseline and time ticks
  ctx.strokeStyle = ink(0.35);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(PAD.l, base + 0.5);
  ctx.lineTo(W - PAD.r, base + 0.5);
  const tick = dur > 3 ? 1 : dur > 1 ? 0.25 : 0.1;
  for (let t = 0; t <= dur + 1e-6; t += tick) {
    ctx.moveTo(x(t), base + 0.5);
    ctx.lineTo(x(t), base + 4);
  }
  ctx.stroke();
  ctx.fillStyle = ink(0.6);
  ctx.font = '10px "Zen Kaku Gothic New", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(`${dur.toFixed(2)} s · ticks ${tick} s · gain ${spec.gain}`, PAD.l, base + 7);

  for (const v of spec.voices) drawVoice(ctx, v, x, y, rng);

  // a small "play" mark, top right
  ctx.fillStyle = ink(0.55);
  ctx.beginPath();
  ctx.moveTo(W - 20, 6);
  ctx.lineTo(W - 11, 11);
  ctx.lineTo(W - 20, 16);
  ctx.closePath();
  ctx.fill();
}

function drawVoice(
  ctx: CanvasRenderingContext2D,
  v: Voice,
  x: (t: number) => number,
  y: (f: number) => number,
  rng: Rng,
) {
  const t0 = v.env[0]?.[0] ?? 0;
  const t1 = v.env[v.env.length - 1]?.[0] ?? t0;
  const peak = Math.max(...v.env.map((p) => p[1]));
  const n = Math.max(8, Math.round((x(t1) - x(t0)) / 1.5));
  if (v.kind === 'tone') {
    // brush stroke: weight and darkness follow loudness
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const ta = t0 + ((t1 - t0) * i) / n;
      const tb = t0 + ((t1 - t0) * (i + 1)) / n;
      const amp = envAt(v.env, (ta + tb) / 2) / (peak || 1);
      if (amp < 0.01) continue;
      ctx.strokeStyle = ink(0.15 + 0.7 * amp);
      ctx.lineWidth = 0.5 + 3.2 * amp * Math.sqrt(peak);
      ctx.beginPath();
      ctx.moveTo(x(ta), y(freqAt(v.freq, ta)));
      ctx.lineTo(x(tb), y(freqAt(v.freq, tb)));
      ctx.stroke();
    }
    return;
  }
  // noise: stipple around the filter frequency
  ctx.fillStyle = ink(0.5);
  for (let i = 0; i < n * 3; i++) {
    const t = t0 + (t1 - t0) * rng.next();
    const amp = envAt(v.env, t) / (peak || 1);
    if (rng.next() > amp) continue;
    const spread = v.filter.type === 'bandpass' ? 1 / v.filter.q : 1.5;
    const f = Math.min(F_HI, Math.max(F_LO, v.filter.freq * 2 ** rng.gaussian(0, spread)));
    ctx.fillRect(x(t), y(f), 1, 1);
  }
}

function soundEntry(name: RecipeName, label: string, bus: SoundBus): StudioEntry {
  return {
    id: name,
    label: `${label} — click to play`,
    w: W,
    h: H,
    render(canvas, rc) {
      const spec = RECIPES[name](createRng(rc.seed).fork(name), 0);
      sketch(canvas, spec, rc);
      clickable(canvas, () => play(RECIPES[name](createRng(rc.seed).fork(name), 0), bus));
    },
  };
}

// ---------------------------------------------------------------------------------------------
// live soundscape: the real controller, cycled through its moods by clicking
// ---------------------------------------------------------------------------------------------

type Mood = 'off' | Weather | 'night';
const MOODS: Mood[] = ['off', 'sun', 'rain', 'mist', 'night'];
let mood: Mood = 'off';
let garden: GardenAudio | null = null;

function nextMood() {
  mood = MOODS[(MOODS.indexOf(mood) + 1) % MOODS.length]!;
  if (!garden) {
    const state = createDefaultState(realClock.now());
    garden = createGardenAudio({ bus: createEventBus(), getState: () => state, clock: realClock, seed: 'studio' });
    garden.setFauna(['small-birds', 'swallows']);
  }
  garden.unlock();
  if (mood === 'off') {
    garden.setMuted(true);
    return;
  }
  garden.setTimeOfDay(mood === 'night' ? 23 : 7.5);
  garden.setWeather(mood === 'night' ? null : mood);
  garden.setActivity({ sessionActive: mood !== 'night', paused: false });
  garden.setMuted(false);
}

function drawCurves(canvas: HTMLCanvasElement, { pixelRatio }: StudioRenderContext) {
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(pixelRatio, pixelRatio);
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const base = H - PAD.b;
  const x = (h: number) => PAD.l + (h / 24) * pw;
  const curves = [
    { name: 'birds', curve: BIRD_CURVE, w: 2.6, a: 0.8, dash: [] as number[], at: 16.6 },
    { name: 'uguisu', curve: WARBLER_CURVE, w: 1.2, a: 0.6, dash: [], at: 9.6 },
    { name: 'swallows', curve: SWALLOW_CURVE, w: 1, a: 0.5, dash: [2, 3], at: 13 },
    { name: 'crickets', curve: CRICKET_CURVE, w: 1.8, a: 0.4, dash: [], at: 1 },
    { name: 'dipper (falls)', curve: DIPPER_CURVE, w: 1, a: 0.45, dash: [4, 2], at: 6 },
    { name: 'kajika (falls)', curve: KAJIKA_CURVE, w: 1, a: 0.45, dash: [1, 2], at: 20.5 },
    { name: 'dove (oasis)', curve: DOVE_CURVE, w: 1, a: 0.45, dash: [6, 2], at: 10 },
    { name: 'gecko (oasis)', curve: GECKO_CURVE, w: 1, a: 0.45, dash: [3, 3], at: 22.5 },
    { name: 'cicadas (coast)', curve: CHORUS_CURVE, w: 1, a: 0.45, dash: [5, 3], at: 14.5 },
    { name: 'owl (coast)', curve: SCOPS_CURVE, w: 1, a: 0.45, dash: [2, 2], at: 3 },
  ];
  ctx.font = '10px "Zen Kaku Gothic New", sans-serif';
  ctx.textBaseline = 'bottom';
  for (const c of curves) {
    ctx.strokeStyle = ink(c.a);
    ctx.lineWidth = c.w;
    ctx.setLineDash(c.dash);
    ctx.beginPath();
    for (let h = 0; h <= 24; h += 0.1) {
      const v = sampleCurve(c.curve, h % 24);
      const py = base - v * ph * 0.9;
      if (h === 0) ctx.moveTo(x(h), py);
      else ctx.lineTo(x(h), py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ink(0.7);
    ctx.fillText(c.name, x(c.at) + 3, base - sampleCurve(c.curve, c.at) * ph * 0.9 - 2);
  }
  ctx.strokeStyle = ink(0.35);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(PAD.l, base + 0.5);
  ctx.lineTo(W - PAD.r, base + 0.5);
  for (let h = 0; h <= 24; h += 6) {
    ctx.moveTo(x(h), base);
    ctx.lineTo(x(h), base + 4);
  }
  ctx.stroke();
  ctx.fillStyle = ink(0.6);
  ctx.textBaseline = 'top';
  for (let h = 0; h <= 24; h += 6) ctx.fillText(`${h}h`, x(h) - 6, base + 6);
  ctx.fillText(`now: ${mood}`, W - 70, 4);
}

const soundscape: StudioEntry = {
  id: 'soundscape',
  label: 'Live soundscape (event rates by hour) — click to cycle off / sun / rain / mist / night',
  w: W,
  h: H,
  render(canvas, rc) {
    drawCurves(canvas, rc);
    clickable(canvas, () => {
      nextMood();
      drawCurves(canvas, { ...rc, pixelRatio: canvas.width / W });
    });
  },
};

const section: StudioSection = {
  id: 'audio',
  title: 'Audio',
  order: 650,
  entries: [
    soundEntry('rin', 'Bloom chime (rin bowl)', 'chime'),
    soundEntry('completion', 'Session complete phrase', 'chime'),
    soundEntry('plip', 'Pond plip', 'events'),
    soundEntry('drip', 'Rain drip', 'events'),
    soundEntry('pour', 'Watering pour (in focus and in every break)', 'events'),
    soundEntry('chirp', 'Distant chirp', 'events'),
    soundEntry('warbler', 'Bush warbler hō-hokekyo', 'events'),
    soundEntry('swallow', 'Swallows twitter', 'events'),
    soundEntry('cricket', 'Night cricket trill', 'events'),
    soundEntry('splash', 'Waterfall: splash in the plunge pool', 'events'),
    soundEntry('dipper', 'Waterfall: brown dipper warble', 'events'),
    soundEntry('kajika', 'Waterfall: kajika frog trill at dusk', 'events'),
    soundEntry('dove', 'Oasis: laughing dove, five-note coo', 'events'),
    soundEntry('bunting', 'Oasis: house bunting song', 'events'),
    soundEntry('beeeater', 'Oasis: bee-eater calls overhead', 'events'),
    soundEntry('cicada', 'Oasis: midday insect shimmer', 'events'),
    soundEntry('gecko', 'Oasis: gecko clicks after dark', 'events'),
    soundEntry('frogs', 'Oasis: distant frog chorus from the basin', 'events'),
    soundEntry('caique', 'Coast: the caique’s hull and mooring rope', 'events'),
    soundEntry('gull', 'Coast: a far gull', 'events'),
    soundEntry('goatbell', 'Coast: goat bells on the far cliff', 'events'),
    soundEntry('chapel', 'Coast: the chapel bell at sunset', 'events'),
    soundEntry('scops', 'Coast: a Scops owl’s spell at night', 'events'),
    soundscape,
    fallsEntry(),
    oasisEntry(),
    coastEntry(),
    ...(['waves', 'fire', 'cafe', 'lofi', 'white', 'brown'] as const).map(standardEntry),
  ],
};

let bedPlayer: AudioBackend | null = null;
let bedPlaying: string | null = null;
let bedSuspend: ReturnType<typeof setTimeout> | null = null;
const idle = { sessionActive: false, paused: false };

/** Click to play a bed through the real backend, click again (or another bed) to stop. */
function toggleBed(key: string, mix: () => MixParams) {
  if (!bedPlayer) bedPlayer = createWebAudioBackend('standard-studio');
  if (!bedPlayer) return;
  if (bedSuspend) clearTimeout(bedSuspend);
  if (bedPlaying === key) {
    bedPlaying = null; bedPlayer.setMaster(0, 0.3);
    bedSuspend = setTimeout(() => { void bedPlayer?.suspend(); }, 400);
    return;
  }
  bedPlaying = key;
  void bedPlayer.resume(); bedPlayer.startBeds();
  bedPlayer.applyMix(mix(), 0.5);
  bedPlayer.setMaster(MASTER_LEVEL, 0.5);
}

/** A level trace: RMS of 64 samples at each pixel column, mirrored about `mid`. */
function trace(ctx: CanvasRenderingContext2D, samples: Float32Array, mid: number, scale: number) {
  ctx.beginPath();
  for (let x = 12; x < W - 12; x++) {
    const start = Math.floor((x - 12) / (W - 24) * samples.length);
    let power = 0;
    for (let k = 0; k < 64; k++) power += samples[(start + k) % samples.length]! ** 2;
    const height = Math.sqrt(power / 64) * scale;
    ctx.moveTo(x, mid - height); ctx.lineTo(x, mid + height);
  }
  ctx.stroke();
}

function standardEntry(id: 'waves' | 'fire' | 'cafe' | 'lofi' | 'white' | 'brown'): StudioEntry {
  return {
    id: `standard-${id}`, label: `Standard: ${id} — click to play / stop`, w: W, h: H,
    render(canvas, rc) {
      const rng = createRng(rc.seed).fork(id);
      const samples = id === 'white' ? whiteNoise(rng, 16000) : id === 'brown' ? brownNoise(rng, 16000) :
        id === 'waves' ? pinkNoise(rng, 16000) : standardLoop(id, rng, 8000);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(rc.pixelRatio, rc.pixelRatio);
      ctx.strokeStyle = ink(0.7); ctx.lineWidth = 1;
      trace(ctx, samples, H / 2, 95);
      ctx.fillStyle = ink(0.65);
      ctx.font = '15px "Zen Kaku Gothic New", sans-serif'; ctx.fillText(id, 12, H - 14);
      clickable(canvas, () => toggleBed(id, () => {
        const s = defaultSoundscape(); s.collection = 'standard'; s.standard = levelsWith({ [id]: 80 });
        return mixParams({ hour: 12, weather: null, activity: idle, fauna: new Set(), soundscape: s });
      }));
    },
  };
}

/** The waterfall's bed (ADR 0283): the whole plunge loop over the spray loop; plays the garden mix there. */
function fallsEntry(): StudioEntry {
  return {
    id: 'falls', label: 'Waterfall bed: plunge (rumble and roar) over spray — click to play / stop', w: W, h: H,
    render(canvas, rc) {
      const loops = fallsLoops(createRng(rc.seed).fork('falls'), 16000);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(rc.pixelRatio, rc.pixelRatio);
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink(0.75);
      trace(ctx, loops.plunge, H * 0.3, 80);
      ctx.strokeStyle = ink(0.4);
      trace(ctx, loops.spray[0], H * 0.76, 80 * 0.28);
      ctx.fillStyle = ink(0.65);
      ctx.font = '13px "Zen Kaku Gothic New", sans-serif';
      ctx.fillText('plunge, 13 s loop', 12, H * 0.6);
      ctx.fillText('spray, 9 s loop (× 0.28)', 12, H - 6);
      clickable(canvas, () => toggleBed('falls', () =>
        mixParams({ hour: 12, weather: null, activity: idle, fauna: new Set(), scenery: 'waterfall' })));
    },
  };
}

/** The oasis's beds (ADR 0303): the seguia (trickle over murmur) and the palms; plays the garden mix there. */
function oasisEntry(): StudioEntry {
  return {
    id: 'oasis', label: 'Oasis beds: the seguia (trickle, murmur) and the palms — click to play / stop', w: W, h: H,
    render(canvas, rc) {
      const rng = createRng(rc.seed);
      const water = seguiaLoops(rng.fork('seguia'), 16000), palms = palmsLoops(rng.fork('palms'), 16000);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(rc.pixelRatio, rc.pixelRatio);
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink(0.75);
      trace(ctx, water.trickle.data[0], H * 0.2, 70);
      ctx.strokeStyle = ink(0.45);
      trace(ctx, water.murmur, H * 0.45, 70 * SEGUIA_BLEND.murmur);
      ctx.strokeStyle = ink(0.6);
      trace(ctx, palms.data[0], H * 0.75, 70);
      ctx.fillStyle = ink(0.65);
      ctx.font = '13px "Zen Kaku Gothic New", sans-serif';
      ctx.fillText('trickle 9 s, murmur 14 s', 12, H * 0.6);
      ctx.fillText('palms, 17 s loop', 12, H - 6);
      clickable(canvas, () => toggleBed('oasis', () =>
        mixParams({ hour: 12, weather: null, activity: idle, fauna: new Set(), scenery: 'oasis' })));
    },
  };
}

/** The coast's beds (ADR 0376): the sea on the pebbles and the cicadas; plays the garden mix there at 14 h. */
function coastEntry(): StudioEntry {
  return {
    id: 'coast', label: 'Coast beds: the sea on the pebbles and the cicadas — click to play / stop', w: W, h: H,
    render(canvas, rc) {
      const rng = createRng(rc.seed);
      const sea = seaLoops(rng.fork('sea'), 16000), cicadas = cicadaLoops(rng.fork('cicadas'), 16000);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(rc.pixelRatio, rc.pixelRatio);
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink(0.75);
      trace(ctx, sea.data[0], H * 0.28, 70);
      ctx.strokeStyle = ink(0.5);
      trace(ctx, cicadas.data[0], H * 0.75, 70);
      ctx.fillStyle = ink(0.65);
      ctx.font = '13px "Zen Kaku Gothic New", sans-serif';
      ctx.fillText(`sea, ${SEA_S} s loop (${WAVES_PER_LOOP} waves)`, 12, H * 0.6);
      ctx.fillText(`cicadas, ${CICADAS_S} s loop`, 12, H - 6);
      clickable(canvas, () => toggleBed('coast', () =>
        mixParams({ hour: 14, weather: null, activity: idle, fauna: new Set(), scenery: 'coast' })));
    },
  };
}

export default section;
