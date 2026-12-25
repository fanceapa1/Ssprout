import type { AccountStatus } from '../../account/account-store';
import type { SyncStatus } from '../../account/sync';
import { ago, SKEW_NOTE_MS } from './model';

/** The sync line's words (docs/research/accounts-ux.md §7): pure, one short line per state. */

export interface StatusLine {
  text: string;
  /** the kind of line, without its time: what the live region speaks a change of */
  key: 'outdated' | 'removed' | 'off' | 'not-yet' | 'choose' | 'offline' | 'busy' | 'too-large' | 'error' | 'first' | 'clock' | 'backed-up' | 'saved';
  action?: 'reload';
}

export interface StatusInput {
  account: AccountStatus;
  sync: SyncStatus | null;
  localOnly: boolean;
  now: number;
}

function clockLine(skewMs: number | null): string | null {
  if (skewMs === null || Math.abs(skewMs) <= SKEW_NOTE_MS) return null;
  const minutes = Math.round(Math.abs(skewMs) / 60_000);
  const size = minutes >= 120 ? `${Math.round(minutes / 60)} hours` : `${minutes} minutes`;
  // the server's time minus this device's: positive means this clock is behind
  return `Saved, but this device's clock is ${size} ${skewMs > 0 ? 'slow' : 'fast'}. Correct it to keep your times right.`;
}

/** How long a busy server goes unmentioned: the engine asks again every few minutes by itself. */
export const BUSY_AFTER_MS = 30 * 60_000;

/** Two gardens wait for a choice: only a named account's; a guest's is settled without asking. */
export const choiceWaiting = (account: AccountStatus, sync: SyncStatus | null): boolean =>
  account.claimed && sync?.state === 'paused' && (sync.reason === 'unlinked' || sync.reason === 'replaced');

export const outdated = (sync: SyncStatus | null): boolean => sync?.state === 'paused' && sync.reason === 'client-outdated';

/** This device was logged out from another one (a named account). */
export const loggedOutElsewhere = (account: AccountStatus, sync: SyncStatus | null): boolean =>
  !account.signedIn && sync?.state === 'paused' && sync.reason === 'device-removed';

/** A sync under way keeps the last line; being offline is never an alarm. */
export function statusLine({ account, sync, localOnly, now }: StatusInput): StatusLine {
  if (outdated(sync)) return { key: 'outdated', text: 'Update available. Reload to keep syncing.', action: 'reload' };
  if (!account.signedIn) {
    if (loggedOutElsewhere(account, sync)) return { key: 'removed', text: 'You were logged out on this device.' };
    return localOnly ? { key: 'off', text: 'Not backed up' } : { key: 'not-yet', text: 'Not backed up yet' };
  }
  if (choiceWaiting(account, sync)) return { key: 'choose', text: 'Sync is paused until you choose a garden.' };
  if (sync?.state === 'offline') return { key: 'offline', text: 'Offline. Changes are saved in this browser and will sync later.' };
  if (sync?.state === 'error' && sync.reason === 'too-large') return { key: 'too-large', text: 'Your garden is too big to sync. It is still saved in this browser.' };
  const busy = sync?.state === 'error' && sync.reason === 'rate-limited';
  if (busy && sync.failingSince !== null && now - sync.failingSince >= BUSY_AFTER_MS) return { key: 'busy', text: 'Our server is busy. Your garden is safe in this browser and will sync by itself.' };
  if (sync?.state === 'error' && !busy) return { key: 'error', text: "Couldn't sync. Trying again soon." };
  if (sync === null || sync.lastSyncedAt === null) return account.claimed ? { key: 'first', text: 'Saving your garden…' } : { key: 'not-yet', text: 'Not backed up yet' };
  if (!account.claimed) return { key: 'backed-up', text: 'Backed up · only in this browser' };
  const skew = clockLine(sync.skewMs);
  if (skew !== null) return { key: 'clock', text: skew };
  return { key: 'saved', text: `Saved · ${ago(sync.lastSyncedAt, now)}` };
}

/** What the account button is called, with what waits behind it. */
export function buttonName(who: string, requests: number, attention: boolean): string {
  if (attention) return `Account: ${who}, needs your attention`;
  if (requests > 0) return `Account: ${who}, ${requests} friend request${requests === 1 ? '' : 's'}`;
  return `Account: ${who}`;
}
