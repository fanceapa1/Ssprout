import { describe, expect, it } from 'vitest';
import v4Export from './fixtures/garden-v4-export.json';
import {
  derivedActiveSince,
  EXPORT_FORMAT,
  exportState,
  importState,
  legacyPressedId,
  loadState,
  migrate,
  migrateV4toV5,
  STORAGE_KEY,
  validateState,
  type StorageLike,
} from './persistence';
import { findPlan, type StudyPlan } from './plans';
import { createRng, type Rng } from './rng';
import { sessionTimeline } from './session';
import {
  createDefaultState,
  inProgressSessions,
  reducer,
  STATE_VERSION,
  uniquePressedId,
  type Action,
  type GardenState,
} from './state';
import { makePlant, makePressed, makeSession, MIN, T0, withoutV5 } from './testing';

/**
 * Schema v4 → v5 (ADR 0402): pressed flower ids, `activeSince` and `unplaced`, the fields merging
 * two devices' gardens needs. The migration must be total and lossless on every stored garden.
 */

type Json = Record<string, unknown>;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isEnvelope = (x: Json): boolean => 'format' in x;

/** Every fixture document, bare or in an export envelope. */
const FIXTURES = Object.entries(import.meta.glob<Json>('./fixtures/*.json', { eager: true, import: 'default' })).map(
  ([path, f]) => [path.replace('./fixtures/', ''), (isEnvelope(f) ? f.state : f) as Json] as const,
);

function storageWith(doc: unknown) {
  const values = new Map([[STORAGE_KEY, JSON.stringify(doc)]]);
  const storage: StorageLike = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) };
  return { storage, values, saved: () => JSON.parse(values.get(STORAGE_KEY)!) as GardenState };
}

/** Bring a document up to v4 with the existing steps (no validation). */
function toV4(doc: Json): Json {
  const m = migrate(clone(doc), { target: 4 });
  if (!m.ok) throw new Error(m.error.message);
  return m.value.doc;
}

function current(doc: unknown, now?: number): GardenState {
  const m = migrate(clone(doc), now === undefined ? {} : { now });
  if (!m.ok) throw new Error(m.error.message);
  const v = validateState(m.value.doc, now === undefined ? {} : { now });
  if (!v.ok) throw new Error(v.error.message);
  return v.value.state;
}

/** The same v4 document as the reader sees it without migration (relabelled; new fields left out). */
function readAsIs(v4: Json): GardenState {
  const v = validateState({ ...withoutV5(v4), version: STATE_VERSION });
  if (!v.ok) throw new Error(v.error.message);
  return v.value.state;
}

/** Checks a migrated garden against the v4 document it came from: nothing but the new fields changed. */
function expectLossless(v4: Json, state: GardenState, now?: number): void {
  expect(withoutV5(state)).toEqual(withoutV5(readAsIs(v4)));
  const len = (k: string) => (Array.isArray(v4[k]) ? (v4[k] as unknown[]).length : 0);
  expect([state.plants.length, state.pressed.length, state.log.length, state.waiting.length]).toEqual([
    len('plants'), len('pressed'), len('log'), len('waiting'),
  ]);
  expect(state.session === null).toBe(v4.session === null || v4.session === undefined);
  // pressed ids: the legacy id, or it with the first free suffix, unique
  const ids = state.pressed.map((f) => f.id);
  expect(new Set(ids).size).toBe(ids.length);
  state.pressed.forEach((f) => expect(f.id.startsWith(legacyPressedId(f))).toBe(true));
  // activeSince: waiting ones their start; the active one the latest, never after its pause or now
  for (const w of state.waiting) expect(w.activeSince).toBe(w.startedAt);
  const s = state.session;
  if (s) {
    expect(s.activeSince).toBeGreaterThanOrEqual(Math.max(s.startedAt, ...state.waiting.map((w) => w.activeSince)));
    expect(s.activeSince).toBeLessThanOrEqual(s.pausedAt ?? now ?? Infinity);
  }
}

describe('v4 → v5 migration', () => {
  it('adds only the new fields and never mutates its input', () => {
    const v4 = toV4(v4Export.state as Json);
    const before = JSON.stringify(v4);
    const out = migrateV4toV5(v4);
    expect(JSON.stringify(v4)).toBe(before);
    expect(out.version).toBe(5);
    expect(withoutV5({ ...out, version: 4 } as Json)).toEqual(v4);
  });

  it.each(FIXTURES)('%s: total and lossless, at the current schema', (_name, doc) => {
    const v4 = toV4(doc);
    expect(withoutV5({ ...migrateV4toV5(v4), version: 4 } as Json)).toEqual(v4);
    const state = current(doc);
    expect(state.version).toBe(STATE_VERSION);
    expectLossless(v4, state);
  });

  it('a real v4 export: ids from the flowers, the active session since its start plus its pauses', () => {
    const v4 = v4Export.state;
    const state = current(v4Export.state, Date.parse(v4Export.exportedAt));
    const iris = v4.pressed[0]!;
    expect(state.pressed.map((f) => f.id)).toEqual([`pressed-japanese-iris-991230477-${iris.removedAt}`]);
    expect(state.session!.activeSince).toBe(v4.session.startedAt + v4.session.pausedTotalMs);
    expect(state.waiting.map((w) => w.activeSince)).toEqual(v4.waiting.map((w) => w.startedAt));
  });

  it('pressed ids are deterministic and unique: -2, -3 … in list order on a collision', () => {
    const same = { speciesId: 'clover', sceneryId: 'japanese-garden', seed: 3, plantedAt: T0, removedAt: T0 + 5, taskName: '' };
    const tricky = { ...same, speciesId: 'clover-3', seed: T0 + 5, removedAt: 2 }; // its legacy id is the first one's `-2`
    const doc = { version: 4, pressed: [same, same, tricky, same] };
    const out = migrateV4toV5(clone(doc));
    const base = `pressed-clover-3-${T0 + 5}`;
    expect((out.pressed as Json[]).map((f) => f.id)).toEqual([base, `${base}-2`, `${base}-2-2`, `${base}-3`]);
    expect(migrateV4toV5(clone(doc))).toEqual(out);
    const state = current(doc);
    expect(state.pressed.map((f) => f.id)).toEqual([base, `${base}-2`, `${base}-2-2`, `${base}-3`]);
  });

  it('activeSince: waiting at their start; the active one capped by its pause, by now, and raised to the latest waiting', () => {
    const doc = (session: Json, waiting: Json[] = []) => ({ version: 4, session, waiting });
    const running = { ...makeSession({ startedAt: T0, pausedTotalMs: 5 * MIN }) } as Json;
    delete running.activeSince;
    expect(current(doc(running)).session!.activeSince).toBe(T0 + 5 * MIN);
    expect(current(doc(running), T0 + 2 * MIN).session!.activeSince).toBe(T0 + 2 * MIN); // never after now
    expect(current(doc({ ...running, pausedAt: T0 + MIN })).session!.activeSince).toBe(T0 + MIN); // nor after its pause
    const later: Json = { ...running, id: 'w', slotId: 'rock-1', startedAt: T0 + 20 * MIN, pausedAt: T0 + 30 * MIN };
    delete later.activeSince;
    const s = current(doc(running, [later]), T0 + 60 * MIN);
    expect(s.waiting[0]!.activeSince).toBe(T0 + 20 * MIN);
    expect(s.session!.activeSince).toBe(T0 + 20 * MIN); // switched to after `w` started
    expect(derivedActiveSince({ startedAt: 10, pausedAt: null, pausedTotalMs: 0 }, [])).toBe(10);
  });

  it('leaves what it cannot read for validation, and never throws', () => {
    expect(migrateV4toV5({ version: 4 })).toEqual({ version: 5 });
    const out = migrateV4toV5({ version: 4, pressed: [3, null], session: { startedAt: 'x' }, waiting: 'nope' });
    expect(out).toEqual({ version: 5, pressed: [3, null], session: { startedAt: 'x' }, waiting: 'nope' });
    expect(validateState(out)).toMatchObject({ ok: false, error: { path: 'pressed[0]' } });
    expect(current({ version: 4 }, T0)).toEqual(createDefaultState(T0));
  });

  it('a stored v4 garden loads as migrated, is saved as v5 at the same key, then loads as is', () => {
    const { storage, values, saved } = storageWith(v4Export.state);
    const now = Date.parse(v4Export.exportedAt);
    const first = loadState(storage, now);
    expect(first.status).toBe('migrated');
    expect(saved().version).toBe(5);
    expect(saved().pressed[0]!.id).toMatch(/^pressed-japanese-iris-/);
    const second = loadState(storage, now);
    expect(second.status).toBe('loaded');
    expect(second.state).toEqual(first.state);
    expect(values.size).toBe(1);
  });

  it('a v4 export file imports; a v1 document chains through to v5', () => {
    const r = importState(JSON.stringify(v4Export));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expectLossless(toV4(v4Export.state as Json), r.state);
    const v1 = FIXTURES.find(([name]) => name === 'garden-v1-session.json')![1];
    const m = migrate(clone(v1));
    expect(m.ok && m.value.from).toBe(1);
    expect(m.ok && m.value.doc).toEqual(migrateV4toV5(toV4(v1)));
  });
});

describe('a v5 garden', () => {
  /** A v5 garden with every new field in use. */
  function v5(): GardenState {
    return {
      ...createDefaultState(T0),
      plants: [makePlant({ id: 'p1', slotId: 'meadow-1' })],
      pressed: [makePressed({ id: 'a' }), makePressed({ id: 'a-2' })],
      session: makeSession({ id: 's1', slotId: 'meadow-1', activeSince: T0 + MIN }),
      waiting: [makeSession({ id: 's2', slotId: 'meadow-1', pausedAt: T0 + MIN, unplaced: true })],
    };
  }

  it('migrating it again changes nothing', () => {
    const doc = clone(v5()) as unknown as Json;
    const m = migrate(doc);
    expect(m.ok && m.value).toEqual({ doc, from: 5 });
    expect(m.ok && m.value.doc).toBe(doc);
  });

  it('export then import round-trips byte for byte', () => {
    const file = exportState(v5(), T0);
    const r = importState(file);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state).toEqual(v5());
    expect(exportState(r.state, T0)).toBe(file);
    expect(JSON.parse(file)).toMatchObject({ format: EXPORT_FORMAT, schemaVersion: 5 });
  });

  it('validates the new fields: unique non-empty pressed ids, a numeric activeSince, unplaced only true', () => {
    const bad: Array<[string, Json, string]> = [
      ['duplicate pressed id', { pressed: [makePressed({ id: 'a' }), makePressed({ id: 'a', seed: 9 })] }, 'pressed[1].id'],
      ['empty pressed id', { pressed: [makePressed({ id: '' })] }, 'pressed[0].id'],
      ['activeSince not a number', { session: { ...makeSession(), activeSince: 'soon' } }, 'session.activeSince'],
      ['unplaced not true', { session: makeSession({ unplaced: false as never }) }, 'session.unplaced'],
      ['two placed seedlings in one spot', { session: makeSession(), waiting: [makeSession({ id: 's2', pausedAt: T0 })] }, 'waiting[0].slotId'],
    ];
    for (const [, patch, path] of bad) {
      expect(validateState({ ...createDefaultState(T0), ...patch })).toMatchObject({ ok: false, error: { path } });
    }
  });

  it('fills absent new fields as the migration does (hand-written and dev documents)', () => {
    const { id: _, ...flower } = makePressed();
    const { activeSince: __, ...session } = makeSession({ pausedTotalMs: MIN });
    const r = validateState({ version: STATE_VERSION, pressed: [makePressed({ id: legacyPressedId(flower) }), flower], session }, { now: T0 + 9 * MIN });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.state.pressed.map((f) => f.id)).toEqual([legacyPressedId(flower), `${legacyPressedId(flower)}-2`]);
    expect(r.value.state.session!.activeSince).toBe(T0 + MIN);
    const noClock = validateState({ version: STATE_VERSION, session });
    expect(noClock.ok && noClock.value.state.session!.activeSince).toBe(T0 + MIN); // no `now`: not capped
  });

  it('accepts up to nine sessions in progress, not ten', () => {
    const many = (n: number) => ({
      ...createDefaultState(T0),
      session: makeSession({ id: 'm0', slotId: 'meadow-0' }),
      waiting: Array.from({ length: n - 1 }, (_, i) => makeSession({ id: `m${i + 1}`, slotId: `meadow-${i + 1}`, pausedAt: T0 + MIN })),
    });
    for (const n of [4, 9]) expect(validateState(clone(many(n))).ok).toBe(true);
    expect(validateState(clone(many(10)))).toMatchObject({ ok: false, error: { path: 'waiting' } });
  });

  it('uniquePressedId takes the first free suffix', () => {
    expect(uniquePressedId('x', new Set())).toBe('x');
    expect(uniquePressedId('x', new Set(['x', 'x-2', 'x-4']))).toBe('x-3');
  });
});

// ---------------------------------------------------------------------------------------------
// Property: gardens built by the real reducer from random valid actions
// ---------------------------------------------------------------------------------------------

const SPECIES = ['violet', 'iris', 'fern'];
const SLOTS = ['a', 'b', 'c', 'd'];
const SCENERIES = ['japanese-garden', 'coast'] as const;

/** A garden after 5–80 random actions (most of them valid) through the real reducer; time only moves forward. */
function randomGarden(rng: Rng): { state: GardenState; now: number } {
  let state = createDefaultState(T0);
  let now = T0;
  let n = 0;
  const steps = rng.int(5, 80);
  const pace = rng.pick([10, 40, 60]); // minutes between actions, at most
  for (let i = 0; i < steps; i++) {
    now += rng.chance(0.2) ? 0 : rng.int(1, pace) * MIN;
    const ids = inProgressSessions(state).map((s) => s.id);
    const someId = (): string | undefined => (ids.length > 0 && rng.chance(0.8) ? rng.pick(ids) : undefined);
    const kind = rng.int(0, 12);
    let action: Action;
    if (kind <= 2) {
      const goal = rng.pick([10, 25, 30, 50]);
      const plan = (findPlan(goal, rng.pick(['pomodoro', 'unbroken'])) ?? findPlan(goal, 'unbroken')) as StudyPlan;
      action = {
        type: 'session/start', id: `session-${n++}`, taskName: `Task ${n}`, goalMinutes: goal, plan,
        speciesId: rng.pick(SPECIES), sceneryId: rng.pick(SCENERIES), slotId: rng.pick(SLOTS), seed: rng.int(1, 3), now, weather: 'sun',
      };
    } else if (kind === 3 && rng.chance(0.5)) action = { type: 'session/pause', now };
    else if (kind === 3 || kind === 4) action = { type: 'session/resume', now };
    else if (kind === 5) action = { type: 'session/switch', id: someId() ?? 'none', now };
    else if (kind === 6) {
      const s = state.session;
      action = s ? { type: 'session/water', blockIndex: sessionTimeline(s, now).blockIndex, now } : { type: 'session/skipBreak', now };
    } else if (kind === 7 && rng.chance(0.4)) action = { type: 'session/cancel', now, id: rng.chance(0.3) ? someId() : undefined };
    else if (kind === 7 || kind === 8) action = { type: 'session/rename', id: someId() ?? state.plants[0]?.id ?? 'none', taskName: `Renamed ${i}` };
    else if (kind === 9) action = { type: 'scenery/view', id: rng.pick(SCENERIES) };
    else action = { type: 'session/complete', now, id: rng.chance(0.6) ? undefined : someId() };
    state = reducer(state, action);
    if (rng.chance(0.15)) state = reducer(state, { type: 'session/focusWater', now });
  }
  return { state, now };
}

/** The same garden as a v4 build stored it, sometimes with a pressed flower stored twice (v4 allowed it). */
function asV4(state: GardenState, rng: Rng): Json {
  const doc = clone(withoutV5(state)) as unknown as Json & { pressed: Json[] };
  doc.version = 4;
  if (doc.pressed.length > 0 && rng.chance(0.4)) doc.pressed.splice(rng.int(0, doc.pressed.length), 0, clone(rng.pick(doc.pressed)));
  return doc;
}

describe('property: random reducer-built gardens', () => {
  const RUNS = 1000;

  it(`${RUNS} v4 gardens migrate losslessly; their v5 originals validate, round-trip and do not migrate`, () => {
    let pressed = 0, sessions = 0, collisions = 0;
    for (let run = 0; run < RUNS; run++) {
      const rng = createRng(`schema-v5-${run}`);
      const { state, now } = randomGarden(rng);

      // the reducer's own v5 garden: valid, the active session has the latest activeSince, round-trips
      const file = exportState(state, now);
      const back = importState(file, { now });
      expect(back.ok, `run ${run}`).toBe(true);
      if (!back.ok) return;
      expect(back.state).toEqual(state);
      expect(exportState(back.state, now)).toBe(file);
      const doc = JSON.parse(JSON.stringify(state)) as Json;
      expect(migrate(doc, { now })).toEqual({ ok: true, value: { doc, from: 5 } });
      if (state.session) expect(state.session.activeSince).toBeGreaterThanOrEqual(Math.max(...state.waiting.map((w) => w.activeSince)));

      // as v4: migrate, validate, nothing lost
      const v4 = asV4(state, rng);
      const migrated = current(v4, now);
      expectLossless(v4, migrated, now);
      pressed += migrated.pressed.length;
      sessions += inProgressSessions(migrated).length;
      collisions += migrated.pressed.filter((f) => f.id !== legacyPressedId(f)).length;
    }
    // the runs reach what they are meant to test
    expect(pressed).toBeGreaterThan(500);
    expect(sessions).toBeGreaterThan(500);
    expect(collisions).toBeGreaterThan(50);
  });
});
