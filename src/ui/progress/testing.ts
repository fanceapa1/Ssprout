import type { PressedFlower, SessionLogEntry } from '../../core/state';

/** Fixtures for the Progress panel: its tests and its studio page. */

/** Thursday 24 December 2026, 18:00 local time. */
export const NOW = new Date(2026, 11, 24, 18).getTime();
export const local = (y: number, m: number, d: number, hour = 12, minute = 0): number => new Date(y, m - 1, d, hour, minute).getTime();

let made = 0;
/** A session of `minutes` that started at `startedAt`. */
export function studied(startedAt: number, minutes: number, taskName = 'Biology ch. 4', over: Partial<SessionLogEntry> = {}): SessionLogEntry {
  const n = ++made;
  return {
    id: `s${n}`,
    outcome: 'completed',
    taskName,
    speciesId: 'violet',
    sceneryId: 'japanese-garden',
    slotId: 'meadow-1',
    seed: n,
    plan: null,
    goalMinutes: minutes,
    focusedMinutes: minutes,
    startedAt,
    endedAt: startedAt + minutes * 60_000,
    ...over,
  };
}

const day = (d: number, hour: number, minutes: number, task: string, speciesId: string, over: Partial<SessionLogEntry> = {}) =>
  studied(local(2026, 12, d, hour), minutes, task, { speciesId, seed: d * 10 + hour, ...over });

/** The week in the design's pictures: 6 h 10 min, 9 plants, four tasks. */
export const WEEK: SessionLogEntry[] = [
  day(21, 9, 60, 'Biology ch. 4', 'wild-strawberry'),
  day(21, 14, 35, 'Statistics', 'japanese-iris'),
  day(22, 10, 50, 'Organic chemistry', 'azalea'),
  day(23, 9, 60, 'Biology ch. 4', 'balloon-flower'),
  day(23, 13, 40, 'Essay draft', 'violet'),
  day(23, 17, 25, 'Organic chemistry', 'hydrangea'),
  day(24, 9, 50, 'Biology ch. 4', 'cosmos'),
  day(24, 13, 35, 'Organic chemistry', 'tree-peony'),
  day(24, 16, 15, 'Statistics', 'camellia'),
];

export const pressedFlower = (over: Partial<PressedFlower> = {}): PressedFlower => ({
  id: 'p1',
  speciesId: 'camellia',
  sceneryId: 'japanese-garden',
  seed: 5,
  plantedAt: local(2026, 10, 3),
  removedAt: local(2026, 12, 12),
  taskName: 'Kanji',
  ...over,
});
