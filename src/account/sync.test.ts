import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../server/src/db';
import { openTestDb } from '../../server/src/test/helpers';
import { createIntervalTicker, createSessionController } from '../core/controller';
import { createEventBus, EVENT_NAMES } from '../core/events';
import { logStats } from '../core/merge';
import { STORAGE_KEY } from '../core/persistence';
import { findPlan, type StudyPlan } from '../core/plans';
import { completionTime } from '../core/session';
import { createDefaultState, inProgressSessions, type GardenState, type SessionLogEntry } from '../core/state';
import { makePlant, makePressed, makeSession } from '../core/testing';
import {
  BACKOFF_FIRST_MS,
  BACKOFF_MAX_MS,
  BACKUP_PREFIX,
  backupKeys,
  CHANGE_DELAY_MS,
  forServer,
  keepBackup,
  KEEPALIVE_MAX_BYTES,
  LIMITED_MAX_MS,
  losesWork,
  PERIOD_MS,
  replacedSince,
  risky,
  sameShared,
  TOUCH_AFTER_MS,
  trustedBase,
  withDeviceLocal,
  type SyncStep,
} from './sync';
import { createFakeLocks, MIN, SharedStorage, syncWorld, T0, type Device, type SyncWorld } from './sync-testing';

let db: Db;
beforeAll(async () => {
  db = await openTestDb();
}, 60_000);
afterAll(async () => {
  await db.close();
});

const PLAN = findPlan(25, 'unbroken') as StudyPlan;
const GARDEN = createDefaultState(T0);

function start(d: Device, id: string, slotId = 'm1', sceneryId: 'japanese-garden' | 'coast' = 'japanese-garden', speciesId = 'violet'): void {
  d.act({ type: 'session/start', id, taskName: id, goalMinutes: 25, plan: PLAN, speciesId, sceneryId, slotId, seed: 1, now: d.now(), weather: 'sun' });
}
function complete(d: Device, id: string): void {
  const s = inProgressSessions(d.store.get()).find((x) => x.id === id);
  if (!s) throw new Error(`no session ${id} on ${d.name}`);
  d.act({ type: 'session/complete', id, now: completionTime(s) as number });
}
const logIds = (g: GardenState): string[] => g.log.map((e) => e.id).sort();
const liveIds = (g: GardenState): string[] => inProgressSessions(g).map((s) => s.id).sort();
const puts = (d: Device) => (d.net.log ?? []).filter((r) => r.method === 'PUT');
const requests = (d: Device): number => (d.net.log ?? []).length;

async function world(seed: string, count = 2, initial: GardenState = GARDEN) {
  const w = await syncWorld(db, seed);
  const devices = Array.from({ length: count }, (_, i) => w.device({ name: `d${i}`, initial }));
  await w.account(devices[0]!, ...devices.slice(1));
  await w.settle();
  return { w, devices };
}

async function syncAll(w: SyncWorld, devices: Device[], rounds = 2): Promise<void> {
  for (let i = 0; i < rounds; i++) for (const d of devices) await d.sync();
  await w.settle();
}

function converged(devices: Device[]): GardenState {
  const docs = devices.map((d) => d.store.get());
  for (const g of docs.slice(1)) expect(sameShared(g, docs[0]!), 'devices converge').toBe(true);
  return docs[0]!;
}

async function serverDoc(d: Device): Promise<GardenState> {
  const r = await d.api.getGarden();
  if (r.kind !== 'ok' || !r.value.changed) throw new Error('no garden');
  return r.value.doc as GardenState;
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the loop', () => {
  it('two devices converge: the first write with *, then pull, merge, push', async () => {
    const { w, devices } = await world('converge');
    const [a, b] = devices as [Device, Device];
    expect(a.engine.status()).toMatchObject({ state: 'idle', leader: true });
    expect(puts(a)[0]?.ifMatch).toBe('*');
    start(a, 'a1');
    await a.sync();
    await b.sync();
    expect(liveIds(b.store.get())).toEqual(['a1']);
    w.clock.advance(30 * MIN);
    complete(b, 'a1');
    start(b, 'b1', 'm2');
    await syncAll(w, devices);
    const g = converged(devices);
    expect(logIds(g)).toEqual(['a1']);
    expect(liveIds(g)).toEqual(['b1']);
    expect(g.stats).toEqual(logStats(g.log));
    expect(a.engine.status()).toMatchObject({ state: 'idle', unsynced: false, lastSyncedAt: w.clock.now() });
    expect(a.store.get()).not.toBe(g === a.store.get() ? null : g);
  }, 60_000);

  for (const order of ['a then b', 'b then a'] as const) {
    it(`both studied offline, then sync ${order}: every minute kept once`, async () => {
      const { w, devices } = await world(`offline-${order}`);
      const [a, b] = devices as [Device, Device];
      a.net.offline = true;
      b.net.offline = true;
      start(a, 'a1', 'm1');
      start(b, 'b1', 'm1'); // the same spot: the later one is re-homed
      w.clock.advance(30 * MIN);
      complete(a, 'a1');
      complete(b, 'b1');
      start(a, 'a2', 'm3');
      await a.sync();
      expect(a.engine.status()).toMatchObject({ state: 'offline', reason: 'network' });
      a.net.offline = false;
      b.net.offline = false;
      await syncAll(w, order === 'a then b' ? [a, b] : [b, a]);
      const g = converged(devices);
      expect(logIds(g)).toEqual(['a1', 'b1']);
      expect(g.stats).toEqual({ totalMinutes: 50, completed: 2, cancelled: 0 });
      expect(liveIds(g)).toEqual(['a2']);
      expect(new Set([...g.plants.map((p) => p.id), ...g.pressed.map((f) => f.id)])).toEqual(new Set(['a1', 'b1']));
    }, 60_000);
  }

  it('a lost race (412) merges with the returned garden, pushes again and converges', async () => {
    const { w, devices } = await world('race');
    const [a, b] = devices as [Device, Device];
    start(a, 'a1', 'm1');
    start(b, 'b1', 'm2');
    a.hook = async (step) => {
      if (step === 'based' && a.hook) {
        a.hook = null;
        await b.sync(); // b pushes between a's pull and a's push
      }
    };
    await a.sync();
    expect(puts(a).slice(-2).map((r) => r.status)).toEqual([412, 200]);
    await syncAll(w, devices);
    expect(liveIds(converged(devices))).toEqual(['a1', 'b1']);
  }, 60_000);

  it('the first write races too: a 412 after * merges the same garden', async () => {
    const w = await syncWorld(db, 'first-race');
    const a = w.device({ name: 'a', initial: GARDEN });
    const b = w.device({ name: 'b', initial: GARDEN });
    const garden = (_m: string, path: string) => (path === '/v1/garden' ? json(503, {}) : null);
    a.net.intercept = garden; // the account comes to exist while the garden route is down
    b.net.intercept = garden;
    await w.account(a, b);
    await w.settle();
    a.net.intercept = undefined;
    b.net.intercept = undefined;
    start(a, 'a1');
    start(b, 'b1', 'm2');
    a.hook = async (step) => {
      if (step !== 'based') return;
      a.hook = null;
      await b.sync(); // b writes the first garden while a is about to
    };
    await a.sync();
    expect(puts(b).map((r) => [r.ifMatch, r.status])).toEqual([['*', 200]]);
    expect(puts(a).map((r) => [r.ifMatch, r.status])).toEqual([['*', 412], ['"1"', 200]]);
    await syncAll(w, [a, b]);
    expect(liveIds(converged([a, b]))).toEqual(['a1', 'b1']);
  }, 60_000);

  it('three lost races in a row back off, then the next try lands', async () => {
    const { w, devices } = await world('retries', 3);
    const [a, b] = devices as [Device, Device];
    let n = 0;
    a.hook = async (step) => {
      if (step !== 'based') return;
      b.act({ type: 'fauna/seen', id: `heron-${n++}` });
      await b.sync();
    };
    start(a, 'a1');
    await a.sync();
    expect(puts(a).slice(-4).map((r) => r.status)).toEqual([412, 412, 412, 412]);
    expect(a.engine.status()).toMatchObject({ state: 'error', reason: 'conflict', nextAttemptAt: w.clock.now() + BACKOFF_FIRST_MS });
    a.hook = null;
    const before = puts(a).length;
    await w.advance(BACKOFF_FIRST_MS - 1);
    expect(puts(a).length).toBe(before);
    await w.advance(1);
    expect(puts(a).slice(before).map((r) => r.status)).toEqual([200]);
    expect(a.engine.status()).toMatchObject({ state: 'idle', reason: null });
    await syncAll(w, devices);
    expect(converged(devices).faunaSeen.length).toBe(4);
  }, 60_000);

  it('the server unreachable: backs off 5 s, 10 s … 5 min, store changes do not hurry it, online retries at once', async () => {
    const { w, devices } = await world('unreachable');
    const [a] = devices as [Device];
    a.net.offline = true;
    start(a, 'a1');
    await a.sync();
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      const s = a.engine.status();
      expect(s).toMatchObject({ state: 'offline', reason: 'network' });
      waits.push((s.nextAttemptAt as number) - w.clock.now());
      if (i === 2) {
        a.act({ type: 'fauna/seen', id: 'heron' }); // a change does not shorten the wait
        await w.advance(CHANGE_DELAY_MS);
        expect(a.engine.status().nextAttemptAt! - w.clock.now()).toBe(waits[2]! - CHANGE_DELAY_MS);
        await w.advance(waits[2]! - CHANGE_DELAY_MS);
      } else await w.advance(waits[i]!);
    }
    expect(waits).toEqual([5, 10, 20, 40, 80, 160, 300, 300].map((s) => s * 1000));
    expect(BACKOFF_MAX_MS).toBe(300_000);
    a.net.offline = false;
    const before = requests(a);
    a.engine.onOnline();
    await w.settle();
    expect(requests(a)).toBeGreaterThan(before);
    expect(a.engine.status()).toMatchObject({ state: 'idle', nextAttemptAt: null });
    expect(liveIds(await serverDoc(a))).toEqual(['a1']);
  }, 60_000);
});

describe('crash safety: the order is save local, save base, push, save base', () => {
  async function scenario(seed: string, crash: SyncStep | null) {
    const { w, devices } = await world(seed);
    let [a, b] = devices as [Device, Device];
    start(b, 'b1', 'm2');
    w.clock.advance(30 * MIN);
    complete(b, 'b1');
    await b.sync();
    start(a, 'a1', 'm1');
    a.act({ type: 'session/rename', id: 'a1', taskName: 'Latin' });
    w.clock.advance(30 * MIN);
    complete(a, 'a1');
    start(a, 'a2', 'm3');
    a.saver.flush(); // what the gardener did is on disk; the crash hits the sync
    a.crashAt(crash);
    const run = a.engine.sync();
    if (crash) {
      await a.whenCrashed();
      a = w.reboot(a); // the tab died there; it opens again on the same storage
      await w.settle();
    } else await run;
    await syncAll(w, [a, b]);
    return { a, b, g: converged([a, b]) };
  }

  it('a sync that is not interrupted (the reference)', async () => {
    const { g } = await scenario('crash-none', null);
    expect(logIds(g)).toEqual(['a1', 'b1']);
  }, 60_000);

  for (const step of ['pulled', 'applied', 'based', 'pushed'] as const) {
    it(`killed after "${step}": nothing lost, nothing counted twice, the same garden as without the crash`, async () => {
      const reference = (await scenario(`crash-ref-${step}`, null)).g;
      const { a, g } = await scenario(`crash-${step}`, step);
      expect(sameShared(g, reference)).toBe(true);
      expect(logIds(g)).toEqual(['a1', 'b1']);
      expect(g.stats).toEqual({ totalMinutes: 50, completed: 2, cancelled: 0 });
      expect(g.log.find((e: SessionLogEntry) => e.id === 'a1')?.taskName).toBe('Latin');
      expect(liveIds(g)).toEqual(['a2']);
      if (step === 'pushed') {
        // the push landed: the new tab finds its own document on the server and does not push it again
        expect(puts(a)).toEqual([]);
      }
    }, 60_000);
  }
});

describe('backups before risky merges', () => {
  it('kept exactly when a merge changes sessions in progress or removes plants, the last three only', async () => {
    const { w, devices } = await world('backups');
    const [a, b] = devices as [Device, Device];
    const keys = () => backupKeys(a.storage.view());
    b.act({ type: 'fauna/seen', id: 'heron' });
    await b.sync();
    await a.sync();
    expect(keys()).toEqual([]); // nothing in progress changed, no plant removed

    w.clock.advance(1000);
    const beforeStart = a.store.get();
    start(b, 'b1', 'm1');
    await b.sync();
    await a.sync();
    expect(keys()).toEqual([`${BACKUP_PREFIX}${w.clock.now()}`]);
    expect(JSON.parse(a.storage.items.get(keys()[0]!)!)).toEqual(JSON.parse(JSON.stringify(beforeStart)));

    // a plant pressed on b (a session started over it) is removed on a
    w.clock.advance(30 * MIN);
    complete(b, 'b1');
    await b.sync();
    await a.sync();
    expect(keys().length).toBe(2);
    start(b, 'b2', 'm1');
    w.clock.advance(30 * MIN);
    complete(b, 'b2');
    a.act({ type: 'tip/retire', id: 'x' });
    await b.sync();
    await a.sync();
    expect(a.store.get().plants.map((p) => p.id)).toEqual(['b2']);
    expect(keys().length).toBe(3);
    w.clock.advance(1000);
    start(b, 'b3', 'm2');
    await b.sync();
    await a.sync();
    const now = keys();
    expect(now.length).toBe(3);
    expect(now.at(-1)).toBe(`${BACKUP_PREFIX}${w.clock.now()}`);
    expect(b.storage.view().length).toBeGreaterThan(0);
    expect(backupKeys(b.storage.view()).length).toBeLessThanOrEqual(3);
  }, 60_000);
});

describe('what the engine refuses to guess', () => {
  it('more than nine in progress: keeps the local copy, does not push, retries later', async () => {
    const { w, devices } = await world('overflow', 4);
    const slots = [['m1', 'japanese-garden', 'violet'], ['m2', 'japanese-garden', 'fern'], ['r1', 'coast', 'violet']] as const;
    for (const d of devices) {
      d.net.offline = true;
      for (const [i, [slot, sc, sp]] of slots.entries()) start(d, `${d.name}-${i}`, slot, sc, sp);
    }
    for (const d of devices) d.net.offline = false;
    const [d0, d1, d2, d3] = devices as [Device, Device, Device, Device];
    for (const d of [d0, d1, d2]) await d.sync();
    const mine = d3.store.get();
    const before = puts(d3).length;
    await d3.sync();
    expect(d3.engine.status()).toMatchObject({ state: 'error', reason: 'overflow', nextAttemptAt: w.clock.now() + BACKOFF_FIRST_MS });
    expect(d3.store.get()).toBe(mine);
    expect(puts(d3).length).toBe(before);
    expect(liveIds(await serverDoc(d0)).length).toBe(9);
    for (const id of liveIds(d0.store.get())) d0.act({ type: 'session/cancel', id, now: d0.now() });
    await d0.sync();
    await w.advance(BACKOFF_FIRST_MS);
    expect(d3.engine.status()).toMatchObject({ state: 'idle' });
    expect(liveIds(await serverDoc(d0)).length).toBe(9);
  }, 60_000);

  it('a newer garden on the server: pauses as outdated, sends nothing more, keeps working locally', async () => {
    const { w, devices } = await world('outdated-pull');
    const [a] = devices as [Device];
    const accountId = a.accounts.status().accountId;
    await db.query(`UPDATE gardens SET schema_version = 6, doc = jsonb_set(doc, '{version}', '6'), revision = revision + 1 WHERE account_id = $1`, [accountId]);
    start(a, 'a1');
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'paused', reason: 'client-outdated' });
    const n = requests(a);
    start(a, 'a2', 'm2');
    await w.advance(10 * MIN);
    expect(requests(a)).toBe(n);
    expect(liveIds(a.store.get())).toEqual(['a1', 'a2']);
  }, 60_000);

  it('a push answered with a newer schema version: the base moves, then the engine pauses as outdated', async () => {
    const { devices } = await world('outdated-push');
    const [a] = devices as [Device];
    a.net.intercept = (method) => (method === 'PUT' ? json(200, { revision: 41, schemaVersion: 6 }) : null);
    start(a, 'a1');
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'paused', reason: 'client-outdated', unsynced: false });
    const meta = [...a.meta.records.values()][0] as { revision: number };
    expect(meta.revision).toBe(41);
  }, 60_000);

  it('an older server (409 server_outdated) backs off and retries', async () => {
    const { w, devices } = await world('outdated-server');
    const [a] = devices as [Device];
    a.net.intercept = (method) => (method === 'PUT' ? json(409, { error: 'server_outdated', message: 'older' }) : null);
    start(a, 'a1');
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'error', reason: 'server-outdated', nextAttemptAt: w.clock.now() + BACKOFF_FIRST_MS });
    a.net.intercept = undefined;
    await w.advance(BACKOFF_FIRST_MS);
    expect(a.engine.status().state).toBe('idle');
  }, 60_000);

  it('a 429 waits as long as the server asks', async () => {
    const { w, devices } = await world('rate-limited');
    const [a] = devices as [Device];
    a.net.intercept = () => new Response(JSON.stringify({ error: 'too_many_requests', message: 'slow' }), { status: 429, headers: { 'retry-after': '60' } });
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'error', reason: 'rate-limited', nextAttemptAt: w.clock.now() + 60_000 });
  }, 60_000);

  it('a 429 that asks for a day is asked again within minutes, and the status knows since when', async () => {
    const { w, devices } = await world('rate-limited-day');
    const [a] = devices as [Device];
    const since = w.clock.now();
    a.net.intercept = () => new Response(JSON.stringify({ error: 'too_many_requests', message: 'slow' }), { status: 429, headers: { 'retry-after': '86400' } });
    start(a, 'a1');
    await a.sync();
    expect(a.engine.status()).toMatchObject({ reason: 'rate-limited', nextAttemptAt: since + LIMITED_MAX_MS, failingSince: since });
    expect(LIMITED_MAX_MS).toBeLessThanOrEqual(15 * MIN);
    await w.advance(LIMITED_MAX_MS);
    expect(a.engine.status()).toMatchObject({ reason: 'rate-limited', failingSince: since });
    a.net.intercept = undefined;
    await w.advance(LIMITED_MAX_MS);
    expect(a.engine.status()).toMatchObject({ state: 'idle', failingSince: null });
    expect(liveIds(await serverDoc(a))).toEqual(['a1']);
  }, 60_000);

  it('a garden over the server’s limit says so, stays here, still takes in the others, and is not sent again and again', async () => {
    const { w, devices } = await world('too-large');
    const [a, b] = devices as [Device, Device];
    a.net.intercept = (method) => (method === 'PUT' ? json(413, { error: 'payload_too_large', message: 'big' }) : null);
    start(a, 'a1');
    start(b, 'b1', 'm2');
    await b.sync();
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'error', reason: 'too-large', nextAttemptAt: w.clock.now() + PERIOD_MS, unsynced: true });
    expect(liveIds(a.store.get())).toEqual(['a1', 'b1']);
    const n = puts(a).length;
    await w.advance(PERIOD_MS - 1);
    expect(puts(a).length).toBe(n);
    a.net.intercept = undefined;
    await w.advance(1);
    expect(a.engine.status().state).toBe('idle');
  }, 60_000);

  it('a revoked device: the record is cleared, the garden stays, nothing is sent until it signs in again', async () => {
    const { w, devices } = await world('revoked');
    const [a, b] = devices as [Device, Device];
    const list = await b.api.devices();
    if (list.kind !== 'ok') throw new Error('devices');
    const id = list.value.find((d) => !d.current)!.id;
    expect((await b.api.removeDevice(id)).kind).toBe('ok');
    start(a, 'a1');
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'paused', reason: 'device-removed' });
    expect(a.accounts.status().signedIn).toBe(false);
    expect(liveIds(a.store.get())).toEqual(['a1']);
    const n = requests(a);
    start(a, 'a2', 'm2');
    await w.advance(10 * MIN);
    expect(requests(a)).toBe(n);
    const { signIn } = await import('./sync-testing');
    const me = await b.api.me();
    if (me.kind !== 'ok' || me.value.username === null) throw new Error('me');
    await signIn(a, me.value.username);
    await w.settle();
    expect(a.engine.status().state).toBe('idle');
    await syncAll(w, devices);
    expect(liveIds(converged(devices))).toEqual(['a1', 'a2']);
  }, 60_000);

  it('signed out: nothing is sent; signing in starts syncing', async () => {
    const w = await syncWorld(db, 'signed-out');
    const a = w.device({ name: 'a', initial: GARDEN });
    await w.settle();
    expect(a.engine.status()).toMatchObject({ state: 'paused', reason: 'signed-out', leader: true });
    start(a, 'a1');
    await w.advance(10 * MIN);
    expect(requests(a)).toBe(0);
    await w.account(a);
    await w.settle();
    expect(a.engine.status().state).toBe('idle');
    expect(liveIds(await serverDoc(a))).toEqual(['a1']);
  }, 60_000);

  it('an import that replaces the garden pauses syncing; link("remote") takes the account garden back, with a backup', async () => {
    const { w, devices } = await world('import-remote');
    const [a, b] = devices as [Device, Device];
    start(a, 'a1');
    w.clock.advance(30 * MIN);
    complete(a, 'a1');
    await a.sync();
    const older = createDefaultState(T0); // an older export of the same garden: a1 is missing
    a.act({ type: 'state/replace', state: older });
    const n = requests(a);
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'paused', reason: 'replaced' });
    expect(requests(a)).toBe(n); // decided before anything is sent
    await w.advance(CHANGE_DELAY_MS);
    expect(a.engine.status()).toMatchObject({ state: 'paused', reason: 'replaced' });
    await a.engine.link('remote');
    expect(logIds(a.store.get())).toEqual(['a1']);
    expect(a.engine.status().state).toBe('idle');
    const backup = backupKeys(a.storage.view()).at(-1)!;
    expect(JSON.parse(a.storage.items.get(backup)!).log).toEqual([]);
    await syncAll(w, devices);
    expect(logIds(converged(devices))).toEqual(['a1']);
    expect(b.engine.status().state).toBe('idle');
  }, 60_000);

  it('a reset is detected the same way; link("combine") merges it into the account garden', async () => {
    const { w, devices } = await world('reset-combine');
    const [a, b] = devices as [Device, Device];
    start(b, 'b1');
    w.clock.advance(30 * MIN);
    complete(b, 'b1');
    await b.sync();
    await a.sync();
    a.act({ type: 'state/reset', now: w.clock.now() });
    start(a, 'a1', 'm2');
    await a.sync();
    expect(a.engine.status()).toMatchObject({ state: 'paused', reason: 'replaced' });
    await a.engine.link('combine');
    await syncAll(w, devices);
    const g = converged(devices);
    expect(logIds(g)).toEqual(['b1']);
    expect(liveIds(g)).toEqual(['a1']);
    expect(g.createdAt).toBe(T0);
  }, 60_000);

  it('a device with its own garden signing in: paused as unlinked until U11 combines', async () => {
    const { w, devices } = await world('unlinked');
    const [a] = devices as [Device];
    start(a, 'a1');
    await a.sync();
    const c = w.device({ name: 'c', initial: createDefaultState(T0 + 5) });
    start(c, 'c1', 'm2');
    const me = await a.api.me();
    if (me.kind !== 'ok' || me.value.username === null) throw new Error('me');
    const { signIn } = await import('./sync-testing');
    await signIn(c, me.value.username);
    await w.settle();
    expect(c.engine.status()).toMatchObject({ state: 'paused', reason: 'unlinked' });
    expect(puts(c)).toEqual([]);
    await c.engine.link('combine');
    await syncAll(w, [a, c]);
    const g = converged([a, c]);
    expect(liveIds(g)).toEqual(['a1', 'c1']);
    expect(g.createdAt).toBe(T0);
  }, 60_000);

  it('device-local fields are never pushed nor taken from another device', async () => {
    const { devices } = await world('device-local');
    const [a, b] = devices as [Device, Device];
    a.act({ type: 'scenery/view', id: 'coast' });
    a.act({ type: 'settings/update', patch: { notifications: 'granted' } });
    a.act({ type: 'settings/update', patch: { muted: false } });
    await a.sync();
    const doc = await serverDoc(a);
    expect(doc.scenery).toBe('japanese-garden');
    expect(doc.settings).toMatchObject({ notifications: 'unasked', muted: false });
    b.act({ type: 'settings/update', patch: { notifications: 'denied' } });
    await b.sync();
    expect(b.store.get().scenery).toBe('japanese-garden');
    expect(b.store.get().settings).toMatchObject({ notifications: 'denied', muted: false });
    await a.sync();
    expect(a.store.get().scenery).toBe('coast');
    expect(a.store.get().settings.notifications).toBe('granted');
  }, 60_000);

  it('a setting changed on another device reaches the settings listeners, and only that', async () => {
    const { w, devices } = await world('settings-events');
    const [a, b] = devices as [Device, Device];
    const bus = createEventBus();
    const events: string[] = [];
    for (const name of EVENT_NAMES) bus.on(name, () => events.push(name));
    const controller = createSessionController({ store: b.store, clock: w.clock, bus, species: [], slots: [], ticker: createIntervalTicker(), seed: 1 });
    a.act({ type: 'settings/update', patch: { muted: false } });
    a.act({ type: 'fauna/seen', id: 'heron' });
    await a.sync();
    await b.sync();
    expect(b.store.get().settings.muted).toBe(false);
    expect(events).toEqual(['settings:changed']);
    await b.sync();
    expect(events).toEqual(['settings:changed']);
    controller.dispose();
  }, 60_000);
});

describe('triggers and timing (a fake clock; nothing sleeps)', () => {
  it('boot syncs at once; a change syncs 5 s later, not reset by further changes; every 30 min while visible', async () => {
    let shown = true;
    const w = await syncWorld(db, 'triggers');
    const a = w.device({ name: 'a', initial: GARDEN, visible: () => shown });
    await w.account(a);
    await w.settle();
    const n0 = requests(a);
    a.act({ type: 'fauna/seen', id: 'heron' });
    await w.advance(1000);
    a.act({ type: 'fauna/seen', id: 'frog' });
    await w.advance(CHANGE_DELAY_MS - 1001);
    expect(requests(a)).toBe(n0);
    await w.advance(1);
    expect(puts(a).at(-1)).toMatchObject({ status: 200 });
    const n1 = requests(a);
    expect(PERIOD_MS).toBe(30 * 60_000);
    await w.advance(PERIOD_MS - 1);
    expect(requests(a)).toBe(n1);
    await w.advance(1);
    expect(a.net.log!.slice(n1).map((r) => `${r.method} ${r.status}`)).toEqual(['GET 304']);
    shown = false;
    await w.advance(PERIOD_MS);
    const n2 = requests(a);
    await w.advance(3 * PERIOD_MS);
    expect(requests(a)).toBe(n2);
    shown = true;
    a.engine.onVisible();
    await w.settle();
    expect(requests(a)).toBe(n2 + 1);
    a.engine.onOnline();
    await w.settle();
    expect(requests(a)).toBe(n2 + 2);
    // a new tab: the boot sync runs once the engine starts, with no timer
    const again = w.reboot(a);
    await w.settle();
    expect(requests(again)).toBe(1);
  }, 60_000);

  it('a touch asks again when the last answer is some minutes old, and only then', async () => {
    const w = await syncWorld(db, 'touch');
    const [a, b] = [w.device({ name: 'a', initial: GARDEN }), w.device({ name: 'b', initial: GARDEN })];
    await w.account(a, b);
    await w.settle();
    start(b, 'b1');
    await b.sync();
    const n = requests(a);
    await w.advance(TOUCH_AFTER_MS - 1);
    a.engine.onTouch();
    await w.settle();
    expect(requests(a)).toBe(n);
    await w.advance(1);
    for (let i = 0; i < 5; i++) a.engine.onTouch();
    await w.settle();
    expect(liveIds(a.store.get())).toEqual(['b1']);
    expect(requests(a)).toBe(n + 1);
    a.net.offline = true;
    await a.sync();
    const failed = requests(a);
    await w.advance(1000);
    a.engine.onTouch(); // not during a backoff
    await w.settle();
    expect(requests(a)).toBe(failed);
  }, 60_000);

  it('the clock skew comes from the server Date header and is only reported', async () => {
    const w = await syncWorld(db, 'skew');
    const a = w.device({ name: 'a', initial: GARDEN, skew: -7 * MIN });
    await w.account(a);
    await w.settle();
    const skew = a.engine.status().skewMs as number;
    expect(skew).toBeGreaterThan(7 * MIN - 1000);
    expect(skew).toBeLessThanOrEqual(7 * MIN);
    expect(a.store.get().createdAt).toBe(T0);
  }, 60_000);
});

describe('the pagehide push', () => {
  it('sends with keepalive, uncompressed, under 60 KB; the answer moves the base', async () => {
    const { w, devices } = await world('keepalive');
    const [a] = devices as [Device];
    expect(a.engine.onPageHide()).toBe(false); // nothing to send
    start(a, 'a1');
    expect(a.engine.onPageHide()).toBe(true);
    const put = puts(a).at(-1)!;
    expect(put).toMatchObject({ keepalive: true, ifMatch: expect.stringMatching(/^"\d+"$/) });
    const sent = w.server.seen.filter((r) => r.method === 'PUT').at(-1)!;
    expect(sent.headers['content-encoding']).toBeUndefined(); // compression is async; pagehide is not
    expect(sent.headers['content-type']).toBe('application/json');
    await w.settle();
    expect(put.status).toBe(200);
    expect(liveIds(await serverDoc(a))).toEqual(['a1']);
    const n = puts(a).length;
    await a.sync();
    expect(puts(a).length).toBe(n);
  }, 60_000);

  it('hiding the page sends a small change at once, and a large garden the usual way', async () => {
    const { w, devices } = await world('hide');
    const [a] = devices as [Device];
    const quiet = requests(a);
    a.engine.onHide();
    await w.settle();
    expect(requests(a)).toBe(quiet); // nothing to send
    start(a, 'a1');
    a.engine.onHide();
    expect(a.engine.onPageHide()).toBe(false); // already on its way
    await w.settle();
    expect(puts(a).at(-1)).toMatchObject({ keepalive: true, status: 200 });
    const g = a.store.get();
    const entry = (i: number): SessionLogEntry => ({ id: `old-${i}`, outcome: 'cancelled', taskName: 'A long-ish task name for weight', speciesId: 'violet', sceneryId: 'japanese-garden', slotId: 'm1', seed: 1, plan: PLAN, goalMinutes: 25, focusedMinutes: 3, startedAt: T0 + i, endedAt: T0 + i + 1 });
    a.act({ type: 'state/replace', state: { ...g, log: Array.from({ length: 250 }, (_, i) => entry(i)), stats: { ...g.stats, cancelled: 250 } } });
    const before = puts(a).length;
    a.engine.onHide();
    await w.settle();
    expect(puts(a).slice(before)).toMatchObject([{ status: 200 }]);
    expect(puts(a).at(-1)?.keepalive).toBeFalsy();
    a.net.intercept = () => new Response('{"error":"too_many_requests"}', { status: 429, headers: { 'retry-after': '600' } });
    a.act({ type: 'fauna/seen', id: 'heron' });
    await a.sync();
    const limited = requests(a);
    a.engine.onHide(); // asked to wait
    await w.settle();
    expect(requests(a)).toBe(limited);
  }, 60_000);

  it('a garden over the limit is left for the next open', async () => {
    const { w, devices } = await world('keepalive-big');
    const [a] = devices as [Device];
    const g = a.store.get();
    const entry = (i: number): SessionLogEntry => ({ id: `old-${i}`, outcome: 'cancelled', taskName: 'A long-ish task name for weight', speciesId: 'violet', sceneryId: 'japanese-garden', slotId: 'm1', seed: 1, plan: PLAN, goalMinutes: 25, focusedMinutes: 3, startedAt: T0 + i, endedAt: T0 + i + 1 });
    const log = Array.from({ length: 250 }, (_, i) => entry(i));
    a.act({ type: 'state/replace', state: { ...g, log, stats: { ...g.stats, cancelled: 250 } } });
    expect(JSON.stringify(a.store.get()).length).toBeGreaterThan(KEEPALIVE_MAX_BYTES);
    const n = requests(a);
    expect(a.engine.onPageHide()).toBe(false);
    expect(requests(a)).toBe(n);
    await a.sync();
    expect((await serverDoc(a)).log.length).toBe(250);
    expect(w.clock.now()).toBeGreaterThan(0);
  }, 60_000);
});

describe('several tabs', () => {
  it('only the lock holder syncs; the other adopts its saves without losing newer local work; the lock passes on', async () => {
    const w = await syncWorld(db, 'tabs');
    const locks = createFakeLocks();
    const storage = new SharedStorage();
    const accountStorage = new SharedStorage();
    const t1 = w.device({ name: 't1', initial: GARDEN, storage, accountStorage, locks });
    const other = w.device({ name: 'phone', initial: GARDEN });
    await w.account(t1, other);
    await w.settle();
    const t2 = w.device({ name: 't2', storage, accountStorage, locks, meta: t1.meta });
    await w.settle();
    expect(t1.engine.status().leader).toBe(true);
    expect(t2.engine.status().leader).toBe(false);
    expect(locks.holders()).toBe(1);

    t2.act({ type: 'scenery/view', id: 'coast' });
    start(t2, 't2-a', 'm1');
    await w.advance(300); // t2's saver writes; t1 adopts it
    expect(liveIds(t1.store.get())).toEqual(['t2-a']);
    expect(t1.store.get().scenery).toBe('japanese-garden'); // device-local: not adopted
    t2.act({ type: 'session/rename', id: 't2-a', taskName: 'Newer, unsaved' });

    start(other, 'phone-a', 'm2');
    await other.sync();
    await t1.sync(); // t1 merges the phone's session and saves at once
    await w.settle();
    const g2 = t2.store.get();
    expect(liveIds(g2)).toEqual(['phone-a', 't2-a']);
    expect(g2.session?.id === 't2-a' ? g2.session.taskName : g2.waiting.find((s) => s.id === 't2-a')?.taskName).toBe('Newer, unsaved');
    expect(g2.scenery).toBe('coast');

    await w.advance(10 * MIN);
    expect(requests(t2)).toBe(0); // only the lock holder talks to the server
    expect(storage.queue.length).toBe(0); // no back and forth between the tabs
    expect(liveIds(await serverDoc(other))).toEqual(['phone-a', 't2-a']);
    expect(JSON.parse(storage.items.get(STORAGE_KEY)!).waiting.length + 1).toBe(2);

    t1.engine.stop(); // the first tab closes: the second takes the lock and syncs
    await w.settle();
    expect(t2.engine.status().leader).toBe(true);
    expect(requests(t2)).toBeGreaterThan(0);
    await syncAll(w, [t2, other]);
    expect((await serverDoc(other)).waiting.concat((await serverDoc(other)).session ?? []).find((s) => s.id === 't2-a')?.taskName).toBe('Newer, unsaved');
  }, 60_000);

  it('a tab closed while waiting for the lock passes it on', async () => {
    const w = await syncWorld(db, 'tabs-lock');
    const locks = createFakeLocks();
    const storage = new SharedStorage();
    const t1 = w.device({ name: 't1', initial: GARDEN, storage, locks });
    const t2 = w.device({ name: 't2', storage, locks });
    const t3 = w.device({ name: 't3', storage, locks });
    await w.settle();
    t2.engine.stop();
    t1.engine.stop();
    await w.settle();
    expect(t2.engine.status().leader).toBe(false);
    expect(t3.engine.status().leader).toBe(true);
    expect(locks.holders()).toBe(1);
  }, 60_000);

  it('another tab that reset the garden is followed, with a backup of what this tab had', async () => {
    const w = await syncWorld(db, 'tabs-reset');
    const storage = new SharedStorage();
    const t1 = w.device({ name: 't1', initial: GARDEN, storage });
    const t2 = w.device({ name: 't2', storage });
    start(t1, 'a1');
    await w.advance(300);
    expect(liveIds(t2.store.get())).toEqual(['a1']);
    t2.act({ type: 'state/reset', now: w.clock.now() });
    await w.advance(300);
    expect(t1.store.get().createdAt).toBe(w.clock.now() - 300);
    expect(liveIds(t1.store.get())).toEqual([]);
    expect(backupKeys(t1.storage.view()).length).toBe(1);
  }, 60_000);
});

describe('several tabs: one document', () => {
  async function tabs(seed: string, count: number) {
    const w = await syncWorld(db, seed);
    const locks = createFakeLocks();
    const storage = new SharedStorage();
    const accountStorage = new SharedStorage();
    const first = w.device({ name: 't0', initial: GARDEN, storage, accountStorage, locks });
    await w.account(first);
    const list = [first];
    for (let i = 1; i < count; i++) {
      const tab = w.device({ name: `t${i}`, storage, accountStorage, locks, meta: first.meta });
      tab.accounts.reload();
      list.push(tab);
    }
    await w.settle();
    return { w, list };
  }

  it('a field changed in two tabs at the same moment ends the same in both, and nothing keeps trading', async () => {
    const { w, list } = await tabs('tabs-conflict', 2);
    const [a, b] = list as [Device, Device];
    a.act({ type: 'settings/update', patch: { lastGoalMinutes: 20 } });
    b.act({ type: 'settings/update', patch: { lastGoalMinutes: 40 } });
    await w.advance(2000);
    expect(sameShared(a.store.get(), b.store.get())).toBe(true);
    expect([20, 40]).toContain(a.store.get().settings.lastGoalMinutes);
    expect(a.storage.queue.length).toBe(0);
    await w.advance(10 * MIN);
    expect(a.storage.queue.length).toBe(0);
    expect(sameShared(a.store.get(), await serverDoc(a))).toBe(true);
  }, 60_000);

  it('three tabs: settings and records saved in one tab survive what the others save meanwhile', async () => {
    const { w, list } = await tabs('tabs-three', 3);
    const [a, b, c] = list as [Device, Device, Device];
    b.act({ type: 'settings/update', patch: { lastGoalMinutes: 30 } });
    await w.settle(); // the others take it in
    c.act({ type: 'fauna/seen', id: 'heron' }); // saved by a tab that already knows the setting
    a.act({ type: 'tip/retire', id: 'tip-a' }); // saved by a tab that has not yet seen c's save
    b.act({ type: 'settings/update', patch: { muted: false } });
    await w.advance(2000);
    for (const t of list) {
      const g = t.store.get();
      expect(g.settings, t.name).toMatchObject({ lastGoalMinutes: 30, muted: false });
      expect(g.faunaSeen, t.name).toEqual(['heron']);
      expect(Object.keys(g.tips), t.name).toEqual(['tip-a']);
    }
    expect(a.storage.queue.length).toBe(0);
  }, 60_000);
});

describe('helpers', () => {
  const entry = (id: string): SessionLogEntry => ({ id, outcome: 'completed', taskName: id, speciesId: 'violet', sceneryId: 'japanese-garden', slotId: 'm1', seed: 1, plan: PLAN, goalMinutes: 25, focusedMinutes: 25, startedAt: T0, endedAt: T0 + 1 });

  it('replacedSince: a later createdAt, or a log entry or pressed flower of the base missing', () => {
    const base = { ...GARDEN, log: [entry('x')], pressed: [makePressed({ id: 'p' })] };
    expect(replacedSince(base, base)).toBe(false);
    expect(replacedSince(base, { ...base, log: [entry('x'), entry('y')] })).toBe(false);
    expect(replacedSince(base, { ...base, createdAt: T0 - 5 })).toBe(false); // a combine keeps the earlier
    expect(replacedSince(base, { ...base, createdAt: T0 + 5 })).toBe(true); // a reset
    expect(replacedSince(base, { ...base, log: [] })).toBe(true); // an older export
    expect(replacedSince(base, { ...base, pressed: [] })).toBe(true);
  });

  it('trustedBase drops what the other tab neither holds nor ended; risky and losesWork', () => {
    const s1 = makeSession({ id: 's1', slotId: 'm1' });
    const s2 = makeSession({ id: 's2', slotId: 'm2' });
    const base = { ...GARDEN, session: s1, waiting: [s2], plants: [makePlant({ id: 'p1', slotId: 'm3' }), makePlant({ id: 'p2', slotId: 'p1' }), makePlant({ id: 'p3', slotId: 'p2' })] };
    const incoming = { ...GARDEN, waiting: [s2], log: [entry('gone')], plants: [base.plants[0]!], pressed: [makePressed({ id: 'p2-2' })] };
    const t = trustedBase(base, incoming)!;
    expect(t.plants.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(t.session).toBeNull();
    expect(t.waiting.map((s) => s.id)).toEqual(['s2']);
    expect(trustedBase(null, incoming)).toBeNull();
    expect(risky(base, base)).toBe(false);
    expect(risky(base, { ...base, waiting: [] })).toBe(true);
    expect(risky(base, { ...base, plants: base.plants.slice(1) })).toBe(true);
    expect(losesWork(base, { ...base, plants: base.plants.slice(1), pressed: [makePressed({ id: 'p1' })] })).toBe(false);
    expect(losesWork(base, { ...base, plants: base.plants.slice(1) })).toBe(true);
    expect(losesWork(base, { ...base, session: null, log: [entry('s1')] })).toBe(false);
    expect(losesWork(base, { ...base, session: null })).toBe(true);
  });

  it('forServer and withDeviceLocal swap only the device-local fields', () => {
    const mine: GardenState = { ...GARDEN, scenery: 'coast', settings: { ...GARDEN.settings, notifications: 'granted', muted: false } };
    expect(forServer(mine)).toEqual({ ...mine, scenery: 'japanese-garden', settings: { ...mine.settings, notifications: 'unasked' } });
    expect(withDeviceLocal(forServer(mine), mine)).toEqual(mine);
    expect(sameShared(forServer(mine), mine)).toBe(true);
  });

  it('keepBackup keeps the last three and makes room when storage is full', () => {
    const storage = new SharedStorage();
    const view = storage.view();
    view.setItem(STORAGE_KEY, JSON.stringify(GARDEN));
    for (let i = 0; i < 5; i++) keepBackup(view, GARDEN, 100 + i);
    expect(backupKeys(view)).toEqual([102, 103, 104].map((t) => `${BACKUP_PREFIX}${t}`));
    expect(keepBackup(view, GARDEN, 104)).toBe(`${BACKUP_PREFIX}105`); // the same millisecond gets the next key
    storage.quota = [...storage.items].reduce((n, [k, v]) => n + k.length + v.length, 0) + 10;
    expect(keepBackup(view, GARDEN, 200)).toBe(`${BACKUP_PREFIX}200`); // the oldest made room
    expect(backupKeys(view).length).toBe(3);
    storage.quota = JSON.stringify(GARDEN).length + STORAGE_KEY.length; // no room at all
    expect(keepBackup(view, GARDEN, 300)).toBeNull();
    expect(view.getItem(STORAGE_KEY)).toBe(JSON.stringify(GARDEN));
  });
});
