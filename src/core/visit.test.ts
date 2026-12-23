import { describe, expect, it } from 'vitest';
import { allSpecies } from '../plants/registry';
import { getScenery } from '../scenery/registry';
import { validateState } from './persistence';
import { createRng, type Rng } from './rng';
import { makeSchedule } from './schedule';
import { SCENERY_IDS, type SceneryId } from './sceneries';
import { defaultSoundscape } from './soundscape';
import { createDefaultState, type GardenState, type PlantInstance } from './state';
import { makePlant, makePressed, makeSession, T0 } from './testing';
import { readSnapshot, snapshotToState, VISIT_PLANTS_MAX, visitSnapshot, visitSummary, type VisitSnapshot } from './visit';

const garden = (plants: PlantInstance[]): GardenState => ({ ...createDefaultState(T0), plants });
const wire = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

describe('visitSnapshot', () => {
  it('keeps species, spot, seed and month per garden, in slot order, and leaves empty gardens out', () => {
    const at = Date.UTC(2026, 2, 31, 23, 59, 59, 999);
    const state = garden([
      makePlant({ id: 'b', slotId: 'meadow-2', seed: 9, completedAt: at }),
      makePlant({ id: 'a', slotId: 'meadow-1', seed: 7, completedAt: at + 1 }),
      makePlant({ id: 'c', sceneryId: 'oasis', slotId: 'meadow-1', speciesId: 'date-palm', completedAt: at }),
    ]);
    expect(visitSnapshot(state)).toEqual({
      v: 1,
      gardens: [
        {
          sceneryId: 'japanese-garden',
          plants: [
            { speciesId: 'violet', slotId: 'meadow-1', seed: 7, bloomed: '2026-04' },
            { speciesId: 'violet', slotId: 'meadow-2', seed: 9, bloomed: '2026-03' },
          ],
        },
        { sceneryId: 'oasis', plants: [{ speciesId: 'date-palm', slotId: 'meadow-1', seed: 7, bloomed: '2026-03' }] },
      ],
    });
    expect(visitSnapshot(garden([]))).toEqual({ v: 1, gardens: [] });
  });

  it('survives any finite time, and carries no free text in an id, whatever a hand-made document holds', () => {
    const odd = [-1e300, -1, 0, 1e300].map((completedAt, i) => makePlant({ id: `p${i}`, slotId: `s-${i}`, completedAt }));
    expect(visitSnapshot(garden(odd)).gardens[0]?.plants.map((p) => p.bloomed)).toEqual(['1970-01', '1970-01', '1970-01', '9999-12']);
    const texts = ['Call me', 'a\nb', '<b>', 'x'.repeat(65), 'é', '-a', 'a--b'];
    const crafted = texts.flatMap((text, i) => [makePlant({ id: `a${i}`, speciesId: text, slotId: `s-${i}` }), makePlant({ id: `b${i}`, slotId: text })]);
    expect(visitSnapshot(garden(crafted)).gardens).toEqual([]);
    const many = Array.from({ length: VISIT_PLANTS_MAX + 50 }, (_, i) => makePlant({ id: `m${i}`, slotId: `m-${i}` }));
    expect(visitSnapshot(garden(many)).gardens[0]?.plants).toHaveLength(VISIT_PLANTS_MAX);
  });

  it('takes every species and every spot the app has', () => {
    for (const s of allSpecies()) expect(visitSnapshot(garden([makePlant({ speciesId: s.id })])).gardens, s.id).toHaveLength(1);
    const full = SCENERY_IDS.flatMap((sceneryId) => getScenery(sceneryId).geometry.slots.map((slot) => makePlant({ id: `${sceneryId}/${slot.id}`, sceneryId, slotId: slot.id })));
    expect(visitSummary(visitSnapshot(garden(full)))).toMatchObject({ gardens: SCENERY_IDS.length, plants: full.length });
  });
});

// ---------------------------------------------------------------------------------------------
// Nothing else leaves: secrets in every other field
// ---------------------------------------------------------------------------------------------

/** Every key a snapshot may have, at any depth. */
const KEYS = ['bloomed', 'gardens', 'plants', 'sceneryId', 'seed', 'slotId', 'speciesId', 'v'];
/** The plant fields a snapshot is made of; `completedAt` only by its month. */
const SHARED = new Set(['speciesId', 'sceneryId', 'slotId', 'seed', 'completedAt']);

function randomGarden(rng: Rng): Required<GardenState> {
  const sceneryId = (): SceneryId => rng.pick(SCENERY_IDS);
  const time = (): number => T0 + rng.int(0, 50_000_000) * 1000 + rng.int(1, 999);
  const many = <T>(make: (i: number) => T, max = 6): T[] => Array.from({ length: rng.int(1, max) }, (_, i) => make(i));
  const session = (id: string) => makeSession({ id, sceneryId: sceneryId(), slotId: `held-${id}`, startedAt: time(), pausedAt: time(), waterings: [1], unplaced: true });
  const plants = many((i) => makePlant({ id: `p${i}`, speciesId: rng.pick(['violet', 'fern']), sceneryId: sceneryId(), slotId: `spot-${i}`, seed: rng.int(0, 0xffffffff), plantedAt: time(), completedAt: time() }), 12);
  const plan = { id: 'plan', name: 'Plan', blocks: [{ kind: 'focus' as const, minutes: 25 }] };
  return {
    version: 5,
    createdAt: time(),
    scenery: sceneryId(),
    plants,
    pressed: many((i) => makePressed({ id: `f${i}`, sceneryId: sceneryId(), removedAt: time() })),
    session: session('live'),
    waiting: many((i) => session(`w${i}`), 2),
    log: [...plants, ...many((i) => makePlant({ id: `gone${i}`, sceneryId: sceneryId() }))].map((p) => ({
      id: p.id, outcome: 'completed' as const, taskName: p.taskName, speciesId: p.speciesId, sceneryId: p.sceneryId, slotId: p.slotId, seed: p.seed,
      plan, goalMinutes: 25, focusedMinutes: 25, startedAt: p.plantedAt, endedAt: p.completedAt, backfilled: true as const,
    })),
    schedules: many((i) => ({
      ...makeSchedule(`sched${i}`, { name: 'Maths', date: '2026-12-10', time: '17:30', repeat: 'weekly', lengthMinutes: 25, planId: 'unbroken' }, time())!,
      notes: { '2026-12-17': { name: 'Moved', time: '18:15', sessionId: 'w0' } },
    })),
    stats: { totalMinutes: 4321, completed: 99, cancelled: 7 },
    faunaSeen: ['heron', 'oasis:hoopoe'],
    tips: { 'tip-a': 'seen' },
    settings: { muted: false, soundscape: defaultSoundscape(), lastGoalMinutes: 50, notifications: 'granted' },
  };
}

/** `v` with every leaf (and every object key it does not know) turned into a secret, the shared plant fields apart. */
function plantSecrets(state: GardenState, secrets: string[]): GardenState {
  const secret = (like: unknown): unknown => {
    const n = 7_000_000_000_000 + secrets.length * 1_000_003;
    const value = typeof like === 'number' ? n : `SECRET-${n}`;
    secrets.push(String(n));
    return value;
  };
  const walk = (v: unknown, path: string[]): unknown => {
    if (path.length === 3 && path[0] === 'plants' && SHARED.has(path[2]!)) return v;
    if (Array.isArray(v)) return v.map((x, i) => walk(x, [...path, String(i)]));
    if (typeof v !== 'object' || v === null) return secret(v);
    const out: Record<string, unknown> = { extra: secret('') };
    for (const [k, x] of Object.entries(v)) out[k] = walk(x, [...path, k]);
    return out;
  };
  return walk(state, []) as GardenState;
}

const keysOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.flatMap(keysOf) : typeof v === 'object' && v !== null ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : [];

describe('the snapshot is an allow-list (300 random gardens)', () => {
  it('holds none of the secrets planted in every other field, and does not change with them', () => {
    const rng = createRng('visit-secrets');
    for (let run = 0; run < 300; run++) {
      const state = randomGarden(rng);
      const before = JSON.stringify(visitSnapshot(state));
      const secrets: string[] = [];
      const text = JSON.stringify(visitSnapshot(plantSecrets(state, secrets)));
      expect(secrets.length).toBeGreaterThan(60);
      expect(text, `run ${run}`).toBe(before);
      expect(text).not.toContain('SECRET');
      for (const s of secrets) if (text.includes(s)) throw new Error(`run ${run}: ${s} leaked`);
      expect([...new Set(keysOf(JSON.parse(text)))].sort()).toEqual(KEYS);
    }
  });

  it('tells a month and no more: no day, no time, no order of growing', () => {
    const rng = createRng('visit-months');
    for (let run = 0; run < 300; run++) {
      const state = randomGarden(rng);
      const text = JSON.stringify(visitSnapshot(state));
      expect(text).not.toMatch(/\d{4}-\d\d-\d\d|\d\d:\d\d/);
      for (const p of state.plants) expect(text).not.toContain(String(p.completedAt));
      const moved = state.plants.map((p) => {
        const d = new Date(p.completedAt);
        return { ...p, completedAt: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), rng.int(1, 28), rng.int(0, 23), rng.int(0, 59)) };
      });
      expect(JSON.stringify(visitSnapshot({ plants: rng.shuffle(moved) })), `run ${run}`).toBe(text);
    }
  });
});

describe('readSnapshot', () => {
  const plant = { speciesId: 'violet', slotId: 'meadow-1', seed: 7, bloomed: '2026-03' };
  const snap = (plants: unknown[], over: object = {}): unknown => ({ v: 1, gardens: [{ sceneryId: 'japanese-garden', plants }], ...over });

  it('reads back exactly what visitSnapshot wrote', () => {
    const rng = createRng('visit-read');
    for (let run = 0; run < 100; run++) {
      const written = visitSnapshot(randomGarden(rng));
      expect(readSnapshot(wire(written))).toEqual(written);
    }
  });

  it('answers null for anything that is not a snapshot', () => {
    const bad: unknown[] = [
      null, 5, 'x', [], {}, { v: 1 }, { v: 2, gardens: [] }, { v: '1', gardens: [] }, { v: 1, gardens: {} }, { v: 1, gardens: [null] },
      { v: 1, gardens: [{ sceneryId: 5, plants: [] }] }, { v: 1, gardens: [{ sceneryId: 'japanese-garden' }] },
      snap([null]), snap([[]]), snap([{ ...plant, speciesId: 5 }]), snap([{ ...plant, slotId: undefined }]), snap([{ ...plant, seed: '7' }]), snap([{ ...plant, seed: NaN }]),
      ...['2026-3', '2026-13', '2026-00', '2026-03-14', 'March', 202603, null].map((bloomed) => snap([{ ...plant, bloomed }])),
    ];
    for (const raw of bad) expect(readSnapshot(raw), JSON.stringify(raw)).toBeNull();
  });

  it('skips unknown gardens, species and spots, second plants in a spot, and unknown keys, without an error', () => {
    const raw = {
      v: 1,
      later: true,
      gardens: [
        { sceneryId: 'moon', plants: [{ anything: 1 }] },
        { sceneryId: 'coast', plants: [plant] },
        { sceneryId: 'oasis', plants: [{ ...plant, speciesId: 'triffid' }] },
        {
          sceneryId: 'japanese-garden',
          plants: [plant, { ...plant, seed: 8 }, { ...plant, slotId: 'nowhere' }, { ...plant, slotId: 'meadow-2', speciesId: 'triffid' }, { ...plant, slotId: 'meadow-3', speciesId: 'Hello there' }, { ...plant, slotId: 'meadow-4', taskName: 'x' }],
        },
        { sceneryId: 'japanese-garden', plants: [{ ...plant, slotId: 'meadow-5' }] },
      ],
    };
    const world = { hasSpecies: (id: string) => id !== 'triffid', hasScenery: (id: SceneryId) => id !== 'coast', hasSlot: (_: SceneryId, id: string) => id !== 'nowhere' };
    expect(readSnapshot(raw, world)).toEqual({ v: 1, gardens: [{ sceneryId: 'japanese-garden', plants: [plant, { ...plant, slotId: 'meadow-4' }] }] });
    expect(readSnapshot({ v: 1, gardens: [{ sceneryId: 'moon', plants: [] }] })).toEqual({ v: 1, gardens: [] });
  });
});

describe('snapshotToState', () => {
  const snapshot: VisitSnapshot = visitSnapshot(
    garden([makePlant({ id: 'a' }), makePlant({ id: 'b', sceneryId: 'oasis', slotId: 'x-1' }), makePlant({ id: 'c', sceneryId: 'oasis', slotId: 'x-2', seed: 8 })]),
  );

  it('is a valid garden with the plants and nothing else, on the garden with the most plants', () => {
    const state = snapshotToState(snapshot);
    expect(state).toEqual({ ...createDefaultState(0), scenery: 'oasis', plants: expect.any(Array) });
    expect(state.plants.map((p) => [p.sceneryId, p.slotId, p.speciesId, p.seed, p.sessionMinutes, p.taskName])).toEqual([
      ['japanese-garden', 'meadow-1', 'violet', 7, 0, ''],
      ['oasis', 'x-1', 'violet', 7, 0, ''],
      ['oasis', 'x-2', 'violet', 8, 0, ''],
    ]);
    expect(validateState(state).ok).toBe(true);
    expect(visitSnapshot(state)).toEqual(snapshot);
    expect(snapshotToState(snapshot, 'japanese-garden').scenery).toBe('japanese-garden');
    expect(snapshotToState({ v: 1, gardens: [] })).toEqual(createDefaultState(0));
  });

  it('gives a plant the same id on every visit, and a different plant in its spot another', () => {
    const ids = (s: VisitSnapshot) => snapshotToState(s).plants.map((p) => p.id);
    expect(ids(snapshot)).toEqual(ids(readSnapshot(wire(snapshot))!));
    expect(new Set(ids(snapshot)).size).toBe(3);
    const other = visitSnapshot(garden([makePlant({ seed: 99 })]));
    expect(ids(other)[0]).not.toBe(ids(snapshot)[0]);
  });

  it('shows the same month in every time zone', () => {
    const at = snapshotToState(snapshot).plants[0]!.completedAt;
    const month = snapshot.gardens[0]!.plants[0]!.bloomed;
    for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
      expect(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).format(at), timeZone).toBe(month);
    }
  });
});

describe('visitSummary', () => {
  it('counts gardens and plants and names the fullest, the first in catalogue order on a tie', () => {
    const at = (sceneryId: SceneryId, n: number) => Array.from({ length: n }, (_, i) => makePlant({ id: `${sceneryId}${i}`, sceneryId, slotId: `s-${i}` }));
    expect(visitSummary({ v: 1, gardens: [] })).toEqual({ gardens: 0, plants: 0, mostPlanted: null });
    expect(visitSummary(visitSnapshot(garden([...at('oasis', 3), ...at('waterfall', 3), ...at('japanese-garden', 1)])))).toEqual({ gardens: 3, plants: 7, mostPlanted: 'waterfall' });
  });
});
