import { DEFAULT_SCENERY, isSceneryId, SCENERY_IDS, type SceneryId } from './sceneries';
import { createDefaultState, plantsIn, type GardenState, type PlantInstance } from './state';

/**
 * The visit snapshot (ADR 0417, docs/systems/core.md › Visits): all a friend's visit may know of a
 * garden. An allow-list: every field below is copied by name, nothing else leaves the garden.
 */

export const VISIT_VERSION = 1 as const;
/** More than any garden has spots; bounds what a hand-made document can put in a snapshot. */
export const VISIT_PLANTS_MAX = 400;

export interface VisitPlant {
  speciesId: string;
  slotId: string;
  seed: number;
  /** the month it finished growing, `YYYY-MM` in UTC; never a day or a time */
  bloomed: string;
}

export interface VisitGarden {
  sceneryId: SceneryId;
  /** sorted by `slotId`, so the order says nothing about when each was grown; never empty */
  plants: VisitPlant[];
}

export interface VisitSnapshot {
  v: typeof VISIT_VERSION;
  /** the gardens with at least one plant, in `SCENERY_IDS` order */
  gardens: VisitGarden[];
}

/** What a friend's card says of a garden: `friends[].garden` in `GET /v1/friends` (null: resting). */
export interface VisitSummary {
  /** gardens with at least one plant */
  gardens: number;
  /** plants across them */
  plants: number;
  /** the garden with the most plants (the first in `SCENERY_IDS` on a tie); null without plants */
  mostPlanted: SceneryId | null;
}

/** `GET /v1/friends/:id/garden`. Give `snapshot` to `readSnapshot`. */
export interface VisitAnswer {
  /** null reads "A gardener", as in the friends list */
  displayName: string | null;
  snapshot: VisitSnapshot;
}

/** What this build can show; anything it leaves out is skipped by `readSnapshot`. */
export interface VisitWorld {
  hasSpecies?(speciesId: string): boolean;
  hasScenery?(sceneryId: SceneryId): boolean;
  hasSlot?(sceneryId: SceneryId, slotId: string): boolean;
}

const PLAIN_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isPlainId = (s: string): boolean => s.length <= 64 && PLAIN_ID.test(s);
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const LAST_TIME = Date.UTC(9999, 11, 31);

const monthOf = (at: number): string => new Date(Math.min(Math.max(at, 0), LAST_TIME)).toISOString().slice(0, 7);
/** Noon on the 15th: the same month in every time zone. */
const timeIn = (month: string): number => Date.parse(`${month}-15T12:00:00Z`);
const bySlot = (a: VisitPlant, b: VisitPlant): number => (a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : 0);

/**
 * What friends may see of `state`. Ids that are not plain words with dashes (never the app's) are left
 * out. The server passes `seedOf` to hide seeds that came from a clock (ADR 0422).
 */
export function visitSnapshot(state: Pick<GardenState, 'plants'>, seedOf: (plant: PlantInstance) => number = (p) => p.seed): VisitSnapshot {
  const gardens = SCENERY_IDS.map((sceneryId): VisitGarden => ({
    sceneryId,
    plants: plantsIn(state, sceneryId)
      .filter((p) => isPlainId(p.speciesId) && isPlainId(p.slotId))
      .map((p): VisitPlant => ({ speciesId: p.speciesId, slotId: p.slotId, seed: seedOf(p), bloomed: monthOf(p.completedAt) }))
      .sort(bySlot)
      .slice(0, VISIT_PLANTS_MAX),
  }));
  return { v: VISIT_VERSION, gardens: gardens.filter((g) => g.plants.length > 0) };
}

export function visitSummary(snapshot: VisitSnapshot): VisitSummary {
  let most: VisitGarden | null = null;
  let plants = 0;
  for (const g of snapshot.gardens) {
    plants += g.plants.length;
    if (!most || g.plants.length > most.plants.length) most = g;
  }
  return { gardens: snapshot.gardens.length, plants, mostPlanted: most?.sceneryId ?? null };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readPlant(v: unknown): VisitPlant | null {
  if (!isObject(v)) return null;
  const { speciesId, slotId, seed, bloomed } = v;
  if (typeof speciesId !== 'string' || typeof slotId !== 'string') return null;
  if (typeof seed !== 'number' || !Number.isFinite(seed)) return null;
  if (typeof bloomed !== 'string' || !MONTH.test(bloomed)) return null;
  return { speciesId, slotId, seed, bloomed };
}

/**
 * A snapshot from outside, checked by hand; null when it is not one. A species, garden or spot that
 * `world` does not have is skipped, and so is a second garden or plant in a place already taken.
 */
export function readSnapshot(raw: unknown, world: VisitWorld = {}): VisitSnapshot | null {
  if (!isObject(raw) || raw.v !== VISIT_VERSION || !Array.isArray(raw.gardens)) return null;
  const gardens = new Map<SceneryId, VisitGarden>();
  for (const g of raw.gardens as unknown[]) {
    if (!isObject(g) || typeof g.sceneryId !== 'string' || !Array.isArray(g.plants)) return null;
    const { sceneryId } = g;
    if (!isSceneryId(sceneryId) || gardens.has(sceneryId) || world.hasScenery?.(sceneryId) === false) continue;
    const plants = new Map<string, VisitPlant>();
    for (const x of g.plants as unknown[]) {
      const plant = readPlant(x);
      if (!plant) return null;
      if (!isPlainId(plant.speciesId) || !isPlainId(plant.slotId) || plants.has(plant.slotId)) continue;
      if (world.hasSpecies?.(plant.speciesId) === false || world.hasSlot?.(sceneryId, plant.slotId) === false) continue;
      if (plants.size < VISIT_PLANTS_MAX) plants.set(plant.slotId, plant);
    }
    if (plants.size > 0) gardens.set(sceneryId, { sceneryId, plants: [...plants.values()] });
  }
  return { v: VISIT_VERSION, gardens: SCENERY_IDS.flatMap((id) => gardens.get(id) ?? []) };
}

/**
 * The garden to paint during a visit: finished plants only, everything else empty. It is for a view
 * store and is never saved or synced. Shows `sceneryId`, by default the garden with the most plants.
 */
export function snapshotToState(snapshot: VisitSnapshot, sceneryId?: SceneryId): GardenState {
  const plants = snapshot.gardens.flatMap((g) =>
    g.plants.map((p): PlantInstance => {
      const at = timeIn(p.bloomed);
      return {
        // same id only for the same plant: views keep what they painted by id
        id: `visit-${g.sceneryId}-${p.slotId}-${p.speciesId}-${p.seed}`,
        speciesId: p.speciesId,
        sceneryId: g.sceneryId,
        slotId: p.slotId,
        seed: p.seed,
        plantedAt: at,
        sessionMinutes: 0,
        taskName: '',
        completedAt: at,
      };
    }),
  );
  return { ...createDefaultState(0), scenery: sceneryId ?? visitSummary(snapshot).mostPlanted ?? DEFAULT_SCENERY, plants };
}
