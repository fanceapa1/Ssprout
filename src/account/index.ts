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
import { ACCOUNTS_RELEASED, apiBase } from './flags';
import { takeInviteParam } from './friend-invite';
import { createFriends, SENT_CODES_KEY, type Friends } from './friends';
import { createLifecycle, type Lifecycle } from './lifecycle';
import type { GardenView } from '../render/view-store';
import { offerTipFacts } from '../ui/garden-data';
import { createSyncEngine, observeServerDate, type SyncEngine, type SyncStorage } from './sync';
import { openSyncMeta } from './sync-meta';
import { deviceLabel } from '../ui/account/model';

/**
 * The account layer's entry: its own lazy chunk, imported by `main.ts` only when
 * `accountsOn(location)` (ADR 0408). It makes the store, the client and the sync engine (ADR 0409)
 * and, under `?dev`, the debug hook. It creates no account by itself; signed out, nothing is sent.
 */
export interface AccountLayer {
  api: Api;
  accounts: AccountStore;
  sync: SyncEngine;
  /** "Keep my garden on this device only" (plan §2.1): nothing is created or sent while on (U11 reads it) */
  localOnly(): boolean;
  setLocalOnly(on: boolean): void;
  /** forgets the sync base kept for an account that left this device */
  forget(accountId: string): Promise<void>;
  /** how accounts come to exist and gardens meet (U11) */
  lifecycle: Lifecycle;
  /** the Friends section's store (docs/systems/friends.md › Client) */
  friends: Friends;
}

/** The device's choice to keep its garden off the server; its own key, never in the garden export. */
export const LOCAL_ONLY_KEY = 'studysprout:local-only';

export interface StartDeps {
  store: Store;
  clock: Clock;
  /** the `?dev` API is installed */
  dev: boolean;
  /** the garden on view, for visits (ADR 0418) */
  stage: { view: GardenView; whenReady(): Promise<void>; draw(target: HTMLCanvasElement): boolean };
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

export function start({ store, clock, dev, stage }: StartDeps): AccountLayer {
  const invite = takeInviteParam(location, history); // first: it leaves the address bar at once
  const storage = browserStorage();
  const accounts = createAccountStore(storage, {
    clock,
    onRecovered: (info) => console.warn('[account] unreadable record kept as', info.backupKey, info.reason),
    onError: () => console.warn('[account] storage failed'),
  });
  const base = apiBase(location);
  const fetchFn = globalThis.fetch.bind(globalThis);
  let sync: SyncEngine | null = null;
  // `?dev`'s clock runs or jumps as told: comparing it with the server's says nothing about the device
  const noteDate = (date: string | null): void => (dev ? undefined : sync?.noteServerDate(date));
  const api = createApi({ base, token: accounts.token, fetch: observeServerDate(fetchFn, noteDate) });
  const meta = openSyncMeta(typeof indexedDB === 'undefined' ? null : indexedDB, () => console.warn('[sync] no IndexedDB: the base lasts for this page only'));
  const locks = typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
  const webLocks = locks && { request: (name: string, fn: () => Promise<void>) => locks.request(name, fn) };
  const world = mergeWorld(dev && new URLSearchParams(location.search).has('fixtures'));
  sync = createSyncEngine({
    store,
    clock,
    api,
    accounts,
    meta,
    world,
    storage,
    apiBase: base,
    locks: webLocks,
    visible: () => document.visibilityState === 'visible',
    send: fetchFn,
  });
  const engine = sync;
  const startedAs = accounts.status();
  const friends = createFriends({
    api,
    accounts,
    clock,
    storage,
    invite,
    location,
    released: ACCOUNTS_RELEASED,
    visible: () => document.visibilityState === 'visible',
  });
  addEventListener('storage', (e) => {
    if (e.key === ACCOUNT_KEY || e.key === null) accounts.reload();
    engine.onStorage(e.key, e.newValue);
    if (e.key === SENT_CODES_KEY) friends.onStorage();
  });
  addEventListener('online', () => {
    engine.onOnline();
    lifecycle.onOnline();
    friends.onVisible();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    engine.onVisible();
    lifecycle.onVisible();
    friends.onVisible();
  });
  addEventListener('pagehide', () => void engine.onPageHide());
  let localOnlyMemory = false;
  const deviceName = deviceLabel(navigator.userAgent);
  const layer: AccountLayer = {
    api,
    accounts,
    sync: engine,
    localOnly() {
      try {
        return storage ? storage.getItem(LOCAL_ONLY_KEY) === '1' : localOnlyMemory;
      } catch {
        return localOnlyMemory;
      }
    },
    setLocalOnly(on) {
      localOnlyMemory = on;
      try {
        if (on) storage?.setItem(LOCAL_ONLY_KEY, '1');
        else storage?.removeItem(LOCAL_ONLY_KEY);
      } catch {
        // blocked storage: the choice lasts for this page
      }
      lifecycle.localOnlyChanged(on);
    },
    forget: async (accountId) => {
      try {
        await (await meta).remove(accountId);
      } catch {
        // nothing kept, or no IndexedDB: nothing to forget
      }
    },
    lifecycle: null as unknown as Lifecycle,
    friends,
  };
  const lifecycle = createLifecycle({
    store,
    clock,
    api,
    apiWith: (token) => createApi({ base, token: () => token, fetch: fetchFn }),
    accounts,
    sync: engine,
    storage,
    world,
    localOnly: () => layer.localOnly(),
    setLocalOnly: (on) => layer.setLocalOnly(on),
    forget: (id) => layer.forget(id),
    deviceName,
    locks: webLocks,
  });
  layer.lifecycle = lifecycle;
  offerTipFacts(() => lifecycle.tipFacts());
  if (dev) installAccountDebug({ api, accounts, getState: store.get, apiBase: base, sync: engine, lifecycle, friends });
  engine.start();
  lifecycle.start();
  friends.onVisible(); // the badge
  const deps = {
    ...layer,
    store,
    clock,
    storage,
    deviceName,
    startedAs,
    reload: () => location.reload(),
    copy: async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
    download: (name: string, text: string) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
  // the account button and what plugs into it (docs/research/accounts-ux.md §10)
  void Promise.all([import('../ui/account/attach'), import('../ui/friends'), import('../ui/visit'), import('../ui/visit/driver')]).then(async ([account, friendsUi, visit, { createVisitDriver }]) => {
    const shell = await account.attachAccount(deps);
    friendsUi.attachFriends(shell, deps);
    const ui = shell.host.ctx.deps;
    const driver = createVisitDriver({
      ...stage,
      fetch: (id) => friends.getFriendGarden(id),
      world: {
        hasSpecies: (id) => ui.getSpecies(id) !== undefined,
        hasScenery: (id) => ui.sceneries?.some((s) => s.id === id) === true,
        hasSlot: (sceneryId, slotId) => world.getSlot(sceneryId, slotId) !== undefined,
      },
    });
    const visits = visit.attachVisit(shell, driver);
    if (dev && window.sprout?.account) window.sprout.account.visits = visits;
  });
  return layer;
}
