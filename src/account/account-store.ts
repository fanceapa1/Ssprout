import type { Clock } from '../core/clock';
import type { StorageLike } from '../core/persistence';

/**
 * The device's account record (docs/systems/accounts.md › Client, ADR 0408), kept under its own
 * key: the garden's key and document are never touched. The token leaves this module only
 * through `token()`, which the API client calls; `status()` and listeners never carry it.
 */

export const ACCOUNT_KEY = 'studysprout:account';
export const ACCOUNT_CORRUPT_PREFIX = 'studysprout:account:corrupt:';
export const ACCOUNT_RECORD_VERSION = 1;

/** `localStorage` or a fake with the same three methods. */
export interface AccountStorage extends StorageLike {
  removeItem(key: string): void;
}

export interface AccountRecord {
  accountId: string;
  deviceId: string;
  token: string;
  /** the account has a sign-in name */
  claimed: boolean;
  username?: string;
}

/** What the UI may know: the record without its token. */
export interface AccountStatus {
  signedIn: boolean;
  accountId: string | null;
  deviceId: string | null;
  claimed: boolean;
  username: string | null;
}

export type ReadResult = { ok: true; record: AccountRecord | null } | { ok: false; reason: string };

const SIGNED_OUT: AccountStatus = { signedIn: false, accountId: null, deviceId: null, claimed: false, username: null };
const LIMIT = 1024;
const text = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= LIMIT;

/**
 * Reads a stored value. Absent is signed out (`record: null`); a record without `version` is the
 * first shape and is accepted; a newer version, bad JSON or a bad field is `ok: false`. Never throws.
 */
export function readAccountRecord(raw: string | null): ReadResult {
  if (raw === null) return { ok: true, record: null };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return { ok: false, reason: 'not-a-record' };
  const o = v as Record<string, unknown>;
  if (o.version !== undefined && o.version !== ACCOUNT_RECORD_VERSION) return { ok: false, reason: 'unsupported-version' };
  if (!text(o.accountId) || !text(o.deviceId) || !text(o.token)) return { ok: false, reason: 'bad-ids' };
  if (typeof o.claimed !== 'boolean') return { ok: false, reason: 'bad-claimed' };
  if (o.username !== undefined && !text(o.username)) return { ok: false, reason: 'bad-username' };
  const record: AccountRecord = { accountId: o.accountId, deviceId: o.deviceId, token: o.token, claimed: o.claimed };
  if (o.username !== undefined) record.username = o.username;
  return { ok: true, record };
}

export interface AccountStoreOptions {
  clock: Clock;
  /** a stored record was unreadable and was kept under `backupKey` */
  onRecovered?: (info: { reason: string; backupKey: string | null }) => void;
  onError?: (error: unknown) => void;
}

export interface AccountStore {
  /** this device's record is signed in */
  status(): AccountStatus;
  /** the bearer token, for the API client only */
  token(): string | null;
  set(record: AccountRecord): void;
  /** change fields of the signed-in record; no-op when signed out */
  update(patch: Partial<Pick<AccountRecord, 'claimed' | 'username'>>): void;
  clear(): void;
  /** read the key again (another tab wrote it) and tell listeners when the status changed */
  reload(): void;
  /** listeners get the status, never the token; returns the unsubscribe */
  subscribe(fn: (status: AccountStatus) => void): () => void;
}

function statusOf(record: AccountRecord | null): AccountStatus {
  if (record === null) return SIGNED_OUT;
  return { signedIn: true, accountId: record.accountId, deviceId: record.deviceId, claimed: record.claimed, username: record.username ?? null };
}

const same = (a: AccountStatus, b: AccountStatus): boolean =>
  a.signedIn === b.signedIn && a.accountId === b.accountId && a.deviceId === b.deviceId && a.claimed === b.claimed && a.username === b.username;

/** With `storage` null (blocked storage) the record lives in memory for this page only. */
export function createAccountStore(storage: AccountStorage | null, options: AccountStoreOptions): AccountStore {
  const listeners = new Set<(status: AccountStatus) => void>();
  let record: AccountRecord | null = null;
  let status = SIGNED_OUT;

  const fail = (error: unknown): void => options.onError?.(error);

  function load(): AccountRecord | null {
    if (!storage) return record;
    let raw: string | null;
    try {
      raw = storage.getItem(ACCOUNT_KEY);
    } catch (error) {
      fail(error);
      return record;
    }
    const read = readAccountRecord(raw);
    if (read.ok) return read.record;
    let backupKey: string | null = `${ACCOUNT_CORRUPT_PREFIX}${options.clock.now()}`;
    try {
      storage.setItem(backupKey, raw as string);
      storage.removeItem(ACCOUNT_KEY);
    } catch (error) {
      backupKey = null;
      fail(error);
    }
    options.onRecovered?.({ reason: read.reason, backupKey });
    return null;
  }

  function publish(): void {
    const next = statusOf(record);
    if (same(status, next)) return;
    status = next;
    for (const fn of [...listeners]) fn(status);
  }

  function save(): void {
    if (!storage) return;
    try {
      if (record === null) storage.removeItem(ACCOUNT_KEY);
      else storage.setItem(ACCOUNT_KEY, JSON.stringify({ version: ACCOUNT_RECORD_VERSION, ...record }));
    } catch (error) {
      fail(error);
    }
  }

  record = load();
  status = statusOf(record);

  return {
    status: () => status,
    token: () => record?.token ?? null,
    set(next) {
      record = { ...next };
      save();
      publish();
    },
    update(patch) {
      if (record === null) return;
      record = { ...record, ...patch };
      save();
      publish();
    },
    clear() {
      record = null;
      save();
      publish();
    },
    reload() {
      record = load();
      publish();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
