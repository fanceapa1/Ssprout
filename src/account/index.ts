import type { Clock } from '../core/clock';
import type { MergeWorld } from '../core/merge';
import { slotLookup } from '../core/sceneries';
import type { Store } from '../core/state';
import { withFixtures } from '../dev/fixture-species';
import { allSpecies } from '../plants/registry';
import { getScenery, hasScenery } from '../scenery/registry';
import { createApi, type Api } from './api';
import { ACCOUNT_KEY, createAccountStore, type AccountStorage, type AccountStore } from './account-store';
import { installAccountDebug } from './debug';
import { apiBase } from './flags';
import { createSyncEngine, observeServerDate, type SyncEngine, type SyncStorage } from './sync';
import { openSyncMeta } from './sync-meta';

/**
 * The account layer's entry: its own lazy chunk, imported by `main.ts` only when
 * `accountsOn(location)` (ADR 0408). It makes the store, the client and the sync engine (ADR 0409)
 * and, under `?dev`, the debug hook. It creates no account by itself; signed out, nothing is sent.
 */
export interface AccountLayer {
  api: Api;
  accounts: AccountStore;
  sync: SyncEngine;
}

export interface StartDeps {
  store: Store;
  clock: Clock;
  /** the `?dev` API is installed */
  dev: boolean;
}

function browserStorage(): (AccountStorage & SyncStorage) | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The species and spots the merge re-homes seedlings with: the same the reducer in `main.ts` uses. */
function mergeWorld(fixtures: boolean): MergeWorld {
  const species = fixtures ? withFixtures(allSpecies()) : allSpecies();
  const byId = new Map(species.map((s) => [s.id, s]));
  const slots = slotLookup((id) => (hasScenery(id) ? getScenery(id).geometry.slots : []));
  return { getSpecies: (id) => byId.get(id), getSlot: slots.get, slotsOf: slots.of };
}

export function start({ store, clock, dev }: StartDeps): AccountLayer {
  const storage = browserStorage();
  const accounts = createAccountStore(storage, {
    clock,
    onRecovered: (info) => console.warn('[account] unreadable record kept as', info.backupKey, info.reason),
    onError: () => console.warn('[account] storage failed'),
  });
  const base = apiBase(location);
  const fetchFn = globalThis.fetch.bind(globalThis);
  let sync: SyncEngine | null = null;
  const api = createApi({ base, token: accounts.token, fetch: observeServerDate(fetchFn, (date) => sync?.noteServerDate(date)) });
  const locks = typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
  sync = createSyncEngine({
    store,
    clock,
    api,
    accounts,
    meta: openSyncMeta(typeof indexedDB === 'undefined' ? null : indexedDB, () => console.warn('[sync] no IndexedDB: the base lasts for this page only')),
    world: mergeWorld(dev && new URLSearchParams(location.search).has('fixtures')),
    storage,
    apiBase: base,
    locks: locks && { request: (name, fn) => locks.request(name, fn) },
    visible: () => document.visibilityState === 'visible',
    send: fetchFn,
  });
  const engine = sync;
  addEventListener('storage', (e) => {
    if (e.key === ACCOUNT_KEY || e.key === null) accounts.reload();
    engine.onStorage(e.key, e.newValue);
  });
  addEventListener('online', () => engine.onOnline());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') engine.onVisible();
  });
  addEventListener('pagehide', () => void engine.onPageHide());
  if (dev) installAccountDebug({ api, accounts, getState: store.get, apiBase: base, sync: engine });
  engine.start();
  return { api, accounts, sync: engine };
}
