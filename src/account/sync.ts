import type { Clock } from '../core/clock';
import { keepBackup, type BackupStorage } from '../core/backup';
import { deepEqual, mergeGardens, MergeOverflowError, withoutDeviceLocal, type MergeNote, type MergeWorld } from '../core/merge';
import { parseGarden, saveState, STORAGE_KEY } from '../core/persistence';
import { DEFAULT_SCENERY } from '../core/sceneries';
import { inProgressSessions, STATE_VERSION, type GardenState, type Store } from '../core/state';
import type { AccountStore } from './account-store';
import type { Api, ApiFailure } from './api';
import { readGardenDoc, readSyncMeta, type SyncMeta, type SyncMetaStore } from './sync-meta';
import { readSaved } from './wire';

/**
 * The sync engine (docs/systems/sync.md › The engine, ADR 0409): keeps this device's garden and the
 * server's copy in step. The local document stays the working copy; the engine pulls, merges with
 * `mergeGardens`, applies with `sync/apply` and pushes with compare-and-swap.
 */

export const SYNC_LOCK = 'studysprout-sync';
export { backupKeys, BACKUP_PREFIX, BACKUPS_KEPT, keepBackup } from '../core/backup';
export const CHANGE_DELAY_MS = 5_000;
/** A page that just sits open. Changes, opening and coming back sync at once; each sync wakes the database (ADR 0420). */
export const PERIOD_MS = 30 * 60_000;
export const BACKOFF_FIRST_MS = 5_000;
export const BACKOFF_MAX_MS = 5 * 60_000;
/** The longest wait after a `429`, whatever the server asks: budgets can free up long before their day ends (ADR 0423). */
export const LIMITED_MAX_MS = 15 * 60_000;
/** A touch asks the server again when the last sync is older than this. */
export const TOUCH_AFTER_MS = 5 * 60_000;
export const KEEPALIVE_MAX_BYTES = 60 * 1024;
/** pushes after a lost race (`412`) before backing off */
export const MAX_RETRIES = 3;

export type OfflineReason = 'network' | 'timeout' | 'server' | 'bad-answer';
export type ErrorReason = 'overflow' | 'conflict' | 'server-outdated' | 'rate-limited' | 'too-large' | 'rejected' | 'bad-remote';
export type PauseReason = 'signed-out' | 'device-removed' | 'client-outdated' | 'replaced' | 'unlinked';

/** What the UI may show. No token and no document. */
export type SyncStatus = {
  /** this tab holds the sync lock (only that tab talks to the server) */
  leader: boolean;
  lastSyncedAt: number | null;
  /** when the next try is due after a failure */
  nextAttemptAt: number | null;
  /** when the tries that fail now began, or null */
  failingSince: number | null;
  /** local changes the server may not have yet (device-local fields count until a sync clears it) */
  unsynced: boolean;
  /** the server's `Date` minus this device's clock, ms; null until read */
  skewMs: number | null;
  /** what the last applied merge did (docs/systems/sync.md › Notes) */
  notes: readonly MergeNote[];
} & (
  | { state: 'idle' | 'syncing'; reason: null }
  | { state: 'offline'; reason: OfflineReason }
  | { state: 'error'; reason: ErrorReason }
  | { state: 'paused'; reason: PauseReason }
);

/** The steps between which a crash is tested (docs/systems/sync.md › Crash safety). */
export type SyncStep = 'pulled' | 'applied' | 'based' | 'pushed';

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** `navigator.locks`, or a stand-in. */
export interface Locks {
  request(name: string, fn: () => Promise<void>): Promise<unknown>;
}

/** `localStorage`: the garden (saved before the base moves) and the backups. */
export type SyncStorage = BackupStorage;

export interface SyncDeps {
  store: Store;
  clock: Clock;
  api: Api;
  accounts: AccountStore;
  meta: SyncMetaStore | Promise<SyncMetaStore>;
  world: MergeWorld;
  storage: SyncStorage | null;
  /** the API origin, for the `pagehide` push */
  apiBase: string;
  timers?: Timers;
  /** null: no Web Locks (every tab syncs; compare-and-swap keeps that safe) */
  locks?: Locks | null;
  visible?: () => boolean;
  /** the `pagehide` push's `fetch` (default: the global one) */
  send?: typeof fetch;
  /** tests only: awaited between steps, so a test can stop the engine there */
  step?: (step: SyncStep) => void | Promise<void>;
}

export type LinkChoice = 'combine' | 'remote' | 'local';

export interface SyncEngine {
  /** takes the lock (or waits for it) and syncs once it holds it */
  start(): void;
  stop(): void;
  status(): SyncStatus;
  subscribe(fn: (status: SyncStatus) => void): () => void;
  /** sync now (also during a backoff); resolves with the status once done */
  sync(): Promise<SyncStatus>;
  /**
   * U11's way out of `unlinked` and `replaced`: `combine` merges this garden into the account's
   * (no common base), `remote` keeps a backup of this one and takes the account's, `local` keeps a
   * backup of the account's and puts this one in its place.
   */
  link(choice: LinkChoice): Promise<SyncStatus>;
  /** resolves when no sync is running */
  whenIdle(): Promise<void>;
  onVisible(): void;
  /** a tap, a key or the window's focus on a page that may have sat open */
  onTouch(): void;
  onOnline(): void;
  /** another tab saved (`storage` event) */
  onStorage(key: string | null, newValue: string | null): void;
  /** the page is hidden (a phone locked, another app): sends what waits, as it may never come back */
  onHide(): void;
  /** tries the `keepalive` push; true when one was sent */
  onPageHide(): boolean;
  /** the `Date` header of an API answer */
  noteServerDate(header: string | null): void;
}

// ---------------------------------------------------------------------------------------------
// Pure helpers (exported for tests and U11)
// ---------------------------------------------------------------------------------------------

/** Equal apart from the device-local fields (ADR 0404). */
export const sameShared = (a: GardenState, b: GardenState): boolean => deepEqual(withoutDeviceLocal(a), withoutDeviceLocal(b));

/** What leaves the device: the device-local fields are set to neutral defaults. */
export function forServer(state: GardenState): GardenState {
  return { ...state, scenery: DEFAULT_SCENERY, settings: { ...state.settings, notifications: 'unasked' } };
}

/** `remote` with this device's own device-local fields. */
export function withDeviceLocal(remote: GardenState, local: GardenState): GardenState {
  return { ...remote, scenery: local.scenery, settings: { ...remote.settings, notifications: local.settings.notifications } };
}

/**
 * The local garden was replaced (an import or a reset) since `base`: a later `createdAt`, or a log
 * entry or pressed flower of `base` missing (both lists only grow, on every device).
 */
export function replacedSince(base: GardenState, local: GardenState): boolean {
  if (local.createdAt > base.createdAt) return true;
  const log = new Set(local.log.map((e) => e.id));
  if (base.log.some((e) => !log.has(e.id))) return true;
  const pressed = new Set(local.pressed.map((f) => f.id));
  return base.pressed.some((f) => !pressed.has(f.id));
}

const pressedAs = (ids: ReadonlySet<string>, plantId: string): boolean =>
  ids.has(plantId) || [...ids].some((id) => id.startsWith(`${plantId}-`));

/** Ids the garden ended: log entries, finished plants and pressed flowers. */
const endedIds = (g: GardenState): Set<string> => new Set([...g.log.map((e) => e.id), ...g.plants.map((p) => p.id), ...g.pressed.map((f) => f.id)]);

/**
 * A base for adopting another tab's document: plants and sessions that `incoming` neither holds
 * nor ended are taken out, so the merge never reads their absence as a removal (ADR 0409).
 */
export function trustedBase(base: GardenState | null, incoming: GardenState): GardenState | null {
  if (base === null) return null;
  const plants = new Set(incoming.plants.map((p) => p.id));
  const pressed = new Set(incoming.pressed.map((f) => f.id));
  const live = new Set(inProgressSessions(incoming).map((s) => s.id));
  const ended = endedIds(incoming);
  const keepSession = (id: string): boolean => live.has(id) || ended.has(id);
  return {
    ...base,
    plants: base.plants.filter((p) => plants.has(p.id) || pressedAs(pressed, p.id)),
    session: base.session && keepSession(base.session.id) ? base.session : null,
    waiting: base.waiting.filter((s) => keepSession(s.id)),
  };
}

/** The merge changes sessions in progress or removes plants: keep a backup first (plan §5.3). */
export function risky(local: GardenState, next: GardenState): boolean {
  const kept = new Set(next.plants.map((p) => p.id));
  return local.plants.some((p) => !kept.has(p.id)) || !deepEqual(inProgressSessions(local), inProgressSessions(next));
}

/** A plant or a session in progress of `local` would be gone without a trace in `next`. */
export function losesWork(local: GardenState, next: GardenState): boolean {
  const plants = new Set(next.plants.map((p) => p.id));
  const pressed = new Set(next.pressed.map((f) => f.id));
  if (local.plants.some((p) => !plants.has(p.id) && !pressedAs(pressed, p.id))) return true;
  const live = new Set(inProgressSessions(next).map((s) => s.id));
  const ended = endedIds(next);
  return inProgressSessions(local).some((s) => !live.has(s.id) && !ended.has(s.id));
}

/** Wraps `fetch` to hand each answer's `Date` header to `onDate` (the clock skew). */
export function observeServerDate(fetchFn: typeof fetch, onDate: (header: string | null) => void): typeof fetch {
  return async (input, init) => {
    const res = await fetchFn(input, init);
    onDate(res.headers.get('date'));
    return res;
  };
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** Paused for something only a person (or a reload) can change: triggers do not run. */
const BLOCKING: ReadonlySet<PauseReason> = new Set(['signed-out', 'device-removed', 'client-outdated', 'unlinked']);

class Stop {
  constructor(readonly status: SyncStatus) {}
}

// ---------------------------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------------------------

export function createSyncEngine(deps: SyncDeps): SyncEngine {
  const { store, clock, api, accounts, world, storage } = deps;
  const timers = deps.timers ?? realTimers;
  const visible = deps.visible ?? (() => true);
  let metaStore: SyncMetaStore | null = null;
  const metaReady = Promise.resolve(deps.meta).then((m) => void (metaStore = m));

  let current: SyncStatus = { state: 'idle', reason: null, leader: false, lastSyncedAt: null, nextAttemptAt: null, failingSince: null, unsynced: false, skewMs: null, notes: [] };
  const listeners = new Set<(s: SyncStatus) => void>();
  let started = false;
  let stopped = false;
  let leader = false;
  let releaseLock: (() => void) | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  let timer: unknown = null;
  let timerAt: number | null = null;
  let failures = 0;
  let backoffUntil: number | null = null;
  /** when the server last answered a sync in this page */
  let checkedAt = -Infinity;
  /** a server merge is being dispatched: not a change to sync */
  let applyingRemote = false;
  let pendingLink: LinkChoice | null = null;
  /** the leader's last known record, for the synchronous `pagehide` push */
  let lastMeta: SyncMeta | null = null;
  /** the document in storage this tab last wrote or took in, and its raw text (the base of the next merge with another tab) */
  let tabBase: GardenState | null = null;
  let tabRaw: string | null = null;
  let tabWriting = false;
  let tabQueued = false;
  const unsubscribers: Array<() => void> = [];

  const publish = (patch: Partial<SyncStatus>): SyncStatus => {
    const next = { ...current, ...patch } as SyncStatus;
    const same = (Object.keys(next) as Array<keyof SyncStatus>).every((k) => next[k] === current[k]);
    current = next;
    if (!same) for (const fn of [...listeners]) fn(current);
    return current;
  };
  const blocked = (): boolean => current.state === 'paused' && BLOCKING.has(current.reason);

  // --- scheduling -------------------------------------------------------------------------------

  function clearTimer(): void {
    if (timer !== null) timers.clear(timer);
    timer = null;
    timerAt = null;
  }

  /** Runs a sync after `ms`, unless one is already due sooner; `force` replaces it (backoff). */
  function schedule(ms: number, force = false): void {
    if (stopped || !leader) return;
    const at = clock.now() + ms;
    if (!force && timerAt !== null && timerAt <= at) return;
    clearTimer();
    timerAt = at;
    timer = timers.set(() => {
      timer = null;
      timerAt = null;
      trigger();
    }, ms);
  }

  const backingOff = (): boolean => backoffUntil !== null && clock.now() < backoffUntil;

  /** A trigger: change, timer, visible, online, boot. Never during a block. */
  function trigger(): void {
    if (stopped || !leader || blocked()) return;
    if (running) {
      again = true;
      return;
    }
    void runSerial();
  }

  function runSerial(): Promise<void> {
    const task = (running ?? Promise.resolve())
      .then(() => run())
      .catch((error: unknown) => {
        if (!(error instanceof Stop)) throw error;
      })
      .finally(() => {
        if (running === task) running = null;
        if (again && !stopped) {
          again = false;
          trigger();
        }
      });
    running = task;
    return task;
  }

  function succeed(lastSyncedAt: number | null): void {
    failures = 0;
    backoffUntil = null;
    checkedAt = clock.now();
    publish({ state: 'idle', reason: null, nextAttemptAt: null, failingSince: null, ...(lastSyncedAt === null ? {} : { lastSyncedAt }) });
    if (visible()) schedule(PERIOD_MS);
  }

  /** Backs off 5 s, 10 s, 20 s … 5 min, or `waitMs` when that is longer. */
  function failed(patch: Pick<SyncStatus, 'state' | 'reason'>, waitMs?: number): Stop {
    failures++;
    const step = Math.min(BACKOFF_MAX_MS, BACKOFF_FIRST_MS * 2 ** (failures - 1));
    const delay = Math.max(step, waitMs ?? 0);
    backoffUntil = clock.now() + delay;
    schedule(delay, true);
    return new Stop(publish({ ...patch, nextAttemptAt: backoffUntil, failingSince: current.failingSince ?? clock.now() } as Partial<SyncStatus>));
  }

  function paused(reason: PauseReason): Stop {
    if (BLOCKING.has(reason)) clearTimer();
    return new Stop(publish({ state: 'paused', reason, nextAttemptAt: null, failingSince: null }));
  }

  function failure(result: ApiFailure): Stop {
    if (result.kind === 'unreachable') return failed({ state: 'offline', reason: result.reason });
    if (result.kind === 'outdated') return result.side === 'client' ? paused('client-outdated') : failed({ state: 'error', reason: 'server-outdated' });
    if (result.code === 'unknown_device' || (result.code === 'unauthorized' && result.status !== 0)) {
      accounts.clear(); // the server no longer knows this token; the garden stays on the device
      return paused('device-removed');
    }
    if (result.code === 'unauthorized') return paused('signed-out');
    if (result.code === 'too_many_requests') return failed({ state: 'error', reason: 'rate-limited' }, Math.min(LIMITED_MAX_MS, (result.retryAfterSeconds ?? 0) * 1000));
    if (result.code === 'payload_too_large') return failed({ state: 'error', reason: 'too-large' }, PERIOD_MS);
    return failed({ state: 'error', reason: 'rejected' });
  }

  // --- local writes -----------------------------------------------------------------------------

  /** Puts `next` into the store and on disk, keeping a backup first when it is risky. */
  function applyLocal(local: GardenState, next: GardenState, notes: readonly MergeNote[], backup: boolean): void {
    if (next === local || deepEqual(next, local)) return;
    if (backup && storage) keepBackup(storage, local, clock.now());
    applyingRemote = true;
    try {
      store.dispatch({ type: 'sync/apply', state: next });
    } finally {
      applyingRemote = false;
    }
    if (storage) {
      saveState(storage, store.get()); // on disk before the base moves (crash-safe order)
      noteWritten();
    }
    publish({ notes });
  }

  async function saveMeta(meta: SyncMeta): Promise<void> {
    lastMeta = meta;
    try {
      await (metaStore as SyncMetaStore).save(meta);
    } catch {
      metaStore = { durable: false, load: async () => lastMeta, save: async () => undefined, remove: async () => undefined };
    }
  }

  async function loadMeta(accountId: string): Promise<SyncMeta | null> {
    let raw: unknown = null;
    try {
      raw = await (metaStore as SyncMetaStore).load(accountId);
    } catch {
      raw = lastMeta?.accountId === accountId ? lastMeta : null;
    }
    return readSyncMeta(raw, clock.now());
  }

  // --- one sync ---------------------------------------------------------------------------------

  async function run(): Promise<void> {
    const who = accounts.status();
    if (!who.signedIn || who.accountId === null) throw paused(current.reason === 'device-removed' ? 'device-removed' : 'signed-out');
    const accountId = who.accountId;
    const choice = pendingLink;
    pendingLink = null;
    await metaReady;
    publish({ state: 'syncing', reason: null });
    const same = (): void => {
      if (stopped) throw new Stop(current);
      if (accounts.status().accountId !== accountId) {
        again = true; // signed out or into another account meanwhile: start over
        throw new Stop(publish({ state: 'idle', reason: null }));
      }
    };

    let meta = await loadMeta(accountId);
    same();
    lastMeta = meta;
    if (current.lastSyncedAt === null && meta?.lastSyncedAt) publish({ lastSyncedAt: meta.lastSyncedAt });
    if (choice === null && meta?.base && replacedSince(meta.base, store.get())) throw paused('replaced');

    const pulled = await api.getGarden(meta?.revision ?? undefined);
    same();
    let remote: GardenState | null = null;
    let revision: number | null = null;
    if (pulled.kind === 'ok' && !pulled.value.changed) {
      remote = meta?.base ?? null;
      revision = meta?.revision ?? null;
    } else if (pulled.kind === 'ok' && pulled.value.changed) {
      const got = pulled.value;
      if (got.schemaVersion > STATE_VERSION) throw paused('client-outdated');
      remote = readGardenDoc(got.doc, clock.now());
      if (remote === null) throw failed({ state: 'error', reason: 'bad-remote' });
      revision = got.revision;
      // our last push landed but its answer was lost: the server holds exactly it
      if (meta?.pushed && sameShared(remote, meta.pushed)) meta = { ...meta, base: remote, revision };
    } else if (pulled.kind !== 'ok' && !(pulled.kind === 'error' && pulled.code === 'no_garden')) throw failure(pulled);
    await deps.step?.('pulled');
    same();

    let base = choice === 'combine' ? null : (meta?.base ?? null);
    let baseRevision = meta?.revision ?? null;
    const lastSyncedAt = meta?.lastSyncedAt ?? null;
    if (choice === 'remote' && remote !== null) {
      takeIn();
      const local = store.get();
      applyLocal(local, withDeviceLocal(remote, local), [], true);
      base = remote;
    }
    if (choice === 'local' && remote !== null && storage) keepBackup(storage, withDeviceLocal(remote, store.get()), clock.now());
    if (choice === null && remote !== null && meta?.base && replacedSince(meta.base, remote)) {
      // another device put a garden in place of the account's (`link('local')`): take it if this
      // one has nothing unsent, else wait for a person (ADR 0409, 2026-12-08)
      takeIn();
      const local = store.get();
      if (!sameShared(local, meta.base)) throw paused('replaced');
      applyLocal(local, withDeviceLocal(remote, local), [], true);
      base = remote;
    }

    for (let attempt = 0; ; attempt++) {
      takeIn(); // another tab may have saved since this tab last looked
      const local = store.get();
      let next = local;
      let push = true;
      if (remote !== null && choice === 'local') {
        base = remote; // this garden goes in place of the account's, as it is
        baseRevision = revision;
      } else if (remote !== null) {
        if (base === null && choice !== 'combine' && remote.createdAt !== local.createdAt) throw paused('unlinked');
        let merged;
        try {
          merged = mergeGardens(base, local, remote, world);
        } catch (error) {
          if (error instanceof MergeOverflowError) throw failed({ state: 'error', reason: 'overflow' });
          throw failed({ state: 'error', reason: 'bad-remote' });
        }
        next = merged.state;
        push = merged.changed.remote;
        applyLocal(local, next, merged.notes, choice !== null || risky(local, next));
        base = remote;
        baseRevision = revision;
      }
      await deps.step?.('applied');
      same();

      const outgoing = push ? forServer(next) : null;
      if (outgoing === null && meta && meta.revision === baseRevision && meta.base === base && meta.pushed === null) {
        publish({ unsynced: !sameShared(store.get(), base as GardenState) });
        return succeed(clock.now());
      }
      await saveMeta({ accountId, revision: baseRevision, base, pushed: outgoing, lastSyncedAt: outgoing ? lastSyncedAt : clock.now() });
      await deps.step?.('based');
      same();
      if (outgoing === null) {
        publish({ unsynced: !sameShared(store.get(), base as GardenState) });
        return succeed(clock.now());
      }

      const put = await api.putGarden(remote === null ? '*' : (baseRevision as number), outgoing);
      same();
      await deps.step?.('pushed');
      same();
      if (put.kind === 'ok') {
        await saveMeta({ accountId, revision: put.value.revision, base: outgoing, pushed: null, lastSyncedAt: clock.now() });
        publish({ unsynced: !sameShared(store.get(), outgoing) });
        if (put.value.clientOutdated) throw paused('client-outdated');
        return succeed(clock.now());
      }
      if (put.kind !== 'error' || put.code !== 'precondition_failed') throw failure(put);
      if (attempt >= MAX_RETRIES) throw failed({ state: 'error', reason: 'conflict' });
      const now = put.current;
      if (now === null || now.revision === null) {
        remote = null; // the garden is gone: write it again with `*`
        revision = null;
        continue;
      }
      if (now.schemaVersion !== null && now.schemaVersion > STATE_VERSION) throw paused('client-outdated');
      remote = readGardenDoc(now.doc, clock.now());
      if (remote === null) throw failed({ state: 'error', reason: 'bad-remote' });
      revision = now.revision;
    }
  }

  // --- tabs ------------------------------------------------------------------------------------

  /** Remembers the document now in storage as the one this tab holds (its base for the next merge). */
  function noteWritten(): void {
    tabRaw = storage?.getItem(STORAGE_KEY) ?? null;
    tabBase = store.get();
  }

  /** Dispatches `next` as an outside change and tells `subscribe` it is not a local edit to write. */
  function applyFromTab(next: GardenState): void {
    tabWriting = true;
    try {
      store.dispatch({ type: 'sync/apply', state: next });
    } finally {
      tabWriting = false;
    }
  }

  /**
   * Takes in what another tab wrote (ADR 0409, tab rule). `storage` holds the newest document, so
   * this reads it, not the event's value. A write by this tab or one already taken in is skipped.
   */
  function takeIn(atStart = false): void {
    if (!storage) return;
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null || raw === tabRaw) return;
    const parsed = parseGarden(raw, { now: clock.now() });
    if (!parsed.ok) return;
    const incoming = parsed.value.state;
    const local = store.get();
    if (!sameShared(incoming, local) && incoming.createdAt !== local.createdAt && atStart) return; // this tab may have reset itself; its next save decides
    let next = local;
    if (!sameShared(incoming, local)) {
      if (incoming.createdAt !== local.createdAt) next = withDeviceLocal(incoming, local); // the other tab replaced the garden
      else {
        try {
          next = mergeGardens(trustedBase(tabBase, incoming), local, incoming, world).state;
        } catch {
          return; // over nine in progress: keep this tab's copy
        }
      }
    }
    tabRaw = raw;
    tabBase = incoming;
    if (next !== local && !deepEqual(next, local)) {
      if (losesWork(local, next)) keepBackup(storage, local, clock.now());
      applyFromTab(next);
    }
    if (!sameShared(next, incoming) && saveState(storage, store.get()).ok) noteWritten(); // this tab was ahead: put the merge in storage
  }

  /** After this tab's own change: merge what another tab wrote meanwhile, then write at once.
   *  Every write follows a read of the newest document, so the writes form one line. */
  function writeThrough(): void {
    if (!storage || stopped) return;
    takeIn();
    if (saveState(storage, store.get()).ok) noteWritten();
  }

  // --- the public face ----------------------------------------------------------------------------

  /** Waiting because the server asked for it, not because it was out of reach. */
  const askedToWait = (): boolean => backingOff() && current.state === 'error';

  function becomeLeader(): void {
    if (stopped) return;
    leader = true;
    publish({ leader: true });
    trigger(); // the boot sync: start() runs once the garden has painted
  }

  return {
    start() {
      if (started) return;
      started = true;
      unsubscribers.push(
        store.subscribe(() => {
          if (applyingRemote) return; // a server merge; another tab's is a change to push
          publish({ unsynced: true });
          if (!backingOff()) schedule(CHANGE_DELAY_MS);
          if (tabWriting || tabQueued || !storage) return;
          tabQueued = true;
          queueMicrotask(() => {
            tabQueued = false;
            writeThrough();
          });
        }),
        accounts.subscribe((who) => {
          if (who.signedIn && current.state === 'paused' && (current.reason === 'signed-out' || current.reason === 'device-removed')) {
            publish({ state: 'idle', reason: null });
            trigger();
          } else if (!who.signedIn && !(current.state === 'paused' && current.reason === 'device-removed')) {
            publish({ state: 'paused', reason: 'signed-out', nextAttemptAt: null });
          }
        }),
      );
      takeIn(true);
      if (deps.locks) {
        void deps.locks
          .request(SYNC_LOCK, () => new Promise<void>((release) => {
            if (stopped) return release(); // closed while waiting for the lock: pass it on
            releaseLock = release;
            becomeLeader();
          }))
          .catch(() => becomeLeader());
      } else becomeLeader();
    },
    stop() {
      stopped = true;
      clearTimer();
      for (const off of unsubscribers.splice(0)) off();
      releaseLock?.();
      leader = false;
      publish({ leader: false });
    },
    status: () => current,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    async sync() {
      if (!leader || stopped || (current.state === 'paused' && current.reason === 'client-outdated')) return current;
      await runSerial();
      return current;
    },
    async link(choice) {
      if (!leader || stopped) return current;
      pendingLink = choice;
      await runSerial();
      return current;
    },
    async whenIdle() {
      while (running) await running;
    },
    onVisible() {
      if (visible() && !backingOff()) trigger();
    },
    onTouch() {
      if (visible() && !running && !backingOff() && clock.now() - checkedAt >= TOUCH_AFTER_MS) trigger();
    },
    onOnline() {
      failures = 0;
      backoffUntil = null;
      if (current.state === 'offline') publish({ nextAttemptAt: null });
      trigger();
    },
    onStorage(key, newValue) {
      if (stopped || key !== STORAGE_KEY || newValue === null) return;
      takeIn();
    },
    onHide() {
      if (askedToWait() || this.onPageHide()) return;
      if (current.unsynced && !backingOff()) trigger(); // too big for keepalive: a hidden page often has the seconds it takes
    },
    onPageHide() {
      const meta = lastMeta;
      const who = accounts.status();
      const token = accounts.token();
      if (!leader || stopped || running || current.state === 'paused' || !who.signedIn || token === null) return false;
      if (meta === null || meta.accountId !== who.accountId || meta.base === null || meta.revision === null) return false;
      const local = store.get();
      if (sameShared(local, meta.base) || replacedSince(meta.base, local)) return false;
      const doc = forServer(local);
      const body = JSON.stringify({ schemaVersion: STATE_VERSION, doc });
      if (new TextEncoder().encode(body).length >= KEEPALIVE_MAX_BYTES) return false; // the next open pushes
      const send = deps.send ?? globalThis.fetch.bind(globalThis);
      const accountId = meta.accountId;
      let sent: Promise<Response>;
      try {
        sent = send(`${deps.apiBase}/v1/garden`, {
          method: 'PUT',
          keepalive: true,
          headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${token}`, 'if-match': `"${meta.revision}"` },
          body,
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        });
      } catch {
        return false;
      }
      // the page may live on (back/forward cache): then the answer moves the base like any push
      const task: Promise<void> = sent
        .then(async (res) => {
          const saved = res.ok ? readSaved(await res.json()) : null;
          if (saved && accounts.status().accountId === accountId) {
            await saveMeta({ accountId, revision: saved.revision, base: doc, pushed: null, lastSyncedAt: clock.now() });
            publish({ lastSyncedAt: clock.now(), unsynced: !sameShared(store.get(), doc) });
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (running === task) running = null;
        });
      running = task;
      return true;
    },
    noteServerDate(header) {
      const at = header === null ? Number.NaN : Date.parse(header);
      if (Number.isFinite(at)) publish({ skewMs: at - clock.now() });
    },
  };
}
