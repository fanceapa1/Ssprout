import { isCompatible, type PlacementSlot } from './placement';
import { pruneNotes, scheduleProblem, type OccurrenceNote, type Schedule } from './schedule';
import type { SceneryId } from './sceneries';
import {
  createDefaultState,
  MAX_IN_PROGRESS,
  STATE_VERSION,
  uniquePressedId,
  type ActiveSession,
  type GardenState,
  type GardenStats,
  type PlantInstance,
  type PressedFlower,
  type ReducerWorld,
  type SessionLogEntry,
  type Settings,
} from './state';

/**
 * `mergeGardens`: two devices' copies of one garden become one (docs/systems/sync.md, ADRs
 * 0401, 0403, 0404). Pure and deterministic: no clock, no randomness, no I/O.
 */

/** What the merge needs to re-home a seedling: species, slots, and each garden's slots in order. */
export type MergeWorld = Pick<ReducerWorld, 'getSpecies' | 'getSlot'> & {
  slotsOf(sceneryId: SceneryId): readonly PlacementSlot[];
};

/** What the merge did that a person might notice (the UI may mention it). */
export type MergeNote =
  /** two seedlings claimed one spot: this one (the later started) moved to a free spot */
  | { kind: 'rehomed'; sessionId: string; sceneryId: SceneryId; from: string; to: string }
  /** …and no free compatible spot was left: it grows on, undrawn, and blooms into the herbarium */
  | { kind: 'unplaced'; sessionId: string; sceneryId: SceneryId; slotId: string }
  /** two finished plants in one spot: the older one was pressed (`keptPlantId` stays) */
  | { kind: 'pressedByMerge'; plantId: string; flowerId: string; sceneryId: SceneryId; slotId: string; keptPlantId: string }
  /** it was running, but `activeId` became active later on another device: paused at `at` */
  | { kind: 'pausedByMerge'; sessionId: string; at: number; activeId: string };

export interface MergeResult {
  state: GardenState;
  /** the result differs from `local` / from `remote` (device-local fields aside, ADR 0404) */
  changed: { local: boolean; remote: boolean };
  notes: MergeNote[];
}

/** A merge input is not at this app's schema version (a programming error: migrate first). */
export class MergeVersionError extends Error {}

/** More sessions in progress than a garden may hold (only with four or more devices offline at once). */
export class MergeOverflowError extends Error {}

// ---------------------------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------------------------

/** Structural equality; a key holding `undefined` counts as absent. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => deepEqual(x, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  return ak.length === bk.length && ak.every((k) => Object.hasOwn(bo, k) && deepEqual(ao[k], bo[k]));
}

/** JSON with sorted keys: a total order on records that does not depend on which side they came from. */
function canon(x: unknown): string {
  return JSON.stringify(x, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v,
  );
}

/** 3-way pick of one value (`undefined` = absent): the side that changed it; both changed: local. */
function pick3<T>(b: T | undefined, l: T | undefined, r: T | undefined): T | undefined {
  if (deepEqual(l, r) || deepEqual(r, b)) return l;
  if (deepEqual(l, b)) return r;
  return l;
}

const byId = <T extends { id: string }>(list: readonly T[]): Map<string, T> => new Map(list.map((x) => [x.id, x]));

const sameOrder = (a: readonly { id: string }[], b: readonly { id: string }[]): boolean =>
  a.length === b.length && a.every((x, i) => x.id === b[i]?.id);

/**
 * The merged records in a stable order. When one side holds them all, that side's order (both do:
 * remote's if local kept base's order, so devices never trade orders back and forth). Otherwise
 * local's order, then remote's newcomers (interleaved by `time` when given). Records in neither
 * list (made by the merge) come last, in the map's order.
 */
function ordered<T extends { id: string }>(
  merged: ReadonlyMap<string, T>,
  base: readonly { id: string }[],
  local: readonly { id: string }[],
  remote: readonly { id: string }[],
  time?: (x: T) => number,
): T[] {
  const inL = new Set(local.map((x) => x.id));
  const inR = new Set(remote.map((x) => x.id));
  const from = (list: readonly { id: string }[]): T[] => list.filter((x) => merged.has(x.id)).map((x) => merged.get(x.id) as T);
  const made = [...merged.values()].filter((x) => !inL.has(x.id) && !inR.has(x.id));
  const ids = [...merged.keys()].filter((id) => inL.has(id) || inR.has(id));
  const allL = ids.every((id) => inL.has(id));
  const allR = ids.every((id) => inR.has(id));
  if (allL && allR) return [...from(sameOrder(local, base) ? remote : local), ...made];
  if (allL) return [...from(local), ...made];
  if (allR) return [...from(remote), ...made];
  const head = from(local);
  const tail = from(remote.filter((x) => !inL.has(x.id)));
  if (!time) return [...head, ...tail, ...made];
  const out: T[] = [];
  let i = 0;
  let j = 0;
  while (i < head.length || j < tail.length) {
    const h = head[i];
    const t = tail[j];
    if (h && (!t || time(h) <= time(t))) (out.push(h), i++);
    else if (t) (out.push(t), j++);
  }
  return [...out, ...made];
}

// ---------------------------------------------------------------------------------------------
// Names: one 3-way merge per session id, applied to its log entry, plant and session (ADR 0403)
// ---------------------------------------------------------------------------------------------

function namesOf(s: GardenState): Map<string, string> {
  const out = new Map<string, string>();
  for (const x of [...(s.session ? [s.session] : []), ...s.waiting, ...s.log, ...s.plants]) out.set(x.id, x.taskName);
  return out;
}

function mergedNames(base: GardenState, local: GardenState, remote: GardenState): Map<string, string> {
  const b = namesOf(base);
  const l = namesOf(local);
  const r = namesOf(remote);
  const out = new Map<string, string>();
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const bn = b.get(id);
    out.set(id, pick3(bn, l.get(id) ?? bn, r.get(id) ?? bn) as string);
  }
  return out;
}

const named = <T extends { id: string; taskName: string }>(x: T, names: ReadonlyMap<string, string>): T => {
  const name = names.get(x.id);
  return name === undefined || name === x.taskName ? x : { ...x, taskName: name };
};

// ---------------------------------------------------------------------------------------------
// Log and stats
// ---------------------------------------------------------------------------------------------

/** One session ended on both sides: completed beats cancelled, then more focus, then the earlier end. */
function pickEntry(l: SessionLogEntry, r: SessionLogEntry): SessionLogEntry {
  if (deepEqual(l, r)) return l;
  if (l.outcome !== r.outcome) return l.outcome === 'completed' ? l : r;
  if (l.focusedMinutes !== r.focusedMinutes) return l.focusedMinutes > r.focusedMinutes ? l : r;
  if (l.endedAt !== r.endedAt) return l.endedAt < r.endedAt ? l : r;
  return canon({ ...l, taskName: '' }) <= canon({ ...r, taskName: '' }) ? l : r;
}

function mergeLog(base: GardenState, local: GardenState, remote: GardenState, names: ReadonlyMap<string, string>): SessionLogEntry[] {
  const r = byId(remote.log);
  const merged = new Map<string, SessionLogEntry>();
  for (const e of local.log) {
    const other = r.get(e.id);
    merged.set(e.id, named(other ? pickEntry(e, other) : e, names));
  }
  for (const e of remote.log) if (!merged.has(e.id)) merged.set(e.id, named(e, names));
  return ordered(merged, base.log, local.log, remote.log, (e) => e.endedAt);
}

const ZERO: GardenStats = { totalMinutes: 0, completed: 0, cancelled: 0 };
const STAT_KEYS = ['totalMinutes', 'completed', 'cancelled'] as const;

/** What a log accounts for in `stats`: what `session/complete` and `session/cancel` add. */
export function logStats(log: readonly SessionLogEntry[]): GardenStats {
  const s = { ...ZERO };
  for (const e of log) {
    if (e.outcome === 'completed') {
      s.totalMinutes += e.focusedMinutes;
      s.completed++;
    } else s.cancelled++;
  }
  return s;
}

const residual = (g: GardenState): GardenStats => {
  const fromLog = logStats(g.log);
  return { totalMinutes: g.stats.totalMinutes - fromLog.totalMinutes, completed: g.stats.completed - fromLog.completed, cancelled: g.stats.cancelled - fromLog.cancelled };
};

/**
 * The merged log's own share plus the 3-way part the log does not explain (history from before
 * the log existed). A session ended on both devices is therefore counted once.
 */
function mergeStats(base: GardenState | null, local: GardenState, remote: GardenState, log: readonly SessionLogEntry[]): GardenStats {
  const rl = residual(local);
  const rr = residual(remote);
  const sameGarden = local.createdAt === remote.createdAt;
  const rb = base ? residual(base) : sameGarden ? minStats(rl, rr) : ZERO;
  const fromLog = logStats(log);
  const out = { ...ZERO };
  for (const k of STAT_KEYS) out[k] = Math.max(0, fromLog[k] + rl[k] + rr[k] - rb[k]);
  return deepEqual(out, local.stats) ? local.stats : out;
}

const minStats = (a: GardenStats, b: GardenStats): GardenStats => ({
  totalMinutes: Math.min(a.totalMinutes, b.totalMinutes),
  completed: Math.min(a.completed, b.completed),
  cancelled: Math.min(a.cancelled, b.cancelled),
});

// ---------------------------------------------------------------------------------------------
// Plants and pressed flowers
// ---------------------------------------------------------------------------------------------

function pickPressed(l: PressedFlower, r: PressedFlower): PressedFlower {
  if (deepEqual(l, r)) return l;
  if (l.removedAt !== r.removedAt) return l.removedAt < r.removedAt ? l : r;
  return canon(l) <= canon(r) ? l : r;
}

function mergePressed(local: GardenState, remote: GardenState): Map<string, PressedFlower> {
  const r = byId(remote.pressed);
  const merged = new Map<string, PressedFlower>();
  for (const f of local.pressed) {
    const other = r.get(f.id);
    merged.set(f.id, other ? pickPressed(f, other) : f);
  }
  for (const f of remote.pressed) if (!merged.has(f.id)) merged.set(f.id, f);
  return merged;
}

function pickPlant(b: PlantInstance | undefined, l: PlantInstance, r: PlantInstance): PlantInstance {
  if (deepEqual(l, r) || (b && deepEqual(r, b))) return l;
  if (b && deepEqual(l, b)) return r;
  if (l.completedAt !== r.completedAt) return l.completedAt < r.completedAt ? l : r;
  return canon({ ...l, taskName: '' }) <= canon({ ...r, taskName: '' }) ? l : r;
}

const slotKey = (x: { sceneryId: SceneryId; slotId: string }): string => `${x.sceneryId}/${x.slotId}`;

/**
 * 3-way by id: kept where added, gone where pressed on either side (or where a side holds a
 * pressed flower of that id instead). Then one plant per spot: the newest bloom stays.
 */
function mergePlants(
  base: GardenState,
  local: GardenState,
  remote: GardenState,
  names: ReadonlyMap<string, string>,
  pressed: Map<string, PressedFlower>,
  notes: MergeNote[],
): PlantInstance[] {
  const b = byId(base.plants);
  const l = byId(local.plants);
  const r = byId(remote.plants);
  const pressedL = new Set(local.pressed.map((f) => f.id));
  const pressedR = new Set(remote.pressed.map((f) => f.id));
  const merged = new Map<string, PlantInstance>();
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const lp = l.get(id);
    const rp = r.get(id);
    if (b.has(id) && (!lp || !rp)) continue; // pressed on one side
    if ((!lp && pressedL.has(id)) || (!rp && pressedR.has(id))) continue;
    const p = lp && rp ? pickPlant(b.get(id), lp, rp) : ((lp ?? rp) as PlantInstance);
    merged.set(id, named(p, names));
  }

  const bySpot = new Map<string, PlantInstance>();
  const losers: Array<{ plant: PlantInstance; keep: PlantInstance }> = [];
  const newer = (a: PlantInstance, c: PlantInstance): boolean => a.completedAt > c.completedAt || (a.completedAt === c.completedAt && a.id > c.id);
  const sorted = [...merged.values()].sort((a, c) => (newer(a, c) ? -1 : newer(c, a) ? 1 : 0));
  for (const p of sorted) {
    const keep = bySpot.get(slotKey(p));
    if (keep) losers.push({ plant: p, keep });
    else bySpot.set(slotKey(p), p);
  }
  if (losers.length > 0) {
    const taken = new Set(pressed.keys());
    losers.sort((a, c) => a.plant.completedAt - c.plant.completedAt || (a.plant.id < c.plant.id ? -1 : 1));
    for (const { plant, keep } of losers) {
      merged.delete(plant.id);
      const id = uniquePressedId(plant.id, taken);
      taken.add(id);
      pressed.set(id, {
        id,
        speciesId: plant.speciesId,
        sceneryId: plant.sceneryId,
        seed: plant.seed,
        plantedAt: plant.plantedAt,
        removedAt: keep.completedAt,
        taskName: plant.taskName,
      });
      notes.push({ kind: 'pressedByMerge', plantId: plant.id, flowerId: id, sceneryId: plant.sceneryId, slotId: plant.slotId, keptPlantId: keep.id });
    }
  }
  return ordered(merged, base.plants, local.plants, remote.plants);
}

// ---------------------------------------------------------------------------------------------
// Sessions in progress
// ---------------------------------------------------------------------------------------------

const inProgress = (g: GardenState): ActiveSession[] => (g.session ? [...g.waiting, g.session] : [...g.waiting]);

type Progress = Pick<ActiveSession, 'pausedAt' | 'pausedTotalMs' | 'skippedMs' | 'activeSince' | 'waterings' | 'focusWaterings'>;
const progressOf = (s: ActiveSession): Progress => ({
  pausedAt: s.pausedAt,
  pausedTotalMs: s.pausedTotalMs,
  skippedMs: s.skippedMs,
  activeSince: s.activeSince,
  waterings: s.waterings,
  focusWaterings: s.focusWaterings,
});
type Placement = { slotId: string; displacedPlantId: string | null; unplaced?: true };
const placementOf = (s: ActiveSession): Placement => ({ slotId: s.slotId, displacedPlantId: s.displacedPlantId, unplaced: s.unplaced });

/**
 * Both changed the timing: the later activation (then running, or the later pause, then a fixed
 * order) wins; a pause on the other copy after that activation still applies (the latest event).
 */
function laterProgress(l: Progress, r: Progress): Progress {
  const lp = l.pausedAt ?? Infinity;
  const rp = r.pausedAt ?? Infinity;
  const lWins = l.activeSince !== r.activeSince ? l.activeSince > r.activeSince : lp !== rp ? lp > rp : canon(l) <= canon(r);
  const [win, lose] = lWins ? [l, r] : [r, l];
  if (win.pausedAt === null && lose.pausedAt !== null && lose.pausedAt > win.activeSince) return { ...win, pausedAt: lose.pausedAt };
  return win;
}

function mergeSession(b: ActiveSession | undefined, l: ActiveSession, r: ActiveSession): ActiveSession {
  if (deepEqual(l, r)) return l;
  const lp = progressOf(l);
  const rp = progressOf(r);
  const bp = b && progressOf(b);
  const progress = deepEqual(lp, rp) || (bp && deepEqual(rp, bp)) ? lp : bp && deepEqual(lp, bp) ? rp : laterProgress(lp, rp);
  const placement = pick3(b && placementOf(b), placementOf(l), placementOf(r)) as Placement;
  const out: ActiveSession = { ...l, ...progress, slotId: placement.slotId, displacedPlantId: placement.displacedPlantId };
  delete out.unplaced;
  if (placement.unplaced) out.unplaced = true;
  return deepEqual(out, l) ? l : deepEqual(out, r) ? r : out;
}

/** Two placed seedlings in one spot: the later started moves to the first free compatible spot, else is unplaced. */
function rehome(sessions: ActiveSession[], plants: readonly PlantInstance[], world: MergeWorld, notes: MergeNote[]): ActiveSession[] {
  const held = new Set<string>();
  const clashes: ActiveSession[] = [];
  const order = sessions
    .filter((s) => !s.unplaced)
    .sort((a, c) => a.startedAt - c.startedAt || (a.id < c.id ? -1 : a.id > c.id ? 1 : 0));
  for (const s of order) {
    if (held.has(slotKey(s))) clashes.push(s);
    else held.add(slotKey(s));
  }
  if (clashes.length === 0) return sessions;
  const planted = new Set(plants.map(slotKey));
  const moved = new Map<string, ActiveSession>();
  for (const s of clashes) {
    const def = world.getSpecies(s.speciesId);
    const free = def
      ? world.slotsOf(s.sceneryId).find((slot) => {
          const key = slotKey({ sceneryId: s.sceneryId, slotId: slot.id });
          return !held.has(key) && !planted.has(key) && isCompatible(def, slot);
        })
      : undefined;
    if (free) {
      held.add(slotKey({ sceneryId: s.sceneryId, slotId: free.id }));
      moved.set(s.id, { ...s, slotId: free.id, displacedPlantId: null });
      notes.push({ kind: 'rehomed', sessionId: s.id, sceneryId: s.sceneryId, from: s.slotId, to: free.id });
    } else {
      moved.set(s.id, { ...s, displacedPlantId: null, unplaced: true });
      notes.push({ kind: 'unplaced', sessionId: s.id, sceneryId: s.sceneryId, slotId: s.slotId });
    }
  }
  return sessions.map((s) => moved.get(s.id) ?? s);
}

/** The side's own session/waiting, when the merged sessions are exactly that side's. */
function sameAs(side: GardenState, merged: ReadonlyMap<string, ActiveSession>): Pick<GardenState, 'session' | 'waiting'> | null {
  const own = inProgress(side);
  if (own.length !== merged.size || !own.every((s) => deepEqual(merged.get(s.id), s))) return null;
  return { session: side.session, waiting: side.waiting };
}

function mergeInProgress(
  base: GardenState,
  local: GardenState,
  remote: GardenState,
  ended: ReadonlySet<string>,
  plants: readonly PlantInstance[],
  names: ReadonlyMap<string, string>,
  world: MergeWorld,
  notes: MergeNote[],
): Pick<GardenState, 'session' | 'waiting'> {
  const b = byId(inProgress(base));
  const l = byId(inProgress(local));
  const r = byId(inProgress(remote));
  let list: ActiveSession[] = [];
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    if (ended.has(id)) continue; // ended on a side: terminal beats in progress
    const ls = l.get(id);
    const rs = r.get(id);
    const bs = b.get(id);
    let s: ActiveSession;
    if (ls && rs) s = mergeSession(bs, ls, rs);
    else {
      s = (ls ?? rs) as ActiveSession;
      if (bs && deepEqual(s, bs)) continue; // removed on the other side, unchanged here
    }
    list.push(named(s, names));
  }
  if (list.length > MAX_IN_PROGRESS) {
    throw new MergeOverflowError(`${list.length} sessions in progress after the merge; at most ${MAX_IN_PROGRESS} fit`);
  }
  list = rehome(list, plants, world, notes);

  const merged = byId(list);
  const keptBase = deepEqual({ s: local.session, w: local.waiting }, { s: base.session, w: base.waiting });
  const kept = keptBase ? (sameAs(remote, merged) ?? sameAs(local, merged)) : (sameAs(local, merged) ?? sameAs(remote, merged));
  if (kept) return kept;
  if (list.length === 0) return { session: null, waiting: [] };

  // the latest activation is active; any other still running is paused at that moment (ADR 0403)
  const top = Math.max(...list.map((s) => s.activeSince));
  const tied = list.filter((s) => s.activeSince === top);
  const changedL = !deepEqual(inProgress(local), inProgress(base));
  const changedR = !deepEqual(inProgress(remote), inProgress(base));
  const preferred = [changedL && local.session?.id, changedR && remote.session?.id, local.session?.id, remote.session?.id];
  const rank = (s: ActiveSession): number => {
    const i = preferred.indexOf(s.id);
    return i === -1 ? preferred.length : i;
  };
  tied.sort(
    (a, c) =>
      rank(a) - rank(c) ||
      Number(a.pausedAt !== null) - Number(c.pausedAt !== null) ||
      c.startedAt - a.startedAt ||
      (a.id < c.id ? -1 : a.id > c.id ? 1 : 0),
  );
  const active = tied[0] as ActiveSession;
  const waiting = list
    .filter((s) => s !== active)
    .map((s) => {
      if (s.pausedAt !== null) return s;
      const at = Math.max(active.activeSince, s.startedAt);
      notes.push({ kind: 'pausedByMerge', sessionId: s.id, at, activeId: active.id });
      return { ...s, pausedAt: at };
    });
  return { session: active, waiting };
}

// ---------------------------------------------------------------------------------------------
// Schedules, settings, the rest
// ---------------------------------------------------------------------------------------------

type Rule = Omit<Schedule, 'notes' | 'lengthMinutes' | 'planId' | 'createdAt'> & { length: Pick<Schedule, 'lengthMinutes' | 'planId'> };
const ruleOf = (s: Schedule): Rule => ({
  id: s.id,
  name: s.name,
  date: s.date,
  time: s.time,
  repeat: s.repeat,
  until: s.until,
  length: { lengthMinutes: s.lengthMinutes, planId: s.planId },
});

/** Both changed one schedule: each rule field 3-way (local wins a field both changed), notes per date. */
function mergeSchedule(b: Schedule | undefined, l: Schedule, r: Schedule): Schedule {
  const br = b && ruleOf(b);
  const lr = ruleOf(l);
  const rr = ruleOf(r);
  const field = <K extends keyof Rule>(k: K): Rule[K] => pick3(br?.[k], lr[k], rr[k]) as Rule[K];
  const length = field('length');
  const notes: Record<string, OccurrenceNote> = {};
  for (const date of new Set([...Object.keys(l.notes), ...Object.keys(r.notes), ...Object.keys(b?.notes ?? {})])) {
    const n = pick3(b?.notes[date], l.notes[date], r.notes[date]);
    if (n) notes[date] = n;
  }
  const rule: Schedule = {
    id: l.id,
    name: field('name'),
    date: field('date'),
    time: field('time'),
    lengthMinutes: length.lengthMinutes,
    planId: length.planId,
    repeat: field('repeat'),
    until: field('until'),
    notes,
    createdAt: l.createdAt,
  };
  const out = scheduleProblem(rule) === null ? rule : { ...l, notes };
  return { ...out, notes: pruneNotes(out) };
}

function mergeSchedules(base: GardenState, local: GardenState, remote: GardenState): Schedule[] {
  const b = byId(base.schedules);
  const l = byId(local.schedules);
  const r = byId(remote.schedules);
  const merged = new Map<string, Schedule>();
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const bs = b.get(id);
    const ls = l.get(id);
    const rs = r.get(id);
    if (ls && rs) {
      const same = deepEqual(ls, rs) || (bs && deepEqual(rs, bs));
      merged.set(id, same ? ls : bs && deepEqual(ls, bs) ? rs : mergeSchedule(bs, ls, rs));
    } else {
      const s = (ls ?? rs) as Schedule;
      if (bs && deepEqual(s, bs)) continue; // removed on the other side, unchanged here; an edit beats a removal
      merged.set(id, s);
    }
  }
  return ordered(merged, base.schedules, local.schedules, remote.schedules);
}

function mergeSettings(base: Settings, local: Settings, remote: Settings): Settings {
  const out: Settings = {
    muted: pick3(base.muted, local.muted, remote.muted) as boolean,
    lastGoalMinutes: pick3(base.lastGoalMinutes, local.lastGoalMinutes, remote.lastGoalMinutes) as number,
    notifications: local.notifications, // device-local (ADR 0404)
  };
  const soundscape = pick3(base.soundscape, local.soundscape, remote.soundscape);
  if (soundscape) out.soundscape = soundscape;
  const bell = pick3(base.bell, local.bell, remote.bell);
  if (bell !== undefined) out.bell = bell;
  return deepEqual(out, local) ? local : out;
}

function union(base: readonly string[], local: readonly string[], remote: readonly string[]): string[] {
  const asRecords = (list: readonly string[]) => list.map((id) => ({ id }));
  const merged = new Map([...local, ...remote].map((id) => [id, { id }]));
  const out = ordered(merged, asRecords(base), asRecords(local), asRecords(remote)).map((x) => x.id);
  return deepEqual(out, local) ? (local as string[]) : deepEqual(out, remote) ? (remote as string[]) : out;
}

/** The fields that stay with the device (ADR 0404): the garden on view and the notification permission. */
export function withoutDeviceLocal(s: GardenState): Omit<GardenState, 'scenery' | 'settings'> & { settings: Omit<Settings, 'notifications'> } {
  const { scenery: _scenery, settings, ...rest } = s;
  const { notifications: _n, ...shared } = settings;
  return { ...rest, settings: shared };
}

// ---------------------------------------------------------------------------------------------
// The merge
// ---------------------------------------------------------------------------------------------

/**
 * Merge two copies of one garden against the copy both started from (`base`; null: two
 * independent gardens combined). Rules: docs/systems/sync.md › The merge, ADR 0403.
 */
export function mergeGardens(base: GardenState | null, local: GardenState, remote: GardenState, world: MergeWorld): MergeResult {
  for (const [name, g] of [['base', base], ['local', local], ['remote', remote]] as const) {
    if (g && g.version !== STATE_VERSION) throw new MergeVersionError(`${name} is version ${String(g.version)}, expected ${STATE_VERSION}`);
  }
  const b = base ?? createDefaultState(Math.min(local.createdAt, remote.createdAt));
  const notes: MergeNote[] = [];
  const names = mergedNames(b, local, remote);

  const log = mergeLog(b, local, remote, names);
  const pressed = mergePressed(local, remote);
  const plants = mergePlants(b, local, remote, names, pressed, notes);
  const ended = new Set([...log.map((e) => e.id), ...plants.map((p) => p.id)]);
  const sessions = mergeInProgress(b, local, remote, ended, plants, names, world, notes);

  const state: GardenState = {
    version: STATE_VERSION,
    createdAt: Math.min(local.createdAt, remote.createdAt),
    scenery: local.scenery, // device-local (ADR 0404)
    plants: deepEqual(plants, local.plants) ? local.plants : plants,
    pressed: ordered(pressed, b.pressed, local.pressed, remote.pressed),
    session: sessions.session,
    waiting: sessions.waiting,
    log: deepEqual(log, local.log) ? local.log : log,
    schedules: mergeSchedules(b, local, remote),
    stats: mergeStats(base, local, remote, log),
    faunaSeen: union(b.faunaSeen, local.faunaSeen, remote.faunaSeen),
    tips: Object.keys(remote.tips).every((k) => local.tips[k] === 'seen') ? local.tips : { ...local.tips, ...remote.tips },
    settings: mergeSettings(b.settings, local.settings, remote.settings),
  };
  return {
    state,
    changed: { local: !deepEqual(state, local), remote: !deepEqual(withoutDeviceLocal(state), withoutDeviceLocal(remote)) },
    notes,
  };
}
