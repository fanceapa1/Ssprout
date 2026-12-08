import type { MergeWorld } from './merge';
import type { PlacementSlot, PlacementSpecies } from './placement';
import type { PlanBlock, StudyPlan } from './plans';
import type { SceneryId } from './sceneries';
import type { ActiveSession, PlantInstance, PressedFlower } from './state';

/** Test fixtures for core state (imported by tests only). */

export const MIN = 60_000;
export const T0 = 1_700_000_000_000;

const f = (minutes: number): PlanBlock => ({ kind: 'focus', minutes });
const b = (minutes: number): PlanBlock => ({ kind: 'break', minutes });

/** Build a plan from a compact shape: positive = focus, negative = break. `[25, -5, 25]` */
export function plan(shape: number[], id = 'test-plan'): StudyPlan {
  return { id, name: id, blocks: shape.map((m) => (m >= 0 ? f(m) : b(-m))) };
}

export function makeSession(over: Partial<ActiveSession> = {}): ActiveSession {
  const p = over.plan ?? plan([25]);
  const total = p.blocks.reduce((s, x) => s + x.minutes, 0);
  return {
    id: 's1',
    taskName: 'Biology ch. 4',
    goalMs: total * MIN,
    plan: p,
    speciesId: 'violet',
    sceneryId: 'japanese-garden',
    slotId: 'meadow-1',
    seed: 42,
    displacedPlantId: null,
    startedAt: T0,
    pausedAt: null,
    pausedTotalMs: 0,
    skippedMs: 0,
    weather: 'sun',
    waterings: [],
    focusWaterings: 0,
    activeSince: over.startedAt ?? T0,
    ...over,
  };
}

/** A session with no spot of its own (ADR 0402); share `slotId` with a placed one to test the skip. */
export const makeUnplaced = (over: Partial<ActiveSession> = {}): ActiveSession => makeSession({ id: 'u1', seed: 43, unplaced: true, ...over });

export function makePlant(over: Partial<PlantInstance> = {}): PlantInstance {
  return {
    id: 'p1',
    speciesId: 'violet',
    sceneryId: 'japanese-garden',
    slotId: 'meadow-1',
    seed: 7,
    plantedAt: T0 - 30 * MIN,
    sessionMinutes: 25,
    taskName: 'Old task',
    completedAt: T0 - 5 * MIN,
    ...over,
  };
}

type V5Parts = { pressed?: unknown; session?: unknown; waiting?: unknown };
const dropKey = (x: unknown, key: string): unknown => {
  if (typeof x !== 'object' || x === null) return x;
  const { [key]: _, ...rest } = x as Record<string, unknown>;
  return rest;
};

/** A session without `activeSince`, to compare with a session of an older schema (ADR 0402). */
export const withoutActiveSince = (s: unknown): unknown => dropKey(s, 'activeSince');

/** A garden without its v5 additions (pressed ids, `activeSince`), to compare with an older document. */
export function withoutV5<T extends V5Parts>(g: T): T {
  const out: V5Parts = { ...g };
  if (Array.isArray(g.pressed)) out.pressed = g.pressed.map((f) => dropKey(f, 'id'));
  if (g.session) out.session = withoutActiveSince(g.session);
  if (Array.isArray(g.waiting)) out.waiting = g.waiting.map(withoutActiveSince);
  return out as T;
}

/** Its id (unless given) is built from its other fields, so different flowers get different ids. */
export function makePressed(over: Partial<PressedFlower> = {}): PressedFlower {
  const f = { speciesId: 'clover', sceneryId: 'japanese-garden' as const, seed: 3, plantedAt: T0, removedAt: T0 + 5, taskName: 'Pressed task', ...over };
  return { id: `pressed-${f.speciesId}-${f.sceneryId}-${f.seed}-${f.plantedAt}-${f.removedAt}`, ...f };
}

/**
 * A small world for merge tests (ADR 0403): the Japanese garden has three meadow spots and the
 * lotus's two pool spots, the coast two rock spots. Few spots, so devices clash often.
 */
export const MERGE_SLOTS: Record<'japanese-garden' | 'coast', PlacementSlot[]> = {
  'japanese-garden': [
    { id: 'm1', habitat: 'meadow', maxSize: 'large' },
    { id: 'm2', habitat: 'meadow', maxSize: 'large' },
    { id: 'm3', habitat: 'meadow', maxSize: 'large' },
    { id: 'p1', habitat: 'water', maxSize: 'medium' },
    { id: 'p2', habitat: 'water', maxSize: 'medium' },
  ],
  coast: [
    { id: 'r1', habitat: 'rock', maxSize: 'medium' },
    { id: 'r2', habitat: 'rock', maxSize: 'medium' },
  ],
};
const MERGE_SPECIES: Record<string, PlacementSpecies & { tier: 1 }> = {
  violet: { habitats: ['meadow', 'rock'], sizeClass: 'small', tier: 1 },
  fern: { habitats: ['meadow'], sizeClass: 'medium', tier: 1 },
  lotus: { habitats: ['water'], sizeClass: 'medium', tier: 1 },
};
const slotsIn = (sc: SceneryId): PlacementSlot[] => (sc === 'japanese-garden' || sc === 'coast' ? MERGE_SLOTS[sc] : []);
export const mergeWorld: MergeWorld = {
  getSpecies: (id) => MERGE_SPECIES[id],
  getSlot: (sc, id) => slotsIn(sc).find((s) => s.id === id),
  slotsOf: slotsIn,
};
