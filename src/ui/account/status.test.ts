import { describe, expect, it } from 'vitest';
import type { AccountStatus } from '../../account/account-store';
import type { SyncStatus } from '../../account/sync';
import { buttonName, choiceWaiting, statusLine } from './status';

const T0 = new Date(2026, 11, 8, 15).getTime();
const guest: AccountStatus = { signedIn: false, accountId: null, deviceId: null, claimed: false, username: null };
const silent: AccountStatus = { signedIn: true, accountId: 'a', deviceId: 'd', claimed: false, username: null };
const named: AccountStatus = { ...silent, claimed: true, username: 'mika.study' };
const sync = (patch: Partial<SyncStatus> = {}) => ({ state: 'idle', reason: null, leader: true, lastSyncedAt: T0 - 120_000, nextAttemptAt: null, unsynced: false, skewMs: 0, notes: [], failingSince: null, ...patch }) as SyncStatus;
const line = (account: AccountStatus, s: SyncStatus | null, localOnly = false) => statusLine({ account, sync: s, localOnly, now: T0 }).text;

describe('the sync line', () => {
  it('says the state of a person’s account', () => {
    expect(line(named, sync())).toBe('Saved · 2 minutes ago');
    expect(line(named, sync({ state: 'syncing' }))).toBe('Saved · 2 minutes ago');
    expect(line(named, sync({ lastSyncedAt: null }))).toBe('Saving your garden…');
    expect(line(named, sync({ state: 'offline', reason: 'network' }))).toBe('Offline. Changes are saved in this browser and will sync later.');
    expect(line(named, sync({ state: 'error', reason: 'overflow' }))).toBe("Couldn't sync. Trying again soon.");
    expect(line(named, sync({ state: 'paused', reason: 'client-outdated' }))).toBe('Update available. Reload to keep syncing.');
    expect(line(named, sync({ state: 'paused', reason: 'unlinked' }))).toBe('Sync is paused until you choose a garden.');
    expect(line(named, sync({ skewMs: 12 * 60_000 }))).toBe("Saved, but this device's clock is 12 minutes slow. Correct it to keep your times right.");
    expect(line(named, sync({ skewMs: -3 * 3_600_000 }))).toContain('3 hours fast');
  });

  it('keeps quiet about a busy server at first, and says it kindly when it lasts', () => {
    const busy = (minutes: number, lastSyncedAt: number | null = T0 - 120_000) => sync({ state: 'error', reason: 'rate-limited', failingSince: T0 - minutes * 60_000, lastSyncedAt });
    expect(line(named, busy(5))).toBe('Saved · 2 minutes ago');
    expect(line(named, busy(5, null))).toBe('Saving your garden…');
    expect(line(silent, busy(5))).toBe('Backed up · only in this browser');
    expect(line(named, busy(45))).toBe('Our server is busy. Your garden is safe in this browser and will sync by itself.');
    expect(line(silent, busy(45))).toBe(line(named, busy(45)));
  });

  it('says what happens when a garden is too big to sync', () => {
    const big = sync({ state: 'error', reason: 'too-large', failingSince: T0 });
    expect(line(named, big)).toBe('Your garden is too big to sync. It is still saved in this browser.');
    expect(line(silent, big)).toBe(line(named, big));
  });

  it('calls a guest’s copy a backup, never an account', () => {
    expect(line(silent, sync())).toBe('Backed up · only in this browser');
    expect(line(silent, sync({ lastSyncedAt: null }))).toBe('Not backed up yet');
    expect(line(guest, null)).toBe('Not backed up yet');
    expect(line(guest, null, true)).toBe('Not backed up');
    expect(line(guest, sync({ state: 'paused', reason: 'device-removed' }))).toBe('You were logged out on this device.');
  });

  it('a guest never has to choose between gardens', () => {
    const waiting = sync({ state: 'paused', reason: 'replaced' });
    expect([choiceWaiting(named, waiting), choiceWaiting(silent, waiting), choiceWaiting(named, sync())]).toEqual([true, false, false]);
  });

  it('names the button with what waits behind it', () => {
    expect(buttonName('Mika', 0, false)).toBe('Account: Mika');
    expect(buttonName('Mika', 1, false)).toBe('Account: Mika, 1 friend request');
    expect(buttonName('Mika', 2, false)).toBe('Account: Mika, 2 friend requests');
    expect(buttonName('Mika', 2, true)).toBe('Account: Mika, needs your attention');
  });
});
