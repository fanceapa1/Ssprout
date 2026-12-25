import type { Db } from '../db.ts';

export const IDLE_MONTHS = 13;

/**
 * Deletes unnamed accounts not seen for 13 calendar months (plan §2.11), in batches, with all they
 * hold (devices and, through the foreign keys, everything else). Named accounts are never touched.
 * Returns how many were deleted. Part of `runUpkeep`.
 */
export async function deleteIdleUnnamedAccounts(db: Db, now: number, batch = 500): Promise<number> {
  let total = 0;
  for (;;) {
    const { rows } = await db.query<{ id: string }>(
      `DELETE FROM accounts WHERE id IN (
         SELECT id FROM accounts
          WHERE claimed_at IS NULL AND last_seen_at < $1::timestamptz - make_interval(months => $2::int)
          LIMIT $3)
       RETURNING id`,
      [new Date(now).toISOString(), IDLE_MONTHS, batch],
    );
    total += rows.length;
    if (rows.length < batch) return total;
  }
}

/** Signs out devices of named accounts not seen for as long: a lost phone's token does not live for ever. */
export async function deleteIdleDevices(db: Db, now: number): Promise<number> {
  const { rows } = await db.query(
    `DELETE FROM devices d USING accounts a
      WHERE a.id = d.account_id AND a.claimed_at IS NOT NULL AND d.last_seen_at < $1::timestamptz - make_interval(months => $2::int)
      RETURNING d.id`,
    [new Date(now).toISOString(), IDLE_MONTHS],
  );
  return rows.length;
}
