import { isComplete, MINUTE_MS, remainingMs } from '../core/session';
import type { GardenState } from '../core/state';

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** `45 min`, `3 h`, `3 h 20 min` */
export function studyTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const min = Math.round(minutes % 60);
  return h === 0 ? `${min} min` : min === 0 ? `${h} h` : `${h} h ${min} min`;
}

/** A garden in one line: `12 plants, 3 pressed flowers, 9 h 20 min of study`. */
export function gardenWords(s: GardenState): string {
  const parts = [
    s.plants.length > 0 ? count(s.plants.length, 'plant') : null,
    s.pressed.length > 0 ? count(s.pressed.length, 'pressed flower') : null,
    s.stats.totalMinutes > 0 ? `${studyTime(s.stats.totalMinutes)} of study` : null,
    s.schedules.length > 0 ? count(s.schedules.length, 'planned session') : null,
  ].filter((p) => p !== null);
  return parts.length > 0 ? parts.join(', ') : 'no plants yet';
}

/** What is under way, or null. */
export function sessionWords(s: GardenState, now: number): string | null {
  const active = s.session;
  if (active && isComplete(active, now)) return 'A session has just ended, and its plant is waiting for you there.';
  if (active && active.pausedAt === null) return `A session is running, with ${Math.max(1, Math.ceil(remainingMs(active, now) / MINUTE_MS))} min left. It keeps its time.`;
  const paused = s.waiting.length + (active ? 1 : 0);
  return paused === 0 ? null : `${count(paused, 'paused session')} ${paused === 1 ? 'comes' : 'come'} along too.`;
}
