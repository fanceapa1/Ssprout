import type { Db } from './db.ts';
import { ApiError } from './errors.ts';

const CHECK_EVERY_MS = 60_000;

export interface StorageGuard {
  /** Throws `503 storage_full` while the database is over its limit. */
  assertRoom(now: number): Promise<void>;
}

/** Keeps the last of a small database for the gardens it already holds. The size is read once a minute. */
export function createStorageGuard(db: Db, maxMb: number | null): StorageGuard {
  let checkedAt = -Infinity;
  let full = false;
  return {
    async assertRoom(now) {
      if (maxMb === null) return;
      if (now - checkedAt >= CHECK_EVERY_MS) {
        const { rows } = await db.query<{ size: number | bigint }>('SELECT pg_database_size(current_database()) AS size');
        full = Number(rows[0]?.size ?? 0) > maxMb * 1024 * 1024;
        checkedAt = now;
      }
      if (full) throw new ApiError(503, 'storage_full', 'No new gardens can be saved right now. Try again later.', 3600);
    },
  };
}
