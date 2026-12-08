import type { FastifyInstance } from 'fastify';
import { authApp } from '../../server/src/auth/test-app';
import type { FakeClock } from '../../server/src/auth/testing';
import type { Db } from '../../server/src/db';
import { createManualClock, type Clock, type ManualClock } from '../core/clock';
import { createSaver, loadState, type Saver } from '../core/persistence';
import { isCompatible } from '../core/placement';
import { findPlan, type StudyPlan } from '../core/plans';
import type { Rng } from '../core/rng';
import { addDays, makeSchedule, type Schedule } from '../core/schedule';
import type { SchedulePatch } from '../core/schedule-reducer';
import type { SceneryId } from '../core/sceneries';
import { completionTime, sessionTimeline } from '../core/session';
import { defaultSoundscape } from '../core/soundscape';
import { createDefaultState, createReducer, createStore, heldSlotIds, inProgressSessions, type Action, type GardenState, type Store } from '../core/state';
import { MERGE_SLOTS, MIN, mergeWorld, T0 } from '../core/testing';
import { createAccountStore, type AccountStore } from './account-store';
import { createApi, type Api } from './api';
import { createSyncEngine, type Locks, type SyncDeps, type SyncEngine, type SyncStep, type SyncStorage, type Timers } from './sync';
import { memorySyncMeta, type SyncMetaStore } from './sync-meta';
import { injectFetch, TEST_API, type SeenRequest } from './testing';

/** Test only: devices, tabs, timers and locks around the sync engine and the real server. */

export const reducer = createReducer(mergeWorld);

// ---------------------------------------------------------------------------------------------
// Storage, timers, locks
// ---------------------------------------------------------------------------------------------

type StorageEvent = { key: string; newValue: string | null; to: (key: string, value: string | null) => void };

/** One origin's `localStorage`, seen by several tabs: a write queues a `storage` event for the others. */
export class SharedStorage {
  readonly items = new Map<string, string>();
  readonly queue: StorageEvent[] = [];
  /** events delivered so far */
  delivered = 0;
  /** throws on a write that would take the total over this many characters */
  quota = Infinity;
  private readonly tabs = new Set<(key: string, value: string | null) => void>();

  /** a tab's view; `onEvent` gets the other tabs' writes when `deliver()` runs */
  view(onEvent?: (key: string, value: string | null) => void): SyncStorage {
    const self = onEvent ?? null;
    if (self) this.tabs.add(self);
    const items = this.items;
    const notify = (key: string, newValue: string | null): void => {
      for (const to of this.tabs) if (to !== self) this.queue.push({ key, newValue, to });
    };
    const size = (): number => [...items].reduce((n, [k, v]) => n + k.length + v.length, 0);
    return {
      getItem: (k) => items.get(k) ?? null,
      setItem: (k, v) => {
        if (size() - (items.get(k)?.length ?? 0) + v.length > this.quota) throw new Error('QuotaExceededError');
        if (items.get(k) === v) return;
        items.set(k, v);
        notify(k, v);
      },
      removeItem: (k) => {
        if (items.delete(k)) notify(k, null);
      },
      key: (i) => [...items.keys()][i] ?? null,
      get length() {
        return items.size;
      },
    };
  }

  /** delivers the queued `storage` events, in order */
  deliver(): number {
    let n = 0;
    while (this.queue.length > 0) {
      const e = this.queue.shift() as StorageEvent;
      e.to(e.key, e.newValue);
      n++;
      this.delivered++;
    }
    return n;
  }

  close(onEvent: (key: string, value: string | null) => void): void {
    this.tabs.delete(onEvent);
  }
}

interface Entry {
  at: number;
  seq: number;
  fn: () => void;
  group: number;
}

/** Timers on a manual clock; `advance` fires them in order and lets the engines finish between. */
export function createFakeTimers(clock: ManualClock) {
  const entries = new Set<Entry>();
  let seq = 0;
  let groups = 0;
  return {
    group(): Timers & { dispose(): void } {
      const id = groups++;
      return {
        set: (fn, ms) => {
          const e = { at: clock.now() + ms, seq: seq++, fn, group: id };
          entries.add(e);
          return e;
        },
        clear: (h) => void entries.delete(h as Entry),
        dispose: () => {
          for (const e of [...entries]) if (e.group === id) entries.delete(e);
        },
      };
    },
    /** times of the pending timers */
    pending: (): number[] => [...entries].map((e) => e.at).sort((a, b) => a - b),
    async advance(ms: number, settle: () => Promise<void> = async () => undefined, before: () => void = () => undefined): Promise<void> {
      const target = clock.now() + ms;
      for (;;) {
        before(); // storage events arrive well within a timer's delay
        const due = [...entries].filter((e) => e.at <= target).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
        if (!due) break;
        entries.delete(due);
        clock.set(Math.max(clock.now(), due.at));
        due.fn();
        await settle();
      }
      clock.set(target);
      await settle();
    },
  };
}
export type FakeTimers = ReturnType<typeof createFakeTimers>;

/** `navigator.locks` for one origin: the first tab holds the lock, the others wait in turn. */
export function createFakeLocks(): Locks & { holders(): number } {
  const queues = new Map<string, Array<() => void>>();
  let held = 0;
  return {
    holders: () => held,
    request(name, fn) {
      return new Promise((resolve) => {
        const q = queues.get(name) ?? [];
        queues.set(name, q);
        const go = (): void => {
          held++;
          void fn().finally(() => {
            held--;
            q.shift();
            q[0]?.();
            resolve(undefined);
          });
        };
        q.push(go);
        if (q.length === 1) go();
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// A server and devices
// ---------------------------------------------------------------------------------------------

export interface Network {
  offline: boolean;
  /** answers instead of the server when it returns a Response */
  intercept?: (method: string, path: string, init: RequestInit | undefined) => Response | null | undefined;
  /** every request this device sent and its answer's status (0: not answered) */
  log?: Array<{ method: string; path: string; status: number; ifMatch?: string; keepalive?: boolean }>;
}

const SAFELISTED = new Set(['cache-control', 'content-language', 'content-length', 'content-type', 'expires', 'last-modified', 'pragma']);

/** What a cross-origin page may read: the CORS-safelisted headers and those the server exposes. */
export function crossOrigin(res: Response): Response {
  const exposed = new Set((res.headers.get('access-control-expose-headers') ?? '').split(',').map((h) => h.trim().toLowerCase()));
  const visible = new Headers();
  res.headers.forEach((value, name) => {
    if (SAFELISTED.has(name) || exposed.has(name)) visible.set(name, value);
  });
  return new Response(res.body, { status: res.status, headers: visible });
}

export interface Server {
  app: FastifyInstance;
  clock: FakeClock;
  seen: SeenRequest[];
  fetchFor(net: Network): typeof fetch;
}

/** The real server on `db`; its clock follows `now` (the world's clock) when given. */
export async function startServer(db: Db, seed: string, now?: () => number): Promise<Server> {
  const { app, clock } = await authApp(db, seed, { rules: { perDevice: { limit: 1_000_000, windowMs: 60_000 } } });
  const seen: SeenRequest[] = [];
  const inject = injectFetch(app, seen);
  const fetchFor = (net: Network): typeof fetch => async (input, init) => {
    if (net.offline) throw new TypeError('Failed to fetch');
    if (now) clock.set(now());
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const entry = { method, path: url.pathname, status: 0, ifMatch: new Headers(init?.headers).get('if-match') ?? undefined, keepalive: init?.keepalive };
    net.log?.push(entry);
    const fake = net.intercept?.(method, url.pathname, init);
    if (fake) return ((entry.status = fake.status), fake);
    const res = await inject(input, init);
    entry.status = res.status;
    res.headers.set('date', new Date(clock.now()).toUTCString()); // the server's own (fake) clock
    return crossOrigin(res);
  };
  return { app, clock, seen, fetchFor };
}

export interface DeviceOptions {
  name: string;
  server: Server;
  clock: ManualClock;
  timers: FakeTimers;
  /** this device's clock is off by this much (its actions; the engine shares the world clock) */
  skew?: number;
  storage?: SharedStorage;
  meta?: SyncMetaStore;
  accountStorage?: SharedStorage;
  locks?: Locks | null;
  initial?: GardenState;
  visible?: () => boolean;
  send?: typeof fetch;
}

export interface Device {
  name: string;
  store: Store;
  engine: SyncEngine;
  accounts: AccountStore;
  api: Api;
  net: Network;
  storage: SharedStorage;
  meta: SyncMetaStore & { records: Map<string, unknown> };
  saver: Saver;
  now(): number;
  act(action: Action): void;
  /** stops the next sync at `step` for good (the tab died there) */
  crashAt(step: SyncStep | null): void;
  /** awaited by the engine between steps */
  hook: ((step: SyncStep) => void | Promise<void>) | null;
  /** the engine and the unsaved changes die; a new tab opens on the same storage */
  reboot(): Device;
  sync(): Promise<void>;
  dead: boolean;
  /** the engine reached the step set with `crashAt` */
  crashed: boolean;
  whenCrashed(): Promise<void>;
}

export function createDevice(o: DeviceOptions): Device {
  const clock: Clock = { now: () => o.clock.now() + (o.skew ?? 0) };
  const storage = o.storage ?? new SharedStorage();
  const accountStorage = o.accountStorage ?? new SharedStorage();
  const meta = (o.meta ?? memorySyncMeta(true)) as Device['meta'];
  const group = o.timers.group();
  const net: Network = { offline: false, log: [] };
  let crashStep: SyncStep | null = null;
  let crashed!: () => void;
  const whenCrashed = new Promise<void>((r) => (crashed = r));
  let engineRef: SyncEngine | null = null;
  const listener = (key: string, value: string | null): void => engineRef?.onStorage(key, value);
  const view = storage.view(listener);
  if (o.initial && view.getItem('studysprout:v1') === null) view.setItem('studysprout:v1', JSON.stringify(o.initial));
  const loaded = loadState(view, o.clock.now());
  const saver = createSaver(view, { setTimer: (fn, ms) => group.set(fn, ms), clearTimer: (h) => group.clear(h) });
  const store = createStore(loaded.state, reducer, (next) => saver.schedule(next));
  const accounts = createAccountStore(accountStorage.view(), { clock });
  const fetchFn = o.server.fetchFor(net);
  let engine!: SyncEngine;
  const api = createApi({ base: TEST_API, token: accounts.token, fetch: async (i, init) => {
    const res = await fetchFn(i, init);
    engine.noteServerDate(res.headers.get('date'));
    return res;
  } });
  const deps: SyncDeps = {
    store,
    clock,
    api,
    accounts,
    meta,
    world: mergeWorld,
    storage: view,
    apiBase: TEST_API,
    timers: group,
    locks: o.locks ?? null,
    visible: o.visible ?? (() => true),
    send: o.send ?? fetchFn,
    step: (s) => {
      if (s !== crashStep) return device.hook?.(s);
      device.crashed = true;
      crashed();
      return new Promise<void>(() => undefined);
    },
  };
  engine = createSyncEngine(deps);
  engineRef = engine;
  const device: Device = {
    name: o.name,
    store,
    engine,
    accounts,
    api,
    net,
    storage,
    meta,
    saver,
    dead: false,
    crashed: false,
    whenCrashed: () => whenCrashed,
    hook: null,
    now: () => clock.now(),
    act: (action) => store.dispatch(action),
    crashAt: (step) => void (crashStep = step),
    reboot() {
      device.dead = true;
      group.dispose();
      engineRef = null;
      storage.close(listener);
      return createDevice({ ...o, storage, meta, accountStorage });
    },
    sync: async () => void (await engine.sync()),
  };
  engine.start();
  return device;
}

// ---------------------------------------------------------------------------------------------
// Random valid actions (the merge property test's builder, ADR 0403)
// ---------------------------------------------------------------------------------------------

const SCENERIES: readonly SceneryId[] = ['japanese-garden', 'coast'];
const SPECIES = ['violet', 'fern', 'lotus'];

function randomStart(rng: Rng, state: GardenState, id: string, now: number): Action {
  const sceneryId = rng.pick(SCENERIES);
  const speciesId = rng.pick(SPECIES);
  const def = mergeWorld.getSpecies(speciesId)!;
  const held = heldSlotIds(state, sceneryId);
  const fits = MERGE_SLOTS[sceneryId as 'coast'].filter((s) => isCompatible(def, s) && !held.has(s.id));
  const slotId = fits.length > 0 && rng.chance(0.9) ? rng.pick(fits).id : rng.pick(MERGE_SLOTS[sceneryId as 'coast']).id;
  const goal = rng.pick([10, 25, 30, 50]);
  const plan = (findPlan(goal, rng.pick(['pomodoro', 'unbroken'])) ?? findPlan(goal, 'unbroken')) as StudyPlan;
  return { type: 'session/start', id, taskName: `Task ${id}`, goalMinutes: goal, plan, speciesId, sceneryId, slotId, seed: rng.int(1, 9), now, weather: 'sun' };
}

function randomScheduleAction(rng: Rng, state: GardenState, idOf: () => string, now: number): Action {
  const s = state.schedules.length > 0 ? rng.pick(state.schedules) : null;
  const kind = s ? rng.int(0, 3) : 0;
  if (kind === 0 || !s) {
    const schedule = makeSchedule(idOf(), { name: rng.pick(['Maths', 'Latin']), date: addDays('2026-12-10', rng.int(0, 9)), time: '17:30', repeat: rng.pick(['none', 'daily'] as const), lengthMinutes: 25, planId: null }, now) as Schedule;
    return { type: 'schedule/add', schedule };
  }
  if (kind === 1) return { type: 'schedule/update', id: s.id, patch: rng.pick<SchedulePatch>([{ name: `Renamed ${rng.int(0, 99)}` }, { time: '07:45' }]) };
  if (kind === 2) return { type: 'schedule/remove', id: s.id };
  return { type: 'schedule/note', id: s.id, date: s.date, note: rng.pick([{ skipped: true as const }, null]) };
}

/** One action, valid most of the time (the reducer makes the rest no-ops), at device time `now`. */
export function randomAction(rng: Rng, state: GardenState, now: number, idOf: () => string): Action {
  const live = inProgressSessions(state);
  const someLive = () => (live.length > 0 ? rng.pick(live).id : 'none');
  const k = rng.int(0, 99);
  if (k < 22) return randomStart(rng, state, idOf(), now);
  if (k < 30) return { type: 'session/switch', id: state.waiting.length > 0 ? rng.pick(state.waiting).id : 'none', now };
  if (k < 36) return { type: 'session/pause', now };
  if (k < 42) return { type: 'session/resume', now };
  if (k < 46) return state.session ? { type: 'session/water', blockIndex: sessionTimeline(state.session, now).blockIndex, now } : { type: 'session/focusWater', now };
  if (k < 50) return { type: 'session/skipBreak', now };
  if (k < 66) {
    const due = live.filter((s) => (completionTime(s) ?? Infinity) <= now);
    const s = due.length > 0 ? rng.pick(due) : state.session;
    return { type: 'session/complete', id: s?.id, now: s ? Math.min(now, completionTime(s) ?? now) : now };
  }
  if (k < 72) return { type: 'session/cancel', id: someLive(), now };
  if (k < 78) {
    const targets = [...live.map((s) => s.id), ...state.plants.map((p) => p.id)];
    return { type: 'session/rename', id: targets.length > 0 ? rng.pick(targets) : 'none', taskName: `Name ${rng.int(0, 999)}` };
  }
  if (k < 86) return randomScheduleAction(rng, state, idOf, now);
  if (k < 91) return { type: 'settings/update', patch: rng.pick([{ muted: rng.chance(0.5) }, { notifications: rng.pick(['granted', 'denied'] as const) }, { soundscape: { ...defaultSoundscape(), volume: rng.int(0, 100) } }]) };
  if (k < 94) return { type: 'tip/retire', id: rng.pick(['tip-a', 'tip-b']) };
  if (k < 97) return { type: 'fauna/seen', id: rng.pick(['heron', 'coast:gull']) };
  return { type: 'scenery/view', id: rng.pick(SCENERIES) };
}

/** A garden built by the reducer from up to `steps` random actions. */
export function randomGarden(rng: Rng, prefix: string, steps = 20): { doc: GardenState; now: number } {
  let doc = createDefaultState(T0);
  let now = T0;
  let n = 0;
  for (let i = rng.int(0, steps); i > 0; i--) {
    now += rng.int(0, 20) * MIN;
    doc = reducer(doc, randomAction(rng, doc, now, () => `${prefix}-${n++}`));
  }
  return { doc, now };
}

/** A world: one server, one clock, one set of timers. */
export async function syncWorld(db: Db, seed: string) {
  const clock = createManualClock(Date.UTC(2026, 11, 8, 9, 0, 0));
  const server = await startServer(db, seed, () => clock.now());
  const timers = createFakeTimers(clock);
  const devices: Device[] = [];
  const live = (): Device[] => devices.filter((d) => !d.dead && !d.crashed);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) {
      await Promise.all(live().map((d) => d.engine.whenIdle()));
      await new Promise<void>((r) => queueMicrotask(r));
      if (live().every((d) => d.storage.queue.length === 0)) return;
      for (const s of new Set(live().map((d) => d.storage))) s.deliver();
    }
  };
  let accountNo = 0;
  return {
    clock,
    server,
    timers,
    devices,
    settle,
    advance: (ms: number) => timers.advance(ms, settle, () => { for (const s of new Set(live().map((d) => d.storage))) s.deliver(); }),
    device(o: Omit<DeviceOptions, 'server' | 'clock' | 'timers'>): Device {
      const d = createDevice({ ...o, server, clock, timers });
      devices.push(d);
      return d;
    },
    reboot(d: Device): Device {
      const next = d.reboot();
      devices.push(next);
      return next;
    },
    /** a named account for `first`; the others sign in to it */
    async account(first: Device, ...others: Device[]): Promise<string> {
      const name = `${seed.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 12) || 'garden'}${accountNo++}`;
      const created = await first.api.createAccount(first.name);
      if (created.kind !== 'ok') throw new Error(`create: ${JSON.stringify(created)}`);
      first.accounts.set({ accountId: created.value.accountId, deviceId: created.value.deviceId, token: created.value.token, claimed: false });
      const claimed = await first.api.claim(name, 'three quiet cranes');
      if (claimed.kind !== 'ok') throw new Error(`claim: ${JSON.stringify(claimed)}`);
      for (const d of others) await signIn(d, name);
      return name;
    },
  };
}
export type SyncWorld = Awaited<ReturnType<typeof syncWorld>>;

export async function signIn(d: Device, name: string): Promise<void> {
  const r = await d.api.signIn(name, { password: 'three quiet cranes' }, d.name);
  if (r.kind !== 'ok') throw new Error(`sign in: ${JSON.stringify(r)}`);
  d.accounts.set({ accountId: r.value.accountId, deviceId: r.value.deviceId, token: r.value.token, claimed: true, username: r.value.username });
}

export { createManualClock, MIN, T0 };
