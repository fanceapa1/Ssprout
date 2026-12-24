/**
 * FaunaSim: the creatures, their world and their pacing, independent of the renderer (the garden
 * system and the studio stages both drive one). Time comes in through `update`, randomness from
 * one seeded stream.
 */
import { createRng, hashString, type Rng } from '../core/rng';
import type { PlantInstance } from '../core/state';
import { createSimplex2D, PIGMENTS } from '../paint';
import { unionRect } from '../paint/geometry';
import type { Drawable, LayerId } from '../render/types';
import type { Pt, Rect } from '../render/viewport';
import type { SceneGeometry } from '../scene/geometry';
import { creatureDef, creatureDefs } from './creatures/registry';
import type { CreatureDef } from './creatures/lib/def';
import type { SceneryFauna } from './habitat';
import { carveEllipse, clockwise, dist, easeOut, localHour, polygonBounds, polygonCentroid, rangeOf, toPlane } from './math';
import { rosterFor, type Roster, type RosterRow } from './roster';
import { CALM_MODE, dueVisits, groupSize, isNight, residentTarget, visitTuning, type Census, type FaunaMode, type Schedule } from './schedule';
import { ArtCache, drawSprite, paintSprite, type Sprite } from './sprite';
import { flowerTargets, heronStands, lilyPads, perchesOf, perspectiveFit, type Stand, type TargetLookup } from './targets';
import { lookOf, paceBetween, type Look } from './look';
import { FAUNA_TUNING, type FaunaKind, type VisitorKind } from './tuning';
import type { Creature, Ctx, FaunaWorld, PondInfo, WaterInfo } from './types';

interface Ripple {
  x: number;
  y: number;
  age: number;
  life: number;
  size: number;
  strength: number;
  variant: number;
}

export interface SimOptions {
  scene: SceneGeometry;
  seed: number;
  reducedMotion?: boolean;
  /** keep residents and schedule visits (false: only what is spawned by hand — studio stages) */
  auto?: boolean;
  view?: Rect;
  /** the scenery's wildlife data (water, perches, stands, perspective); default: from `scene` alone */
  habitat?: SceneryFauna;
}

export interface SpawnOptions {
  /** ignore the visitor cap, the night and the schedule (dev / studio); default true */
  forced?: boolean;
  /** group size (swallows, bees); default 1 when forced */
  count?: number;
}

export interface FaunaListing {
  id: number;
  kind: FaunaKind;
  x: number;
  y: number;
  layer: LayerId;
  state: string;
  visitor: boolean;
  variant?: string;
}

/** The still water creatures live on (foam carved out) and all the water the layers clip to. */
function watersOf(scene: SceneGeometry, habitat?: SceneryFauna): { still: Pt[]; water: WaterInfo } {
  const spec = habitat?.water;
  const copy = (poly: readonly Pt[]) => poly.map((p) => ({ x: p.x, y: p.y }));
  const outline = copy(spec ? spec.still : scene.pond);
  const still = (spec?.avoid ?? []).reduce((poly, foam) => carveEllipse(poly, foam), outline);
  const moving = (spec ? spec.moving : scene.streams).map(copy);
  const all = [outline, ...moving].filter((p) => p.length >= 3);
  // several polygons are wound alike so that the nonzero clip is their union
  return { still, water: { moving, clip: all.length > 1 ? all.map(clockwise) : all } };
}

let residentsOf: { defs: readonly CreatureDef[]; kinds: readonly FaunaKind[] } | null = null;

/** Loaded resident kinds, in the order upkeep keeps them (`CreatureDef.rank`; not the load order). */
function residentKinds(): readonly FaunaKind[] {
  const defs = creatureDefs();
  if (residentsOf?.defs !== defs) {
    const kinds = defs
      .filter((d) => d.role === 'resident')
      .sort((a, b) => (a.rank ?? 10) - (b.rank ?? 10) || a.kind.localeCompare(b.kind))
      .map((d) => d.kind);
    residentsOf = { defs, kinds };
  }
  return residentsOf.kinds;
}

function pondInfo(still: readonly Pt[]): PondInfo {
  const world = still.map((p) => ({ x: p.x, y: p.y }));
  const centre = world.length ? polygonCentroid(world) : { x: 800, y: 560 };
  const squash = FAUNA_TUNING.pondSquash;
  const cy = centre.y;
  return { world, plane: world.map((p) => toPlane(p, cy, squash)), cy, squash, centre, bounds: polygonBounds(world) };
}

function perspectiveOf(scene: SceneGeometry, habitat: SceneryFauna | undefined, pond: PondInfo): FaunaWorld['perspective'] {
  const own = habitat?.perspective;
  if (!own) return perspectiveFit(scene.slots);
  return (y, x = pond.centre.x) => own(x, y);
}

/** Creatures' looks further apart than this (s) say nothing of their speed. */
const LOOK_GAP = 0.12;

interface Looks {
  t: number;
  of: Map<Creature, { look: Look | null; pace: number }>;
}

const seen = (r: Rect, view: Rect) => r.w > 0 && r.x < view.x + view.w && r.x + r.w > view.x && r.y < view.y + view.h && r.y + r.h > view.y;

/** How far (world units) a fish and its shadow reach from its head, with room to spare. */
const SHEET_REACH = 120;

/** The world rect a context shows, or null when its transform is not a plain scale. */
function viewOf(ctx: Ctx): Rect | null {
  const m = ctx.getTransform?.();
  if (!m || !ctx.canvas || m.b !== 0 || m.c !== 0 || !(m.a > 0) || !(m.d > 0)) return null;
  return { x: -m.e / m.a, y: -m.f / m.d, w: ctx.canvas.width / m.a, h: ctx.canvas.height / m.d };
}

export class FaunaSim {
  readonly world: FaunaWorld;
  creatures: Creature[] = [];
  readonly schedule: Schedule = new Map();
  roster: Roster = rosterFor([]);
  /** null: follow the clock */
  hourOverride: number | null = null;
  /** the garden's daylight phases decide when it is night (ADR 0141); null: `nightHours` on the clock */
  nightSource: ((now: number) => boolean) | null = null;
  readonly auto: boolean;
  readonly reduced: boolean;
  private ripples: Ripple[] = [];
  private plants: readonly PlantInstance[] = [];
  private lookup: TargetLookup = () => undefined;
  private lively = false;
  private readonly seed: number;
  private habitat: SceneryFauna | undefined;
  private nightApplied = false;
  /** simulation seconds (advanced by update; dev `step` and studio presimulation share it) */
  time = 0;
  private lastId = 0;
  /** how the creatures looked when last asked, and the time before that */
  private looks: Looks = { t: -1, of: new Map() };
  private last: Looks = this.looks;
  /** the step the frame's sheet was composed for */
  private sheetKey = '';
  readonly rng: Rng;

  constructor(opts: SimOptions) {
    this.rng = createRng(opts.seed).fork('fauna');
    this.seed = opts.seed;
    this.auto = opts.auto ?? true;
    this.reduced = opts.reducedMotion ?? false;
    const scene = opts.scene;
    this.habitat = opts.habitat;
    const waters = watersOf(scene, opts.habitat);
    const pond = pondInfo(waters.still);
    const mode: FaunaMode = { ...CALM_MODE, reduced: this.reduced };
    const sim = this;
    this.world = {
      t: 0,
      rng: this.rng,
      noise: createSimplex2D(this.rng.fork('noise')),
      scene,
      pond,
      water: waters.water,
      view: opts.view ?? { x: 0, y: 0, w: 1600, h: 1000 },
      mode,
      speed: this.reduced ? FAUNA_TUNING.reducedSpeed : 1,
      flowers: [],
      perches: opts.habitat?.perches ?? perchesOf(scene),
      ground: opts.habitat?.ground ?? [],
      walls: opts.habitat?.walls ?? [],
      regions: opts.habitat?.regions ?? [],
      carriers: opts.habitat?.carriers ?? {},
      pads: [],
      art: new ArtCache(),
      perspective: perspectiveOf(scene, opts.habitat, pond),
      stands: () => sim.heronStands(),
      ripple: (x, y, size, strength = 1) => sim.addRipple(x, y, size, strength),
      get creatures() {
        return sim.creatures;
      },
    };
  }

  /** Swap in new scene geometry and wildlife data (keeps creatures; residents are re-contained on their next step). */
  setScene(scene: SceneGeometry, habitat: SceneryFauna | undefined = this.habitat): void {
    const w = this.world;
    this.habitat = habitat;
    const waters = watersOf(scene, habitat);
    w.scene = scene;
    w.pond = pondInfo(waters.still);
    w.water = waters.water;
    w.perches = habitat?.perches ?? perchesOf(scene);
    w.ground = habitat?.ground ?? [];
    w.walls = habitat?.walls ?? [];
    w.regions = habitat?.regions ?? [];
    w.carriers = habitat?.carriers ?? {};
    w.perspective = perspectiveOf(scene, habitat, w.pond);
    this.refreshTargets();
  }

  /** Send every creature away at once (another garden on view, ADR 0243); the roster refills it. */
  resetResidents(): void {
    this.creatures = [];
    this.ripples = [];
    // these fish are painted one by one, by seed: new ones never use the old ones' parts
    this.world.art.drop(/^(koi|iwana):/);
  }

  setView(view: Rect): void {
    this.world.view = { ...view };
  }

  /** Paint resolution in device px per world unit. */
  setResolution(pxPerUnit: number): void {
    this.world.art.setRes(pxPerUnit);
  }

  /** The garden's plants and its unlocked rows (`unlockedFauna`). */
  setGarden(plants: readonly PlantInstance[], unlocked: readonly RosterRow[], lookup: TargetLookup): void {
    this.plants = plants;
    this.lookup = lookup;
    this.roster = rosterFor(unlocked);
    this.refreshTargets();
  }

  setLively(lively: boolean): void {
    this.lively = lively;
  }

  private refreshTargets(): void {
    const slots = this.world.scene.slots;
    this.world.flowers = flowerTargets(this.plants, slots, this.lookup);
    this.world.pads = lilyPads(this.plants, slots, this.lookup);
    this.stands = null;
  }

  private stands: Stand[] | null = null;

  /** Where a heron could wade right now (away from pads, rocks and far-bank plants; cached). */
  heronStands(): Stand[] {
    this.stands ??= this.computeStands();
    return this.stands;
  }

  private computeStands(): Stand[] {
    const w = this.world;
    const given = this.habitat?.stands;
    if (given) {
      // the scenery's own wading spots, clear of lily pads when it can
      const clear = given.filter((s) => w.pads.every((p) => dist(p, s) >= 50));
      return clear.length > 0 ? clear : [...given];
    }
    const avoid: Pt[] = [...w.pads, ...w.scene.rocks.map((r) => ({ x: r.x, y: r.y - r.h * 0.4 }))];
    // plants growing on the far bank would stand in its way; if they fill it, wade among them
    const slots = new Map(w.scene.slots.map((s) => [s.id, s]));
    const planted = this.plants.map((p) => slots.get(p.slotId)).filter((s): s is NonNullable<typeof s> => !!s && (s.habitat === 'shore' || s.habitat === 'back'));
    const clear = heronStands(w.pond.world, [...avoid, ...planted]);
    return clear.length > 0 ? clear : heronStands(w.pond.world, avoid);
  }

  private addRipple(x: number, y: number, size: number, strength: number): void {
    if (this.ripples.length >= FAUNA_TUNING.maxRipples) this.ripples.shift();
    this.ripples.push({ x, y, age: 0, life: 2.2 + size * 0.03, size, strength, variant: this.rng.int(0, 2) });
  }

  census(): Census {
    const byKind: Census['byKind'] = {};
    let visitors = 0;
    for (const c of this.creatures) {
      if (c.done) continue;
      byKind[c.kind] = (byKind[c.kind] ?? 0) + 1;
      if (c.visitor) visitors++;
    }
    return { byKind, visitors };
  }

  hour(now: number): number {
    return this.hourOverride ?? localHour(now);
  }

  /** Ask every kind once whether it finds its place here, one per step: the first answer maps the ground (tens of ms). */
  *findPlaces(): Generator<void, void, undefined> {
    for (const k of [...this.roster.visitors, ...residentKinds()]) {
      creatureDef(k)?.needs?.(this.world);
      yield;
    }
  }

  /** Visiting kinds whose targets exist right now. */
  enabledVisitors(): Set<VisitorKind> {
    const w = this.world;
    const out = new Set<VisitorKind>();
    for (const k of this.roster.visitors) {
      const def = creatureDef(k);
      if (!def?.visit || (def.needs && !def.needs(w))) continue;
      out.add(k);
    }
    return out;
  }

  /** Advance by `dt` seconds; `now` (epoch ms, from the Clock) only feeds the time of day. */
  update(dt: number, now: number): void {
    const w = this.world;
    const step = Math.max(0, Math.min(dt, 0.1));
    this.time += step;
    const t = this.time;
    w.t = t;
    const night = this.hourOverride === null && this.nightSource ? this.nightSource(now) : isNight(this.hour(now));
    w.mode = { reduced: this.reduced, lively: this.lively, night, boost: this.roster.boosts };
    if (step <= 0) return;
    if (this.auto) {
      this.upkeepResidents();
      if (w.mode.night !== this.nightApplied) {
        // nightfall sends the diurnal visitors away, daybreak the nocturnal ones
        for (const c of this.creatures) {
          const t = visitTuning(c.kind);
          if (c.visitor && (w.mode.night ? t.diurnal : t.nocturnal)) c.leave(w);
        }
      }
      this.nightApplied = w.mode.night;
      for (const kind of dueVisits(this.schedule, t, this.enabledVisitors(), w.mode, this.census(), this.rng)) {
        const n = Math.max(1, groupSize(kind, this.rng, w.mode, this.census()));
        this.spawn(kind, { forced: false, count: n });
      }
    }
    for (const c of this.creatures) c.update(step, w);
    this.creatures = this.creatures.filter((c) => !c.done);
    for (const r of this.ripples) r.age += step;
    this.ripples = this.ripples.filter((r) => r.age < r.life);
  }

  private upkeepResidents(): void {
    const w = this.world;
    for (const kind of residentKinds()) {
      const def = creatureDef(kind)!;
      const live = this.creatures.filter((c) => c.kind === kind && !c.forced && !c.done && !(c as { leaving?: boolean }).leaving);
      const want = def.needs && !def.needs(w) ? 0 : residentTarget(kind, this.roster.residents.get(kind) ?? 0, w.mode);
      if (live.length < want) this.spawn(kind, { forced: false });
      else if (live.length > want) live[live.length - 1]!.leave(w);
    }
  }

  /** Bring a creature (or a small group) into the garden now. Returns those spawned. */
  spawn(kind: FaunaKind, opts: SpawnOptions = {}): Creature[] {
    const forced = opts.forced ?? true;
    const count = opts.count ?? 1;
    const def = creatureDef(kind);
    if (!def) return [];
    const made = def.spawn(this.world, {
      count,
      index: this.creatures.filter((c) => c.kind === kind).length,
      seed: hashString(`${kind}-${this.seed}`),
      stay: def.visit ? rangeOf(this.rng, def.visit.stay) * (this.reduced ? 1.5 : 1) : 0,
      variants: this.roster.variants.get(kind) ?? [],
    });
    for (const c of made) {
      c.forced = forced;
      c.id = ++this.lastId;
      this.creatures.push(c);
    }
    return made;
  }

  clear(): void {
    this.creatures = [];
    this.ripples = [];
    this.schedule.clear();
  }

  list(): FaunaListing[] {
    return this.creatures.map((c) => ({ id: c.id, kind: c.kind, x: c.x, y: c.y, layer: c.layer, state: c.state, visitor: c.visitor, variant: c.variant }));
  }

  /** How every creature looks now and how fast it moves, worked out once a step and only when asked. */
  private look(): Looks {
    const was = this.looks;
    if (was.t === this.time) return was;
    const w = this.world;
    const dt = this.time - was.t;
    const next: Looks = { t: this.time, of: new Map() };
    for (const c of this.creatures) {
      const look = lookOf(w.art, (ctx) => {
        if (c.depth() !== null) c.draw('entities', ctx, w);
        for (const layer of ['underwater', 'waterSurface', 'air'] as const) c.draw(layer, ctx, w);
        c.drawLights?.(ctx, w);
      });
      const before = dt > 0 && dt <= LOOK_GAP ? was.of.get(c)?.look : undefined;
      const shows = !look || seen(look.rect, w.view) || (!!before && seen(before.rect, w.view));
      next.of.set(c, { look, pace: !shows ? 0 : look && before ? paceBetween(before, look, dt, c.layer === 'air') : Infinity });
    }
    this.last = was;
    return (this.looks = next);
  }

  /** Whether a creature in view moves (its body, a fin, a wing) at `limit` world units a second or more. */
  anyFaster(limit: number): boolean {
    return [...this.look().of.values()].some((l) => l.pace >= limit);
  }

  /**
   * After a step: a world rect round each creature that moves at `limit` or more, or did a step ago, where
   * it was and where it is (ADR 0427). Null when one's look then or now is not known.
   */
  fastAreas(limit: number): Rect[] | null {
    const { of } = this.look();
    const was = this.last.of;
    const out: Rect[] = [];
    for (const c of new Set([...was.keys(), ...of.keys()])) {
      const a = was.get(c);
      const b = of.get(c);
      if ((a?.pace ?? 0) < limit && (b?.pace ?? 0) < limit) continue;
      if (!a?.look || (b && !b.look)) return null;
      const r = [a.look.rect, b?.look?.rect].filter((q): q is Rect => !!q && q.w > 0);
      if (r.length) out.push(r.reduce(unionRect));
    }
    return out;
  }

  // -------------------------------------------------------------------------------------------
  // drawing

  private clipWater(ctx: Ctx): void {
    ctx.beginPath();
    for (const poly of this.world.water.clip) {
      poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
    }
    ctx.clip();
  }

  private rippleSprite(v: number): Sprite {
    return this.world.art.get(`ripple:${v}`, (res) =>
      paintSprite(res, { w: 72, h: 18, ox: 36, oy: 7 }, 900 + v, (p, rng) => {
        p.ripple({ x: 0, y: 0 }, { rng, width: 62, count: 2, squash: 0.2, opacity: 0.55, light: 0, lineWidth: 1.2, pigment: PIGMENTS.celadonDeep });
      }),
    );
  }

  /** the creatures a pass over `area` can show (all without one), when the looks are this step's */
  private within(area: Rect | undefined): Creature[] {
    const { t, of } = this.looks;
    if (!area || t !== this.time) return this.creatures;
    return this.creatures.filter((c) => {
      const look = of.get(c)?.look;
      return !look || seen(look.rect, area);
    });
  }

  /** `area`: only this world rect is redrawn (ADR 0427). */
  draw(layer: LayerId, ctx: Ctx, area?: Rect): void {
    const w = this.world;
    const here = this.within(area);
    if (layer === 'underwater' || layer === 'waterSurface') {
      if (w.water.clip.length === 0) return;
      ctx.save();
      this.clipWater(ctx);
      if (layer === 'waterSurface') {
        for (const r of this.ripples) {
          const k = r.age / r.life;
          const s = (r.size / 62) * (0.3 + 0.7 * easeOut(k));
          drawSprite(ctx, this.rippleSprite(r.variant), r.x, r.y, 0, s, s, r.strength * (1 - k) ** 1.4);
        }
      }
      // a fish out of a close view is neither composed nor drawn
      const seen = viewOf(ctx);
      const shown = this.creatures.filter((c) => !c.sheet || !seen || (c.x > seen.x - SHEET_REACH && c.x < seen.x + seen.w + SHEET_REACH && c.y > seen.y - SHEET_REACH && c.y < seen.y + seen.h + SHEET_REACH));
      const sheet = shown.some((c) => c.sheet);
      if (sheet) {
        // one sheet a step, also for a frame drawn in several parts: cleared while in use, it is copied
        const key = `${this.time}:${w.art.res}:${w.art.painted}`;
        w.art.openSheet(key !== this.sheetKey);
        this.sheetKey = key;
        for (const c of shown) c.sheet?.(layer, w);
      }
      for (const c of shown) if (here.includes(c)) c.draw(layer, ctx, w);
      if (sheet) w.art.closeSheet();
      ctx.restore();
      return;
    }
    if (layer === 'air') for (const c of here) c.draw(layer, ctx, w);
    else if (layer === 'lights') for (const c of here) c.drawLights?.(ctx, w);
  }

  entities(area?: Rect): Drawable[] {
    const out: Drawable[] = [];
    const w = this.world;
    for (const c of this.within(area)) {
      const d = c.depth();
      if (d !== null) out.push({ depth: d, draw: (ctx) => c.draw('entities', ctx, w) });
    }
    return out;
  }
}
