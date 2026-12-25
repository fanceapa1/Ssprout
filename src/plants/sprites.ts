import { paintCacheOff } from '../paint/persist';
import { sealed } from '../paint/seal';
import { GROWTH_STEPS, paintSprite, stepGrowth, type PixelRect, type SpriteBounds, type SpriteSpec } from './paint-sprite';
import { loadPainter, painterReady } from './painter';
import type { SpeciesDef } from './types';

export { contentBounds, GROWTH_STEPS, INK_PAD, inkRect, paintSprite, SPRITE_BODY, stepGrowth } from './paint-sprite';
export type { PixelRect, SpriteBounds, SpriteSpec };

/**
 * Plant sprite cache (docs/systems/plants.md › Sprites, ADRs 0110–0112).
 *
 * A sprite is one plant instance (species + seed) painted by `species.draw` at one quantised
 * growth step, at a pixel size of `species.size × slot.scale × resolution`. Growth is quantised
 * to `GROWTH_STEPS` (24) steps and the garden cross-fades between the two nearest steps, so a
 * growing plant looks perfectly continuous while only ever painting 25 images. Finished plants
 * only ever need the last step.
 *
 * Painting is slow (10–100 ms per sprite), so it never happens inside a frame: requests go into a
 * priority queue that a small pool of module workers (OffscreenCanvas) drains; without workers
 * the queue is drained on the main thread one sprite per idle callback. Results live in a
 * byte-budgeted LRU. The plant view has its own cache on the same mechanism (one lazily spawned
 * worker, synchronous renders only where a caller needs pixels now; ADR 0220).
 */

/** the step finished plants are drawn at (growth 1) */
export const FINAL_STEP = GROWTH_STEPS;

const clamp01 = (v: number) => (Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0);

/** Nearest growth step, 0..GROWTH_STEPS. */
export function growthStep(growth: number): number {
  return Math.round(clamp01(growth) * GROWTH_STEPS);
}

/** Growth snapped to the nearest cacheable step (kept for the widget's API). */
export function quantiseGrowth(growth: number): number {
  return stepGrowth(growthStep(growth));
}

export interface StagePair {
  /** lower step */
  lo: number;
  /** upper step (= lo at the end) */
  hi: number;
  /** 0..1: how much of `hi` is shown (0 = only lo) */
  weight: number;
}

/** The two steps around `growth` and the cross-fade weight between them. */
export function stagePair(growth: number): StagePair {
  const v = clamp01(growth) * GROWTH_STEPS;
  const lo = Math.min(GROWTH_STEPS, Math.floor(v + 1e-9));
  if (lo >= GROWTH_STEPS) return { lo: GROWTH_STEPS, hi: GROWTH_STEPS, weight: 0 };
  const weight = Math.max(0, Math.min(1, v - lo));
  return { lo, hi: lo + 1, weight };
}

/**
 * Alphas for an exact cross-fade composited with `lighter` into an empty buffer: premultiplied
 * colours add, so the result is `(1 − w)·lo + w·hi` per pixel (no double-darkening where two
 * translucent washes overlap, as plain source-over would give).
 */
export function crossFadeAlphas(weight: number): { lo: number; hi: number } {
  const w = clamp01(weight);
  return { lo: 1 - w, hi: w };
}

/**
 * Upper bound for sprite resolution (device px per world unit); beyond this sprites upscale.
 * High enough for the camera's closest view (3× at DPR 2 ≈ 5.4 px/unit, ADR 0165): the bucket
 * follows the zoomed scale for the plants in view, the rest stay at the overview's.
 */
export const MAX_SPRITE_RES = 6;
/** No sprite side grows past this many pixels (a tree at full zoom would be ~3500 px tall). */
export const MAX_SPRITE_SIDE = 2048;
export const MIN_SPRITE_RES = 0.25;
/** resolution buckets per octave: re-render only when the scale moves by ≥ ~19 % */
export const RES_BUCKETS_PER_OCTAVE = 4;

/** Sprite resolution bucket for a viewport pixel scale (device px per world unit). */
export function resolutionBucket(pixelScale: number): number {
  const ps = Number.isFinite(pixelScale) && pixelScale > 0 ? pixelScale : 1;
  const r = 2 ** (Math.round(Math.log2(ps) * RES_BUCKETS_PER_OCTAVE) / RES_BUCKETS_PER_OCTAVE);
  return Math.max(MIN_SPRITE_RES, Math.min(MAX_SPRITE_RES, r));
}

/** True when sprites rendered for `from` should be re-rendered for `to`. */
export const significantScaleChange = (from: number, to: number): boolean => resolutionBucket(from) !== resolutionBucket(to);

/**
 * Pixel size of a sprite: species box (world units at slot scale 1) × slot scale × resolution,
 * shrunk to fit `MAX_SPRITE_SIDE` on its long side (memory: a 2048² sprite is 16 MB).
 */
export function spritePixelSize(size: { w: number; h: number }, slotScale: number, res: number): { w: number; h: number } {
  const w = size.w * slotScale * res;
  const h = size.h * slotScale * res;
  const k = Math.min(1, MAX_SPRITE_SIDE / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export const instanceKey = (speciesId: string, seed: number, step: number): string => `${speciesId}|${seed >>> 0}|${step}`;
export const spriteKey = (s: SpriteSpec): string => `${instanceKey(s.speciesId, s.seed, s.step)}|${s.w}x${s.h}`;

export interface Sprite {
  key: string;
  spec: SpriteSpec;
  image: CanvasImageSource;
  bytes: number;
  bounds: SpriteBounds | null;
}

export interface RenderResult {
  image: CanvasImageSource;
  bounds: SpriteBounds | null;
}

export const renderSpriteSync = (def: SpeciesDef, spec: SpriteSpec): RenderResult | null => {
  const r = paintSprite(def, spec);
  return r ? { image: sealed(r.canvas), bounds: r.bounds } : null;
};

// ---------------------------------------------------------------------------------------------
// LRU with a byte budget

/** Byte-budgeted LRU of sprites. Entries used in the current epoch are never evicted. */
export class SpriteLru {
  private readonly map = new Map<string, Sprite & { epoch: number }>();
  private readonly byInstance = new Map<string, Set<string>>();
  private total = 0;
  epoch = 0;
  evicted = 0;

  constructor(
    public budget: number,
    private readonly onEvict?: (s: Sprite) => void,
  ) {}

  get bytes(): number {
    return this.total;
  }
  get size(): number {
    return this.map.size;
  }
  keys(): string[] {
    return [...this.map.keys()];
  }
  has(key: string): boolean {
    return this.map.has(key);
  }

  /** Look up and mark as used now (moves to the most-recent end). */
  get(key: string): Sprite | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    this.map.delete(key);
    e.epoch = this.epoch;
    this.map.set(key, e);
    return e;
  }

  peek(key: string): Sprite | undefined {
    return this.map.get(key);
  }

  set(s: Sprite): void {
    const old = this.map.get(s.key);
    if (old) this.remove(old.key);
    this.map.set(s.key, { ...s, epoch: this.epoch });
    this.total += s.bytes;
    const ik = instanceKey(s.spec.speciesId, s.spec.seed, s.spec.step);
    let set = this.byInstance.get(ik);
    if (!set) this.byInstance.set(ik, (set = new Set()));
    set.add(s.key);
    this.trim();
  }

  /** The cached sprite of this instance+step whose width is closest to `w` (any resolution). */
  best(speciesId: string, seed: number, step: number, w: number): Sprite | undefined {
    const set = this.byInstance.get(instanceKey(speciesId, seed, step));
    if (!set) return undefined;
    let best: string | undefined;
    let bestD = Infinity;
    for (const k of set) {
      const s = this.map.get(k);
      if (!s) continue;
      const d = Math.abs(Math.log(s.spec.w / Math.max(1, w)));
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best ? this.get(best) : undefined;
  }

  remove(key: string): boolean {
    const e = this.map.get(key);
    if (!e) return false;
    this.map.delete(key);
    this.total -= e.bytes;
    const ik = instanceKey(e.spec.speciesId, e.spec.seed, e.spec.step);
    const set = this.byInstance.get(ik);
    set?.delete(key);
    if (set && set.size === 0) this.byInstance.delete(ik);
    this.onEvict?.(e);
    return true;
  }

  /** Evict least-recently-used entries (never ones used in the current epoch) until within budget. */
  trim(): void {
    if (this.total <= this.budget) return;
    for (const [k, e] of this.map) {
      if (this.total <= this.budget) break;
      if (e.epoch === this.epoch) continue;
      this.remove(k);
      this.evicted++;
    }
  }

  clear(): void {
    for (const k of [...this.map.keys()]) this.remove(k);
  }

  /** Drop every entry the predicate picks (except ones used this epoch); returns how many. */
  evictWhere(pick: (spec: SpriteSpec) => boolean): number {
    let n = 0;
    for (const [k, e] of [...this.map]) {
      if (e.epoch === this.epoch || !pick(e.spec)) continue;
      this.remove(k);
      this.evicted++;
      n++;
    }
    return n;
  }
}

// ---------------------------------------------------------------------------------------------
// Scheduling: a priority queue drained by workers (or idle callbacks)

/** Lower runs sooner. */
export const PRIORITY = {
  /** the growing plant's current stages */
  now: 0,
  /** visible finished plants, ghost preview */
  visible: 1,
  /** the growing plant's next stage, minutes away: when it is due it is asked for as `now` */
  next: 2,
  /** re-render at a new resolution (an older one is still shown) */
  rescale: 3,
  /** pre-render further ahead */
  ahead: 4,
  /**
   * prewarm (the planting sheet's previews, ADR 0221): dispatched only while no other sprite
   * cache has work below this priority, so it never competes with garden sprites on screen
   */
  idle: 5,
} as const;

export interface WorkerLike {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message' | 'error', fn: (e: MessageEvent | Event) => void): void;
  terminate(): void;
}

export interface IdleDeadlineLike {
  timeRemaining(): number;
  didTimeout?: boolean;
}

export interface SpriteCacheOptions {
  getSpecies(id: string): SpeciesDef | undefined;
  /** default 64 MB */
  budgetBytes?: number;
  /** worker factory; return null for none. Default: module workers when OffscreenCanvas exists. */
  createWorker?: (() => WorkerLike | null) | null;
  /** number of workers (default 4 from 6 cores on, else min(2, cores − 1), at least 1) */
  workers?: number;
  /** main-thread fallback scheduling (default requestIdleCallback / setTimeout) */
  scheduleIdle?: (cb: (d: IdleDeadlineLike) => void) => void;
  /** main-thread renderer (default `renderSpriteSync`) */
  renderSync?: (def: SpeciesDef, spec: SpriteSpec) => RenderResult | null;
  /** spawn the workers on the first `request` instead of at creation (the plant view's cache) */
  lazyWorkers?: boolean;
}

export interface SpriteCacheStats {
  entries: number;
  bytes: number;
  budget: number;
  queued: number;
  inFlight: number;
  rendered: number;
  evicted: number;
  workers: number;
  failed: number;
  /** sprites that came from the store instead of being painted, and painted ones written to it (ADR 0433) */
  fromStore: number;
  stored: number;
}

export interface SpriteCache {
  /** exact sprite (marks it used this epoch) */
  get(spec: SpriteSpec): Sprite | undefined;
  /** this instance+step at any resolution, closest to `w` */
  best(speciesId: string, seed: number, step: number, w: number): Sprite | undefined;
  has(spec: SpriteSpec): boolean;
  /** queue a render if missing (raises the priority of an already queued one; `exact` lowers it too) */
  request(spec: SpriteSpec, priority: number, exact?: boolean): void;
  /** true while the sprite is queued or being painted */
  pending(spec: SpriteSpec): boolean;
  /**
   * Resolves true once the sprite is cached (at once when it already is), false when it cannot
   * be: unknown species, a failed render, or dropped from the queue (`dropQueued`, `clear`,
   * `dispose`) or never requested.
   */
  whenReady(spec: SpriteSpec): Promise<boolean>;
  /** render now on this thread if missing (the plant view's first frame) */
  ensureSync(spec: SpriteSpec): Sprite | undefined;
  /** start a new frame epoch (entries used in it are protected from eviction) */
  beginFrame(): void;
  /** resolves once nothing is queued or in flight */
  whenIdle(): Promise<void>;
  stats(): SpriteCacheStats;
  setBudget(bytes: number): void;
  /** drop cached sprites the predicate picks (not ones drawn this frame), e.g. far-off high-res ones */
  evictWhere(pick: (spec: SpriteSpec) => boolean): number;
  /** forget queued (not yet started) renders the predicate picks */
  dropQueued(pick: (spec: SpriteSpec) => boolean): void;
  clear(): void;
  dispose(): void;
}

interface Job {
  spec: SpriteSpec;
  key: string;
  priority: number;
  seq: number;
  /** the worker could not paint it: main thread only */
  mainOnly?: boolean;
}

interface WorkerSlot {
  worker: WorkerLike;
  busy: Job | null;
  dead: boolean;
}

/** Byte budget (the camera's close views need sharper sprites for the plants in view). */
export const DEFAULT_BUDGET = 96 * 1024 * 1024;

/** Message protocol of `sprite-worker.ts`. */
export type WorkerRequest = { type: 'render'; id: number; /** look in the sprite store first, and keep what is painted */ kept: boolean } & SpriteSpec;
export type WorkerReply =
  | { type: 'done'; id: number; bitmap: ImageBitmap; bounds: SpriteBounds | null; /** from an earlier visit */ kept?: boolean }
  /** a painted sprite was written to the store */
  | { type: 'kept' }
  | { type: 'error'; id: number; reason: 'unknown' | 'failed'; message?: string };

function defaultWorkerFactory(): WorkerLike | null {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  try {
    return new Worker(new URL('./sprite-worker.ts', import.meta.url), { type: 'module', name: 'plant-sprites' }) as unknown as WorkerLike;
  } catch {
    return null;
  }
}

function defaultIdle(cb: (d: IdleDeadlineLike) => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: (d: IdleDeadlineLike) => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(cb, { timeout: 250 });
  else setTimeout(() => cb({ timeRemaining: () => 8, didTimeout: true }), 16);
}

/**
 * Every live sprite cache (the garden's, the plant view's): a cache holds its `idle`-priority
 * jobs while another one has more urgent work, and wakes the others when it goes quiet (ADR 0221).
 */
interface PeerCache {
  busy(): boolean;
  wake(): void;
}
const peers = new Set<PeerCache>();

const closeImage = (s: Sprite) => {
  const img = s.image as { close?: () => void };
  if (typeof img.close === 'function' && typeof ImageBitmap !== 'undefined' && s.image instanceof ImageBitmap) img.close();
};

export function createSpriteCache(opts: SpriteCacheOptions): SpriteCache {
  const lru = new SpriteLru(opts.budgetBytes ?? DEFAULT_BUDGET, closeImage);
  const renderSync = opts.renderSync ?? renderSpriteSync;
  const scheduleIdle = opts.scheduleIdle ?? defaultIdle;
  const queue = new Map<string, Job>();
  const inFlight = new Map<number, { job: Job; slot: WorkerSlot }>();
  const failedKeys = new Set<string>();
  const idleWaiters: Array<() => void> = [];
  let seq = 0;
  let nextId = 1;
  let rendered = 0;
  let fromStore = 0;
  let stored = 0;
  const kept = typeof location !== 'undefined' && paintCacheOff(location.search) === null;
  let idleScheduled = false;
  let disposed = false;

  const factory = opts.createWorker === undefined ? defaultWorkerFactory : opts.createWorker;
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
  const wanted = factory ? Math.max(1, opts.workers ?? (cores >= 6 ? 4 : Math.min(2, cores - 1))) : 0;
  const slots: WorkerSlot[] = [];
  let spawned = false;
  function spawnWorkers(): void {
    if (spawned) return;
    spawned = true;
    for (let i = 0; i < wanted; i++) {
      const worker = factory?.();
      if (!worker) break;
      const slot: WorkerSlot = { worker, busy: null, dead: false };
      worker.addEventListener('message', (e) => onReply(slot, (e as MessageEvent<WorkerReply>).data));
      worker.addEventListener('error', () => onWorkerDead(slot));
      slots.push(slot);
    }
  }
  if (!opts.lazyWorkers) spawnWorkers();

  const liveWorkers = () => slots.filter((s) => !s.dead);

  /** waiters per sprite key (`whenReady`) */
  const readyWaiters = new Map<string, Array<(ok: boolean) => void>>();
  function settleReady(key: string, ok: boolean): void {
    const list = readyWaiters.get(key);
    if (!list) return;
    readyWaiters.delete(key);
    for (const fn of list) fn(ok);
  }
  /** fail the waiters whose sprite is neither cached nor pending any more */
  function settleOrphans(): void {
    for (const key of [...readyWaiters.keys()]) if (!lru.has(key) && !isPending(key)) settleReady(key, false);
  }

  function settleIdle(): void {
    if (queue.size > 0 || inFlight.size > 0) return;
    for (const fn of idleWaiters.splice(0)) fn();
  }

  function store(job: Job, image: CanvasImageSource, bounds: SpriteBounds | null): void {
    lru.set({ key: job.key, spec: job.spec, image, bytes: job.spec.w * job.spec.h * 4, bounds });
    rendered++;
    settleReady(job.key, lru.has(job.key));
  }

  function fail(key: string): void {
    failedKeys.add(key);
    settleReady(key, false);
  }

  /** work below `PRIORITY.idle` queued or in flight: other caches hold their prewarms meanwhile */
  const busy = () => [...queue.values()].some((j) => j.priority < PRIORITY.idle) || [...inFlight.values()].some((e) => e.job.priority < PRIORITY.idle);
  const peer: PeerCache = { busy, wake: () => pump() };
  peers.add(peer);
  let wasBusy = false;
  /** on going quiet, let the other caches dispatch the prewarms they held */
  function noteBusy(): void {
    const b = busy();
    if (wasBusy && !b) for (const p of [...peers]) if (p !== peer) p.wake();
    wasBusy = b;
  }
  const othersBusy = () => [...peers].some((p) => p !== peer && p.busy());

  /** species whose painter is loading for a main-thread job (ADR 0348) */
  const loadingPainters = new Set<string>();
  /** true when a main-thread job can paint now; else its species' painter starts loading */
  function painterFor(job: Job): boolean {
    const def = opts.getSpecies(job.spec.speciesId);
    if (!def || painterReady(def)) return true;
    if (!loadingPainters.has(def.id)) {
      loadingPainters.add(def.id);
      void loadPainter(def).then((ok) => {
        loadingPainters.delete(def.id);
        if (!ok) for (const [k, j] of [...queue]) if (j.spec.speciesId === def.id && (j.mainOnly || liveWorkers().length === 0)) (queue.delete(k), fail(k));
        pump();
      });
    }
    return false;
  }

  function takeNext(filter: (j: Job) => boolean): Job | undefined {
    let best: Job | undefined;
    const hold = othersBusy();
    for (const j of queue.values()) {
      if (!filter(j)) continue;
      if (hold && j.priority >= PRIORITY.idle) continue;
      if (!best || j.priority < best.priority || (j.priority === best.priority && j.seq < best.seq)) best = j;
    }
    if (best) queue.delete(best.key);
    return best;
  }

  function pump(): void {
    if (disposed) return;
    if (queue.size > 0) spawnWorkers();
    for (const slot of liveWorkers()) {
      if (slot.busy) continue;
      const job = takeNext((j) => !j.mainOnly);
      if (!job) break;
      const id = nextId++;
      slot.busy = job;
      inFlight.set(id, { job, slot });
      const msg: WorkerRequest = { type: 'render', id, kept, ...job.spec };
      slot.worker.postMessage(msg);
    }
    const hold = othersBusy();
    const needMain = [...queue.values()].some((j) => (j.mainOnly || liveWorkers().length === 0) && !(hold && j.priority >= PRIORITY.idle) && painterFor(j));
    if (needMain && !idleScheduled) {
      idleScheduled = true;
      scheduleIdle(runIdle);
    }
    noteBusy();
    settleIdle();
  }

  function runIdle(deadline: IdleDeadlineLike): void {
    idleScheduled = false;
    if (disposed) return;
    const noWorkers = liveWorkers().length === 0;
    // one sprite per idle period (a sprite can take tens of ms); more if there is clearly time
    let budget = 1;
    while (budget-- > 0 || deadline.timeRemaining() > 12) {
      const job = takeNext((j) => (noWorkers || !!j.mainOnly) && painterFor(j));
      if (!job) break;
      const def = opts.getSpecies(job.spec.speciesId);
      let r: RenderResult | null = null;
      try {
        r = def ? renderSync(def, job.spec) : null;
      } catch (err) {
        console.warn('[plants] sprite render failed', job.key, err);
      }
      if (r) store(job, r.image, r.bounds);
      else fail(job.key);
      if (deadline.timeRemaining() <= 0) break;
    }
    pump();
  }

  function onReply(slot: WorkerSlot, msg: WorkerReply): void {
    if (msg.type === 'kept') return void stored++;
    const entry = inFlight.get(msg.id);
    if (!entry) return;
    inFlight.delete(msg.id);
    slot.busy = null;
    if (msg.type === 'done') {
      if (msg.kept) fromStore++;
      if (!disposed) store(entry.job, msg.bitmap, msg.bounds);
      else msg.bitmap.close?.();
    } else {
      // the worker does not know this species (e.g. injected at runtime) or failed: try here
      queue.set(entry.job.key, { ...entry.job, mainOnly: true });
    }
    pump();
  }

  function onWorkerDead(slot: WorkerSlot): void {
    if (slot.dead) return;
    slot.dead = true;
    try {
      slot.worker.terminate();
    } catch {
      /* already gone */
    }
    for (const [id, e] of inFlight) {
      if (e.slot !== slot) continue;
      inFlight.delete(id);
      queue.set(e.job.key, e.job);
    }
    slot.busy = null;
    pump();
  }

  function isPending(key: string): boolean {
    return queue.has(key) || [...inFlight.values()].some((e) => e.job.key === key);
  }

  const api: SpriteCache = {
    get: (spec) => lru.get(spriteKey(spec)),
    best: (speciesId, seed, step, w) => lru.best(speciesId, seed, step, w),
    has: (spec) => lru.has(spriteKey(spec)),
    request(spec, priority, exact = false) {
      if (disposed) return;
      const key = spriteKey(spec);
      if (lru.has(key) || failedKeys.has(key)) return;
      const q = queue.get(key);
      if (q) {
        if (priority < q.priority) {
          q.priority = priority;
          pump(); // a held prewarm may run now
        } else if (exact) q.priority = priority;
        return;
      }
      if (isPending(key)) {
        // in flight: a raise only matters to the cross-cache hold
        for (const e of inFlight.values()) if (e.job.key === key && priority < e.job.priority) e.job.priority = priority;
        noteBusy();
        return;
      }
      if (!opts.getSpecies(spec.speciesId)) return;
      queue.set(key, { spec: { ...spec }, key, priority, seq: seq++ });
      pump();
    },
    pending: (spec) => isPending(spriteKey(spec)),
    whenReady(spec) {
      const key = spriteKey(spec);
      if (lru.has(key)) return Promise.resolve(true);
      if (disposed || failedKeys.has(key) || !isPending(key)) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const list = readyWaiters.get(key);
        if (list) list.push(resolve);
        else readyWaiters.set(key, [resolve]);
      });
    },
    ensureSync(spec) {
      const key = spriteKey(spec);
      const hit = lru.get(key);
      if (hit) return hit;
      const def = opts.getSpecies(spec.speciesId);
      if (!def) return undefined;
      if (!painterReady(def)) {
        // its painter is not on this thread yet: the worker paints it (ADR 0348)
        api.request(spec, PRIORITY.now);
        return undefined;
      }
      const r = renderSync(def, spec);
      if (!r) return undefined;
      queue.delete(key);
      store({ spec: { ...spec }, key, priority: 0, seq: seq++ }, r.image, r.bounds);
      noteBusy();
      settleIdle();
      return lru.get(key);
    },
    beginFrame() {
      lru.epoch++;
    },
    whenIdle() {
      if (queue.size === 0 && inFlight.size === 0) return Promise.resolve();
      return new Promise<void>((resolve) => idleWaiters.push(resolve));
    },
    stats: () => ({
      entries: lru.size,
      bytes: lru.bytes,
      budget: lru.budget,
      queued: queue.size,
      inFlight: inFlight.size,
      rendered,
      evicted: lru.evicted,
      workers: liveWorkers().length,
      failed: failedKeys.size,
      fromStore,
      stored,
    }),
    setBudget(bytes) {
      lru.budget = bytes;
      lru.trim();
    },
    evictWhere: (pick) => lru.evictWhere(pick),
    dropQueued(pick) {
      for (const [k, j] of [...queue]) if (pick(j.spec)) queue.delete(k);
      settleOrphans();
      noteBusy();
      settleIdle();
    },
    clear() {
      queue.clear();
      lru.clear();
      settleOrphans();
      noteBusy();
      settleIdle();
    },
    dispose() {
      disposed = true;
      peers.delete(peer);
      if (wasBusy) for (const p of [...peers]) p.wake();
      queue.clear();
      for (const s of slots) {
        s.dead = true;
        s.worker.terminate();
      }
      inFlight.clear();
      lru.clear();
      for (const key of [...readyWaiters.keys()]) settleReady(key, false);
      for (const fn of idleWaiters.splice(0)) fn();
    },
  };
  return api;
}
