import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../core/persistence';
import { ACCOUNT_CORRUPT_PREFIX, ACCOUNT_KEY, createAccountStore, readAccountRecord, type AccountStorage } from './account-store';

class Memory implements AccountStorage {
  readonly items = new Map<string, string>();
  getItem = (k: string): string | null => this.items.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.items.set(k, v);
  removeItem = (k: string): void => void this.items.delete(k);
}

const clock = { now: () => 1_700_000_000_000 };
const TOKEN = 'T'.repeat(43);
const record = { accountId: 'acc', deviceId: 'dev', token: TOKEN, claimed: false };
const denied = (): never => {
  throw new Error('denied');
};

describe('readAccountRecord', () => {
  it('reads absent as signed out', () => {
    expect(readAccountRecord(null)).toEqual({ ok: true, record: null });
  });
  it('reads a versioned record and the first, unversioned shape', () => {
    const named = { ...record, claimed: true, username: 'tudor' };
    expect(readAccountRecord(JSON.stringify({ version: 1, ...named }))).toEqual({ ok: true, record: named });
    expect(readAccountRecord(JSON.stringify(record))).toEqual({ ok: true, record });
  });
  it('drops fields it does not know', () => {
    expect(readAccountRecord(JSON.stringify({ ...record, extra: 1 }))).toEqual({ ok: true, record });
  });
  it.each([
    ['bad json', '{nope'],
    ['an array', '[]'],
    ['a string', '"x"'],
    ['no token', JSON.stringify({ accountId: 'a', deviceId: 'd', claimed: false })],
    ['an empty id', JSON.stringify({ ...record, accountId: '' })],
    ['a number for the token', JSON.stringify({ ...record, token: 7 })],
    ['a huge token', JSON.stringify({ ...record, token: 'x'.repeat(5000) })],
    ['claimed missing', JSON.stringify({ accountId: 'a', deviceId: 'd', token: TOKEN })],
    ['a bad username', JSON.stringify({ ...record, username: 4 })],
    ['a newer version', JSON.stringify({ version: 2, ...record })],
  ])('refuses %s without throwing', (_name, raw) => {
    expect(readAccountRecord(raw).ok).toBe(false);
  });
});

describe('the account store', () => {
  it('starts signed out with nothing stored and creates no key by itself', () => {
    const storage = new Memory();
    const store = createAccountStore(storage, { clock });
    expect(store.status()).toEqual({ signedIn: false, accountId: null, deviceId: null, claimed: false, username: null });
    expect(store.token()).toBeNull();
    expect(storage.items.size).toBe(0);
  });

  it('keeps the record under its own key and never touches the garden key', () => {
    const storage = new Memory();
    storage.setItem(STORAGE_KEY, '{"garden":true}');
    const store = createAccountStore(storage, { clock });
    store.set(record);
    expect([...storage.items.keys()].sort()).toEqual([ACCOUNT_KEY, STORAGE_KEY].sort());
    expect(storage.getItem(STORAGE_KEY)).toBe('{"garden":true}');
    expect(JSON.parse(storage.getItem(ACCOUNT_KEY) as string)).toEqual({ version: 1, ...record });
    store.clear();
    expect(storage.getItem(ACCOUNT_KEY)).toBeNull();
    expect(storage.getItem(STORAGE_KEY)).toBe('{"garden":true}');
  });

  it('loads what an earlier page stored', () => {
    const storage = new Memory();
    createAccountStore(storage, { clock }).set({ ...record, claimed: true, username: 'tudor' });
    const again = createAccountStore(storage, { clock });
    expect(again.status()).toEqual({ signedIn: true, accountId: 'acc', deviceId: 'dev', claimed: true, username: 'tudor' });
    expect(again.token()).toBe(TOKEN);
  });

  it('treats corrupt data as signed out, keeps a copy and clears the key', () => {
    const storage = new Memory();
    storage.setItem(ACCOUNT_KEY, '{broken');
    const onRecovered = vi.fn();
    const store = createAccountStore(storage, { clock, onRecovered });
    expect(store.status().signedIn).toBe(false);
    expect(storage.getItem(ACCOUNT_KEY)).toBeNull();
    expect(storage.getItem(`${ACCOUNT_CORRUPT_PREFIX}${clock.now()}`)).toBe('{broken');
    expect(onRecovered).toHaveBeenCalledWith({ reason: 'invalid-json', backupKey: `${ACCOUNT_CORRUPT_PREFIX}${clock.now()}` });
  });

  it('leaves the original in place when the copy cannot be written', () => {
    const storage = new Memory();
    storage.setItem(ACCOUNT_KEY, '{broken');
    const full: AccountStorage = { getItem: storage.getItem, removeItem: storage.removeItem, setItem: denied };
    const onError = vi.fn();
    const store = createAccountStore(full, { clock, onError });
    expect(store.status().signedIn).toBe(false);
    expect(storage.getItem(ACCOUNT_KEY)).toBe('{broken');
    expect(onError).toHaveBeenCalled();
  });

  it('works in memory when storage is blocked', () => {
    const store = createAccountStore(null, { clock });
    store.set(record);
    expect(store.status().signedIn).toBe(true);
    expect(store.token()).toBe(TOKEN);
  });

  it('survives a storage that throws', () => {
    const onError = vi.fn();
    const store = createAccountStore({ getItem: denied, setItem: denied, removeItem: denied }, { clock, onError });
    store.set(record);
    expect(store.status().signedIn).toBe(true);
    expect(onError).toHaveBeenCalled();
  });

  it('tells listeners the status, never the token, and only on a change', () => {
    const store = createAccountStore(new Memory(), { clock });
    const seen: unknown[] = [];
    const off = store.subscribe((s) => seen.push(s));
    store.set(record);
    store.set({ ...record, token: 'R'.repeat(43) });
    store.update({ claimed: true, username: 'tudor' });
    store.clear();
    store.clear();
    off();
    store.set(record);
    expect(seen).toHaveLength(3);
    expect(JSON.stringify(seen)).not.toContain(TOKEN);
    expect(JSON.stringify(seen)).not.toContain('R'.repeat(43));
    expect(seen.at(-1)).toMatchObject({ signedIn: false });
  });

  it('follows another tab through reload()', () => {
    const storage = new Memory();
    const mine = createAccountStore(storage, { clock });
    const theirs = createAccountStore(storage, { clock });
    const seen = vi.fn();
    mine.subscribe(seen);
    theirs.set(record);
    mine.reload();
    expect(mine.status().signedIn).toBe(true);
    theirs.clear();
    mine.reload();
    expect(mine.status().signedIn).toBe(false);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('update is a no-op when signed out', () => {
    const store = createAccountStore(new Memory(), { clock });
    store.update({ claimed: true });
    expect(store.status().signedIn).toBe(false);
  });
});
