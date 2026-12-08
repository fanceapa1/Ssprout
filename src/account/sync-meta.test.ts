import { describe, expect, it } from 'vitest';
import fixture from '../core/fixtures/garden-v4-export.json';
import { createDefaultState, STATE_VERSION } from '../core/state';
import { memorySyncMeta, openIndexedDbMeta, openSyncMeta, readSyncMeta, SYNC_DB, type SyncMeta } from './sync-meta';

const NOW = Date.UTC(2026, 11, 8, 9, 0, 0);
const GARDEN = createDefaultState(NOW);

/**
 * A small IndexedDB stand-in: one database of plain object stores, structured-clone copies,
 * requests that succeed in a microtask and transactions that complete after them. Enough for the
 * adapter's contract (open and upgrade, get, put, delete, commit before resolving).
 */
function fakeIndexedDb(options: { failOpen?: boolean } = {}) {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();
  const later = (fn: () => void): void => queueMicrotask(fn);
  const factory = {
    open(name: string) {
      const req: Record<string, unknown> & { result?: unknown; error?: unknown } = {};
      later(() => {
        if (options.failOpen) {
          req.error = new Error('denied');
          (req.onerror as (() => void) | undefined)?.();
          return;
        }
        let stores = databases.get(name);
        const fresh = !stores;
        if (!stores) databases.set(name, (stores = new Map()));
        const db = {
          createObjectStore: (s: string) => void (stores as Map<string, Map<string, unknown>>).set(s, new Map()),
          transaction(storeName: string) {
            const tx: Record<string, unknown> & { error: null } = { error: null };
            let open = 0;
            const done = (): void => {
              if (--open === 0) later(() => (tx.oncomplete as () => void)?.());
            };
            tx.objectStore = () => {
              const data = (stores as Map<string, Map<string, unknown>>).get(storeName) as Map<string, unknown>;
              const request = (op: () => unknown) => {
                const r: Record<string, unknown> = {};
                open++;
                later(() => {
                  r.result = op();
                  (r.onsuccess as (() => void) | undefined)?.();
                  done();
                });
                return r;
              };
              return {
                get: (key: string) => request(() => (data.has(key) ? structuredClone(data.get(key)) : undefined)),
                put: (value: unknown, key: string) => request(() => void data.set(key, structuredClone(value))),
                delete: (key: string) => request(() => void data.delete(key)),
              };
            };
            return tx;
          },
        };
        req.result = db;
        if (fresh) (req.onupgradeneeded as (() => void) | undefined)?.();
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    },
  };
  return { factory: factory as unknown as IDBFactory, databases };
}

const meta = (over: Partial<SyncMeta> = {}): SyncMeta => ({ accountId: 'acc-1', revision: 3, base: GARDEN, pushed: null, lastSyncedAt: NOW, ...over });

describe('sync meta: the base in IndexedDB', () => {
  it('saves, loads and removes one record per account in the studysprout-sync database', async () => {
    const idb = fakeIndexedDb();
    const store = await openIndexedDbMeta(idb.factory);
    expect(store.durable).toBe(true);
    expect(await store.load('acc-1')).toBeNull();
    await store.save(meta());
    await store.save(meta({ accountId: 'acc-2', revision: null, base: null, pushed: GARDEN }));
    expect(await store.load('acc-1')).toEqual(meta());
    expect(idb.databases.get(SYNC_DB)?.get('meta')?.size).toBe(2);
    await store.remove('acc-1');
    expect(await store.load('acc-1')).toBeNull();
    expect(await store.load('acc-2')).toMatchObject({ revision: null, pushed: GARDEN });
    // a second page (tab) opening the same database sees it
    expect(await (await openIndexedDbMeta(idb.factory)).load('acc-2')).toMatchObject({ accountId: 'acc-2' });
  });

  it('falls back to memory when IndexedDB is missing or refuses to open', async () => {
    const reasons: unknown[] = [];
    const none = await openSyncMeta(undefined, (e) => reasons.push(e));
    const refused = await openSyncMeta(fakeIndexedDb({ failOpen: true }).factory, (e) => reasons.push(e));
    expect(none.durable).toBe(false);
    expect(refused.durable).toBe(false);
    expect(reasons.length).toBe(2);
    await refused.save(meta());
    expect(await refused.load('acc-1')).toEqual(meta());
    expect((await openSyncMeta(fakeIndexedDb().factory)).durable).toBe(true);
  });

  it('the memory store copies in and out, as IndexedDB does', async () => {
    const store = memorySyncMeta();
    const m = meta();
    await store.save(m);
    const loaded = await store.load('acc-1');
    expect(loaded).toEqual(m);
    expect(loaded).not.toBe(m);
    expect(loaded?.base).not.toBe(m.base);
  });
});

describe('readSyncMeta', () => {
  it('reads a record and migrates a base saved by an older app', () => {
    const v4 = fixture.state as unknown;
    const read = readSyncMeta({ ...meta(), base: v4, pushed: v4 }, NOW);
    expect(read?.base?.version).toBe(STATE_VERSION);
    expect(read?.pushed?.version).toBe(STATE_VERSION);
    expect(readSyncMeta(meta(), NOW)).toEqual(meta());
    expect(readSyncMeta(meta({ revision: null, base: null }), NOW)).toEqual(meta({ revision: null, base: null }));
  });

  it('drops what it cannot trust: never throws', () => {
    for (const bad of [null, 'x', [], {}, { ...meta(), accountId: '' }, { ...meta(), revision: 0 }, { ...meta(), revision: 1.5 }, { ...meta(), base: { version: 99 } }, { ...meta(), revision: null }, { ...meta(), base: null }]) {
      expect(readSyncMeta(bad, NOW)).toBeNull();
    }
    expect(readSyncMeta({ ...meta(), pushed: { nonsense: true } }, NOW)?.pushed).toBeNull();
    expect(readSyncMeta({ ...meta(), lastSyncedAt: 'yesterday' }, NOW)?.lastSyncedAt).toBeNull();
  });
});
