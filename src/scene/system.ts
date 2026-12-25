/**
 * The scene system: paints the garden into a cached bitmap (background layer), serves the
 * foreground boulders/tufts as depth-sorted entities, animates the water surface and draws the
 * `?dev&slots` overlay. See docs/systems/scene.md.
 *
 * Painting is expensive (≈1 s), so it is cached per paint view and redone only when the
 * viewport's scale changes by more than 10 % or the view leaves the painted area; otherwise the
 * cached bitmap is simply rescaled. The first paint blocks `init` (so `ready()` means
 * "painted"); later repaints run in the background while the old painting stays on screen,
 * then cross-fade in. Paint runs cooperatively, yielding to the browser between steps.
 *
 * Every painting is looked up in the persistent paint cache first (ADR 0228): a repeat visit
 * decodes the landscape and its sprites instead of painting them. A miss paints as before and
 * stores the result in idle time.
 */
import { freeImage, paperGrain, paperTexture, type PaintImage, type PaperOptions, type Quality } from '../paint';
import { sharpenShare, type FrameShare } from '../paint/frame-budget';
import { paintCache, paintCacheOff, type PaintCache } from '../paint/persist';
import { sealed } from '../paint/seal';
import { noteFault, unusable, type Fault } from '../paint/sound';
import { nextTask } from '../paint/task';
import type { Drawable, LayerId, System, SystemContext } from '../render/types';
import { createViewport, WORLD_H, WORLD_W, type Rect, type Viewport } from '../render/viewport';
import {
  GARDEN_ART,
  PaintCancelled,
  SCENE_CACHE,
  canvasOf,
  packSprites,
  softenCutEdges,
  CUT_FADE,
  paintScene,
  paintingKey,
  spriteAtlasLayout,
  spritesKey,
  unpackSprites,
  type CooperativeOptions,
  type Painted,
  type PaintResult,
  type PaintView,
  type SceneArt,
  type StepTiming,
} from './background';
import { drawSlotOverlay } from './overlay';
import { PaintJobCancelled, URGENCY, paintWorkers, type PaintTask, type PaintWorkers } from './paint-workers';
import { drawRunOn, drawSkyOn, laidDown, pastSides, pastWorld } from './run-on';
import type { Sprite } from './sprites';
import { createWaterSurface, type WaterSurface } from './water';
import { pinnedSource, type DaylightSource } from '../ambience/daylight-source';
import { lightPlatesSettled } from '../ambience/cast';
import { nextPhase, whenIdle, type DaylightState } from '../ambience/daylight';
import { covers, createSkyLight, intersect, type SkyLight } from './sky-light';
import type { CameraView } from '../render/camera';
import { createRimCache, drawRim, type RimCache } from '../paint/rim';
import { rimLight } from '../ambience/sky-layout';
import { GARDEN_SKY } from '../scenery/japanese-garden/art';
import type { Scenery, SceneryMotion, ScenerySky } from '../scenery/types';

export interface SceneSystemOptions {
  art?: SceneArt;
  quality?: Quality;
  /** called when a cached layer must be rebuilt (pass `renderer.invalidate`) */
  invalidate?: (layer: LayerId) => void;
  /** draw the slot overlay (`?dev&slots`) */
  showSlots?: boolean;
  /** fade-in duration of a new painting, seconds (default 1.2) */
  fadeSeconds?: number;
  /** cap on bitmap pixels per world unit (default 1.5); above it the painting is upscaled */
  maxPaintScale?: number;
  /**
   * cap for the detail painting of a zoomed-in view (default 2.8): once the camera rests closer
   * than the overview painting resolves, the visible part is painted again at the view's scale
   * and cross-fades in (ADR 0163)
   */
  maxDetailScale?: number;
  /** repaint when the scale changes by more than this fraction (default 0.1) */
  rescaleTolerance?: number;
  /** extra world units painted around the visible area so small resizes need no repaint */
  margin?: number;
  /** yield to the browser between paint slices (default: a macrotask) */
  yieldTo?: () => Promise<void>;
  /** the detail painting's share of the frame (ADR 0396; default: the app's, none when `yieldTo` is given or there are no frames) */
  detailShare?: FrameShare | null;
  /** monotonic ms clock used only for perf timings and slicing (default performance.now) */
  now?: () => number;
  /** the garden's daylight (sky phases, rim light on the boulders); default: pinned midday */
  daylight?: DaylightSource;
  /**
   * ms after the first paint before a painting that covers only part of the world (a phone's
   * strip) is extended to the whole world in idle time (default 1500; negative: only on demand)
   */
  extendDelayMs?: number;
  /** the persistent paint cache paintings are looked up in and stored to (default `paintCache()`, ADR 0228) */
  cache?: PaintCache;
  /**
   * longest wait for the cache lookup before painting anyway (default 300 ms) when the cache's
   * index does not list the painting; a hit that arrives later still replaces the paint job
   */
  cacheWaitMs?: number;
  /**
   * longest wait for a lookup the cache's index lists (it is only reading and decoding; default
   * 4000 ms): painting instead would load the garden's painters on a warm visit (devlog 155)
   */
  cacheHitWaitMs?: number;
  /** who paints off the main thread (default: the app's paint workers, ADR 0426; null: paint here) */
  workers?: PaintWorkers | null;
  /** show a quick draft on a first visit while the painting is under way (default true, ADR 0426) */
  draft?: boolean;
  /** also cache the camera's detail paintings (default true, ADR 0228) */
  cacheDetail?: boolean;
}

/** Seconds between checks whether the sky composite needs rebuilding (it changes over minutes). */
const SKY_CHECK_S = 2;

export interface SceneStats {
  paints: number;
  rescales: number;
  /** wall time of the last paint (includes yields to the browser) */
  lastPaintMs: number;
  /** painting time of the last paint (sum of steps) */
  lastCpuMs: number;
  lastView: PaintView | null;
  timings: StepTiming[];
  /** the longest part of the last paint painted without a pause (ADR 0226) */
  longest: { name: string; ms: number };
  painting: boolean;
  /** overview paintings (first, repaint or extension) taken from the persistent paint cache (ADR 0228) */
  cacheHits: number;
  /** overview lookups that found nothing (or ran with the cache off) and painted */
  cacheMisses: number;
  /** ms from the start of the last overview job until its lookup answered (or gave up waiting) */
  lastLookupMs: number;
}

export interface PrepaintOptions {
  /** awaited between slices: resolves when the painting may go on (idle time, nothing pausing it) */
  yieldTo: () => Promise<void>;
  /** stop at the next slice */
  cancelled?: () => boolean;
  /** also hand back the painting (decoded from the cache when it is already stored), for a thumbnail */
  painting?: boolean;
  /** ms painted between yields (default 8) */
  sliceMs?: number;
}

export interface PrepaintResult {
  /**
   * `cached`: already stored, nothing painted; `painted`: painted and stored; `cancelled`: the garden
   * came on view or the caller cancelled; `shown`: it is the garden on view; `off`: no paint cache
   * (or no overview viewport yet), so nothing is pre-painted
   */
  status: 'cached' | 'painted' | 'cancelled' | 'shown' | 'off';
  painting: Painted | null;
}

export interface PrepaintStats {
  painted: number;
  cached: number;
  cancelled: number;
  /** painting time of every pre-paint, and their longest part painted without a pause */
  cpuMs: number;
  longest: { name: string; ms: number };
  /** the garden being pre-painted now */
  painting: string | null;
}

export interface SceneSystem extends System {
  /**
   * Paint a garden not on view into the persistent paint cache at the view a switch to it would
   * paint (its overview painting and sprites), in parts between `yieldTo`s, unless it is stored
   * already (ADR 0339). The garden's own paint jobs go first.
   */
  prepaint(scenery: Scenery, opts: PrepaintOptions): Promise<PrepaintResult>;
  prepaintStats(): PrepaintStats;
  /** resolves when the hour's sky and light plates are there, so a still frame can show them */
  settled(): Promise<void>;
  /** resolves when no paint job is pending (the current painting matches the viewport, the sky and the light can paint their plates) */
  whenPainted(): Promise<void>;
  /** resolves once a landscape can be drawn: the painting, or on a first visit its quick draft (ADR 0426) */
  whenShown(): Promise<void>;
  stats(): SceneStats;
  /** dev: paint the garden on view for a window of this size, look at the picture and let it go (ADR 0426) */
  checkFor(w: number, h: number, dpr: number): Promise<Fault | null>;
  /** sky plates painted, composites built, ms spent painting skies */
  skyStats(): ReturnType<SkyLight['stats']> | null;
  /** the detail painting for the camera's resting view: its view, whether it is painting, how far it has faded in */
  detailStats(): {
    view: PaintView | null;
    painting: boolean;
    fade: number;
    paints: number;
    lastPaintMs: number;
    /** the longest part of the last detail paint painted without a pause (ADR 0226) */
    longest: { name: string; ms: number };
    extending: boolean;
    world: boolean;
    /** detail paintings taken from the persistent paint cache, and lookups that missed (ADR 0228) */
    cacheHits: number;
    cacheMisses: number;
    /** backing pixels held by detail paintings (the one on view and any not yet freed); 0 at the overview */
    pixels: number;
    /** detail paintings freed after the camera left them (devlog 158) */
    freed: number;
  };
}

/** A painting on screen: painted now, or copied out of the paint cache (`cached`); `stored` settles once the cache has its copy. */
type Painting = Painted & { cached?: boolean; draft?: boolean; stored?: Promise<unknown> };

/** Backing pixels of a painting and its sprites. */
export const paintingPixels = (p: Painted): number => p.canvas.width * p.canvas.height + p.sprites.reduce((n, s) => n + s.canvas.width * s.canvas.height, 0);

/** Free a painting's backing stores at once (no wait for the garbage collector); it is never drawn again. */
export function freePainting(p: Painted): void {
  for (const c of [p.canvas, ...p.sprites.map((s) => s.canvas)]) freeImage(c);
}

/** The page's first landscape comes in over bare paper this fast (seconds): there is nothing to hide. */
const FIRST_FADE_S = 0.35;
/** A first visit's draft is painted at this share of the painting's scale (a sixth of its pixels). */
const DRAFT_SCALE = 0.4;
/** A painting that cannot be had is painted at this share of its scale (a quarter of its pixels). */
const SAFE_SCALE = 0.5;

/** The answer of a cache lookup: the painting when both parts were found, and which were. */
interface Lookup {
  painting: Painting | null;
  background: boolean;
  sprites: boolean;
}

const LATE = Symbol('late');

const WORLD: Rect = { x: 0, y: 0, w: WORLD_W, h: WORLD_H };

/** The view to paint for a viewport: the visible world (+ margin) at a capped scale; up to `above` units over the world, if it shows any. */
export function paintViewFor(vp: Viewport, maxScale: number, margin: number, above = 0): PaintView {
  const scale = Math.min(vp.pixelScale, maxScale);
  const v = vp.visible;
  const x0 = Math.max(0, Math.floor(v.x - margin));
  const y0 = Math.max(above > 0 && v.y < -0.5 ? -above : 0, Math.floor(v.y - margin));
  const x1 = Math.min(WORLD_W, Math.ceil(v.x + v.w + margin));
  const y1 = Math.min(WORLD_H, Math.ceil(v.y + v.h + margin));
  return { rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, scale };
}

/** How deep the paper margin's lift can reach from the world's top (`MARGIN.top` and its wander). */
const TOP_LIFT = 120;

/** The whole world, from `top` (0, or less for a painting that goes on above it). */
const worldFrom = (top: number): Rect => ({ x: 0, y: Math.min(0, top), w: WORLD_W, h: WORLD_H - Math.min(0, top) });

const contains = (a: Rect, b: Rect) => b.x >= a.x - 0.5 && b.y >= a.y - 0.5 && b.x + b.w <= a.x + a.w + 0.5 && b.y + b.h <= a.y + a.h + 0.5;

/**
 * Whether a painting of `current` can be reused (rescaled) for `wanted` instead of repainting:
 * the scale is within `tolerance` and the wanted area is already painted.
 */
export function canReuse(current: PaintView, wanted: PaintView, tolerance: number): boolean {
  return Math.abs(wanted.scale / current.scale - 1) <= tolerance && contains(current.rect, wanted.rect);
}

export function createSceneSystem(opts: SceneSystemOptions = {}): SceneSystem {
  let art = opts.art ?? GARDEN_ART;
  let skySpec: ScenerySky | undefined;
  /** a new scenery's first painting shows at once: the renderer cross-fades to it (ADR 0243) */
  let switchedIn = false;
  const quality = opts.quality ?? 'normal';
  const fadeSeconds = opts.fadeSeconds ?? 1.2;
  const maxScale = opts.maxPaintScale ?? 1.5;
  const maxDetail = opts.maxDetailScale ?? 2.8;
  const tolerance = opts.rescaleTolerance ?? 0.1;
  const margin = opts.margin ?? 60;
  const yieldTo = opts.yieldTo ?? nextTask;
  const detailShare = opts.detailShare !== undefined ? opts.detailShare : opts.yieldTo ? null : sharpenShare('scene');
  const now = opts.now ?? (() => performance.now());
  const invalidate = opts.invalidate ?? (() => {});
  const extendDelayMs = opts.extendDelayMs ?? 1500;
  // opened now, so the store is ready by the time init looks the first painting up
  const cache = opts.cache ?? paintCache();
  /** pictures the workers paint are encoded for the cache, unless it is known to be off */
  const keeps = opts.cache ? true : !paintCacheOff(typeof location !== 'undefined' ? location.search : '');
  const workers = opts.workers === undefined ? paintWorkers() : opts.workers;
  /** worker jobs under way and when they are given up (checked every frame) */
  const awayJobs = new Set<{ task: PaintTask; cancelled: () => boolean }>();
  const dropCancelled = () => {
    for (const j of awayJobs) if (j.cancelled()) j.task.cancel();
  };
  let shown!: () => void;
  const whenShown = new Promise<void>((done) => (shown = done));
  const cacheWaitMs = opts.cacheWaitMs ?? 300;
  const cacheHitWaitMs = Math.max(cacheWaitMs, opts.cacheHitWaitMs ?? 4000);
  const cacheDetail = opts.cacheDetail ?? true;

  let current: Painting | null = null;
  /** the overview viewport of the last init: the view a switch would paint (pre-paint, ADR 0339) */
  let overview: Viewport | null = null;
  const prepaints: PrepaintStats = { painted: 0, cached: 0, cancelled: 0, cpuMs: 0, longest: { name: '', ms: 0 }, painting: null };
  let previous: Painting | null = null;
  let fade = 1; // 0..1 progress of `current` fading in over `previous` (or paper)
  let job: Promise<void> | null = null;
  let jobId = 0;
  let water: WaterSurface | null = null;
  // the scenery's moving water (ADR 0282): drawn once its sprites are painted, never under reduced motion
  let motion: SceneryMotion | null = null;
  let motionReady = false;
  let motionJob: Promise<void> | null = null;
  let motionToken = 0;
  /** the garden a switch left, until the next one is there: going back to it needs no cache, worker or network */
  let left: { art: SceneArt; current: Painting; sky: SkyLight | null; water: WaterSurface | null; motion: SceneryMotion | null } | null = null;
  let reducedMotion = false;
  const daylight = opts.daylight ?? pinnedSource('midday');
  let sky: SkyLight | null = null;
  let light: DaylightState | null = null;
  let skyVersion = -1;
  let sinceSky = Infinity;
  let preparing = false;
  let extending = false;
  const rims: RimCache = createRimCache();
  // the camera's detail painting (ADR 0163)
  let camera: CameraView | null = null;
  let seenDetail = -1;
  let detailWanted: PaintView | null = null;
  let detail: Painting | null = null;
  let detailFade = 1;
  let detailJobId = 0;
  let detailJob: Promise<void> | null = null;
  const detailCounts = { paints: 0, lastPaintMs: 0, longest: { name: '', ms: 0 }, cacheHits: 0, cacheMisses: 0, freed: 0 };
  /** detail paintings the camera left, freed once the cache has stored them */
  const leaving = new Set<Painting>();
  const retire = (d: Painting): void => {
    leaving.add(d);
    void (d.stored ?? Promise.resolve()).then(() => {
      if (!leaving.delete(d)) return;
      freePainting(d);
      detailCounts.freed++;
    });
  };
  const dropDetail = (): void => {
    if (detail) retire(detail);
    detail = null;
  };
  const stats: SceneStats = {
    paints: 0,
    rescales: 0,
    lastPaintMs: 0,
    lastCpuMs: 0,
    lastView: null,
    timings: [],
    longest: { name: '', ms: 0 },
    painting: false,
    cacheHits: 0,
    cacheMisses: 0,
    lastLookupMs: 0,
  };

  /** Whether the cache's index lists a painting and the sprites of its scale (false without an index). Never rejects. */
  const listed = (kind: string, view: PaintView, of: SceneArt = art): Promise<boolean> =>
    cache.has
      ? Promise.all([cache.has(kind, paintingKey(of, view, quality)), cache.has(SCENE_CACHE.sprites, spritesKey(of, view.scale, quality))]).then(
          ([a, b]) => a && b,
          () => false,
        )
      : Promise.resolve(false);

  /** Look a painting and the sprites of its scale up in the paint cache. Never rejects. */
  const lookup = async (kind: string, view: PaintView, of: SceneArt = art, inIndex = listed(kind, view, of)): Promise<Lookup> => {
    const t0 = now();
    const layout = spriteAtlasLayout(of, view.scale);
    const keys = [paintingKey(of, view, quality), spritesKey(of, view.scale, quality)] as const;
    // the index answers before the images decode: on a miss, the painters start loading (ADR 0341)
    if (cache.has && !of.painters.get() && !workers?.knows(of.scenery, of)) void inIndex.then((both) => void (both ? null : of.painters.load().catch(() => {})));
    const [bitmap, atlas] = await Promise.all([cache.get(kind, keys[0]), cache.get(SCENE_CACHE.sprites, keys[1])]);
    const w = Math.max(1, Math.ceil(view.rect.w * view.scale));
    const h = Math.max(1, Math.ceil(view.rect.h * view.scale));
    const background = !!bitmap && bitmap.width === w && bitmap.height === h;
    let sprites: Sprite[] | null = null;
    let canvas: PaintImage | null = null;
    let shown: Painted['sprites'] = [];
    try {
      sprites = atlas ? unpackSprites(atlas, layout) : null;
      if (sprites) shown = sprites.map((s) => ({ ...s, canvas: sealed(s.canvas) }));
      // a canvas copy, not the bitmap: only the copy draws scaled exactly like the fresh painting
      if (background && sprites) canvas = sealed(canvasOf(bitmap!));
    } catch {
      canvas = null;
    }
    bitmap?.close();
    atlas?.close();
    if (!canvas || !sprites) return { painting: null, background, sprites: !!sprites };
    const painting: Painting = { view, canvas, sprites: shown, timings: [], longest: { name: '', ms: 0 }, totalMs: now() - t0, cpuMs: 0, cached: true };
    return { painting, background, sprites: true };
  };

  /** Store a fresh painting (and its sprites) in idle time: the parts the lookup did not find. Settles once stored. */
  const store = (kind: string, res: PaintResult, found: Omit<Lookup, 'painting'> | null, of: SceneArt = art): Promise<unknown> => {
    const puts: Promise<unknown>[] = [];
    // nothing draws on the painting again once it is finished (and faded), so the cache need not copy it
    if (!found?.background) puts.push(cache.put(kind, paintingKey(of, res.view, quality), res.canvas, { copy: false }));
    if (!found?.sprites) {
      const atlas = packSprites(res.sprites, spriteAtlasLayout(of, res.view.scale));
      // the atlas is only the store's: freed once encoded, not at the next garbage collection
      if (atlas) puts.push(cache.put(SCENE_CACHE.sprites, spritesKey(of, res.view.scale, quality), atlas, { copy: false }).finally(() => ((atlas.width = 0), (atlas.height = 0))));
    }
    return Promise.all(puts).catch(() => {});
  };

  /** pixels of the smallest landscape that could not be had: this device is not asked for one as big again */
  let tooBig = Infinity;
  const pixelsOf = (v: PaintView) => v.rect.w * v.rect.h * v.scale * v.scale;
  const fit = (v: PaintView): PaintView => (pixelsOf(v) >= tooBig ? { rect: v.rect, scale: v.scale * SAFE_SCALE } : v);
  /** what `checkFor` has painted */
  const checked = new Map<string, Fault | null>();
  /** a worker got a landscape wrong: the page paints them from then on */
  let workersWrong = false;

  /**
   * Paint on this thread, and look whether the picture can be trusted (ADR 0426): a doubtful one is shown and not
   * stored. Only one that shows nothing, or cannot be had, is painted again at half the scale, and that size is not tried again.
   */
  const paintHere = async (of: SceneArt, asked: PaintView, o: CooperativeOptions): Promise<PaintResult> => {
    const view = fit(asked);
    // painters that cannot be fetched are no bad picture: that rejects (ADR 0429)
    if (!of.painters.get()) await of.painters.load();
    let res: PaintResult | null = null;
    let fault: Fault | undefined;
    try {
      res = await paintScene(of, view, o);
      fault = res.fault;
    } catch (err) {
      if (err instanceof PaintCancelled) throw err;
      fault = { kind: 'lost', detail: String(err) };
    }
    if (res && !fault) return res;
    noteFault(`${of.scenery}: ${fault!.kind}, ${fault!.detail}`);
    console.warn('[scene] a painting came out wrong', fault);
    if (res && !unusable(fault!)) return res;
    if (res) freePainting(res);
    tooBig = Math.min(tooBig, pixelsOf(view));
    return { ...(await paintScene(of, fit(view), o)), fault };
  };

  /**
   * A painting made on this thread, ready to be drawn: bitmaps, which stay on the GPU between frames and
   * outlive it (ADR 0431). The painted canvas itself goes once the cache has stored it.
   */
  const lift = (res: PaintResult, stored?: Promise<unknown>): Painting => {
    const canvas = sealed(canvasOf(res.canvas as OffscreenCanvas));
    void (stored ?? Promise.resolve()).then(() => freeImage(res.canvas));
    return { ...res, canvas, sprites: res.sprites.map((s) => ({ ...s, canvas: sealed(s.canvas) })), stored };
  };

  /**
   * Paint `view` in a worker (ADR 0426), and store what the lookup did not find. Null when no worker
   * can (the caller paints here); throws PaintCancelled when `cancelled` says so.
   */
  const paintAway = async (
    of: SceneArt,
    view: PaintView,
    o: { quality: Quality; soften: boolean; urgency: number; cancelled: () => boolean; kind?: string; found?: () => Omit<Lookup, 'painting'> | null },
  ): Promise<Painting | null> => {
    if (workersWrong || !workers?.knows(of.scenery, of)) return null;
    const { kind } = o;
    const task = workers.paint({ kind: 'scene', scenery: of.scenery, view, quality: o.quality, soften: o.soften }, { urgency: o.urgency, store: keeps && kind !== undefined });
    const entry = { task, cancelled: o.cancelled };
    awayJobs.add(entry);
    try {
      const { images, scene, stored } = await task.done;
      const { sprites, ...rest } = scene!;
      const painting: Painting = { ...rest, canvas: images[0]!, sprites: sprites.map((s, i) => ({ ...s, canvas: images[i + 1]! })) };
      if (kind === undefined) return painting;
      const found = o.found?.();
      const png = (i: number) => stored.then((blobs) => blobs[i] ?? null);
      painting.stored = Promise.all([
        found?.background ? null : cache.putBlob?.(kind, paintingKey(of, view, quality), png(0)),
        found?.sprites ? null : cache.putBlob?.(SCENE_CACHE.sprites, spritesKey(of, view.scale, quality), png(1)),
      ]);
      return painting;
    } catch (err) {
      if (err instanceof PaintJobCancelled) throw new PaintCancelled();
      // painted here instead; painters that cannot be fetched fail here too, and are no fault of the workers (ADR 0429)
      if (!of.painters.get()) await of.painters.load();
      workersWrong = true;
      noteFault(`${of.scenery} in a worker: ${String(err)}`);
      console.warn('[scene] paint worker failed; painting on the main thread', err);
      return null;
    } finally {
      awayJobs.delete(entry);
    }
  };

  /**
   * The painting of `view`: from the paint cache, or painted cooperatively and then stored. The
   * paint job starts once the lookup answers, or after `cacheWaitMs` at most; a hit that arrives
   * later cancels the paint job and is used instead.
   */
  const produce = async (kind: string, view: PaintView, cancelled: () => boolean, soften: boolean, counts: { cacheHits: number; cacheMisses: number }, onLookup?: (ms: number) => void): Promise<Painting> => {
    const t0 = now();
    const inIndex = listed(kind, view);
    let indexed: boolean | null = null;
    void inIndex.then((both) => (indexed = both));
    const pending = lookup(kind, view, art, inIndex);
    let answer: Lookup | null = null;
    let lateHit: Painting | null = null;
    void pending.then((l) => {
      answer = l;
      if (l.painting) lateHit = l.painting;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    // past `cacheWaitMs`, a painting the index lists (or may list) is waited for up to `cacheHitWaitMs`
    const late = new Promise<typeof LATE>((done) => {
      timer = setTimeout(() => {
        if (indexed === false) return done(LATE);
        timer = setTimeout(() => done(LATE), cacheHitWaitMs - cacheWaitMs);
        void inIndex.then((both) => void (both ? null : done(LATE)));
      }, cacheWaitMs);
    });
    const first = await Promise.race([pending, late]);
    clearTimeout(timer);
    onLookup?.(now() - t0);
    if (cancelled()) throw new PaintCancelled();
    if (first !== LATE && first.painting) {
      counts.cacheHits++;
      return first.painting;
    }
    try {
      const superseded = () => cancelled() || lateHit !== null;
      const away = await paintAway(art, view, { quality, soften, urgency: URGENCY.view, cancelled: superseded, kind, found: () => answer });
      if (away) {
        if (superseded()) throw new PaintCancelled();
        counts.cacheMisses++;
        return away;
      }
      const share = kind === SCENE_CACHE.detail ? detailShare : null;
      const res = await paintHere(art, view, { quality, yieldTo, now, cancelled: superseded, share, closeView: kind === SCENE_CACHE.detail });
      counts.cacheMisses++;
      if (soften) softenCutEdges(res);
      return lift(res, res.fault ? undefined : store(kind, res, answer));
    } catch (err) {
      if (err instanceof PaintCancelled && lateHit && !cancelled()) {
        counts.cacheHits++;
        return lateHit;
      }
      throw err;
    }
  };

  /**
   * `extend`: the same painting over the whole world, behind the scenes — swapped in at once (a
   * cross-fade would pulse) and not counted as a repaint.
   */
  const startPaint = (view: PaintView, extend = false): Promise<void> => {
    const id = ++jobId;
    if (!extend) stats.painting = true;
    extending = extend;
    const swap = extend;
    const cancelled = () => id !== jobId;
    const run = produce(SCENE_CACHE.overview, view, cancelled, true, stats, (ms) => (stats.lastLookupMs = ms))
      .then((res) => {
        if (cancelled()) return;
        previous = swap ? null : current;
        current = res;
        fade = swap || switchedIn ? 1 : 0;
        switchedIn = false;
        show();
        if (!extend && !res.cached) stats.paints++;
        stats.lastPaintMs = res.totalMs;
        stats.lastCpuMs = res.cpuMs;
        stats.lastView = res.view;
        stats.timings = res.timings;
        stats.longest = res.longest;
        invalidate('background');
      })
      .catch((err: unknown) => {
        if (!(err instanceof PaintCancelled)) throw err;
      })
      .finally(() => {
        if (id === jobId) {
          stats.painting = false;
          extending = false;
          job = null;
        }
      });
    job = run;
    return run;
  };

  /** lets the renderer draw this system before its init is over */
  let drawable: (() => void) | undefined;
  const show = () => {
    drawable?.();
    shown();
  };

  /**
   * A first visit's first look (ADR 0426): the same painting at a low scale, painted beside the full
   * one, shown with its sky; the painting then cross-fades in over it.
   */
  const startDraft = async (view: PaintView): Promise<void> => {
    const id = jobId;
    const stale = () => id !== jobId || current !== null;
    if (!workers || opts.draft === false || (await listed(SCENE_CACHE.overview, view)) || stale()) return;
    const res = await paintAway(art, { rect: view.rect, scale: view.scale * DRAFT_SCALE }, { quality: 'draft', soften: true, urgency: URGENCY.first, cancelled: stale }).catch(() => null);
    if (!res) return;
    await sky?.settled();
    if (stale()) return freePainting(res);
    current = { ...res, draft: true };
    fade = 0;
    show();
    invalidate('background');
  };

  /**
   * A painting of a strip of the world (a phone's overview) is extended to the whole world soon
   * after it lands, in idle time, so the first glide toward the sides the overview crops finds
   * them painted (ADR 0189). (A view that leaves the strip before that starts it at once.)
   */
  let extendTimer: ReturnType<typeof setTimeout> | null = null;
  const extendSoon = () => {
    if (!camera || extendDelayMs < 0 || extendTimer !== null) return;
    extendTimer = setTimeout(() => {
      extendTimer = null;
      whenIdle(() => {
        if (camera && current && !job && !contains(current.view.rect, WORLD)) startPaint({ rect: worldFrom(current.view.rect.y), scale: current.view.scale }, true);
      });
    }, extendDelayMs);
  };

  /** the detail view wanted for the camera's resting view, or null when the overview painting resolves it */
  const detailFor = (cam: CameraView): PaintView | null => {
    if (cam.isOverview() && cam.detailView() === cam.view()) return null;
    const v = cam.detailView();
    const want = paintViewFor(v, maxDetail, 40, art.above);
    if (!current || want.scale <= current.view.scale * 1.15) return null;
    // under a painting that goes on above the world, a view near its top keeps that top too (ADR 0434)
    const { y } = want.rect;
    if (current.view.rect.y < -0.5 && y > -1 && y < TOP_LIFT) want.rect = { ...want.rect, y: -1, h: want.rect.h + y + 1 };
    return want;
  };

  const startDetail = (view: PaintView): void => {
    const id = ++detailJobId;
    const t0 = now();
    const cancelled = () => id !== detailJobId;
    const made: Promise<Painting> = cacheDetail
      ? produce(SCENE_CACHE.detail, view, cancelled, false, detailCounts)
      : paintHere(art, view, { quality, yieldTo, now, cancelled, share: detailShare, closeView: true }).then((res) => lift(res));
    detailJob = made
      .then((res) => {
        if (cancelled()) return retire(res);
        dropDetail();
        detail = res;
        detailFade = 0;
        if (!res.cached) detailCounts.paints++;
        detailCounts.lastPaintMs = now() - t0;
        detailCounts.longest = res.longest;
        invalidate('background');
      })
      .catch((err: unknown) => {
        if (!(err instanceof PaintCancelled)) throw err;
      })
      .finally(() => {
        if (id === detailJobId) detailJob = null;
      });
  };

  /** follow the camera's resting view: paint its detail once the camera stops moving */
  const followCamera = (): void => {
    const cam = camera;
    if (!cam || !current) return;
    if (cam.detailVersion === seenDetail || cam.moving()) return;
    seenDetail = cam.detailVersion;
    const want = detailFor(cam);
    detailWanted = want;
    if (!want) {
      // back at the overview: drop the detail and free its memory (a repeat rest takes it from the cache)
      detailJobId++;
      detailJob = null;
      if (detail) {
        dropDetail();
        invalidate('background');
      }
      return;
    }
    if (detail && canReuse(detail.view, { ...want, rect: intersect(want.rect, worldFrom(0 - (art.above ?? 0))) ?? want.rect }, tolerance)) return;
    startDetail(want);
  };

  /** whether this draw (its world → screen view) is for a zoomed view the detail painting covers */
  const detailCovers = (view: Viewport | undefined): boolean => {
    if (!detail || !view || !current) return false;
    if (view.pixelScale <= current.view.scale * 1.15) return false;
    const inWorld = intersect(view.visible, WORLD);
    return !!inWorld && covers(detail.view.rect, inWorld);
  };

  const drawPainting = (ctx: CanvasRenderingContext2D, res: Painting, alpha: number, op: GlobalCompositeOperation = 'source-over', visible?: Rect) => {
    if (alpha <= 0) return;
    const { rect } = res.view;
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = op;
    ctx.imageSmoothingEnabled = true;
    // past the world its wash runs on from its first and last whole rows (ADR 0432)
    const past = visible && pastWorld(visible);
    const laid = past && (past.above || past.below) ? laidDown(ctx, res) : null;
    if (laid) ctx.drawImage(res.canvas as CanvasImageSource, 0, 0, res.canvas.width, laid.rows, rect.x, laid.y, rect.w, laid.h);
    else ctx.drawImage(res.canvas as CanvasImageSource, rect.x, rect.y, rect.w, rect.h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };

  /**
   * `(1 − e)·a + e·b` per pixel: the paintings are translucent (paper shows through them), so a
   * plain fade of one over the other would let the paper through mid-way (a pale pulse). The
   * background layer starts empty, so the second image is added with `lighter` (ADR 0185).
   */
  const crossFade = (ctx: CanvasRenderingContext2D, a: Painting | null, b: Painting, e: number, visible?: Rect) => {
    if (e >= 1 || !a) return drawPainting(ctx, b, a ? 1 : e, 'source-over', visible);
    drawPainting(ctx, a, 1 - e, 'source-over', visible);
    drawPainting(ctx, b, e, 'lighter', visible);
  };

  /** another scenery: drop every job and put the painting aside; the next init paints it from scratch, or finds it put aside */
  const switchTo = (s: Scenery) => {
    const back = left?.art === s.art ? left : null;
    if (back) left = null;
    else if (current) left ??= { art, current, sky, water, motion: motionReady ? motion : null };
    art = s.art;
    skySpec = s.sky;
    if (extendTimer !== null) clearTimeout(extendTimer);
    extendTimer = null;
    jobId++;
    detailJobId++;
    job = null;
    detailJob = null;
    current = null;
    previous = null;
    dropDetail();
    detailWanted = null;
    sky = null;
    water = null;
    motion = null;
    motionReady = false;
    motionJob = null;
    motionToken++;
    switchedIn = !back;
    if (!back) return;
    ({ current, sky, water, motion } = back);
    fade = 1;
    skyVersion = -1;
    motionReady = motion !== null;
    if (motion) motionJob = Promise.resolve();
  };

  /** paint the motion's sprites between frames, like a painting; a switch away drops them */
  const startMotion = (made: Promise<SceneryMotion | undefined>): void => {
    const token = ++motionToken;
    motionJob = (async () => {
      let m: SceneryMotion | undefined;
      try {
        m = await made;
        // the first look first: its sprites are painted in the same thread's slices
        await whenShown;
      } catch (err) {
        // its chunk did not load (ADR 0230 reloads a stale deploy): the painting stays still
        console.warn('[scene] motion failed to load', err);
        return;
      }
      if (token !== motionToken || !m) return;
      motion = m;
      const parts = m.prepare();
      let start = now();
      while (motion === m) {
        if (parts.next().done) {
          motionReady = true;
          return;
        }
        if (now() - start > 8) {
          await yieldTo();
          start = now();
        }
      }
    })();
  };

  return {
    id: 'scene',
    required: true,
    calm: () => fade >= 1 && detailFade >= 1 && !(motionReady && motion?.fast) && daylight.version === skyVersion && (!camera || camera.detailVersion === seenDetail),
    async init(ctx: SystemContext) {
      reducedMotion = ctx.reducedMotion;
      overview = ctx.viewport;
      camera = ctx.camera ?? null;
      seenDetail = -1;
      drawable = ctx.drawable;
      if (ctx.scenery && ctx.scenery.id !== art.scenery) switchTo(ctx.scenery);
      else if (ctx.scenery && !skySpec) skySpec = ctx.scenery.sky;
      water ??= createWaterSurface(ctx.scene, { seed: art.seed, still: ctx.reducedMotion, strength: ctx.scenery?.pondSurface });
      if (!motionJob && !reducedMotion && ctx.scenery?.motion) startMotion(ctx.scenery.motion());
      if (!sky) {
        sky = createSkyLight({
          pond: art.scene.pond,
          seed: art.seed,
          sky: skySpec,
          scenery: art.scenery,
          workers,
          onPainters: () => {
            sinceSky = SKY_CHECK_S;
            invalidate('background');
          },
        });
        light = daylight.at(ctx.clock.now());
        sky.update(light, true);
        skyVersion = daylight.version;
        sinceSky = 0;
      }
      if (current && canReuse(current.view, fit(paintViewFor(ctx.viewport, maxScale, CUT_FADE, art.above)), tolerance)) {
        // close enough: keep the bitmap and let drawImage rescale it (never showing the faded cut
        // of a strip painting); drop any repaint that was started for an intermediate size
        jobId++;
        job = null;
        stats.painting = false;
        stats.rescales++;
        return;
      }
      const first = !current || !!current.draft;
      const view = fit(paintViewFor(ctx.viewport, maxScale, margin, art.above));
      const p = startPaint(view);
      if (!current && !switchedIn) void startDraft(view);
      // while the first look is on its way, not in the frame that shows it
      if (workers && !current) void (async (w) => {
        paperGrain();
        do await nextTask();
        while (w.prepareNext());
      })(water);
      // first paint: block init so ready() means painted; afterwards repaint in the background
      if (first) {
        await Promise.all([p, motionJob]);
        extendSoon();
      } else void p.catch((err: unknown) => console.warn('[scene] repaint failed; the painting on view stays', err));
    },
    update(f) {
      if (awayJobs.size) dropCancelled();
      // the sky follows the daylight: checked every couple of seconds (at once after setTime)
      sinceSky += f.dt;
      if (sky && (daylight.version !== skyVersion || sinceSky >= SKY_CHECK_S || f.dt === 0)) {
        sinceSky = 0;
        light = daylight.at(f.now);
        const forced = daylight.version !== skyVersion;
        skyVersion = daylight.version;
        if (sky.update(light, forced)) invalidate('background');
        // paint the coming phase's sky while the browser is idle, before its blend begins
        const next = nextPhase(light.phase);
        if (!sky.has(next) && !preparing) {
          preparing = true;
          const s = sky;
          whenIdle(() => {
            if (sky === s) s.prepare([next]);
            preparing = false;
          });
        }
      }
      followCamera();
      // a closer look may go beyond the overview's crop (a phone's sides): the first time a view
      // (or a glide's destination) leaves the painted area, paint the whole world at the same
      // scale behind the scenes
      const whole = worldFrom(0 - (art.above ?? 0));
      if (camera && current && !job && !camera.isOverview() && !contains(current.view.rect, whole)) {
        const painted = current.view.rect;
        const beyond = (v: Viewport) => {
          const r = intersect(v.visible, whole);
          return !!r && !contains(painted, r);
        };
        if (beyond(camera.view()) || beyond(camera.detailView())) startPaint({ rect: whole, scale: current.view.scale }, true);
      }
      if (sky && camera) {
        const v = camera.detailView();
        sky.setDetail(camera.isOverview() && !camera.moving() ? null : v.visible, v.pixelScale);
      }
      if (detailFade < 1) {
        detailFade = f.dt === 0 || reducedMotion ? 1 : Math.min(1, detailFade + f.dt / fadeSeconds);
        invalidate('background');
      }
      if (fade >= 1) return;
      // a still frame (freeze / renderOnce) or reduced motion settles the fade at once
      fade = f.dt === 0 || reducedMotion ? 1 : Math.min(1, fade + f.dt / (previous ? fadeSeconds : Math.min(FIRST_FADE_S, fadeSeconds)));
      if (fade >= 1) {
        if (previous?.draft) freePainting(previous);
        previous = null;
      }
      invalidate('background');
    },
    draw(layer: LayerId, ctx: CanvasRenderingContext2D, f) {
      if (layer === 'background') {
        const closer = detailCovers(f.view) ? detail : null;
        pastSides(ctx, f.view?.visible, (visible) => {
          if (closer) {
            // the detail painting cross-fades in over the overview painting
            const e = easeInOut(detailFade);
            crossFade(ctx, current, closer, e, visible);
            if (current && visible) drawRunOn(ctx, current, visible, 1 - e);
            if (current && visible) drawRunOn(ctx, current, visible, e, closer);
          } else if (current) {
            const e = easeInOut(fade);
            crossFade(ctx, previous, current, e, visible);
            if (visible && previous) drawRunOn(ctx, previous, visible, 1 - e);
            if (visible) drawRunOn(ctx, current, visible, e);
          }
          if (current && sky) drawSkyOn(ctx, (skySpec ?? GARDEN_SKY).rect, visible, sky);
        });
      } else if (layer === 'waterSurface') {
        if (current && water) {
          ctx.globalAlpha = previous ? 1 : easeInOut(fade);
          if (motionReady) motion?.under?.(ctx, f.t);
          sky?.drawWater(ctx);
          water.draw(ctx, f.t, light);
          if (motionReady) motion?.draw(ctx, f.t, light, f.area);
          ctx.globalAlpha = 1;
        }
      } else if (layer === 'lighting' && opts.showSlots) {
        drawSlotOverlay(ctx, art.scene);
      }
    },
    entities(f): Drawable[] {
      // zoomed in with a detail painting: its sharper boulders and tufts
      const res = detail && f && f.view && current && f.view.pixelScale > current.view.scale * 1.15 ? detail : current;
      if (!res) return [];
      const alpha = res === detail ? 1 : previous ? 1 : easeInOut(fade);
      const rim = light ? rimLight(light, skySpec?.layout) : null;
      // a detail painting's boulders are sharper bitmaps: their rim keeps its width on the stone
      const rimK = res.view.scale / RIM_REF_SCALE;
      return res.sprites.map((s) => ({
        depth: s.depth,
        draw(ctx) {
          ctx.globalAlpha = alpha;
          ctx.drawImage(s.canvas as CanvasImageSource, s.box.x, s.box.y, s.box.w, s.box.h);
          // boulders catch the low sun on their lit side (tufts are too small to bother)
          if (rim && rim.strength > 0.02 && s.id.startsWith('rock')) drawRim(ctx, rims, s.canvas, s.box, rim, RIM_ROCK, rimK);
        },
      }));
    },
    arrived() {
      left = null;
    },
    dispose() {
      left = null;
      if (extendTimer !== null) clearTimeout(extendTimer);
      extendTimer = null;
      jobId++;
      detailJobId++;
      current = null;
      previous = null;
      dropDetail();
      motion = null;
      sky = null;
    },
    whenShown: () => whenShown,
    settled: async () => void (await Promise.all([sky?.settled(), lightPlatesSettled()])),
    whenPainted: async () => {
      // a camera that just came to rest starts its detail painting on the next frame: let it
      await Promise.all([job, motionJob]);
      if (camera && camera.detailVersion !== seenDetail && !camera.moving()) followCamera();
      await (detailJob ?? Promise.resolve());
      // a sky or light plate the cache lacked waits for the painters (ADR 0341); the next update composes it
      await Promise.all([sky?.settled(), lightPlatesSettled()]);
    },
    detailStats: () => ({
      view: detail?.view ?? detailWanted,
      painting: detailJob !== null,
      fade: detailFade,
      paints: detailCounts.paints,
      lastPaintMs: detailCounts.lastPaintMs,
      longest: { ...detailCounts.longest },
      extending,
      world: !!current && contains(current.view.rect, WORLD),
      cacheHits: detailCounts.cacheHits,
      cacheMisses: detailCounts.cacheMisses,
      pixels: [detail, ...leaving].reduce((n, p) => n + (p ? paintingPixels(p) : 0), 0),
      freed: detailCounts.freed,
    }),
    async prepaint(s: Scenery, o: PrepaintOptions): Promise<PrepaintResult> {
      const a = s.art;
      const vp = overview;
      const has = cache.has?.bind(cache);
      const off = !has || (await cache.stats()).off !== null;
      if (!vp || !has || off || a.scenery === art.scenery) return { status: !vp || off ? 'off' : 'shown', painting: null };
      const view = paintViewFor(vp, maxScale, margin, a.above);
      const [background, sprites] = await Promise.all([has(SCENE_CACHE.overview, paintingKey(a, view, quality)), has(SCENE_CACHE.sprites, spritesKey(a, view.scale, quality))]);
      const cancelled = () => a.scenery === art.scenery || !!o.cancelled?.();
      if (background && sprites) {
        prepaints.cached++;
        if (!o.painting) return { status: 'cached', painting: null };
        const found = await lookup(SCENE_CACHE.overview, view, a);
        if (found.painting) return { status: 'cached', painting: found.painting };
      }
      // the garden's own paint jobs (a switch, a repaint, a detail view) go first
      const gate = async () => {
        await o.yieldTo();
        while (job || detailJob || (motion && !motionReady)) {
          await Promise.all([job, detailJob, motionJob]);
          await o.yieldTo();
        }
      };
      prepaints.painting = a.scenery;
      try {
        await gate();
        if (cancelled()) throw new PaintCancelled();
        let res: Painted | null = await paintAway(a, view, { quality, soften: true, urgency: URGENCY.ahead, cancelled, kind: SCENE_CACHE.overview, found: () => ({ background, sprites }) });
        if (!res) {
          const here = await paintHere(a, view, { quality, yieldTo: gate, now, cancelled, sliceMs: o.sliceMs ?? 8 });
          softenCutEdges(here);
          if (!here.fault) void store(SCENE_CACHE.overview, here, { background, sprites }, a);
          res = here;
        }
        prepaints.painted++;
        prepaints.cpuMs += res.cpuMs;
        if (res.longest.ms > prepaints.longest.ms) prepaints.longest = { ...res.longest };
        return { status: 'painted', painting: res };
      } catch (err) {
        if (!(err instanceof PaintCancelled)) throw err;
        prepaints.cancelled++;
        return { status: 'cancelled', painting: null };
      } finally {
        prepaints.painting = null;
      }
    },
    async checkFor(w, h, dpr) {
      const view = paintViewFor(createViewport(w, h, dpr, overview?.focus), maxScale, margin, art.above);
      // densities above the cap give the same painting
      const key = paintingKey(art, view, quality);
      const known = checked.get(key);
      if (known !== undefined) return known;
      const res = await paintScene(art, view, { quality, yieldTo, now });
      freePainting(res);
      checked.set(key, res.fault ?? null);
      return res.fault ?? null;
    },
    prepaintStats: () => ({ ...prepaints, longest: { ...prepaints.longest } }),
    stats: () => ({ ...stats, timings: stats.timings.map((t) => ({ ...t })), longest: { ...stats.longest } }),
    skyStats: () => sky?.stats() ?? null,
  };
}

/** How strongly the boulders take the rim light (they are matte stone). */
const RIM_ROCK = 0.7;
/** Paint scale the boulders' rim width was tuned at (the overview's cap). */
const RIM_REF_SCALE = 1.5;

const easeInOut = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The renderer's `paper` layer: the washi texture (fibres, grain, faint deckle vignette)
 * multiplied over the whole frame (ADR 0021). Cached per backing-store size.
 */
export function createPaperSystem(seed = 1): System {
  let texture: PaintImage | null = null;
  let size = '';
  let made: Promise<void> = Promise.resolve();
  const make = async (key: string, w: number, h: number, options: PaperOptions): Promise<void> => {
    const away = await paintWorkers()
      ?.paint({ kind: 'paper', w, h, seed, options }, { urgency: URGENCY.first })
      .done.catch(() => null);
    // a newer size was asked for meanwhile
    if (key === size) texture = away?.images[0] ?? paperTexture(w, h, seed, options);
    else away?.images[0]?.close();
  };
  return {
    id: 'paper',
    calm: () => true,
    init(ctx) {
      const { pixelW: w, pixelH: h, dpr } = ctx.viewport;
      const key = `${w}x${h}`;
      if (key !== size) {
        size = key;
        made = make(key, w, h, { grainScale: dpr });
      }
      return made;
    },
    draw(layer, ctx) {
      if (layer !== 'paper' || !texture) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(texture as CanvasImageSource, 0, 0);
    },
  };
}
