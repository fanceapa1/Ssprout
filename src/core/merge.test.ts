import { describe, expect, it } from 'vitest';
import { deepEqual, mergeGardens, MergeOverflowError, MergeVersionError, withoutDeviceLocal, type MergeResult } from './merge';
import { validateState } from './persistence';
import { findPlan, type StudyPlan } from './plans';
import { makeSchedule, type Schedule } from './schedule';
import {
  canStartSession,
  createDefaultState,
  createReducer,
  inProgressSessions,
  type Action,
  type ActiveSession,
  type GardenState,
} from './state';
import { makePressed, makeSession, MIN, mergeWorld, T0 } from './testing';

/** One example per row of the merge rules (docs/systems/sync.md › The merge, ADR 0403). */

const reducer = createReducer(mergeWorld);
const run = (s: GardenState, ...actions: Action[]): GardenState => actions.reduce(reducer, s);
const at = (min: number): number => T0 + min * MIN;
const empty = (createdAt = T0): GardenState => createDefaultState(createdAt);

type Start = Extract<Action, { type: 'session/start' }>;
const start = (id: string, slotId: string, min: number, over: Partial<Start> = {}): Action => ({
  type: 'session/start',
  id,
  taskName: `Task ${id}`,
  goalMinutes: 25,
  plan: findPlan(25, 'unbroken') as StudyPlan,
  speciesId: 'violet',
  slotId,
  seed: 7,
  now: at(min),
  weather: 'sun',
  ...over,
});
const complete = (id: string, min: number): Action => ({ type: 'session/complete', id, now: at(min) });
const cancel = (id: string, min: number): Action => ({ type: 'session/cancel', id, now: at(min) });
const pause = (min: number): Action => ({ type: 'session/pause', now: at(min) });
const resume = (min: number): Action => ({ type: 'session/resume', now: at(min) });
const rename = (id: string, taskName: string): Action => ({ type: 'session/rename', id, taskName });
/** A plant `id` in `slotId`, grown from 0 to 25 minutes after `min`. */
const grown = (id: string, slotId: string, min: number, over: Partial<Start> = {}): Action[] => [start(id, slotId, min, over), complete(id, min + 25)];

/** The merge, with its output checked against the validator (it must pass, unchanged). */
function merge(base: GardenState | null, local: GardenState, remote: GardenState): MergeResult {
  const res = mergeGardens(base, local, remote, mergeWorld);
  const v = validateState(JSON.parse(JSON.stringify(res.state)));
  expect(v.ok ? 'valid' : v.error).toBe('valid');
  if (v.ok) expect(deepEqual(v.value.state, res.state)).toBe(true);
  return res;
}

const ids = (list: readonly { id: string }[]): string[] => list.map((x) => x.id);
const session = (g: GardenState, id: string): ActiveSession | undefined => inProgressSessions(g).find((s) => s.id === id);

describe('log (by id)', () => {
  it('is the union of both sides, oldest end first', () => {
    const base = run(empty(), start('a', 'm1', 0), cancel('a', 5));
    const local = run(base, start('b', 'm2', 10), cancel('b', 12), start('d', 'm2', 25), cancel('d', 30));
    const remote = run(base, start('c', 'm3', 11), cancel('c', 20));
    expect(ids(merge(base, local, remote).state.log)).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(merge(base, remote, local).state.log)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('both renamed: local’s name wins; one renamed: that name', () => {
    const base = run(empty(), ...grown('p', 'm1', 0));
    const l = run(base, rename('p', 'Local name'));
    const r = run(base, rename('p', 'Remote name'));
    const both = merge(base, l, r).state;
    expect(both.log[0]!.taskName).toBe('Local name');
    expect(both.plants[0]!.taskName).toBe('Local name');
    expect(merge(base, r, l).state.log[0]!.taskName).toBe('Remote name');
    expect(merge(base, base, r).state.plants[0]!.taskName).toBe('Remote name');
    expect(merge(base, l, base).state.log[0]!.taskName).toBe('Local name');
  });

  it('an id in progress on one side and in the log on the other is ended', () => {
    const base = run(empty(), start('s', 'm1', 0));
    const done = run(base, complete('s', 25));
    const paused = run(base, pause(10));
    for (const [l, r] of [[done, paused], [paused, done]] as const) {
      const m = merge(base, l, r).state;
      expect(m.session).toBeNull();
      expect(m.waiting).toEqual([]);
      expect(m.log.map((e) => [e.id, e.outcome])).toEqual([['s', 'completed']]);
      expect(ids(m.plants)).toEqual(['s']);
      expect(m.stats).toEqual({ totalMinutes: 25, completed: 1, cancelled: 0 });
    }
  });

  it('a session ended on both sides is one entry, counted once; completed beats cancelled', () => {
    const base = run(empty(), start('s', 'm1', 0));
    const cancelled = run(base, cancel('s', 10));
    const completed = run(base, complete('s', 25));
    for (const [l, r] of [[cancelled, completed], [completed, cancelled], [completed, run(base, complete('s', 26))]] as const) {
      const m = merge(base, l, r).state;
      expect(m.log.map((e) => [e.id, e.outcome, e.focusedMinutes])).toEqual([['s', 'completed', 25]]);
      expect(m.stats).toEqual({ totalMinutes: 25, completed: 1, cancelled: 0 });
      expect(ids(m.plants)).toEqual(['s']);
    }
    // two cancels: the one with more focus is kept, and counted once
    const m = merge(base, cancelled, run(base, cancel('s', 15))).state;
    expect(m.log.map((e) => e.focusedMinutes)).toEqual([15]);
    expect(m.stats).toEqual({ totalMinutes: 0, completed: 0, cancelled: 1 });
  });

  it('renamed on one side and ended on the other: the new name is kept', () => {
    const base = run(empty(), start('s', 'm1', 0));
    const renamed = run(base, rename('s', 'Organic chemistry'));
    const done = run(base, complete('s', 25));
    for (const m of [merge(base, renamed, done).state, merge(base, done, renamed).state]) {
      expect(m.log[0]!.taskName).toBe('Organic chemistry');
      expect(m.plants[0]!.taskName).toBe('Organic chemistry');
    }
  });
});

describe('sessions in progress (by id)', () => {
  it('kept where added on either side; the later activation is active, the other paused at that moment', () => {
    const local = run(empty(), start('a', 'm1', 0));
    const remote = run(empty(), start('b', 'm2', 5));
    const res = merge(empty(), local, remote);
    expect(res.state.session?.id).toBe('b');
    expect(res.state.waiting.map((s) => [s.id, s.pausedAt])).toEqual([['a', at(5)]]);
    expect(res.notes).toEqual([{ kind: 'pausedByMerge', sessionId: 'a', at: at(5), activeId: 'b' }]);
    expect(merge(empty(), remote, local).state.session?.id).toBe('b');
  });

  it('removed on one side: gone if the other did not change it, kept if it did', () => {
    const base = run(empty(), start('a', 'm1', 0));
    const removed = { ...base, session: null };
    expect(merge(base, removed, base).state.session).toBeNull();
    expect(merge(base, base, removed).state.session).toBeNull();
    const changed = run(base, pause(5));
    expect(merge(base, removed, changed).state.session?.pausedAt).toBe(at(5));
    expect(merge(base, changed, removed).state.session?.pausedAt).toBe(at(5));
  });

  it('both changed: the later activeSince wins, whichever side it is on', () => {
    const base = run(empty(), start('a', 'm1', 0));
    const resumed = run(base, pause(5), resume(10));
    const paused = run(base, pause(7));
    for (const m of [merge(base, resumed, paused).state, merge(base, paused, resumed).state]) {
      expect(m.session).toMatchObject({ activeSince: at(10), pausedAt: null, pausedTotalMs: 5 * MIN });
    }
  });

  it('both changed with the same activeSince: the later pause wins, and a pause after the activation applies', () => {
    const base = run(empty(), start('a', 'm1', 0));
    const watered = { ...base, session: { ...base.session!, focusWaterings: 1 } };
    const paused5 = run(base, pause(5));
    const paused8 = run(base, pause(8));
    expect(merge(base, watered, paused5).state.session).toMatchObject({ pausedAt: at(5), focusWaterings: 1 });
    expect(merge(base, paused5, watered).state.session).toMatchObject({ pausedAt: at(5), focusWaterings: 1 });
    expect(merge(base, paused5, paused8).state.session?.pausedAt).toBe(at(8));
    expect(merge(base, paused8, paused5).state.session?.pausedAt).toBe(at(8));
    // resumed at 10 on one device, paused at 12 on the other: paused at 12, with the first pause counted
    const resumed = run(base, pause(5), resume(10));
    const paused12 = run(base, pause(12));
    for (const m of [merge(base, resumed, paused12).state, merge(base, paused12, resumed).state]) {
      expect(m.session).toMatchObject({ activeSince: at(10), pausedAt: at(12), pausedTotalMs: 5 * MIN });
    }
  });

  it('a rename on one side and a pause on the other both survive', () => {
    const base = run(empty(), start('a', 'm1', 0));
    const m = merge(base, run(base, rename('a', 'Essay')), run(base, pause(5))).state;
    expect(m.session).toMatchObject({ taskName: 'Essay', pausedAt: at(5) });
  });
});

describe('the active session', () => {
  it('a tie on activeSince keeps the active session of the side that changed (a migrated garden)', () => {
    // A started at 0, W at 10, then back to A: the migration raised A's activeSince to W's start
    const A = makeSession({ id: 'A', slotId: 'm1', startedAt: at(0), activeSince: at(10), pausedAt: at(30), pausedTotalMs: 10 * MIN });
    const W = makeSession({ id: 'W', slotId: 'm2', startedAt: at(10), activeSince: at(10), pausedAt: at(20) });
    const base: GardenState = { ...empty(), session: A, waiting: [W] };
    const local = { ...base, waiting: [W, makeSession({ id: 'D', slotId: 'p1', speciesId: 'lotus', startedAt: at(1), activeSince: at(1), pausedAt: at(2) })] };
    const remote = { ...base, waiting: [W, makeSession({ id: 'C', slotId: 'm3', startedAt: at(1), activeSince: at(1), pausedAt: at(2) })] };
    for (const m of [merge(base, local, remote).state, merge(base, remote, local).state]) {
      expect(m.session?.id).toBe('A');
      expect(m.waiting).toHaveLength(3);
    }
  });
});

describe('more than three in progress', () => {
  it('are all kept; nothing new starts until fewer than three remain', () => {
    const local = run(empty(), start('a', 'm1', 0), start('b', 'm2', 1), start('c', 'r1', 2, { sceneryId: 'coast' }));
    const remote = run(
      empty(),
      start('d', 'p1', 3, { speciesId: 'lotus' }),
      start('e', 'p2', 4, { speciesId: 'lotus' }),
      start('f', 'r2', 5, { sceneryId: 'coast' }),
    );
    const res = merge(empty(), local, remote);
    expect(inProgressSessions(res.state).map((s) => s.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(res.state.session?.id).toBe('f');
    expect(res.state.waiting.every((s) => s.pausedAt !== null)).toBe(true);
    expect(res.notes).toEqual([{ kind: 'pausedByMerge', sessionId: 'c', at: at(5), activeId: 'f' }]);
    expect(canStartSession(res.state)).toBe(false);
  });

  it('more than nine cannot be held: the merge throws and changes nothing', () => {
    const five = (prefix: string): GardenState => ({
      ...empty(),
      waiting: Array.from({ length: 5 }, (_, i) => makeSession({ id: `${prefix}${i}`, slotId: `${prefix}${i}`, pausedAt: at(1) })),
    });
    expect(() => mergeGardens(empty(), five('x'), five('y'), mergeWorld)).toThrow(MergeOverflowError);
  });
});

describe('two seedlings in one spot', () => {
  it('the later-started one moves to the first free compatible spot', () => {
    const base = run(empty(), ...grown('p', 'm1', -60));
    const local = run(base, start('a', 'm1', 1));
    const remote = run(base, start('b', 'm1', 2));
    for (const [l, r] of [[local, remote], [remote, local]] as const) {
      const res = merge(base, l, r);
      expect(session(res.state, 'a')).toMatchObject({ slotId: 'm1', displacedPlantId: 'p' });
      expect(session(res.state, 'b')).toMatchObject({ slotId: 'm2', displacedPlantId: null });
      expect(res.notes).toContainEqual({ kind: 'rehomed', sessionId: 'b', sceneryId: 'japanese-garden', from: 'm1', to: 'm2' });
    }
  });

  it('skips spots with a plant, a seedling or the wrong habitat', () => {
    const base = run(empty(), ...grown('p', 'm2', -60));
    const local = run(base, start('a', 'm1', 1));
    const remote = run(base, start('b', 'm1', 2, { speciesId: 'fern' }));
    expect(session(merge(base, local, remote).state, 'b')?.slotId).toBe('m3');
  });

  it('with no free spot it is unplaced: it holds no spot, keeps growing and blooms into the herbarium', () => {
    const base = run(empty(), ...grown('q', 'p2', -60, { speciesId: 'lotus' }));
    const local = run(base, start('a', 'p1', 1, { speciesId: 'lotus' }));
    const remote = run(base, start('b', 'p1', 2, { speciesId: 'lotus' }));
    const res = merge(base, local, remote);
    expect(session(res.state, 'b')).toMatchObject({ slotId: 'p1', unplaced: true, displacedPlantId: null });
    expect(res.notes).toContainEqual({ kind: 'unplaced', sessionId: 'b', sceneryId: 'japanese-garden', slotId: 'p1' });
    const bloomed = run(res.state, complete('b', 40));
    expect(bloomed.pressed.map((f) => f.id)).toEqual(['b']);
    expect(bloomed.plants.map((p) => [p.id, p.slotId])).toEqual([['q', 'p2']]);
    expect(bloomed.stats.completed).toBe(base.stats.completed + 1);
    expect(session(bloomed, 'a')?.slotId).toBe('p1');
  });

  it('a plant and a seedling in one spot both stay; the bloom presses the plant, as on one device', () => {
    const local = run(empty(), start('a', 'm1', 0));
    const remote = run(empty(), ...grown('c', 'm1', 1));
    const m = merge(empty(), local, remote).state;
    expect(m.plants.map((p) => [p.id, p.slotId])).toEqual([['c', 'm1']]);
    expect(m.session).toMatchObject({ id: 'a', slotId: 'm1' });
    const bloomed = run(m, complete('a', 60));
    expect(ids(bloomed.plants)).toEqual(['a']);
    expect(ids(bloomed.pressed)).toEqual(['c']);
  });
});

describe('plants (by id)', () => {
  it('added on either side are kept; pressed on one side is gone, even if renamed on the other', () => {
    const base = run(empty(), ...grown('p', 'm1', 0));
    const local = run(base, ...grown('a', 'm1', 30));
    const remote = run(base, rename('p', 'Kept name'), ...grown('b', 'm2', 30));
    for (const [l, r] of [[local, remote], [remote, local]] as const) {
      const m = merge(base, l, r).state;
      expect(ids(m.plants).sort()).toEqual(['a', 'b']);
      expect(ids(m.pressed)).toEqual(['p']);
      expect(m.log.find((e) => e.id === 'p')?.taskName).toBe('Kept name');
    }
  });

  it('two plants in one spot: the newer bloom stays, the older is pressed when the newer bloomed', () => {
    const local = run(empty(), ...grown('a', 'm1', 0));
    const remote = run(empty(), ...grown('b', 'm1', 5));
    for (const [l, r] of [[local, remote], [remote, local]] as const) {
      const res = merge(empty(), l, r);
      expect(ids(res.state.plants)).toEqual(['b']);
      expect(res.state.pressed).toEqual([{ id: 'a', speciesId: 'violet', sceneryId: 'japanese-garden', seed: 7, plantedAt: at(0), removedAt: at(30), taskName: 'Task a' }]);
      expect(res.notes).toEqual([{ kind: 'pressedByMerge', plantId: 'a', flowerId: 'a', sceneryId: 'japanese-garden', slotId: 'm1', keptPlantId: 'b' }]);
      expect(res.state.stats).toEqual({ totalMinutes: 50, completed: 2, cancelled: 0 });
    }
  });

  it('combining a garden with an older copy of itself brings back no pressed plant and counts nothing twice', () => {
    const old = run(empty(), ...grown('p', 'm1', 0));
    const newer = run(old, ...grown('a', 'm1', 30), start('c', 'm2', 60), cancel('c', 70));
    for (const [l, r] of [[old, newer], [newer, old]] as const) {
      const m = merge(null, l, r).state;
      expect(ids(m.plants)).toEqual(['a']);
      expect(ids(m.pressed)).toEqual(['p']);
      expect(ids(m.log)).toEqual(ids(newer.log));
      expect(m.stats).toEqual(newer.stats);
    }
  });
});

describe('pressed (by id)', () => {
  it('is the union; one flower pressed on both sides is kept once (the earlier pressing)', () => {
    const local = { ...empty(), pressed: [makePressed({ id: 'x', removedAt: at(5) })] };
    const remote = { ...empty(), pressed: [makePressed({ id: 'x', removedAt: at(3) }), makePressed({ id: 'y' })] };
    for (const [l, r] of [[local, remote], [remote, local]] as const) {
      const m = merge(empty(), l, r).state;
      expect(m.pressed.map((f) => [f.id, f.removedAt]).sort()).toEqual([['x', at(3)], ['y', T0 + 5]]);
    }
  });
});

describe('stats', () => {
  it('base plus both sides’ changes', () => {
    const base = run(empty(), ...grown('a', 'm1', 0));
    const local = run(base, start('b', 'm2', 30), cancel('b', 35));
    const remote = run(base, ...grown('c', 'm3', 30));
    expect(merge(base, local, remote).state.stats).toEqual({ totalMinutes: 50, completed: 2, cancelled: 1 });
  });

  it('with no base, two gardens’ stats are added, including history from before the log', () => {
    const legacy = { totalMinutes: 500, completed: 20, cancelled: 3 };
    const g1 = { ...run(empty(T0), ...grown('a', 'm1', 0)), stats: { totalMinutes: 525, completed: 21, cancelled: 3 } };
    const g2 = run(empty(T0 + 1), ...grown('b', 'm2', 0));
    const m = merge(null, g1, g2).state;
    expect(m.stats).toEqual({ totalMinutes: 550, completed: 22, cancelled: 3 });
    expect(m.createdAt).toBe(T0);
    // the same garden twice (same createdAt): its history is not doubled
    expect(merge(null, g1, g1).state.stats).toEqual(g1.stats);
    expect(merge(null, { ...empty(), stats: legacy }, { ...run(empty(), ...grown('b', 'm2', 0)), stats: { ...legacy, totalMinutes: 525, completed: 21 } }).state.stats)
      .toEqual({ totalMinutes: 525, completed: 21, cancelled: 3 });
  });
});

describe('faunaSeen and tips', () => {
  it('are unions', () => {
    const local = { ...empty(), faunaSeen: ['heron', 'frog'], tips: { 'tip-a': 'seen' as const } };
    const remote = { ...empty(), faunaSeen: ['frog', 'coast:gull'], tips: { 'tip-b': 'seen' as const } };
    const m = merge(empty(), local, remote).state;
    expect(m.faunaSeen).toEqual(['heron', 'frog', 'coast:gull']);
    expect(m.tips).toEqual({ 'tip-a': 'seen', 'tip-b': 'seen' });
  });
});

describe('schedules (by id)', () => {
  const maths = makeSchedule('s1', { name: 'Maths', date: '2026-12-10', time: '17:00', repeat: 'daily' }, T0) as Schedule;
  const base: GardenState = { ...empty(), schedules: [maths] };
  const edit = (patch: Partial<Schedule>): GardenState => run(base, { type: 'schedule/update', id: 's1', patch });
  const note = (g: GardenState, date: string, n: Schedule['notes'][string]): GardenState => run(g, { type: 'schedule/note', id: 's1', date, note: n });

  it('both changed: each field from the side that changed it, local’s where both did', () => {
    expect(merge(base, edit({ name: 'Local' }), edit({ time: '18:00' })).state.schedules[0]).toMatchObject({ name: 'Local', time: '18:00' });
    expect(merge(base, edit({ name: 'Local' }), edit({ name: 'Remote' })).state.schedules[0]!.name).toBe('Local');
  });

  it('notes are merged per date, local winning a date both changed', () => {
    const local = note(base, '2026-12-11', { skipped: true });
    const remote = note(note(base, '2026-12-11', { dismissed: true }), '2026-12-12', { skipped: true });
    expect(merge(base, local, remote).state.schedules[0]!.notes).toEqual({ '2026-12-11': { skipped: true }, '2026-12-12': { skipped: true } });
  });

  it('a combination the rule does not allow falls back to local’s rule', () => {
    const local = edit({ until: '2026-12-20' });
    const remote = edit({ date: '2026-12-25' });
    expect(merge(base, local, remote).state.schedules[0]).toMatchObject({ date: '2026-12-10', until: '2026-12-20' });
  });

  it('removed on one side: gone if the other did not change it, kept (with the edit) if it did', () => {
    const removed = run(base, { type: 'schedule/remove', id: 's1' });
    expect(merge(base, removed, base).state.schedules).toEqual([]);
    expect(merge(base, base, removed).state.schedules).toEqual([]);
    expect(merge(base, removed, edit({ name: 'Edited' })).state.schedules.map((s) => s.name)).toEqual(['Edited']);
    expect(merge(base, edit({ name: 'Edited' }), removed).state.schedules.map((s) => s.name)).toEqual(['Edited']);
  });

  it('added on either side is kept', () => {
    const other = makeSchedule('s2', { name: 'Latin', date: '2026-12-11', time: '09:00' }, T0) as Schedule;
    const m = merge(base, run(base, { type: 'schedule/add', schedule: other }), run(base, { type: 'schedule/remove', id: 'nothing' }));
    expect(ids(m.state.schedules)).toEqual(['s1', 's2']);
  });
});

describe('settings', () => {
  it('each field 3-way, local winning a field both changed; notifications stay with the device', () => {
    const base = empty();
    const local = { ...base, settings: { ...base.settings, muted: false, lastGoalMinutes: 30 } };
    const remote = { ...base, settings: { ...base.settings, lastGoalMinutes: 50, notifications: 'granted' as const } };
    expect(merge(base, local, remote).state.settings).toEqual({ muted: false, lastGoalMinutes: 30, notifications: 'unasked' });
    expect(merge(base, remote, local).state.settings).toEqual({ muted: false, lastGoalMinutes: 50, notifications: 'granted' });
  });

  it('the bell turned on or off on one device arrives on the other (ADR 0453)', () => {
    const base = empty(), on = { ...base, settings: { ...base.settings, bell: true } };
    expect(merge(base, base, on).state.settings.bell).toBe(true);
    expect(merge(on, on, { ...on, settings: { ...on.settings, bell: false } }).state.settings.bell).toBe(false);
    expect('bell' in merge(base, base, base).state.settings).toBe(false);
  });
});

describe('device-local fields, createdAt, version', () => {
  it('the garden on view is always local’s, and a difference there alone changes nothing', () => {
    const base = empty();
    const local = run(base, { type: 'scenery/view', id: 'coast' });
    const res = merge(base, local, base);
    expect(res.state.scenery).toBe('coast');
    expect(res.changed).toEqual({ local: false, remote: false });
    expect(merge(base, base, local).state.scenery).toBe('japanese-garden');
  });

  it('createdAt is the earlier', () => {
    expect(merge(null, empty(T0 + 9), empty(T0 + 2)).state.createdAt).toBe(T0 + 2);
  });

  it('every input must be at the current schema version', () => {
    const old = { ...empty(), version: 4 } as unknown as GardenState;
    expect(() => mergeGardens(old, empty(), empty(), mergeWorld)).toThrow(MergeVersionError);
    expect(() => mergeGardens(null, empty(), old, mergeWorld)).toThrow(MergeVersionError);
    expect(() => mergeGardens(empty(), old, empty(), mergeWorld)).toThrow(MergeVersionError);
  });
});

describe('algebra', () => {
  const base = run(empty(), ...grown('p', 'm1', 0), start('a', 'm2', 30), { type: 'fauna/seen', id: 'heron' });
  const x = run(
    base,
    start('b', 'm3', 35),
    rename('p', 'Renamed'),
    { type: 'tip/retire', id: 'tip-a' },
    { type: 'session/switch', id: 'a', now: at(40) },
    ...grown('c', 'r1', 41, { sceneryId: 'coast' }),
    { type: 'settings/update', patch: { muted: false } },
    { type: 'schedule/add', schedule: makeSchedule('s1', { name: 'Maths', date: '2026-12-10', time: '17:00' }, T0) as Schedule },
  );

  it('merge(b, x, x) = x, with nothing changed and nothing noted', () => {
    for (const b of [base, null, empty()]) {
      const res = merge(b, x, x);
      expect(res.state).toEqual(x);
      expect(res.changed).toEqual({ local: false, remote: false });
      expect(res.notes).toEqual([]);
    }
  });

  it('merge(b, b, r) = r and merge(b, l, b) = l, device-local fields aside', () => {
    const r = run(x, { type: 'scenery/view', id: 'coast' }, { type: 'settings/update', patch: { notifications: 'granted' } });
    const taken = merge(base, base, r);
    expect(withoutDeviceLocal(taken.state)).toEqual(withoutDeviceLocal(r));
    expect(taken.state.scenery).toBe(base.scenery);
    expect(taken.state.settings.notifications).toBe('unasked');
    expect(taken.changed).toEqual({ local: true, remote: false });
    const kept = merge(base, r, base);
    expect(kept.state).toEqual(r);
    expect(kept.changed).toEqual({ local: false, remote: true });
  });
});
