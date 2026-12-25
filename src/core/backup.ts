import type { GardenState } from './state';
import type { StorageLike } from './persistence';

/** Copies of a garden kept beside it before something replaces or merges it (docs/systems/sync.md › Backups). */
export const BACKUP_PREFIX = 'studysprout:backup:';
export const BACKUPS_KEPT = 3;

/** `localStorage` as the backups need it. */
export interface BackupStorage extends StorageLike {
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

/** Backup keys, oldest first. */
export function backupKeys(storage: BackupStorage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k !== null && k.startsWith(BACKUP_PREFIX)) keys.push(k);
  }
  return keys.sort((a, b) => Number(a.slice(BACKUP_PREFIX.length)) - Number(b.slice(BACKUP_PREFIX.length)));
}

/** Keeps `state` as `studysprout:backup:<now>` and the last `BACKUPS_KEPT` only. Returns the key, or null. */
export function keepBackup(storage: BackupStorage, state: GardenState, now: number): string | null {
  let at = now;
  while (storage.getItem(`${BACKUP_PREFIX}${at}`) !== null) at++;
  const key = `${BACKUP_PREFIX}${at}`;
  const json = JSON.stringify(state);
  const prune = (keep: number): void => {
    const keys = backupKeys(storage);
    for (const k of keys.slice(0, Math.max(0, keys.length - keep))) storage.removeItem(k);
  };
  try {
    storage.setItem(key, json);
  } catch {
    try {
      prune(BACKUPS_KEPT - 1); // make room, then try once more
      storage.setItem(key, json);
    } catch {
      return null;
    }
  }
  prune(BACKUPS_KEPT);
  return key;
}
