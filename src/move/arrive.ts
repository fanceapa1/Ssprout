import { keepBackup, type BackupStorage } from '../core/backup';
import { mergeGardens, type MergeWorld } from '../core/merge';
import { CORRUPT_KEY_PREFIX, parseGarden, STORAGE_KEY, type PersistError } from '../core/persistence';
import { inProgressSessions, type GardenState } from '../core/state';
import type { Parcel } from './parcel';

/**
 * What the new address does with a garden from the old one (ADR 0421, docs/systems/move.md › Arriving).
 * No DOM: the storage, the time and the merge's world come in.
 */

/** When a garden last came in: a plan made at the old address after that is news. */
export const ARRIVED_KEY = 'studysprout:arrived';

export type Choice = 'together' | 'theirs' | 'here';

export type Arrival =
  | { kind: 'bad'; error: PersistError }
  /** everything in it is here already */
  | { kind: 'same' }
  /** nothing grows here yet */
  | { kind: 'take'; theirs: GardenState }
  /** both have something: the person says; `together` is null when they hold too many sessions at once */
  | { kind: 'choose'; here: GardenState; theirs: GardenState; together: GardenState | null };

/** Anything a person made: more than an opened page and a changed setting. */
export const hasGarden = (s: GardenState): boolean =>
  s.plants.length + s.pressed.length + s.log.length + s.waiting.length + s.schedules.length > 0 || s.session !== null || s.stats.completed > 0;

const ids = (...lists: ReadonlyArray<readonly { id: string }[]>): Set<string> => new Set(lists.flat().map((x) => x.id));

/** `theirs` holds a plant, a session, an ending or (since `arrivedAt`) a plan that `here` does not know. */
export function bringsNews(here: GardenState, theirs: GardenState, arrivedAt: number): boolean {
  const ended = ids(here.log, here.plants, here.pressed);
  const live = ids(inProgressSessions(here));
  const plans = ids(here.schedules);
  // a merge may press a plant under its id with a number behind it (core/merge.ts)
  const known = (id: string): boolean => ended.has(id) || here.pressed.some((f) => f.id.startsWith(id) && /^-\d{1,2}$/.test(f.id.slice(id.length)));
  return (
    [...theirs.log, ...theirs.plants, ...theirs.pressed].some((x) => !known(x.id)) ||
    inProgressSessions(theirs).some((s) => !live.has(s.id) && !known(s.id)) ||
    theirs.schedules.some((s) => !plans.has(s.id) && s.createdAt > arrivedAt)
  );
}

export function planArrival(storage: Pick<BackupStorage, 'getItem'>, parcel: Parcel, opts: { now: number; world: MergeWorld }): Arrival {
  const { now, world } = opts;
  const read = parseGarden(parcel.garden, { now });
  if (!read.ok) return { kind: 'bad', error: read.error };
  const theirs = read.value.state;
  const raw = storage.getItem(STORAGE_KEY);
  const own = raw === null ? null : parseGarden(raw, { now });
  if (!own?.ok || !hasGarden(own.value.state)) return { kind: 'take', theirs };
  const here = own.value.state;
  if (!bringsNews(here, theirs, Number(storage.getItem(ARRIVED_KEY)) || 0)) return { kind: 'same' };
  let together: GardenState | null = null;
  try {
    together = mergeGardens(null, here, theirs, world).state;
  } catch {
    // over nine sessions in progress between them
  }
  return { kind: 'choose', here, theirs, together };
}

/**
 * Writes the chosen garden and reads it back. What was here before is kept beside it. False: the
 * browser would not store it, and what was here is as it was.
 */
export function settle(storage: BackupStorage, parcel: Parcel, garden: GardenState, now: number): boolean {
  const before = storage.getItem(STORAGE_KEY);
  try {
    if (before !== null) {
      const own = parseGarden(before, { now });
      if (!own.ok) storage.setItem(`${CORRUPT_KEY_PREFIX}${now}`, before);
      else if (hasGarden(own.value.state) && keepBackup(storage, own.value.state, now) === null) return false;
    }
    const text = JSON.stringify(garden);
    storage.setItem(STORAGE_KEY, text);
    if (storage.getItem(STORAGE_KEY) !== text) throw new Error('not stored');
  } catch {
    if (before !== null && storage.getItem(STORAGE_KEY) !== before) storage.setItem(STORAGE_KEY, before);
    return false;
  }
  try {
    for (const [key, value] of Object.entries(parcel.keys)) if (storage.getItem(key) === null) storage.setItem(key, value);
    storage.setItem(ARRIVED_KEY, String(now));
  } catch {
    // the garden is in; a preference can be set again
  }
  return true;
}
