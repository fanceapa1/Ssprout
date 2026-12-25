import { deleteIdleDevices, deleteIdleUnnamedAccounts } from './auth/cleanup.ts';
import type { Db } from './db.ts';
import { deleteExpiredInvites } from './friends/store.ts';
import { deleteEndedWindows } from './ratelimit.ts';

export interface UpkeepCounts {
  accounts: number;
  devices: number;
  invites: number;
  windows: number;
}

/** Deletes what is past its time. Safe to run at any moment, twice, or on two copies at once. */
export async function runUpkeep(db: Db, now: number): Promise<UpkeepCounts> {
  return {
    accounts: await deleteIdleUnnamedAccounts(db, now),
    devices: await deleteIdleDevices(db, now),
    invites: await deleteExpiredInvites(db, now),
    windows: await deleteEndedWindows(db, now),
  };
}
