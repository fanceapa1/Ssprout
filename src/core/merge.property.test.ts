import { describe, expect, it } from 'vitest';
import { deepEqual, logStats, mergeGardens, withoutDeviceLocal, type MergeResult } from './merge';
import { validateState } from './persistence';
import { isCompatible } from './placement';
import { findPlan, type StudyPlan } from './plans';
import { createRng, type Rng } from './rng';
import { addDays, makeSchedule, type Schedule } from './schedule';
import type { SchedulePatch } from './schedule-reducer';
import type { SceneryId } from './sceneries';
import { completionTime, sessionTimeline } from './session';
import { defaultSoundscape } from './soundscape';
import {
  createDefaultState,
  createReducer,
  heldSlotIds,
  inProgressSessions,
  type Action,
  type GardenState,
  type GardenStats,
  type SessionLogEntry,
} from './state';
import { MERGE_SLOTS, MIN, mergeWorld, T0 } from './testing';

/**
 * Property runs of the merge (ADR 0403): seeded scenarios of two or three devices that act on
 * one garden through the real reducer and sync through a compare-and-swap server, as the sync
 * engine will (each keeps its own base and merges again after losing a race). Every merge is
 * checked against the invariants below. A failure names its run: set ONLY to replay it.
 */

const RUNS = 500;
const ONLY: number | null = null;

const reducer = createReducer(mergeWorld);
const SCENERIES: readonly SceneryId[] = ['japanese-garden', 'coast'];
const SPECIES = ['violet', 'fern', 'lotus'];
const ZERO: GardenStats = { totalMinutes: 0, completed: 0, cancelled: 0 };

// ---------------------------------------------------------------------------------------------
// Random valid actions
// ---------------------------------------------------------------------------------------------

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
  const kind = s ? rng.int(0, 5) : 0;
  if (kind === 0 || !s) {
    const schedule = makeSchedule(idOf(), {
      name: rng.pick(['Maths', 'Latin', 'Piano']),
      date: addDays('2026-12-10', rng.int(0, 9)),
      time: rng.pick(['08:00', '17:30', '21:15']),
      repeat: rng.pick(['none', 'daily', 'weekly'] as const),
      lengthMinutes: rng.pick([null, 25]),
      planId: null,
    }, now) as Schedule;
    return { type: 'schedule/add', schedule };
  }
  if (kind === 1) {
    const patch = rng.pick<SchedulePatch>([
      { name: `Renamed ${rng.int(0, 99)}` },
      { time: rng.pick(['07:45', '18:00']) },
      { repeat: rng.pick(['none', 'daily', 'weekdays'] as const) },
      { until: addDays(s.date, rng.int(1, 6)) },
      { lengthMinutes: 25, planId: 'unbroken' },
      { lengthMinutes: null },
    ]);
    return { type: 'schedule/update', id: s.id, patch };
  }
  if (kind === 2) return { type: 'schedule/remove', id: s.id };
  if (kind === 5) return { type: 'schedule/split', id: s.id, date: addDays(s.date, rng.int(1, 5)), newId: idOf(), now, patch: { time: '19:00' } };
  const ids = inProgressSessions(state).map((x) => x.id);
  const note = rng.pick([{ skipped: true as const }, { dismissed: true as const }, { name: 'Moved' }, null, ...(ids.length > 0 ? [{ sessionId: rng.pick(ids) }] : [])]);
  return { type: 'schedule/note', id: s.id, date: addDays(s.date, s.repeat === 'none' ? 0 : rng.int(0, 4)), note };
}

/** One action, valid most of the time (the reducer makes the rest no-ops), at device time `now`. */
function randomAction(rng: Rng, state: GardenState, now: number, idOf: () => string): Action {
  const live = inProgressSessions(state);
  const someLive = () => (live.length > 0 ? rng.pick(live).id : 'none');
  const k = rng.int(0, 99);
  if (k < 20) return randomStart(rng, state, idOf(), now);
  if (k < 28) return { type: 'session/switch', id: state.waiting.length > 0 ? rng.pick(state.waiting).id : 'none', now };
  if (k < 34) return { type: 'session/pause', now };
  if (k < 40) return { type: 'session/resume', now };
  if (k < 44) return state.session ? { type: 'session/water', blockIndex: sessionTimeline(state.session, now).blockIndex, now } : { type: 'session/focusWater', now };
  if (k < 47) return { type: 'session/focusWater', now };
  if (k < 50) return { type: 'session/skipBreak', now };
  if (k < 64) {
    // complete by time, as the controller does: at the moment the plan ended
    const due = live.filter((s) => (completionTime(s) ?? Infinity) <= now);
    const s = due.length > 0 ? rng.pick(due) : state.session;
    return { type: 'session/complete', id: s?.id, now: s ? Math.min(now, completionTime(s) ?? now) : now };
  }
  if (k < 70) return { type: 'session/cancel', id: someLive(), now };
  if (k < 76) {
    const targets = [...live.map((s) => s.id), ...state.plants.map((p) => p.id)];
    return { type: 'session/rename', id: targets.length > 0 ? rng.pick(targets) : 'none', taskName: `Name ${rng.int(0, 999)}` };
  }
  if (k < 86) return randomScheduleAction(rng, state, idOf, now);
  if (k < 91) {
    const patch = rng.pick([
      { muted: rng.chance(0.5) },
      { lastGoalMinutes: rng.pick([25, 50, 90]) },
      { notifications: rng.pick(['granted', 'denied'] as const) },
      { soundscape: { ...defaultSoundscape(), volume: rng.int(0, 100) } },
    ]);
    return { type: 'settings/update', patch };
  }
  if (k < 94) return { type: 'tip/retire', id: rng.pick(['tip-a', 'tip-b', 'tip-c']) };
  if (k < 97) return { type: 'fauna/seen', id: rng.pick(['heron', 'frog', 'coast:gull', 'coast:crab']) };
  return { type: 'scenery/view', id: rng.pick(SCENERIES) };
}

// ---------------------------------------------------------------------------------------------
// Invariants of one merge
// ---------------------------------------------------------------------------------------------

interface Tally {
  merges: number;
  notes: Record<string, number>;
  endedOnBoth: number;
  races: number;
  maxInProgress: number;
}
const newTally = (): Tally => ({ merges: 0, notes: {}, endedOnBoth: 0, races: 0, maxInProgress: 0 });

const logIds = (g: GardenState): Set<string> => new Set(g.log.map((e) => e.id));
const progressIds = (g: GardenState): string[] => inProgressSessions(g).map((s) => s.id);
const add = (a: GardenStats, b: GardenStats, sign = 1): GardenStats => ({
  totalMinutes: a.totalMinutes + sign * b.totalMinutes,
  completed: a.completed + sign * b.completed,
  cancelled: a.cancelled + sign * b.cancelled,
});
const nameless = <T extends { id: string; taskName: string }>(list: readonly T[]): Map<string, Omit<T, 'taskName'>> =>
  new Map(list.map(({ taskName: _n, ...rest }) => [rest.id, rest] as [string, Omit<T, 'taskName'>]));

function checkMerge(rng: Rng, tally: Tally, base: GardenState | null, local: GardenState, remote: GardenState): MergeResult {
  const res = mergeGardens(base, local, remote, mergeWorld);
  const m = res.state;
  tally.merges++;
  for (const n of res.notes) tally.notes[n.kind] = (tally.notes[n.kind] ?? 0) + 1;

  // the output validates, and validation does not change it
  const v = validateState(JSON.parse(JSON.stringify(m)));
  if (!v.ok) throw new Error(`invalid merge: ${v.error.message}`);
  expect(deepEqual(v.value.state, m), 'validation changed the merge').toBe(true);

  // every log id of every input is kept; focused minutes never shrink
  const out = new Map(m.log.map((e) => [e.id, e]));
  for (const e of [...local.log, ...remote.log]) {
    const kept = out.get(e.id);
    expect(kept, `log ${e.id} lost`).toBeDefined();
    expect(kept!.focusedMinutes).toBeGreaterThanOrEqual(e.focusedMinutes);
  }
  const sum = (log: readonly SessionLogEntry[]) => log.reduce((s, e) => s + e.focusedMinutes, 0);
  expect(sum(m.log)).toBeGreaterThanOrEqual(Math.max(sum(local.log), sum(remote.log)));

  // stats: base plus both deltas, a session ended on both sides counted once; and what the log says
  const inBase = base ? logIds(base) : new Set<string>();
  const remoteLog = new Map(remote.log.map((e) => [e.id, e]));
  let overlap = ZERO;
  for (const e of local.log) {
    const r = remoteLog.get(e.id);
    if (inBase.has(e.id) || !r) continue;
    tally.endedOnBoth++;
    overlap = add(add(overlap, logStats([e])), add(logStats([r]), logStats([out.get(e.id)!]), -1));
  }
  const b = base?.stats ?? ZERO;
  expect(m.stats, 'stats').toEqual(add(add(add(b, add(local.stats, b, -1)), add(remote.stats, b, -1)), overlap, -1));
  expect(m.stats, 'stats match the log').toEqual(logStats(m.log));

  // nothing in progress is lost unless a side ended it; nothing is invented
  const live = new Set(progressIds(m));
  const ended = new Set([...logIds(local), ...logIds(remote)]);
  for (const id of new Set([...progressIds(local), ...progressIds(remote)])) {
    expect(live.has(id) || ended.has(id), `session ${id} lost`).toBe(true);
  }
  for (const id of live) expect(progressIds(local).includes(id) || progressIds(remote).includes(id)).toBe(true);
  tally.maxInProgress = Math.max(tally.maxInProgress, live.size);

  // the active one is the latest activation (unless the sessions are exactly one side's)
  const sameAsSide = [local, remote].some((g) => deepEqual(inProgressSessions(g), inProgressSessions(m)));
  if (m.session && !sameAsSide) {
    expect(m.session.activeSince).toBe(Math.max(...inProgressSessions(m).map((s) => s.activeSince)));
  }

  // one plant and at most one placed seedling per spot; no plant vanishes unpressed
  const spots = m.plants.map((p) => `${p.sceneryId}/${p.slotId}`);
  expect(new Set(spots).size).toBe(spots.length);
  const seedlings = inProgressSessions(m).filter((s) => !s.unplaced).map((s) => `${s.sceneryId}/${s.slotId}`);
  expect(new Set(seedlings).size).toBe(seedlings.length);
  const plantIds = new Set(m.plants.map((p) => p.id));
  const pressedIds = [...m.pressed.map((f) => f.id)];
  for (const p of [...local.plants, ...remote.plants]) {
    const kept = plantIds.has(p.id) || pressedIds.some((f) => f === p.id || f.startsWith(`${p.id}-`));
    expect(kept, `plant ${p.id} vanished`).toBe(true);
  }
  for (const f of [...local.pressed, ...remote.pressed]) expect(pressedIds.includes(f.id), `pressed ${f.id} lost`).toBe(true);

  // the notes say what happened
  for (const n of res.notes) {
    if (n.kind === 'rehomed') expect(inProgressSessions(m).find((s) => s.id === n.sessionId)?.slotId).toBe(n.to);
    if (n.kind === 'unplaced') expect(inProgressSessions(m).find((s) => s.id === n.sessionId)?.unplaced).toBe(true);
    if (n.kind === 'pausedByMerge') expect(m.waiting.find((s) => s.id === n.sessionId)?.pausedAt).toBe(n.at);
    if (n.kind === 'pressedByMerge') expect(plantIds.has(n.plantId)).toBe(false);
  }

  // deterministic, and symmetric where it should be (log, stats, plants, pressed; names aside)
  if (rng.chance(0.3)) {
    expect(deepEqual(mergeGardens(base, local, remote, mergeWorld), res), 'not deterministic').toBe(true);
    const swapped = mergeGardens(base, remote, local, mergeWorld).state;
    expect(nameless(swapped.log)).toEqual(nameless(m.log));
    expect(swapped.stats).toEqual(m.stats);
    expect(nameless(swapped.plants)).toEqual(nameless(m.plants));
    expect(nameless(swapped.pressed)).toEqual(nameless(m.pressed));
  }
  // algebra
  if (rng.chance(0.3)) {
    for (const x of [local, remote]) expect(deepEqual(mergeGardens(base, x, x, mergeWorld).state, x), 'merge(b, x, x) = x').toBe(true);
    if (base) {
      expect(deepEqual(mergeGardens(base, local, base, mergeWorld).state, local), 'merge(b, l, b) = l').toBe(true);
      const took = mergeGardens(base, base, remote, mergeWorld).state;
      expect(deepEqual(withoutDeviceLocal(took), withoutDeviceLocal(remote)), 'merge(b, b, r) = r').toBe(true);
    }
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Devices and a compare-and-swap server
// ---------------------------------------------------------------------------------------------

interface Device {
  name: string;
  local: GardenState;
  /** the last document this device agreed with the server on, and its revision */
  base: GardenState;
  rev: number;
  /** this device's clock is off by this much */
  skew: number;
  ids: number;
  budget: number;
}
interface World {
  rng: Rng;
  now: number;
  server: { doc: GardenState; rev: number };
  devices: Device[];
  tally: Tally;
}

function act(w: World, d: Device): void {
  const idOf = () => `${d.name}-${d.ids++}`;
  d.local = reducer(d.local, randomAction(w.rng, d.local, w.now + d.skew, idOf));
}

/** Pull, merge, push; a lost race (412) merges again with the new document, up to three times. */
function sync(w: World, d: Device, races: boolean, depth = 0): void {
  let remote = w.server.doc;
  let res = checkMerge(w.rng, w.tally, d.base, d.local, remote);
  d.local = res.state;
  d.base = remote;
  d.rev = w.server.rev;
  for (let attempt = 0; attempt < 4 && res.changed.remote; attempt++) {
    const pushed = d.local;
    if (races && depth < 2 && w.rng.chance(0.3)) {
      const other = w.rng.pick(w.devices.filter((x) => x !== d));
      sync(w, other, true, depth + 1);
      w.tally.races++;
    }
    if (races && w.rng.chance(0.15)) act(w, d); // the gardener acts while the push is in flight
    if (w.server.rev === d.rev) {
      w.server = { doc: pushed, rev: w.server.rev + 1 };
      d.base = pushed;
      d.rev = w.server.rev;
      return;
    }
    remote = w.server.doc;
    res = checkMerge(w.rng, w.tally, d.base, d.local, remote);
    d.local = res.state;
    d.base = remote;
    d.rev = w.server.rev;
  }
}

/** Every device syncs, in this order, `rounds` times. */
function settle(w: World, order: readonly Device[], rounds = 3): void {
  for (let i = 0; i < rounds; i++) for (const d of order) sync(w, d, false);
}

function randomBase(rng: Rng, prefix = 'base'): { doc: GardenState; now: number } {
  let doc = createDefaultState(T0);
  let now = T0;
  let n = 0;
  for (let i = rng.int(0, 30); i > 0; i--) {
    now += rng.int(0, 20) * MIN;
    doc = reducer(doc, randomAction(rng, doc, now, () => `${prefix}-${n++}`));
  }
  return { doc, now };
}

function clone(w: World): World {
  const devices = w.devices.map((d) => ({ ...d }));
  return { ...w, server: { ...w.server }, devices, rng: createRng(w.rng.int(0, 1e9)) };
}

const converged = (w: World): void => {
  for (const d of w.devices) {
    expect(deepEqual(withoutDeviceLocal(d.local), withoutDeviceLocal(w.server.doc)), `${d.name} did not converge`).toBe(true);
  }
};

function scenario(run: number, tally: Tally): void {
  const rng = createRng(`merge-${run}`);
  const { doc, now } = randomBase(rng);
  const count = rng.chance(0.5) ? 2 : 3;
  const devices: Device[] = Array.from({ length: count }, (_, i) => ({
    name: `d${i}`,
    local: doc,
    base: doc,
    rev: 0,
    skew: rng.pick([0, 0, 0, 30_000, -45_000, 3 * MIN]),
    ids: 0,
    budget: rng.int(1, 30),
  }));
  const w: World = { rng, now, server: { doc, rev: 0 }, devices, tally };

  // act and sync, interleaved
  for (;;) {
    const left = devices.filter((d) => d.budget > 0);
    if (left.length === 0) break;
    const d = rng.pick(left);
    w.now += rng.chance(0.2) ? 0 : rng.int(1, 15) * MIN;
    if (rng.chance(0.25)) sync(w, d, true);
    else {
      act(w, d);
      d.budget--;
    }
  }

  // diverge offline, then sync in two different orders: the same history either way
  for (const d of devices) for (let i = rng.int(0, 6); i > 0; i--) (w.now += rng.int(0, 10) * MIN, act(w, d));
  const a = clone(w);
  const b = clone(w);
  settle(a, rng.shuffle(a.devices));
  settle(b, [...b.devices].reverse());
  converged(a);
  converged(b);
  const sa = a.server.doc;
  const sb = b.server.doc;
  expect([...logIds(sa)].sort()).toEqual([...logIds(sb)].sort());
  expect(sa.stats).toEqual(sb.stats);
  expect(nameless(sa.plants)).toEqual(nameless(sb.plants));
  expect(sa.pressed.map((f) => f.id).sort()).toEqual(sb.pressed.map((f) => f.id).sort());

  // two independent gardens combined (no base), and a garden with an older copy of itself
  if (run % 10 === 0) {
    const other = randomBase(createRng(`merge-other-${run}`), 'other').doc;
    checkMerge(rng, tally, null, sa, { ...other, createdAt: other.createdAt + 1 });
    checkMerge(rng, tally, null, doc, sa);
  }
}

describe('property: two or three devices syncing one garden', () => {
  it(`${RUNS} seeded scenarios keep every invariant on every merge`, () => {
    const tally = newTally();
    for (let run = 0; run < RUNS; run++) {
      if (ONLY !== null && run !== ONLY) continue;
      try {
        scenario(run, tally);
      } catch (err) {
        throw new Error(`merge property failed at run ${run} (seed "merge-${run}"; set ONLY = ${run} to replay): ${String(err)}`, { cause: err });
      }
    }
    if (ONLY !== null) return;
    // the runs reach the cases they are meant to test
    expect(tally.merges).toBeGreaterThan(10_000);
    expect(tally.notes.pausedByMerge ?? 0).toBeGreaterThan(50);
    expect(tally.notes.rehomed ?? 0).toBeGreaterThan(20);
    expect(tally.notes.unplaced ?? 0).toBeGreaterThan(5);
    expect(tally.notes.pressedByMerge ?? 0).toBeGreaterThan(15);
    expect(tally.endedOnBoth).toBeGreaterThan(20);
    expect(tally.races).toBeGreaterThan(100);
    expect(tally.maxInProgress).toBeGreaterThan(3);
  }, 180_000);
});
