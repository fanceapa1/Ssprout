import type { Clock } from '../core/clock';
import { mergeGardens, type MergeNote, type MergeWorld } from '../core/merge';
import { exportFileName, exportState } from '../core/persistence';
import { inProgressSessions, type GardenState, type Store } from '../core/state';
import { grownEnoughToName, type TipContext } from '../core/tips';
import type { AccountRecord, AccountStore } from './account-store';
import type { Api } from './api';
import { backupKeys, keepBackup, type Locks, type SyncEngine, type SyncStatus, type SyncStorage, type Timers } from './sync';
import { readGardenDoc } from './sync-meta';

/**
 * How an account comes to exist and what happens when two gardens meet (plan §2.1–2.11, U11;
 * ADRs 0400, 0411, 0414; docs/systems/accounts.md › The lifecycle). Nothing here waits in front
 * of the timer: every call is in the background, and a failure only schedules another try.
 */

/**
 * The silent device account (ADR 0400). `false` makes naming the garden the only way an account is
 * created (plan §8.4 risk 7): the sheet's naming form creates one then.
 */
export const SILENT_ACCOUNTS = true;

/** Set when a finished session asked for an account that does not exist yet (kept across reloads). */
export const WANTED_KEY = 'studysprout:account-wanted';
export const NAME_TIP = 'name-garden';
export const CREATE_LOCK = 'studysprout-account-create';
export const RETRY_FIRST_MS = 5_000;
export const RETRY_MAX_MS = 5 * 60_000;

export type Meeting = 'unlinked' | 'replaced';
export type Choice = 'combine' | 'remote' | 'local' | 'leave';

export interface GardenCounts {
  plants: number;
  pressed: number;
  /** focused minutes, all time */
  minutes: number;
  /** finished sessions, all time */
  sessions: number;
  /** sessions in progress */
  growing: number;
}

export interface Preview {
  meeting: Meeting;
  here: GardenCounts;
  /** the account's garden on the server */
  there: GardenCounts;
  /** both combined, by the real merge (not applied); null when they cannot be combined now */
  together: GardenCounts | null;
  /** what combining would do that a person might notice */
  notes: readonly MergeNote[];
  /** the account's sign-in name, or null for an unnamed one */
  name: string | null;
}

export interface ChoiceResult {
  /** the choice took effect (false: unreachable or refused; nothing changed for the person) */
  ok: boolean;
  status: SyncStatus;
  /** the copy kept before the change: this device's garden, or the account's for `local` */
  backupKey: string | null;
  notes: readonly MergeNote[];
  /** the garden after the choice */
  after: GardenCounts;
}

export interface LifecycleStatus {
  silent: boolean;
  /** a finished session is waiting for its account */
  wanted: boolean;
  creating: boolean;
  failures: number;
  nextAttemptAt: number | null;
  /** accounts made by this device's lifecycle (silent, or again after the server forgot one) */
  created: number;
  /** a sign-in is waiting for the person's choice, and the device's own account is held until then */
  holding: boolean;
}

export interface LifecycleDeps {
  store: Store;
  clock: Clock;
  api: Api;
  /** a client for another token: the device's own unnamed account, retired after a sign-in */
  apiWith(token: string): Api;
  accounts: AccountStore;
  sync: SyncEngine;
  storage: SyncStorage | null;
  world: MergeWorld;
  localOnly(): boolean;
  setLocalOnly(on: boolean): void;
  forget(accountId: string): Promise<void>;
  deviceName: string;
  timers?: Timers;
  locks?: Locks | null;
  /** defaults to `SILENT_ACCOUNTS` (tests turn it off) */
  silent?: boolean;
}

export interface Lifecycle {
  start(): void;
  stop(): void;
  status(): LifecycleStatus;
  subscribe(fn: (s: LifecycleStatus) => void): () => void;
  /** resolves when no creation is running */
  whenIdle(): Promise<void>;
  onOnline(): void;
  onVisible(): void;
  /** the device chose (or left) "this device only" */
  localOnlyChanged(on: boolean): void;
  /** the naming tip's facts, for the UI's tips */
  tipFacts(): TipContext;
  /** the person followed the naming tip into the sheet */
  tipFollowed(): void;
  /** after a sign-in or recovery: takes the account, keeps the device's own one until the garden is settled */
  signedIn(record: AccountRecord): Promise<SyncStatus>;
  /** the two gardens in numbers, combined with the real merge without applying it */
  preview(): Promise<Preview | null>;
  choose(choice: Choice): Promise<ChoiceResult>;
  /** a kept copy as the export file (`Import a garden…` brings it back) */
  backupFile(key: string): { name: string; text: string } | null;
}

export const counts = (s: GardenState): GardenCounts => ({
  plants: s.plants.length,
  pressed: s.pressed.length,
  minutes: s.stats.totalMinutes,
  sessions: s.stats.completed,
  growing: inProgressSessions(s).length,
});

/** Something on this device worth keeping (the sheet's rule, devlog 253). */
const hasProgress = (s: GardenState): boolean =>
  s.plants.length > 0 || s.pressed.length > 0 || s.log.length > 0 || s.session !== null || s.waiting.length > 0;

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** Actions that are not something the gardener did on this device. */
const OUTSIDE = new Set(['sync/apply', 'state/replace', 'state/reset']);

export function createLifecycle(deps: LifecycleDeps): Lifecycle {
  const { store, clock, api, accounts, sync, storage } = deps;
  const timers = deps.timers ?? realTimers;
  const silent = deps.silent ?? SILENT_ACCOUNTS;
  let memoryWanted = false;
  let creating: Promise<void> | null = null;
  let failures = 0;
  let timer: unknown = null;
  let nextAttemptAt: number | null = null;
  let created = 0;
  let stopped = false;
  /** the last signed-in record seen (for `unknown_device`: was it unnamed?) */
  let known: { accountId: string; claimed: boolean } | null = null;
  /** the device's own account and choice before a sign-in, until the person settles the meeting */
  let previous: { record: AccountRecord | null; localOnly: boolean } | null = null;
  /** a sync ran since `previous` was held */
  let ranSince = false;
  const listeners = new Set<(s: LifecycleStatus) => void>();
  const offs: Array<() => void> = [];

  const status = (): LifecycleStatus => ({
    silent,
    wanted: wanted(),
    creating: creating !== null,
    failures,
    nextAttemptAt,
    created,
    holding: previous !== null,
  });
  const publish = (): void => {
    const s = status();
    for (const fn of [...listeners]) fn(s);
  };

  function wanted(): boolean {
    try {
      return storage ? storage.getItem(WANTED_KEY) === '1' : memoryWanted;
    } catch {
      return memoryWanted;
    }
  }
  function setWanted(on: boolean): void {
    memoryWanted = on;
    try {
      if (on) storage?.setItem(WANTED_KEY, '1');
      else storage?.removeItem(WANTED_KEY);
    } catch {
      // blocked storage: the wish lasts for this page
    }
  }

  function clearTimer(): void {
    if (timer !== null) timers.clear(timer);
    timer = null;
    nextAttemptAt = null;
  }

  function retireTip(): void {
    if (store.get().tips[NAME_TIP] !== 'seen') store.dispatch({ type: 'tip/retire', id: NAME_TIP });
  }

  const removedNamed = (): boolean => {
    const s = sync.status();
    return s.state === 'paused' && s.reason === 'device-removed';
  };
  const namingOffered = (): boolean => !accounts.status().claimed && !deps.localOnly() && !removedNamed();

  // ── creating an account in the background ─────────────────────────────────────────────────
  async function create(): Promise<void> {
    accounts.reload(); // another tab may have made one meanwhile
    if (accounts.status().signedIn || deps.localOnly()) {
      setWanted(false);
      return;
    }
    const made = await api.createAccount(deps.deviceName);
    if (stopped) return;
    if (made.kind !== 'ok') {
      failures++;
      const step = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** (failures - 1));
      const wait = made.kind === 'error' && made.code === 'too_many_requests' ? Math.max(step, (made.retryAfterSeconds ?? 0) * 1000) : step;
      clearTimer();
      nextAttemptAt = clock.now() + wait;
      timer = timers.set(() => {
        timer = null;
        nextAttemptAt = null;
        attempt();
      }, wait);
      return;
    }
    accounts.reload();
    if (accounts.status().signedIn || deps.localOnly()) {
      // someone was quicker (another tab, a sign-in): this one has nothing to keep
      void deps.apiWith(made.value.token).signOut();
      setWanted(false);
      return;
    }
    failures = 0;
    created++;
    setWanted(false);
    accounts.set({ ...made.value, claimed: false }); // the engine starts its first push from here
  }

  function attempt(): void {
    if (stopped || creating !== null || !wanted()) return;
    if (accounts.status().signedIn || deps.localOnly()) {
      setWanted(false);
      clearTimer();
      return publish();
    }
    clearTimer();
    const run = (): Promise<void> => create();
    const locked = deps.locks ? deps.locks.request(CREATE_LOCK, run).then(() => undefined) : run();
    creating = locked
      .catch(() => undefined)
      .finally(() => {
        creating = null;
        publish();
      });
    publish();
  }

  /** A session finished here: the first one with no account asks for one (plan §2.3). */
  function finished(): void {
    if (!silent || deps.localOnly() || accounts.status().signedIn || removedNamed()) return;
    setWanted(true);
    attempt();
  }

  // ── the server forgot this device (plan §2.11) ──────────────────────────────────────────────
  function onSync(s: SyncStatus): void {
    if (s.state === 'paused' && s.reason === 'device-removed' && known && !known.claimed && !accounts.status().signedIn) {
      const gone = known.accountId;
      known = null;
      void deps.forget(gone);
      if (deps.localOnly()) return;
      setWanted(true); // an unnamed account comes back with the same garden, nothing asked
      attempt();
      return;
    }
    if (!previous) return;
    if (s.state === 'syncing') ranSince = true; // a run for the new account (set before it began)
    else if (ranSince && s.state === 'idle' && accounts.status().signedIn) void settlePrevious();
  }

  /** The device's own unnamed account is not needed once the garden is in the new one. */
  async function settlePrevious(): Promise<void> {
    const held = previous;
    previous = null;
    publish();
    const old = held?.record;
    if (!old || old.claimed || old.accountId === accounts.status().accountId) return;
    await deps.apiWith(old.token).signOut(); // its only device leaving deletes an unnamed account
    await deps.forget(old.accountId);
  }

  function meeting(): Meeting | null {
    const s = sync.status();
    if (!accounts.status().signedIn || s.state !== 'paused') return null;
    return s.reason === 'unlinked' || s.reason === 'replaced' ? s.reason : null;
  }

  function newestBackup(before: readonly string[]): string | null {
    if (!storage) return null;
    const keys = backupKeys(storage);
    const fresh = keys.filter((k) => !before.includes(k));
    return fresh.at(-1) ?? null;
  }

  return {
    start() {
      offs.push(
        store.subscribe((next, prev, action) => {
          if (OUTSIDE.has(action.type)) return;
          if (action.type === 'session/complete' && next.stats.completed > prev.stats.completed) finished();
          // the tip had its moment while nothing grew: it is not offered again (ADR 0414)
          if (prev.session === null && next.session !== null && namingOffered() && grownEnoughToName(prev)) retireTip();
        }),
        accounts.subscribe((who) => {
          if (who.signedIn && who.accountId) known = { accountId: who.accountId, claimed: who.claimed };
          if (who.claimed) retireTip();
          if (who.signedIn) {
            setWanted(false);
            clearTimer();
          }
        }),
        sync.subscribe(onSync),
      );
      const who = accounts.status();
      if (who.signedIn && who.accountId) known = { accountId: who.accountId, claimed: who.claimed };
      attempt(); // a wish left by an earlier visit (never a first account at boot)
    },
    stop() {
      stopped = true;
      clearTimer();
      for (const off of offs.splice(0)) off();
    },
    status,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    async whenIdle() {
      while (creating) await creating;
    },
    onOnline() {
      failures = 0;
      attempt();
    },
    onVisible() {
      if (nextAttemptAt === null) attempt();
    },
    localOnlyChanged(on) {
      if (!on) return;
      retireTip();
      setWanted(false);
      clearTimer();
      publish();
    },
    tipFacts: () => ({ accounts: true, naming: namingOffered(), signedUp: accounts.status().signedIn && accounts.status().claimed }),
    tipFollowed() {
      const now = store.get();
      if (namingOffered() && now.session === null && grownEnoughToName(now)) retireTip();
    },

    async signedIn(record) {
      const before = accounts.status();
      const token = accounts.token();
      const own: AccountRecord | null =
        before.signedIn && before.accountId && before.deviceId && token
          ? { accountId: before.accountId, deviceId: before.deviceId, token, claimed: before.claimed, ...(before.username ? { username: before.username } : {}) }
          : null;
      previous = { record: own, localOnly: deps.localOnly() };
      ranSince = false;
      deps.setLocalOnly(false);
      setWanted(false);
      clearTimer();
      accounts.set(record);
      publish();
      const s = hasProgress(store.get()) ? await sync.sync() : await sync.link('remote');
      if (s.state === 'idle' && s.lastSyncedAt !== null) await settlePrevious();
      return sync.status();
    },

    async preview() {
      const kind = meeting();
      if (kind === null) return null;
      const pulled = await api.getGarden();
      if (pulled.kind !== 'ok' || !pulled.value.changed) return null;
      const remote = readGardenDoc(pulled.value.doc, clock.now());
      if (remote === null) return null;
      const local = store.get();
      let together: GardenCounts | null = null;
      let notes: readonly MergeNote[] = [];
      try {
        const merged = mergeGardens(null, local, remote, deps.world); // what `link('combine')` does
        together = counts(merged.state);
        notes = merged.notes;
      } catch {
        // over nine sessions in progress: combining waits until some end
      }
      return { meeting: kind, here: counts(local), there: counts(remote), together, notes, name: accounts.status().username };
    },

    async choose(choice) {
      const kind = meeting();
      const before = storage ? backupKeys(storage) : [];
      const local = store.get();
      if (choice === 'leave') {
        const who = accounts.status();
        await api.signOut(); // this device leaves the account; its garden stays as it is
        accounts.clear();
        if (who.accountId) await deps.forget(who.accountId);
        const held = previous;
        previous = null;
        if (held?.record) accounts.set(held.record);
        else if (held?.localOnly) deps.setLocalOnly(true);
        else if (silent && !deps.localOnly() && local.stats.completed > 0) finished();
        publish();
        return { ok: true, status: sync.status(), backupKey: null, notes: [], after: counts(store.get()) };
      }
      if (kind === null) return { ok: false, status: sync.status(), backupKey: null, notes: [], after: counts(local) };
      const s = await sync.link(choice);
      const ok = !(s.state === 'paused' && (s.reason === 'unlinked' || s.reason === 'replaced')) && s.state !== 'offline' && s.state !== 'error';
      let backupKey = newestBackup(before);
      if (ok && backupKey === null && choice !== 'local' && storage) backupKey = keepBackup(storage, local, clock.now()); // nothing changed here: still a copy, as promised
      if (ok) await settlePrevious();
      return { ok, status: s, backupKey, notes: ok ? s.notes : [], after: counts(store.get()) };
    },

    backupFile(key) {
      const raw = storage?.getItem(key) ?? null;
      if (raw === null) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return null;
      }
      const state = readGardenDoc(parsed, clock.now());
      if (state === null) return null;
      const at = Number(key.slice(key.lastIndexOf(':') + 1));
      return { name: exportFileName(Number.isFinite(at) ? at : clock.now()), text: exportState(state, clock.now()) };
    },
  };
}
