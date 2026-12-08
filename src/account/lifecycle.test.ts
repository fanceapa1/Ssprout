import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../server/src/db';
import { openTestDb } from '../../server/src/test/helpers';
import { mergeGardens } from '../core/merge';
import { findPlan, type StudyPlan } from '../core/plans';
import { completionTime } from '../core/session';
import { createDefaultState, inProgressSessions, type GardenState } from '../core/state';
import { mergeWorld } from '../core/testing';
import { activeTips } from '../core/tips';
import { createApi } from './api';
import { counts, createLifecycle, RETRY_FIRST_MS, SILENT_ACCOUNTS, WANTED_KEY, type Lifecycle } from './lifecycle';
import { backupKeys, sameShared } from './sync';
import { createFakeLocks, MIN, SharedStorage, signIn, syncWorld, T0, type Device, type SyncWorld } from './sync-testing';
import { TEST_API } from './testing';

/**
 * The first-run flows (U11, ADR 0400, 0411, 0414) against the real server on PGlite: devices with
 * their own store, account record, base, engine and lifecycle; fake timers on a manual clock.
 */

let db: Db;
beforeAll(async () => {
  db = await openTestDb();
}, 60_000);
afterAll(async () => {
  await db.close();
});

const PLAN = findPlan(25, 'unbroken') as StudyPlan;
const PASSWORD = 'three quiet cranes'; // sync-testing's

interface Life {
  d: Device;
  lc: Lifecycle;
  local: () => boolean;
  setLocal: (on: boolean) => void;
}

function withLifecycle(w: SyncWorld, d: Device, opts: { silent?: boolean; locks?: ReturnType<typeof createFakeLocks> } = {}): Life {
  let localOnly = false;
  const lc: Lifecycle = createLifecycle({
    store: d.store,
    clock: { now: () => d.now() },
    api: d.api,
    apiWith: (token) => createApi({ base: TEST_API, token: () => token, fetch: w.server.fetchFor(d.net) }),
    accounts: d.accounts,
    sync: d.engine,
    storage: d.storage.view(),
    world: mergeWorld,
    localOnly: () => localOnly,
    setLocalOnly: (on) => {
      localOnly = on;
      lc.localOnlyChanged(on);
    },
    forget: (id) => d.meta.remove(id),
    deviceName: d.name,
    timers: w.timers.group(),
    ...(opts.locks ? { locks: opts.locks } : {}),
    ...(opts.silent === undefined ? {} : { silent: opts.silent }),
  });
  lc.start();
  return { d, lc, local: () => localOnly, setLocal: (on) => ((localOnly = on), lc.localOnlyChanged(on)) };
}

let slot = 0;
function start(d: Device, id: string, slotId = ['m1', 'm2', 'm3'][slot++ % 3]!): void {
  d.act({ type: 'session/start', id, taskName: id, goalMinutes: 25, plan: PLAN, speciesId: 'violet', sceneryId: 'japanese-garden', slotId, seed: 1, now: d.now(), weather: 'sun' });
}
function complete(d: Device, id: string): void {
  const s = inProgressSessions(d.store.get()).find((x) => x.id === id);
  if (!s) throw new Error(`no session ${id} on ${d.name}`);
  d.act({ type: 'session/complete', id, now: completionTime(s) as number });
}
function study(w: SyncWorld, d: Device, id: string, slotId?: string): void {
  start(d, id, slotId);
  w.clock.advance(26 * MIN);
  complete(d, id);
}

const logIds = (g: GardenState): string[] => g.log.map((e) => e.id).sort();
const requests = (d: Device) => d.net.log ?? [];
const creates = (d: Device) => requests(d).filter((r) => r.method === 'POST' && r.path === '/v1/accounts').length;

async function settle(w: SyncWorld, ...lives: Life[]): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await Promise.all(lives.map((l) => l.lc.whenIdle()));
    await w.settle();
  }
}

async function serverDoc(d: Device): Promise<GardenState> {
  const r = await d.api.getGarden();
  if (r.kind !== 'ok' || !r.value.changed) throw new Error(`no garden: ${JSON.stringify(r)}`);
  return r.value.doc as GardenState;
}

/** The engine's invariants (sync.md › Tests): no log id lost, focused minutes per id never shrink. */
function keepsEverything(after: GardenState, ...before: GardenState[]): void {
  const by = new Map(after.log.map((e) => [e.id, e.focusedMinutes]));
  for (const g of before) {
    for (const e of g.log) {
      expect(by.has(e.id), `log entry ${e.id} kept`).toBe(true);
      expect(by.get(e.id)!, `minutes of ${e.id} never shrink`).toBeGreaterThanOrEqual(e.focusedMinutes);
    }
    const live = new Set([...inProgressSessions(after).map((s) => s.id), ...after.log.map((e) => e.id)]);
    for (const s of inProgressSessions(g)) expect(live.has(s.id), `session ${s.id} kept`).toBe(true);
  }
}

/** A named account on `a` with `n` finished sessions, in step with the server. */
async function named(w: SyncWorld, d: Device): Promise<string> {
  const name = await w.account(d);
  d.accounts.update({ claimed: true, username: name }); // what the sheet does after the claim
  return name;
}

async function namedGarden(w: SyncWorld, a: Life, n: number, prefix = 'a'): Promise<string> {
  const name = await named(w, a.d);
  for (let i = 0; i < n; i++) study(w, a.d, `${prefix}${i}`);
  await a.d.sync();
  await settle(w, a);
  return name;
}

/** Signs `l` in to `name` the way the sheet does: the API, then the lifecycle. */
async function sheetSignIn(w: SyncWorld, l: Life, name: string) {
  const r = await l.d.api.signIn(name, { password: PASSWORD }, l.d.name);
  if (r.kind !== 'ok') throw new Error(`sign in: ${JSON.stringify(r)}`);
  const s = await l.lc.signedIn({ accountId: r.value.accountId, deviceId: r.value.deviceId, token: r.value.token, claimed: true, username: r.value.username });
  await settle(w, l);
  return s;
}

/** The same garden; signing in to a named one retires the naming tip, which is all that may differ. */
const unchanged = (a: GardenState, b: GardenState): boolean => sameShared({ ...a, tips: {} }, { ...b, tips: {} });

const backupOf = (d: Device, key: string | null): GardenState => {
  if (!key) throw new Error('no backup');
  return JSON.parse(d.storage.items.get(key)!) as GardenState;
};

describe('the silent account (ADR 0400)', () => {
  it('is the default, and one switch turns it off', () => {
    expect(SILENT_ACCOUNTS).toBe(true);
  });

  it('comes at the first finished session, in the background; nothing is sent before', async () => {
    const w = await syncWorld(db, 'silent-first');
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    await settle(w, a);
    start(a.d, 's1');
    w.clock.advance(5 * MIN);
    a.d.act({ type: 'session/cancel', id: 's1', now: a.d.now() });
    await w.advance(10 * MIN);
    await settle(w, a);
    expect(requests(a.d)).toEqual([]); // a visit, a start and a cancel send nothing
    study(w, a.d, 's2');
    expect(a.lc.status()).toMatchObject({ wanted: true, creating: true });
    await settle(w, a);
    await w.advance(10_000); // the engine's first push follows the account
    await settle(w, a);
    expect(a.d.accounts.status()).toMatchObject({ signedIn: true, claimed: false });
    expect(a.lc.status()).toMatchObject({ wanted: false, created: 1 });
    expect(a.d.storage.items.has(WANTED_KEY)).toBe(false);
    expect(logIds(await serverDoc(a.d))).toEqual(['s1', 's2']);
    expect(a.d.engine.status()).toMatchObject({ state: 'idle', unsynced: false });
    study(w, a.d, 's3');
    await settle(w, a);
    expect(creates(a.d)).toBe(1); // later sessions never make another
  }, 60_000);

  it('never for “this device only”, a signed-in device, a merged-in completion, or with the switch off', async () => {
    const w = await syncWorld(db, 'silent-never');
    const local = withLifecycle(w, w.device({ name: 'local', initial: createDefaultState(T0) }));
    local.setLocal(true);
    study(w, local.d, 'l1');
    const off = withLifecycle(w, w.device({ name: 'off', initial: createDefaultState(T0) }), { silent: false });
    study(w, off.d, 'o1');
    const merged = withLifecycle(w, w.device({ name: 'merged', initial: createDefaultState(T0) }));
    const other = createDefaultState(T0);
    merged.d.act({ type: 'sync/apply', state: { ...other, log: [{ ...(local.d.store.get().log[0]!) }], stats: { ...other.stats, completed: 1, totalMinutes: 25 } } });
    const named = withLifecycle(w, w.device({ name: 'named', initial: createDefaultState(T0) }));
    await w.account(named.d);
    await settle(w, local, off, merged, named);
    study(w, named.d, 'n1');
    await settle(w, local, off, merged, named);
    for (const l of [local, off, merged]) {
      expect(requests(l.d), l.d.name).toEqual([]);
      expect(l.d.accounts.status().signedIn).toBe(false);
    }
    expect(creates(named.d)).toBe(1); // w.account's own
    expect(off.lc.tipFacts()).toEqual({ accounts: true, naming: true }); // naming stays the way in
  }, 60_000);

  it('unreachable: nothing shown, tried again on the backoff, on `online` and at the next start; nothing lost', async () => {
    const w = await syncWorld(db, 'silent-retry');
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    a.d.net.offline = true;
    study(w, a.d, 's1');
    await settle(w, a);
    expect(a.lc.status()).toMatchObject({ wanted: true, failures: 1, nextAttemptAt: w.clock.now() + RETRY_FIRST_MS });
    await w.advance(RETRY_FIRST_MS);
    await settle(w, a);
    expect(a.lc.status()).toMatchObject({ failures: 2, nextAttemptAt: w.clock.now() + 2 * RETRY_FIRST_MS });
    a.lc.onOnline(); // still offline: one more try, at once
    await settle(w, a);
    expect(a.lc.status().failures).toBe(1);
    // the tab closes; the wish is kept with the garden and the next start tries again
    const again = withLifecycle(w, w.reboot(a.d));
    a.lc.stop();
    again.d.net.offline = false;
    await settle(w, again);
    expect(again.d.accounts.status()).toMatchObject({ signedIn: true, claimed: false });
    await again.d.sync();
    expect(logIds(await serverDoc(again.d))).toEqual(['s1']);
  }, 60_000);

  it('two tabs: one account, even when both try at once', async () => {
    const w = await syncWorld(db, 'silent-tabs');
    const storage = new SharedStorage();
    const accountStorage = new SharedStorage();
    const locks = createFakeLocks();
    const t1 = withLifecycle(w, w.device({ name: 't1', initial: createDefaultState(T0), storage, accountStorage, locks }), { locks });
    const t2 = withLifecycle(w, w.device({ name: 't2', storage, accountStorage, locks, meta: t1.d.meta }), { locks });
    storage.view().setItem(WANTED_KEY, '1');
    t1.lc.onOnline();
    t2.lc.onOnline();
    await settle(w, t1, t2);
    expect(creates(t1.d) + creates(t2.d)).toBe(1);
    expect(t2.d.accounts.status().accountId).toBe(t1.d.accounts.status().accountId);
  }, 60_000);
});

describe('the naming tip (plan §2.4)', () => {
  const tip = (l: Life, now?: number) => activeTips(l.d.store.get(), { ...l.lc.tipFacts(), ...(now ? { now } : {}) }).some((t) => t.id === 'name-garden');

  it('after the third session, while nothing grows; retired by the next start; never twice', async () => {
    const w = await syncWorld(db, 'tip-third');
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    study(w, a.d, 's1');
    study(w, a.d, 's2');
    await settle(w, a);
    expect(tip(a)).toBe(false);
    start(a.d, 's3');
    expect(a.d.store.get().tips['name-garden']).toBeUndefined(); // not yet offered: starting does not retire it
    w.clock.advance(26 * MIN);
    complete(a.d, 's3');
    await settle(w, a);
    expect(tip(a)).toBe(true);
    a.lc.tipFollowed(); // the sheet opened from it
    expect(a.d.store.get().tips['name-garden']).toBe('seen');
    expect(tip(a)).toBe(false);
  }, 60_000);

  it('a start after it was offered retires it; naming or “this device only” end it everywhere', async () => {
    const w = await syncWorld(db, 'tip-retire');
    const g = createDefaultState(T0);
    const grown = { ...g, stats: { ...g.stats, completed: 1, totalMinutes: 75 } };
    const a = withLifecycle(w, w.device({ name: 'a', initial: grown }));
    expect(tip(a)).toBe(true); // 60 focused minutes come first here
    start(a.d, 's1');
    expect(a.d.store.get().tips['name-garden']).toBe('seen');

    const b = withLifecycle(w, w.device({ name: 'b', initial: grown }));
    expect(tip(b)).toBe(true);
    b.setLocal(true);
    expect(b.lc.tipFacts().naming).toBe(false);
    expect(b.d.store.get().tips['name-garden']).toBe('seen');

    const c = withLifecycle(w, w.device({ name: 'c', initial: grown }));
    expect(c.lc.tipFacts()).toEqual({ accounts: true, naming: true });
    await named(w, c.d);
    expect(c.lc.tipFacts().naming).toBe(false);
    expect(c.d.store.get().tips['name-garden']).toBe('seen');
    await c.d.sync();
    expect((await serverDoc(c.d)).tips['name-garden']).toBe('seen'); // the other devices learn it too
  }, 60_000);

  it('opening the sheet early does not use the tip up', async () => {
    const w = await syncWorld(db, 'tip-early');
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    a.lc.tipFollowed();
    expect(a.d.store.get().tips['name-garden']).toBeUndefined();
  }, 60_000);
});

describe('two gardens meeting (ADR 0411)', () => {
  async function meeting(seed: string) {
    const w = await syncWorld(db, seed);
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    const name = await namedGarden(w, a, 2, 'a');
    const b = withLifecycle(w, w.device({ name: 'b', initial: createDefaultState(T0 + 7 * MIN) }));
    study(w, b.d, 'b0', 'm1'); // the same spot as a0: one of them goes to the herbarium on combining
    study(w, b.d, 'b1', 'm3');
    start(b.d, 'b2', 'm2');
    await settle(w, a, b);
    await w.advance(10_000);
    await settle(w, a, b);
    const own = b.d.accounts.status();
    const ownToken = b.d.accounts.token()!;
    expect(own).toMatchObject({ signedIn: true, claimed: false }); // its silent account
    const before = { a: a.d.store.get(), b: b.d.store.get() };
    const s = await sheetSignIn(w, b, name);
    expect(s).toMatchObject({ state: 'paused', reason: 'unlinked' });
    expect(b.lc.status().holding).toBe(true);
    return { w, a, b, name, before, own, ownToken };
  }

  it('the preview’s numbers are the real merge’s, and nothing is applied', async () => {
    const { b, before } = await meeting('meet-preview');
    const p = (await b.lc.preview())!;
    const remote = before.a;
    const merged = mergeGardens(null, before.b, remote, mergeWorld);
    expect(p.meeting).toBe('unlinked');
    expect(p.here).toEqual(counts(before.b));
    expect(p.there).toEqual(counts(remote));
    expect(p.together).toEqual(counts(merged.state));
    expect(p.notes).toEqual(merged.notes);
    expect(p).toMatchObject({ here: { sessions: 2, growing: 1 }, there: { sessions: 2 }, together: { sessions: 4, growing: 1 } });
    expect(p.notes.map((n) => n.kind)).toContain('pressedByMerge');
    expect(unchanged(b.d.store.get(), before.b)).toBe(true);
  }, 60_000);

  it('combine: both devices end with every plant and minute; a backup is kept; the device’s own account goes', async () => {
    const { w, a, b, before, ownToken } = await meeting('meet-combine');
    const r = await b.lc.choose('combine');
    expect(r.ok).toBe(true);
    expect(r.notes.map((n) => n.kind)).toContain('pressedByMerge');
    expect(backupOf(b.d, r.backupKey).log.map((e) => e.id).sort()).toEqual(logIds(before.b));
    await settle(w, a, b);
    await a.d.sync();
    await b.d.sync();
    for (const g of [a.d.store.get(), b.d.store.get(), await serverDoc(a.d)]) {
      keepsEverything(g, before.a, before.b);
      expect(logIds(g)).toEqual(['a0', 'a1', 'b0', 'b1']);
      expect(g.stats.totalMinutes).toBe(before.a.stats.totalMinutes + before.b.stats.totalMinutes);
    }
    expect(r.after).toEqual(counts(b.d.store.get()));
    expect(b.lc.status().holding).toBe(false);
    const gone = await createApi({ base: TEST_API, token: () => ownToken, fetch: w.server.fetchFor(b.d.net) }).me();
    expect(gone).toMatchObject({ kind: 'error', code: 'unknown_device' });
  }, 60_000);

  it('keep only the account’s garden: this device takes it, its own garden is the backup', async () => {
    const { w, a, b, before } = await meeting('meet-remote');
    const r = await b.lc.choose('remote');
    expect(r.ok).toBe(true);
    await settle(w, a, b);
    expect(sameShared(b.d.store.get(), a.d.store.get())).toBe(true);
    expect(logIds(b.d.store.get())).toEqual(logIds(before.a));
    const kept = backupOf(b.d, r.backupKey);
    expect(logIds(kept)).toEqual(logIds(before.b));
    expect(inProgressSessions(kept).map((s) => s.id)).toEqual(['b2']);
    expect(b.lc.backupFile(r.backupKey!)!.text).toContain('"b2"'); // the export file brings it back
    expect(logIds(await serverDoc(a.d))).toEqual(logIds(before.a));
  }, 60_000);

  it('stay as before: signed out of the named garden, back to the device’s own account, nothing changed', async () => {
    const { w, a, b, before, own } = await meeting('meet-leave');
    const r = await b.lc.choose('leave');
    expect(r.ok).toBe(true);
    await settle(w, a, b);
    expect(b.d.accounts.status()).toMatchObject({ signedIn: true, claimed: false, accountId: own.accountId });
    expect(unchanged(b.d.store.get(), before.b)).toBe(true);
    await b.d.sync();
    expect(b.d.engine.status().state).toBe('idle');
    expect(logIds(await serverDoc(b.d))).toEqual(logIds(before.b));
    const devices = await a.d.api.devices();
    expect(devices.kind === 'ok' && devices.value.length).toBe(1);
    expect(logIds(a.d.store.get())).toEqual(logIds(before.a));
  }, 60_000);

  it('an empty device simply takes the account’s garden, and its own account goes at once', async () => {
    const w = await syncWorld(db, 'meet-empty');
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    const name = await namedGarden(w, a, 1);
    const b = withLifecycle(w, w.device({ name: 'b', initial: createDefaultState(T0 + MIN) }));
    const s = await sheetSignIn(w, b, name);
    expect(s.state).toBe('idle');
    expect(logIds(b.d.store.get())).toEqual(['a0']);
    expect(b.lc.status().holding).toBe(false);
  }, 60_000);
});

describe('a garden replaced on this device (an import or a reset)', () => {
  async function replaced(seed: string) {
    const w = await syncWorld(db, seed);
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    const c = withLifecycle(w, w.device({ name: 'c', initial: createDefaultState(T0) }));
    const name = await named(w, a.d);
    await signIn(c.d, name);
    study(w, a.d, 'a0');
    await a.d.sync();
    await c.d.sync();
    await settle(w, a, c);
    const imported = { ...createDefaultState(T0 + 30 * MIN) };
    const file = { ...imported, log: [{ ...a.d.store.get().log[0]!, id: 'f0', focusedMinutes: 40 }], stats: { ...imported.stats, completed: 1, totalMinutes: 40 } };
    const account = a.d.store.get();
    a.d.act({ type: 'state/replace', state: file });
    await a.d.sync();
    expect(a.d.engine.status()).toMatchObject({ state: 'paused', reason: 'replaced' });
    return { w, a, c, account, file };
  }

  it('the preview and “keep this one, on every device”: the account’s garden is the backup; an in-step device takes it whole', async () => {
    const { w, a, c, account, file } = await replaced('replaced-local');
    const p = (await a.lc.preview())!;
    expect(p).toMatchObject({ meeting: 'replaced', here: counts(file), there: counts(account) });
    const r = await a.lc.choose('local');
    expect(r.ok).toBe(true);
    expect(logIds(backupOf(a.d, r.backupKey))).toEqual(['a0']);
    expect(logIds(await serverDoc(a.d))).toEqual(['f0']);
    await c.d.sync();
    await settle(w, a, c);
    expect(logIds(c.d.store.get())).toEqual(['f0']);
    expect(c.d.engine.status().state).toBe('idle');
    expect(logIds(backupOf(c.d, backupKeys(c.d.storage.view()).at(-1)!))).toEqual(['a0']);
    await a.d.sync();
    expect(sameShared(a.d.store.get(), c.d.store.get())).toBe(true);
  }, 60_000);

  it('a device with unsent study is asked too, never overwritten; combining there keeps everything', async () => {
    const { w, a, c, account } = await replaced('replaced-busy');
    c.d.net.offline = true;
    study(w, c.d, 'c0', 'm2');
    await settle(w, c);
    expect((await a.lc.choose('local')).ok).toBe(true);
    c.d.net.offline = false;
    await c.d.sync();
    expect(c.d.engine.status()).toMatchObject({ state: 'paused', reason: 'replaced' });
    expect(logIds(c.d.store.get())).toEqual(['a0', 'c0']);
    const r = await c.lc.choose('combine');
    expect(r.ok).toBe(true);
    await a.d.sync();
    await settle(w, a, c);
    for (const g of [a.d.store.get(), c.d.store.get()]) {
      expect(logIds(g)).toEqual(['a0', 'c0', 'f0']);
      keepsEverything(g, account);
    }
  }, 60_000);

  it('combine and put back: the account’s garden with the file’s, or the account’s again with the file as the backup', async () => {
    const one = await replaced('replaced-combine');
    expect((await one.a.lc.choose('combine')).ok).toBe(true);
    await one.c.d.sync();
    await settle(one.w, one.a, one.c);
    expect(logIds(one.c.d.store.get())).toEqual(['a0', 'f0']);
    keepsEverything(one.a.d.store.get(), one.account, one.file);

    const two = await replaced('replaced-remote');
    const r = await two.a.lc.choose('remote');
    expect(r.ok).toBe(true);
    expect(logIds(two.a.d.store.get())).toEqual(['a0']);
    expect(logIds(backupOf(two.a.d, r.backupKey))).toEqual(['f0']);
    expect(logIds(await serverDoc(two.a.d))).toEqual(['a0']);
  }, 60_000);

  it('offline: the choice fails, nothing changes, and it can be made again', async () => {
    const { a, file } = await replaced('replaced-offline');
    a.d.net.offline = true;
    const r = await a.lc.choose('local');
    expect(r.ok).toBe(false);
    expect(sameShared(a.d.store.get(), file)).toBe(true);
    a.d.net.offline = false;
    await a.d.sync();
    expect(a.d.engine.status()).toMatchObject({ state: 'paused', reason: 'replaced' });
    expect((await a.lc.choose('local')).ok).toBe(true);
  }, 60_000);
});

describe('a device the server no longer knows (plan §2.11, ADR 0414)', () => {
  it('unnamed: registers again in silence and uploads the garden; nothing is lost', async () => {
    const w = await syncWorld(db, 'gone-unnamed');
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    study(w, a.d, 's1');
    await settle(w, a);
    await w.advance(10_000);
    await settle(w, a);
    const first = a.d.accounts.status().accountId!;
    expect(logIds(await serverDoc(a.d))).toEqual(['s1']);
    expect((await a.d.api.deleteAccount({})).kind).toBe('ok'); // as the idle job would
    study(w, a.d, 's2');
    await a.d.sync();
    await settle(w, a);
    await w.advance(10_000);
    await settle(w, a);
    const now = a.d.accounts.status();
    expect(now).toMatchObject({ signedIn: true, claimed: false });
    expect(now.accountId).not.toBe(first);
    expect(a.lc.status().created).toBe(2);
    expect(a.d.meta.records.has(first)).toBe(false);
    expect(logIds(await serverDoc(a.d))).toEqual(['s1', 's2']);
    expect(a.d.engine.status()).toMatchObject({ state: 'idle', unsynced: false });
  }, 60_000);

  it('named: the garden stays, nothing is made in its place, and signing in again is straight back in step', async () => {
    const w = await syncWorld(db, 'gone-named');
    const a = withLifecycle(w, w.device({ name: 'a', initial: createDefaultState(T0) }));
    const name = await namedGarden(w, a, 1);
    const b = withLifecycle(w, w.device({ name: 'b', initial: createDefaultState(T0) }));
    await signIn(b.d, name);
    await settle(w, a, b);
    const removed = await b.d.api.removeOtherDevices();
    expect(removed.kind).toBe('ok');
    study(w, a.d, 'offline-ish');
    await a.d.sync();
    await settle(w, a, b);
    expect(a.d.engine.status()).toMatchObject({ state: 'paused', reason: 'device-removed' });
    expect(a.d.accounts.status().signedIn).toBe(false);
    expect(a.lc.tipFacts().naming).toBe(false);
    study(w, a.d, 'after');
    await settle(w, a);
    expect(creates(a.d)).toBe(1); // w.account's own: nothing silent
    const kept = a.d.store.get();
    expect(logIds(kept)).toEqual(['a0', 'after', 'offline-ish']);
    const s = await sheetSignIn(w, a, name);
    expect(s.state).toBe('idle');
    await b.d.sync();
    for (const g of [a.d.store.get(), b.d.store.get()]) keepsEverything(g, kept);
  }, 60_000);
});
