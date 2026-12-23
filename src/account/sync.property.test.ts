import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../server/src/db';
import { openTestDb } from '../../server/src/test/helpers';
import { deepEqual, logStats } from '../core/merge';
import { validateState } from '../core/persistence';
import { createRng, type Rng } from '../core/rng';
import { createDefaultState, inProgressSessions, type Action, type GardenState } from '../core/state';
import { addDays, makeSchedule, type Schedule } from '../core/schedule';
import { defaultSoundscape } from '../core/soundscape';
import { sameShared, type SyncStep } from './sync';
import { createFakeLocks, MIN, randomAction, randomGarden, SharedStorage, syncWorld, T0, type Device, type SyncWorld } from './sync-testing';

/**
 * End to end (ADR 0409): two or three devices, sometimes a second and third tab, each with its own store,
 * account record, base and engine, act at random through the real reducer and sync through the
 * real server, with races, lost connections, crashes between steps and the engine's own timers.
 * Afterwards every device converges, and nothing seen anywhere was lost or counted twice. A
 * failure names its run: set ONLY to replay it.
 */

const RUNS = 120;
const ONLY: number | null = null;
const STEPS: readonly SyncStep[] = ['pulled', 'applied', 'based', 'pushed'];

let db: Db;
beforeAll(async () => {
  db = await openTestDb();
}, 60_000);
afterAll(async () => {
  await db.close();
});

interface Seen {
  log: Map<string, number>;
  live: Set<string>;
  plants: Set<string>;
  pressed: Set<string>;
}

function record(seen: Seen, g: GardenState): void {
  for (const e of g.log) seen.log.set(e.id, Math.max(seen.log.get(e.id) ?? 0, e.focusedMinutes));
  for (const s of inProgressSessions(g)) seen.live.add(s.id);
  for (const p of g.plants) seen.plants.add(p.id);
  for (const f of g.pressed) seen.pressed.add(f.id);
}

interface Tally {
  syncs: number;
  races: number;
  crashes: number;
  offline: number;
  adopted: number;
  conflicts: number;
  followersApart: number;
  threeTabRuns: number;
  lost: number;
  tabRuns: number;
}

async function scenario(run: number, tally: Tally): Promise<void> {
  const rng: Rng = createRng(`sync-${run}`);
  const { doc, now } = randomGarden(rng, 'base');
  const w: SyncWorld = await syncWorld(db, `prop${run}`);
  w.clock.set(now);
  const count = rng.chance(0.5) ? 2 : 3;
  const skews = [0, 0, 30_000, -45_000, 3 * MIN];
  // two devices: the first one sometimes has a second and a third tab (one origin, one lock, one IndexedDB)
  const tabs = count === 2 && rng.chance(0.5);
  const extraTabs = tabs ? rng.int(1, 2) : 0;
  const locks = tabs ? createFakeLocks() : null;
  const storage = tabs ? new SharedStorage() : undefined;
  const accountStorage = tabs ? new SharedStorage() : undefined;
  const skew0 = rng.pick(skews);
  const devices: Device[] = Array.from({ length: count }, (_, i) =>
    i === 0 ? w.device({ name: 'd0', initial: doc, skew: skew0, storage, accountStorage, locks }) : w.device({ name: `d${i}`, initial: doc, skew: rng.pick(skews) }),
  );
  await w.account(devices[0]!, ...devices.slice(1));
  if (tabs) {
    tally.tabRuns++;
    if (extraTabs === 2) tally.threeTabRuns++;
    for (let t = 0; t < extraTabs; t++) {
      const tab = w.device({ name: `d0-tab${t}`, skew: skew0, storage, accountStorage, locks, meta: devices[0]!.meta });
      tab.accounts.reload();
      devices.push(tab);
    }
  }
  await w.settle();

  const seen: Seen = { log: new Map(), live: new Set(), plants: new Set(), pressed: new Set() };
  const ids = new Map<string, number>();
  const idOf = (d: Device) => () => {
    const n = ids.get(d.name) ?? 0;
    ids.set(d.name, n + 1);
    return `${d.name}-${run}-${n}`;
  };
  const look = (): void => {
    for (const d of devices) record(seen, d.store.get());
  };
  look();

  for (let step = rng.int(20, 60); step > 0; step--) {
    const i = rng.int(0, devices.length - 1);
    const d = devices[i]!;
    const k = rng.int(0, 99);
    if (k < 45) {
      d.act(randomAction(rng, d.store.get(), d.now(), idOf(d)));
    } else if (k < 60) {
      tally.syncs++;
      await d.sync();
    } else if (k < 68) {
      const other = rng.pick(devices.filter((x) => x !== d));
      tally.races++;
      d.net.offline = false; // a race needs both online
      other.net.offline = false;
      if (rng.chance(0.5)) await Promise.all([d.sync(), other.sync()]);
      else {
        // the other device pushes between this one's pull and its push (sometimes as the gardener acts)
        d.act(randomAction(rng, d.store.get(), d.now(), idOf(d)));
        d.hook = async (at) => {
          if (at !== 'based') return;
          d.hook = null;
          other.act(randomAction(rng, other.store.get(), other.now(), idOf(other)));
          await other.sync();
        };
        await d.sync();
        d.hook = null;
      }
    } else if (k < 74) {
      d.net.offline = !d.net.offline;
      tally.offline++;
    } else if (k < 80 && !tabs) {
      d.saver.flush(); // the crash hits the sync, not the last 300 ms of edits
      d.crashAt(rng.pick(STEPS));
      const done = d.engine.sync();
      await Promise.race([d.whenCrashed(), done]);
      if (d.crashed) {
        tally.crashes++;
        const next = w.reboot(d);
        next.net.offline = d.net.offline;
        devices[i] = next;
      } else d.crashAt(null);
    } else {
      await w.advance(rng.chance(0.5) ? rng.int(1, 6) * 1000 : rng.int(1, 15) * MIN); // the engines' own timers
    }
    look();
  }

  // everyone online and settled: a few rounds of syncs
  for (const d of devices) {
    d.net.offline = false;
    d.crashAt(null);
  }
  await w.advance(1000);
  for (let round = 0; round < 4; round++) {
    for (const d of devices) await d.sync();
    await w.advance(300);
  }
  look();
  if (storage) tally.adopted += storage.delivered;
  for (const d of w.devices) tally.lost += (d.net.log ?? []).filter((r) => r.status === 412).length;
  for (const d of devices) if (d.engine.status().reason === 'conflict') tally.conflicts++;

  const server = await devices[0]!.api.getGarden();
  if (server.kind !== 'ok' || !server.value.changed) throw new Error('no server garden');
  const final = validateState(server.value.doc);
  if (!final.ok) throw new Error(`server garden invalid: ${final.error.message}`);
  const g = final.value.state;
  expect(deepEqual(g, server.value.doc), 'the server holds a normal garden').toBe(true);

  for (const d of devices) {
    if (d.engine.status().leader) expect(d.engine.status(), `${d.name} status`).toMatchObject({ state: 'idle', unsynced: false });
    if (d.engine.status().leader) {
      expect(sameShared(d.store.get(), g), `${d.name} converged`).toBe(true);
      continue;
    }
    const mine = d.store.get();
    expect(mine.log.map((e) => e.id).sort(), `${d.name} log`).toEqual(g.log.map((e) => e.id).sort());
    expect(mine.stats, `${d.name} stats`).toEqual(g.stats);
    expect(mine.plants.map((p) => p.id).sort(), `${d.name} plants`).toEqual(g.plants.map((p) => p.id).sort());
    expect(mine.pressed.map((f) => f.id).sort(), `${d.name} pressed`).toEqual(g.pressed.map((f) => f.id).sort());
    expect(inProgressSessions(mine).map((x) => x.id), `${d.name} in progress`).toEqual(inProgressSessions(g).map((x) => x.id));
    if (!sameShared(mine, g)) tally.followersApart++;
    expect(sameShared(mine, g), `${d.name} (a tab that does not sync) holds the same garden`).toBe(true);
  }
  const out = new Map(g.log.map((e) => [e.id, e]));
  for (const [id, minutes] of seen.log) {
    expect(out.has(id), `log ${id} kept`).toBe(true);
    expect(out.get(id)!.focusedMinutes, `minutes of ${id} never shrink`).toBeGreaterThanOrEqual(minutes);
  }
  expect(g.stats, 'stats are what the log says: nothing counted twice').toEqual(logStats(g.log));
  const live = new Set(inProgressSessions(g).map((s) => s.id));
  for (const id of seen.live) expect(live.has(id) || out.has(id), `session ${id} not lost`).toBe(true);
  const plants = new Set(g.plants.map((p) => p.id));
  const pressed = g.pressed.map((f) => f.id);
  for (const id of seen.plants) expect(plants.has(id) || pressed.some((f) => f === id || f.startsWith(`${id}-`)), `plant ${id} kept or pressed`).toBe(true);
  for (const id of seen.pressed) expect(pressed.includes(id), `pressed ${id} kept`).toBe(true);
  await w.server.app.close();
}

describe('property: devices and tabs syncing one garden through the real server', () => {
  it(`${RUNS} seeded scenarios: devices converge, nothing seen is lost or counted twice`, async () => {
    const tally: Tally = { syncs: 0, races: 0, crashes: 0, offline: 0, adopted: 0, conflicts: 0, followersApart: 0, threeTabRuns: 0, lost: 0, tabRuns: 0 };
    for (let run = 0; run < RUNS; run++) {
      if (ONLY !== null && run !== ONLY) continue;
      try {
        await scenario(run, tally);
      } catch (err) {
        throw new Error(`sync property failed at run ${run} (seed "sync-${run}"; set ONLY = ${run} to replay): ${String(err)}`, { cause: err });
      }
    }
    if (ONLY !== null) return;
    console.info('[sync property]', JSON.stringify(tally));
    // the runs reach what they are meant to test
    expect(tally.crashes).toBeGreaterThan(40);
    expect(tally.races).toBeGreaterThan(200);
    expect(tally.offline).toBeGreaterThan(100);
    expect(tally.adopted).toBeGreaterThan(100);
    expect(tally.lost).toBeGreaterThan(40);
  }, 180_000);
});


// ---------------------------------------------------------------------------------------------
// Tabs of one device: an edit is never undone by another tab's adoption
// ---------------------------------------------------------------------------------------------

const TAB_RUNS = 100;

interface Owned {
  muted: boolean | null;
  volume: number | null;
  goal: number | null;
  scheduleName: string | null;
  fauna: Set<string>;
  tips: Set<string>;
}

/** Each tab owns its own fields, so no two tabs ever change the same one: any difference is an undone edit. */
function ownEdit(rng: Rng, tab: number, d: Device, owned: Owned, n: number): void {
  const state = d.store.get();
  switch (tab) {
    case 0: {
      if (rng.chance(0.5)) {
        owned.muted = !state.settings.muted;
        d.act({ type: 'settings/update', patch: { muted: owned.muted } });
      } else {
        owned.volume = 1 + ((n * 7) % 99);
        d.act({ type: 'settings/update', patch: { soundscape: { ...defaultSoundscape(), volume: owned.volume } } });
      }
      return;
    }
    case 1:
      owned.goal = 10 + ((n * 5) % 80);
      d.act({ type: 'settings/update', patch: { lastGoalMinutes: owned.goal } });
      return;
    case 2: {
      owned.scheduleName = `Plan ${n}`;
      const mine = state.schedules.find((x) => x.id === 'sched-own');
      if (!mine) {
        const s = makeSchedule('sched-own', { name: owned.scheduleName, date: addDays('2026-12-10', 1), time: '17:30', repeat: 'daily', lengthMinutes: 25, planId: null }, d.now()) as Schedule;
        d.act({ type: 'schedule/add', schedule: s });
      } else d.act({ type: 'schedule/update', id: 'sched-own', patch: { name: owned.scheduleName } });
      return;
    }
    default: {
      const id = `x${n}`;
      if (rng.chance(0.5)) {
        owned.fauna.add(id);
        d.act({ type: 'fauna/seen', id });
      } else {
        owned.tips.add(`tip-${n}`);
        d.act({ type: 'tip/retire', id: `tip-${n}` } as Action);
      }
    }
  }
}

async function tabScenario(run: number, tally: { tabs: number; edits: number; steps: number }): Promise<void> {
  const rng = createRng(`tabs-${run}`);
  const w = await syncWorld(db, `tabs${run}`);
  const count = rng.int(2, 4);
  const storage = new SharedStorage();
  const accountStorage = new SharedStorage();
  const locks = createFakeLocks();
  const first = w.device({ name: 't0', initial: createDefaultState(T0), storage, accountStorage, locks });
  await w.account(first);
  const tabs: Device[] = [first];
  for (let t = 1; t < count; t++) {
    const tab = w.device({ name: `t${t}`, storage, accountStorage, locks, meta: first.meta });
    tab.accounts.reload();
    tabs.push(tab);
  }
  await w.settle();
  tally.tabs += count;

  const owned: Owned = { muted: null, volume: null, goal: null, scheduleName: null, fauna: new Set(), tips: new Set() };
  let n = 1;
  for (let step = rng.int(15, 45); step > 0; step--) {
    tally.steps++;
    const k = rng.int(0, 99);
    const i = rng.int(0, count - 1);
    if (k < 60) {
      tally.edits++;
      ownEdit(rng, i, tabs[i]!, owned, n++);
    } else if (k < 75) await tabs[i]!.sync();
    else await w.advance(rng.pick([50, 300, 1000, 6000, 3 * MIN]));
  }
  await w.advance(1000);
  for (let round = 0; round < 3; round++) {
    for (const d of tabs) await d.sync();
    await w.advance(300);
  }

  const server = await first.api.getGarden();
  if (server.kind !== 'ok' || !server.value.changed) throw new Error('no server garden');
  const final = validateState(server.value.doc);
  if (!final.ok) throw new Error(`server garden invalid: ${final.error.message}`);
  const g = final.value.state;
  for (const d of tabs) {
    const mine = d.store.get();
    expect(sameShared(mine, g), `${d.name} holds the server's garden`).toBe(true);
    if (owned.muted !== null) expect(mine.settings.muted, `${d.name}: the last mute`).toBe(owned.muted);
    if (owned.volume !== null) expect(mine.settings.soundscape?.volume, `${d.name}: the last volume`).toBe(owned.volume);
    if (owned.goal !== null) expect(mine.settings.lastGoalMinutes, `${d.name}: the last goal`).toBe(owned.goal);
    if (owned.scheduleName !== null) expect(mine.schedules.find((x) => x.id === 'sched-own')?.name, `${d.name}: the last schedule name`).toBe(owned.scheduleName);
    for (const id of owned.fauna) expect(mine.faunaSeen, `${d.name}: ${id} seen`).toContain(id);
    for (const id of owned.tips) expect(Object.keys(mine.tips), `${d.name}: ${id} retired`).toContain(id);
  }
  await w.server.app.close();
}

describe('property: several tabs of one device', () => {
  it(`${TAB_RUNS} seeded runs of two to four tabs: they converge and no tab's edit is undone`, async () => {
    const tally = { tabs: 0, edits: 0, steps: 0 };
    for (let run = 0; run < TAB_RUNS; run++) {
      try {
        await tabScenario(run, tally);
      } catch (err) {
        throw new Error(`tab property failed at run ${run} (seed "tabs-${run}"): ${String(err)}`, { cause: err });
      }
    }
    console.info('[tab property]', JSON.stringify(tally));
    expect(tally.edits).toBeGreaterThan(500);
  }, 180_000);
});
