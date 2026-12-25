import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { authApp } from '../../server/src/auth/test-app';
import type { Db } from '../../server/src/db';
import { openTestDb } from '../../server/src/test/helpers';
import { createDefaultState } from '../core/state';
import { createAccountStore } from './account-store';
import { createApi } from './api';
import { installAccountDebug, type AccountDebug } from './debug';
import type { SyncEngine, SyncStatus } from './sync';
import { injectFetch, TEST_API } from './testing';

let db: Db;
let app: FastifyInstance;
beforeAll(async () => {
  db = await openTestDb();
  ({ app } = await authApp(db, 'debug'));
}, 60_000);
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('sprout.account', () => {
  it('drives the account and the garden without ever showing the token', async () => {
    const store = createAccountStore(null, { clock: { now: () => 0 } });
    const api = createApi({ base: TEST_API, token: store.token, fetch: injectFetch(app) });
    const sprout: Record<string, unknown> = {};
    vi.stubGlobal('window', { sprout });
    installAccountDebug({ api, accounts: store, getState: () => createDefaultState(Date.UTC(2026, 11, 8)), apiBase: TEST_API });
    const account = sprout.account as AccountDebug;

    expect(account.status()).toEqual({ signedIn: false, accountId: null, deviceId: null, claimed: false, username: null, hasToken: false, apiBase: TEST_API });

    const seen: unknown[] = [];
    const created = await account.create();
    seen.push(created);
    expect(created.kind).toBe('ok');
    const token = store.token() as string;
    expect(token).toHaveLength(43);
    expect(account.status()).toMatchObject({ signedIn: true, claimed: false, hasToken: true });

    const claimed = await account.claim('debug.hook', 'three quiet cranes');
    seen.push(claimed);
    expect(account.status()).toMatchObject({ claimed: true, username: 'debug.hook' });
    expect((await account.me()).kind).toBe('ok');

    expect(await account.pullGarden()).toMatchObject({ kind: 'error', code: 'no_garden' });
    expect(await account.pushGarden()).toMatchObject({ kind: 'ok', value: { revision: 1 } });
    expect(await account.pushGarden()).toMatchObject({ kind: 'ok', value: { revision: 2 } });
    expect(await account.pullGarden()).toMatchObject({ kind: 'ok', value: { changed: true, revision: 2 } });
    expect(await account.pushGarden(1)).toMatchObject({ kind: 'error', code: 'precondition_failed' });

    const second = await account.signIn('debug.hook', 'three quiet cranes', 'Firefox on Linux');
    seen.push(second);
    expect(second).toMatchObject({ kind: 'ok', value: { username: 'debug.hook' } });
    expect(await account.signIn('debug.hook', 'wrong wrong wrong')).toMatchObject({ kind: 'error', code: 'bad_credentials' });

    expect(await account.signOut()).toMatchObject({ kind: 'ok' });
    expect(account.status()).toMatchObject({ signedIn: false, hasToken: false });

    expect(JSON.stringify(seen)).not.toContain(token);
    expect(JSON.stringify(account.status())).not.toContain(token);
  }, 60_000);

  it('keeps the token when the server cannot be reached while signing out', async () => {
    const store = createAccountStore(null, { clock: { now: () => 0 } });
    store.set({ accountId: 'a', deviceId: 'd', token: 'x'.repeat(43), claimed: false });
    const api = createApi({ base: TEST_API, token: store.token, fetch: async () => Promise.reject(new TypeError('offline')) });
    const sprout: Record<string, unknown> = {};
    vi.stubGlobal('window', { sprout });
    installAccountDebug({ api, accounts: store, getState: () => createDefaultState(0), apiBase: TEST_API });
    expect(await (sprout.account as AccountDebug).signOut()).toMatchObject({ kind: 'unreachable' });
    expect(store.status().signedIn).toBe(true);
  });

  it('sync() and syncStatus() reach the sync engine (null without one)', async () => {
    const store = createAccountStore(null, { clock: { now: () => 0 } });
    const api = createApi({ base: TEST_API, token: store.token });
    const status = { state: 'idle', reason: null, leader: true, lastSyncedAt: 5, nextAttemptAt: null, failingSince: null, unsynced: false, skewMs: null, notes: [] } as SyncStatus;
    const sync = { sync: vi.fn(async () => status), status: () => status } as unknown as SyncEngine;
    const sprout: Record<string, unknown> = {};
    vi.stubGlobal('window', { sprout });
    installAccountDebug({ api, accounts: store, getState: () => createDefaultState(0), apiBase: TEST_API, sync });
    const account = sprout.account as AccountDebug;
    expect(await account.sync()).toBe(status);
    expect(sync.sync).toHaveBeenCalledOnce();
    expect(account.syncStatus()).toBe(status);
    installAccountDebug({ api, accounts: store, getState: () => createDefaultState(0), apiBase: TEST_API });
    expect(await (sprout.account as AccountDebug).sync()).toBeNull();
    expect((sprout.account as AccountDebug).syncStatus()).toBeNull();
  });

  it('devices, password, a new key and deleting: thin calls; settled() and link() reach the engine', async () => {
    const store = createAccountStore(null, { clock: { now: () => 0 } });
    const api = createApi({ base: TEST_API, token: store.token, fetch: injectFetch(app) });
    const status = { state: 'idle', reason: null, leader: true, lastSyncedAt: 5, nextAttemptAt: null, failingSince: null, unsynced: false, skewMs: null, notes: [] } as SyncStatus;
    const sync = { whenIdle: vi.fn(async () => undefined), link: vi.fn(async () => status), status: () => status } as unknown as SyncEngine;
    const sprout: Record<string, unknown> = {};
    vi.stubGlobal('window', { sprout });
    installAccountDebug({ api, accounts: store, getState: () => createDefaultState(0), apiBase: TEST_API, sync });
    const account = sprout.account as AccountDebug;
    expect(await account.settled()).toBe(status);
    expect(sync.whenIdle).toHaveBeenCalledOnce();
    expect(await account.link('combine')).toBe(status);
    expect(sync.link).toHaveBeenCalledWith('combine');

    await account.create('Chrome on Mac');
    await account.claim('debug.more', 'three quiet cranes');
    expect(await account.devices()).toMatchObject({ kind: 'ok', value: [{ name: 'Chrome on Mac', current: true }] });
    expect(await account.changePassword('four quiet cranes now', 'three quiet cranes')).toMatchObject({ kind: 'ok', value: { signedOut: 0 } });
    const key = await account.newGardenKey('four quiet cranes now');
    expect(key).toMatchObject({ kind: 'ok' });
    expect(await account.deleteAccount({ password: 'three quiet cranes' })).toMatchObject({ kind: 'error', code: 'bad_credentials' });
    expect(store.status().signedIn).toBe(true);
    expect(await account.deleteAccount({ password: 'four quiet cranes now' })).toMatchObject({ kind: 'ok' });
    expect(store.status().signedIn).toBe(false);
  }, 60_000);

  it('is not installed outside the dev API', () => {
    const win: { sprout?: unknown } = {};
    vi.stubGlobal('window', win);
    const store = createAccountStore(null, { clock: { now: () => 0 } });
    expect(() => installAccountDebug({ api: createApi({ base: TEST_API, token: store.token }), accounts: store, getState: () => createDefaultState(0), apiBase: '' })).not.toThrow();
    expect(win.sprout).toBeUndefined();
  });
});
