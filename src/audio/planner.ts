import type { Rng } from '../core/rng';
import type { EventKind } from './params';

/**
 * Pure event scheduler. Each `step(dt)` decides which one-shot events (plips, chirps, a warbler
 * song, wind gusts …) start during the last `dt` seconds, as a Poisson process per kind with
 * the given rates, while respecting a concurrent-voice cap and per-kind minimum gaps.
 * Deterministic for a given Rng — unit-tested without any audio.
 */

export interface PlannedEvent {
  kind: EventKind;
  /** offset in seconds within the step, 0 ≤ at < dt */
  at: number;
  /** stereo position −1 … 1 */
  pan: number;
  /** seed for the recipe's own Rng (variation per event) */
  seed: number;
  /** expected length in seconds (voice budget) */
  duration: number;
  /** 0 near … 1 at the edge of hearing */
  far: number;
}

/** Approximate lengths used for the voice budget (recipes stay within these). */
export const EVENT_DURATION_S: Readonly<Record<EventKind, number>> = {
  plip: 0.35,
  drip: 0.15,
  chirp: 17,
  warbler: 2.6,
  swallow: 1.3,
  cricket: 9,
  gust: 7,
  splash: 0.45,
  dipper: 2.2,
  kajika: 4.6,
  dove: 3.6,
  bunting: 1.4,
  beeeater: 1.4,
  cicada: 7.5,
  gecko: 1.3,
  frogs: 3,
  caique: 3.4,
  gull: 2.4,
  goatbell: 3.6,
  chapel: 12,
  scops: 42,
  wren: 7.5,
  bellcricket: 13,
  treecricket: 21,
};

/** Minimum seconds between two events of the same kind. */
export const MIN_GAP_S: Readonly<Record<EventKind, number>> = {
  plip: 0.6,
  drip: 0.15,
  chirp: 20,
  warbler: 25,
  swallow: 6,
  cricket: 5,
  gust: 9,
  splash: 4,
  dipper: 30,
  kajika: 25,
  dove: 18,
  bunting: 12,
  beeeater: 25,
  cicada: 8,
  gecko: 40,
  frogs: 30,
  caique: 50,
  gull: 40,
  goatbell: 45,
  chapel: 3600,
  scops: 150,
  wren: 40,
  bellcricket: 9,
  treecricket: 12,
};

/** Stereo spread per kind: the pond, the plunge pool and the basin sit centre, birds and insects all around; the coast's far places set their own side. */
export const PAN_SPREAD: Readonly<Record<EventKind, number>> = {
  plip: 0.3,
  drip: 0.7,
  chirp: 0.8,
  warbler: 0.7,
  swallow: 0.9,
  cricket: 0.9,
  gust: 0,
  splash: 0.35,
  dipper: 0.6,
  kajika: 0.7,
  dove: 0.6,
  bunting: 0.7,
  beeeater: 0.9,
  cicada: 0.9,
  gecko: 0.5,
  frogs: 0.4,
  caique: 0.15,
  gull: 0.8,
  goatbell: 0.3,
  chapel: 0.1,
  scops: 0.6,
  wren: 0.7,
  bellcricket: 0.85,
  treecricket: 0.8,
};

/**
 * How far away each kind may stand: [nearest, farthest], 0 near … 1 at the edge of hearing.
 * Kinds not listed carry their distance in the recipe.
 */
export const DISTANCE: Readonly<Partial<Record<EventKind, readonly [number, number]>>> = {
  chirp: [0.1, 1],
  warbler: [0.1, 0.9],
  swallow: [0.1, 0.7],
  cricket: [0, 1],
  bellcricket: [0, 1],
  treecricket: [0, 0.9],
  dipper: [0, 0.6],
  wren: [0.2, 0.9],
  kajika: [0, 0.8],
  dove: [0.1, 0.9],
  bunting: [0, 0.8],
  beeeater: [0.1, 0.8],
  frogs: [0, 0.6],
};

/** Voices (excluding gusts, which only move the wind bed) that may sound at once. */
export const MAX_VOICES = 6;

export interface PlannerOptions {
  rng: Rng;
  maxVoices?: number;
}

export interface Planner {
  /**
   * Advance by `dt` seconds of audio time ending at `now` and return the events that start in
   * that span, ordered by `at`. `rates` are events per minute.
   */
  step(dt: number, rates: Readonly<Record<EventKind, number>>, now: number): PlannedEvent[];
  /** Voices still sounding at audio time `t`. */
  activeVoices(t: number): number;
  reset(): void;
}

export function createPlanner({ rng, maxVoices = MAX_VOICES }: PlannerOptions): Planner {
  /** end times of sounding voices */
  let voices: number[] = [];
  const lastAt = new Map<EventKind, number>();

  const activeVoices = (t: number) => voices.filter((end) => end > t).length;

  return {
    step(dt, rates, now) {
      if (!(dt > 0)) return [];
      const start = now - dt;
      voices = voices.filter((end) => end > start);
      const candidates: { kind: EventKind; at: number }[] = [];
      for (const [kind, perMinute] of Object.entries(rates) as [EventKind, number][]) {
        const lambda = perMinute / 60;
        if (!(lambda > 0)) continue;
        // exponential inter-arrival times; the process is memoryless, so restarting per step is exact
        let t = -Math.log(1 - rng.next()) / lambda;
        while (t < dt) {
          candidates.push({ kind, at: t });
          t += -Math.log(1 - rng.next()) / lambda;
        }
      }
      candidates.sort((a, b) => a.at - b.at);

      const out: PlannedEvent[] = [];
      for (const { kind, at } of candidates) {
        const abs = start + at;
        const prev = lastAt.get(kind);
        if (prev !== undefined && abs - prev < MIN_GAP_S[kind]) continue;
        const duration = EVENT_DURATION_S[kind];
        if (kind !== 'gust') {
          if (activeVoices(abs) >= maxVoices) continue;
          voices.push(abs + duration);
        }
        lastAt.set(kind, abs);
        const spread = PAN_SPREAD[kind], reach = DISTANCE[kind];
        out.push({ kind, at, pan: rng.range(-spread, spread), seed: rng.int(1, 0x7fffffff), duration, far: reach ? rng.range(reach[0], reach[1]) : 0 });
      }
      return out;
    },
    activeVoices,
    reset() {
      voices = [];
      lastAt.clear();
    },
  };
}
