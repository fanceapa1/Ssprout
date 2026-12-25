import { createRng } from '../core/rng';
import { createPainter, makeCanvas, mix, PIGMENTS } from '../paint';
import { gpuEpoch } from '../paint/gpu-loss';
import { sealed, type Picture } from '../paint/seal';
import { crossFade, drawPlant, morphBetween, partCrop, scratch, visiblePart, type Morph, type PicturePart, type Scratch } from './draw';
import { getSpecies } from './registry';
import { createSpriteCache, GROWTH_STEPS, PRIORITY, quantiseGrowth, stagePair, type Sprite, type SpriteCache, type SpriteCacheOptions, type SpriteCacheStats, type SpriteSpec } from './sprites';
import type { SpeciesDef } from './types';
import { drawWateringFront, drawWetSoil, fitRigToCanvas, LIFT_SCALE, wateringTimeline, type WateringRig } from './watering';
import { drawWithering } from './wither';

/**
 * PlantView (ADRs 0003, 0094, 0118, 0220, 0221): one species at an arbitrary growth, optionally
 * mid-watering or wilting — shared by the floating widget, the planting sheet's previews and the
 * studio. It uses the plant system's pieces: the sprite cache (24 growth steps, cross-faded so
 * growth is continuous; painted in a worker, ADR 0220), the painted watering animation and the
 * wither. `renderPlantView` always draws now (its signature is stable); `prewarmPlantView` and
 * `drawPlantView` let a caller paint ahead and never paint on the main thread (ADR 0221).
 */

export interface PlantViewOptions {
  speciesId: string;
  seed: number;
  /** 0 = seed … 1 = full bloom */
  growth: number;
  /** watering animation progress 0..1, null = none */
  watering: number | null;
  /** 0..1, the seedling withering away (cancel) */
  wilt?: number;
  /**
   * How the plant is framed: `species` (default) fits what the full-grown plant paints, so a
   * seedling is small and grows into the frame; `growth` frames what has grown so far — a
   * seedling fills a small thumbnail, up to `MAX_GROWTH_ZOOM`× its box laid in the frame.
   */
  framing?: 'species' | 'growth';
}

/**
 * The most a `growth`-framed view enlarges a seedling over the species framing: enough for a
 * just-planted seed to read in a 64 px thumbnail (it was 4, which left a speck).
 */
export const MAX_GROWTH_ZOOM = 8;
/** The most a full-grown plant is enlarged: a low, wide one still reads as smaller than a shrub. */
export const MAX_SPECIES_ZOOM = 3;
/** The share of the frame kept bare on every side of the plant. */
export const FRAME_MARGIN = 0.07;
/** The long side (px) of the full-grown sprite a `species` frame is measured on: small, so it is quick to paint. */
const MEASURE_SIDE = 96;

/** Below this growth a `growth`-framed view lays the seed on a mound of soil, fading out by `SEED_BED_END`. */
export const SEED_BED_START = 0.06;
export const SEED_BED_END = 0.2;

/** How much of the seed bed shows at a growth (1 for a seed, 0 once it has its first leaves). Pure. */
export function seedBedAlpha(growth: number): number {
  const g = clamp01(growth);
  if (g <= SEED_BED_START) return 1;
  if (g >= SEED_BED_END) return 0;
  const t = (g - SEED_BED_START) / (SEED_BED_END - SEED_BED_START);
  return 1 - t * t * (3 - 2 * t);
}

export { GROWTH_STEPS, quantiseGrowth };

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D;

let extraSpecies: ((id: string) => SpeciesDef | undefined) | null = null;

/**
 * Let the view resolve species the registry does not hold (the dev `?fixtures` set). main.ts
 * passes its `getSpecies`; the registry is always consulted first.
 */
export function setPlantViewSpecies(fn: ((id: string) => SpeciesDef | undefined) | null): void {
  extraSpecies = fn;
}

const resolve = (id: string): SpeciesDef | undefined => getSpecies(id) ?? extraSpecies?.(id);

/**
 * The view's own sprite cache (ADR 0220): one worker, spawned on the first queued sprite, paints
 * queued steps and prewarms; `renderPlantView` still paints a missing lower step here, now.
 */
const VIEW_BUDGET = 24 * 1024 * 1024;
let viewCache: SpriteCache | null = null;
let cacheOverrides: Partial<SpriteCacheOptions> | null = null;
/** sprites `renderPlantView` painted on the main thread (the dev API reads it) */
let syncPaints = 0;
const cacheFor = (): SpriteCache =>
  (viewCache ??= createSpriteCache({ getSpecies: resolve, budgetBytes: VIEW_BUDGET, workers: 1, lazyWorkers: true, ...cacheOverrides }));

/**
 * Replace the view's sprite cache options (tests inject a fake worker, `createWorker: null`
 * forces the main thread); null restores the defaults. The current cache is dropped.
 */
export function setPlantViewCacheOptions(o: Partial<SpriteCacheOptions> | null): void {
  viewCache?.dispose();
  viewCache = null;
  cacheOverrides = o;
  syncPaints = 0;
}

/** The view cache's stats plus how many sprites were painted synchronously (dev API, tests). */
export function plantViewStats(): SpriteCacheStats & { syncPaints: number } {
  return { ...cacheFor().stats(), syncPaints };
}

/** Resolves once no view sprite is queued or being painted (tests, shots). */
export function whenPlantViewsReady(): Promise<void> {
  return viewCache ? viewCache.whenIdle() : Promise.resolve();
}

/**
 * Where the species sits in a W×H target: contained, base (anchor) at the bottom centre; `zoom`
 * enlarges it about its base (growth framing).
 */
export function plantLayout(def: Pick<SpeciesDef, 'size' | 'anchor'>, W: number, H: number, zoom = 1) {
  const scale = Math.min((W * 0.9) / def.size.w, (H * 0.94) / def.size.h) * zoom;
  const w = Math.max(1, Math.round(def.size.w * scale));
  const h = Math.max(1, Math.round(def.size.h * scale));
  const baseX = W / 2;
  const baseY = H * 0.97;
  return { w, h, x: baseX - def.anchor.x * w, y: baseY - def.anchor.y * h, baseX, baseY, scale };
}

type Ink = { left: number; top: number; right: number; bottom: number };
type Layout = ReturnType<typeof plantLayout>;

/**
 * Where a species' box goes so that its painted part (`ink`, fractions of the box) is whole and in
 * the middle of a W×H frame, at most `maxZoom`× `plantLayout` (ADR 0445). Pure.
 */
export function frameInk(def: Pick<SpeciesDef, 'size' | 'anchor'>, ink: Ink | null | undefined, W: number, H: number, maxZoom: number): Layout {
  const L = plantLayout(def, W, H);
  // nothing painted yet (a seed under water): the place where it will stand
  ink ??= { left: def.anchor.x - 0.05, top: def.anchor.y - 0.05, right: def.anchor.x + 0.05, bottom: def.anchor.y };
  const room = 1 - 2 * FRAME_MARGIN;
  const zoom = Math.min(maxZoom, (W * room) / Math.max(1e-6, (ink.right - ink.left) * L.w), (H * room) / Math.max(1e-6, (ink.bottom - ink.top) * L.h));
  // whole eighths while enlarging, so a growing plant does not ask for a new size at every step
  const Z = plantLayout(def, W, H, zoom > 1 ? Math.floor(zoom * 8) / 8 : zoom);
  const x = W / 2 - ((ink.left + ink.right) / 2) * Z.w;
  const y = H / 2 - ((ink.top + ink.bottom) / 2) * Z.h;
  return { ...Z, x, y, baseX: x + def.anchor.x * Z.w, baseY: y + def.anchor.y * Z.h };
}

/** `L` moved, and made smaller if it must be, so that `ink` stays off the frame's edges. Pure. */
export function keepInside(L: Layout, ink: Ink | null | undefined, W: number, H: number): Layout {
  if (!ink) return L;
  const room = 1 - FRAME_MARGIN;
  const k = Math.min(1, (W * room) / Math.max(1e-6, (ink.right - ink.left) * L.w), (H * room) / Math.max(1e-6, (ink.bottom - ink.top) * L.h));
  const w = L.w * k;
  const h = L.h * k;
  const edge = FRAME_MARGIN / 2;
  const fit = (at: number, from: number, to: number, size: number) => Math.min(Math.max(at, size * edge - from), size * (1 - edge) - to);
  const x = fit(L.baseX - ((L.baseX - L.x) / L.w) * w, ink.left * w, ink.right * w, W);
  const y = fit(L.baseY - ((L.baseY - L.y) / L.h) * h, ink.top * h, ink.bottom * h, H);
  return { w, h, x, y, baseX: x + ((L.baseX - L.x) / L.w) * w, baseY: y + ((L.baseY - L.y) / L.h) * h, scale: L.scale * k };
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/**
 * The sprites for a growth: the lower step is painted now if nothing nearer is cached (first
 * frame) — or, with `defer`, queued and reported `missing` instead; the upper step is queued and
 * faded in once it exists.
 */
function viewImages(cache: SpriteCache, base: Omit<SpriteSpec, 'step'>, growth: number, defer = false): { a?: Sprite; b?: Sprite; weight: number; missing?: SpriteSpec } {
  const { lo, hi, weight } = stagePair(growth);
  let a = cache.get({ ...base, step: lo });
  if (!a) {
    for (let s = lo - 1; s >= Math.max(0, lo - 3) && !a; s--) a = cache.get({ ...base, step: s });
    if (a || defer) cache.request({ ...base, step: lo }, PRIORITY.now);
    else {
      syncPaints++;
      a = cache.ensureSync({ ...base, step: lo });
    }
    // a species whose painter is still loading is queued in the worker instead (ADR 0348)
    if (!a && (defer || cache.pending({ ...base, step: lo }))) return { weight: 0, missing: { ...base, step: lo } };
  }
  let b: Sprite | undefined;
  if (weight > 0) {
    b = cache.get({ ...base, step: hi });
    if (!b) cache.request({ ...base, step: hi }, PRIORITY.now);
  }
  if (hi + 1 <= 24) cache.request({ ...base, step: Math.min(24, hi + 1) }, PRIORITY.next);
  return { a, b, weight: a && b ? weight : 0 };
}

/**
 * The sprite a view is framed on: for `growth` the present step in the unzoomed box, else the
 * full-grown plant, small. Its painted part decides the size and place of what is drawn.
 */
function measureSpec(def: SpeciesDef, seed: number, opts: Pick<PlantViewOptions, 'growth' | 'framing'>, W: number, H: number): SpriteSpec {
  const base = { speciesId: def.id, seed };
  if (opts.framing === 'growth') {
    const L = plantLayout(def, W, H);
    return { ...base, step: stagePair(clamp01(opts.growth)).lo, w: L.w, h: L.h };
  }
  const k = MEASURE_SIDE / Math.max(def.size.w, def.size.h);
  return { ...base, step: GROWTH_STEPS, w: Math.max(1, Math.round(def.size.w * k)), h: Math.max(1, Math.round(def.size.h * k)) };
}

const frameOf = (def: SpeciesDef, measured: Sprite | undefined, framing: PlantViewOptions['framing'], W: number, H: number): Layout =>
  frameInk(def, measured?.bounds, W, H, framing === 'growth' ? MAX_GROWTH_ZOOM : MAX_SPECIES_ZOOM);

const groundCache = new Map<number, Picture | null>();

/** A soft wash of earth and grass under the plant (200 × 48 units), cached per pixel width. */
function groundWash(px: number): Picture | null {
  const b = Math.max(24, Math.min(720, 2 ** (Math.round(Math.log2(Math.max(1, px)) * 3) / 3)));
  if (groundCache.has(b)) return groundCache.get(b)!;
  let out: Picture | null = null;
  try {
    const scale = b / 200;
    const c = makeCanvas(Math.ceil(200 * scale), Math.ceil(48 * scale));
    const p = createPainter(c, { seed: 'view-ground' });
    const rng = createRng('view-ground');
    p.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    p.wash({ cx: 100, cy: 26, rx: 88, ry: 13 }, mix(PIGMENTS.sageLight, PIGMENTS.stoneWarm, 0.35), {
      rng,
      opacity: 0.42,
      edge: 0.3,
      sharpness: 0.3,
      centreLift: 0.3,
      deform: 0.45,
      granulation: 0.3,
      fade: { angle: -Math.PI / 2, start: 0.2, amount: 0.8, ragged: 0.6 },
    });
    p.wash({ cx: 96, cy: 28, rx: 42, ry: 6 }, mix(PIGMENTS.sap, PIGMENTS.stoneWarm, 0.4), { rng, opacity: 0.3, edge: 0.3, sharpness: 0.3, deform: 0.5 });
    p.ctx.setTransform(1, 0, 0, 1, 0, 0);
    out = sealed(c);
  } catch {
    out = null;
  }
  groundCache.set(b, out);
  return out;
}

const bedCache = new Map<number, Picture | null>();
/** the seed bed's box (units) and the height of its crest, where the seed sits */
const BED_BOX = { w: 200, h: 84, crest: 30 };

/**
 * A just-planted bed (200 × 84 units), cached per pixel width: a mound of turned soil with a
 * furrow on its crest, where the seed sits, so a seed reads as something planted, not an empty
 * frame. Drawn only where the species' own seed is too flat to read.
 */
function seedBed(px: number): Picture | null {
  const b = Math.max(24, Math.min(720, 2 ** (Math.round(Math.log2(Math.max(1, px)) * 3) / 3)));
  if (bedCache.has(b)) return bedCache.get(b)!;
  let out: Picture | null = null;
  try {
    const scale = b / BED_BOX.w;
    const c = makeCanvas(Math.ceil(BED_BOX.w * scale), Math.ceil(BED_BOX.h * scale));
    const p = createPainter(c, { seed: 'view-seed-bed' });
    const rng = createRng('view-seed-bed');
    const earth = mix(PIGMENTS.wood, PIGMENTS.stoneWarm, 0.4);
    p.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    // the mound, lit from above: a broad wash, a darker foot, a lighter crest, the furrow
    p.wash({ cx: 100, cy: 52, rx: 80, ry: 26 }, earth, { rng, opacity: 0.42, edge: 0.5, sharpness: 0.35, centreLift: 0.1, deform: 0.35, granulation: 0.6, fade: { angle: Math.PI / 2, start: 0.55, amount: 0.7, ragged: 0.5 } });
    p.wash({ cx: 100, cy: 60, rx: 66, ry: 13 }, mix(earth, PIGMENTS.sumi, 0.3), { rng, opacity: 0.24, edge: 0.4, sharpness: 0.3, deform: 0.5, granulation: 0.5 });
    p.wash({ cx: 98, cy: 38, rx: 38, ry: 8 }, mix(earth, PIGMENTS.washi, 0.45), { rng, opacity: 0.3, edge: 0.2, sharpness: 0.25, deform: 0.5 });
    p.wash({ cx: 100, cy: BED_BOX.crest + 1, rx: 22, ry: 3.6 }, mix(PIGMENTS.wood, PIGMENTS.sumi, 0.45), { rng, opacity: 0.42, edge: 0.5, sharpness: 0.45, deform: 0.35 });
    p.ctx.setTransform(1, 0, 0, 1, 0, 0);
    out = sealed(c);
  } catch {
    out = null;
  }
  bedCache.set(b, out);
  return out;
}

/**
 * Draw the plant into `canvas` (clears it first). Returns false when the species is unknown or
 * no 2D context is available (callers may draw a fallback). Always draws now: a sprite it needs
 * that is not cached is painted on this thread, even one queued by `prewarmPlantView` (use
 * `drawPlantView` to wait for it instead).
 */
export function renderPlantView(canvas: AnyCanvas, opts: PlantViewOptions): boolean {
  return paintView(canvas, opts, false).state === 'drawn';
}

/** Where a drawn plant is in its canvas, in canvas px: its painted part, its base, and px per unit of `SpeciesDef.size`. */
export interface PlantFrame {
  left: number;
  top: number;
  right: number;
  bottom: number;
  baseY: number;
  scale: number;
}

/** What a layout and the ink in it (fractions of the box) come to in the canvas. */
export function plantFrame(L: Pick<Layout, 'x' | 'y' | 'w' | 'h' | 'baseY'>, ink: Ink | null | undefined, size: SpeciesDef['size']): PlantFrame {
  const i = ink ?? { left: 0, top: 0, right: 1, bottom: 1 };
  return { left: L.x + i.left * L.w, top: L.y + i.top * L.h, right: L.x + i.right * L.w, bottom: L.y + i.bottom * L.h, baseY: L.baseY, scale: L.w / size.w };
}

/** What `drawPlantView` did. */
export type PlantViewDraw =
  /** the view is drawn (a nearby growth step may stand in until the exact one lands, as in `renderPlantView`) */
  | { state: 'drawn'; frame: PlantFrame }
  /**
   * a sprite it needs is queued or being painted: the canvas is untouched; `ready` resolves true
   * once a second call will draw (false: it could not be painted)
   */
  | { state: 'pending'; ready: Promise<boolean> }
  /** unknown species or no 2D context, as `renderPlantView`'s false */
  | { state: 'unknown' };

/**
 * `renderPlantView` that never paints a sprite on the main thread (ADR 0221): when the sprite
 * the first frame needs is not cached, it is queued (or a prewarm of it raised to `now`) and the
 * call returns `pending`; draw again when `ready` resolves.
 */
export function drawPlantView(canvas: AnyCanvas, opts: PlantViewOptions): PlantViewDraw {
  return paintView(canvas, opts, true);
}

/** A target size: a canvas, or `{ width, height }` in canvas pixels. */
export interface PlantViewSize {
  width: number;
  height: number;
}

export type PlantViewPrewarmOptions = Pick<PlantViewOptions, 'speciesId' | 'seed' | 'growth' | 'framing'>;

/**
 * The first sprite a view of `size` asks for, the one it is framed on; those it draws follow once
 * that is painted, sized by it. Null for an unknown species. Pure apart from the species lookup.
 */
export function plantViewMeasure(size: PlantViewSize, opts: PlantViewPrewarmOptions): SpriteSpec | null {
  const def = resolve(opts.speciesId);
  return def ? measureSpec(def, opts.seed >>> 0, opts, size.width, size.height) : null;
}

function stepSpecs(base: Omit<SpriteSpec, 'step'>, growth: number): SpriteSpec[] {
  const { lo, hi, weight } = stagePair(growth);
  return weight > 0 ? [{ ...base, step: lo }, { ...base, step: hi }] : [{ ...base, step: lo }];
}

/**
 * Paint a view's sprites ahead, in the view's worker (ADR 0221), at `idle` priority: they wait
 * while the garden's cache has sprites to paint. Resolves true once `drawPlantView` (or
 * `renderPlantView`) with the same size and options draws its full first frame without painting;
 * false for an unknown species or a failed render.
 */
export function prewarmPlantView(size: PlantViewSize, opts: PlantViewPrewarmOptions): Promise<boolean> {
  return warm(size, opts, PRIORITY.idle);
}

async function warm(size: PlantViewSize, opts: PlantViewPrewarmOptions, priority: number): Promise<boolean> {
  const def = resolve(opts.speciesId);
  if (!def) return false;
  const W = size.width;
  const H = size.height;
  const growth = clamp01(opts.growth);
  const cache = cacheFor();
  const seed = opts.seed >>> 0;
  const measure = measureSpec(def, seed, opts, W, H);
  if (!(await landed(cache, [measure], priority))) return false;
  const L = frameOf(def, cache.get(measure), opts.framing, W, H);
  return landed(cache, stepSpecs({ speciesId: def.id, seed, w: L.w, h: L.h }, growth), priority);
}

/** queue the sprites (a queued one keeps the more urgent priority) and wait for them */
async function landed(cache: SpriteCache, specs: SpriteSpec[], priority: number): Promise<boolean> {
  for (const s of specs) cache.request(s, priority);
  const ok = await Promise.all(specs.map((s) => cache.whenReady(s)));
  return ok.every(Boolean);
}

/** How far past the view a picture is still composed, in view heights: a wilting plant droops and sinks into it. */
const REACH = 0.6;

/** The painted part of a growth step's sprites together, as fractions of the box. */
function inkOf(...sprites: (Sprite | undefined)[]): { left: number; top: number; right: number; bottom: number } {
  const out = { left: 1, top: 1, right: 0, bottom: 0 };
  for (const s of sprites) {
    if (!s) continue;
    const { w, h } = s.spec;
    const ink = s.bounds?.ink ?? { x: 0, y: 0, w, h };
    out.left = Math.min(out.left, ink.x / w);
    out.top = Math.min(out.top, ink.y / h);
    out.right = Math.max(out.right, (ink.x + ink.w) / w);
    out.bottom = Math.max(out.bottom, (ink.y + ink.h) / h);
  }
  return out;
}

/** the box round what a cross-fade paints: both steps, each stretched as `crossFade` does; null when neither is measured */
function fadedInk(a: Ink | null | undefined, b: Ink | null | undefined, weight: number, m: Morph | null): Ink | null {
  if (!a || !b) return a ?? b ?? null;
  if (m) [a, b] = [stretch(a, m, weight), stretch(b, m, weight - 1)];
  return { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) };
}

const stretch = (i: Ink, m: Morph, by: number): Ink => {
  const x = (v: number) => m.ax + (v - m.ax) * m.sx ** by;
  const y = (v: number) => m.ay + (v - m.ay) * m.sy ** by;
  return { left: x(i.left), top: y(i.top), right: x(i.right), bottom: y(i.bottom) };
};

/** the wilting plant's picture: it does not change while it wilts, so its dried twin is made once */
let wilting: { key: readonly unknown[]; canvas: AnyCanvas; epoch: number } | null = null;

function wiltingPicture(key: readonly unknown[], part: PicturePart, compose: (buf: Scratch) => void): AnyCanvas | null {
  if (wilting && wilting.epoch === gpuEpoch() && wilting.key.every((v, i) => v === key[i])) return wilting.canvas;
  const canvas = makeCanvas(part.w, part.h);
  const ctx = canvas.getContext('2d') as Ctx2D | null;
  if (!ctx) return null;
  compose({ canvas, ctx });
  wilting = { key, canvas, epoch: gpuEpoch() };
  return canvas;
}

function paintView(canvas: AnyCanvas, opts: PlantViewOptions, defer: boolean): PlantViewDraw {
  const def = resolve(opts.speciesId);
  const ctx = canvas.getContext('2d') as Ctx2D | null;
  if (!def || !ctx) return { state: 'unknown' };
  const W = canvas.width;
  const H = canvas.height;
  const seed = opts.seed >>> 0;
  const water = opts.watering === null || opts.watering === undefined ? null : clamp01(opts.watering);
  const wilt = clamp01(opts.wilt ?? 0);
  const cache = cacheFor();
  cache.beginFrame();
  const measure = measureSpec(def, seed, opts, W, H);
  let measured = cache.get(measure);
  if (!measured && !defer) {
    syncPaints++;
    measured = cache.ensureSync(measure);
  }
  if (!measured && (defer || cache.pending(measure))) return { state: 'pending', ready: warm({ width: W, height: H }, opts, PRIORITY.now) };
  const framed = frameOf(def, measured, opts.framing, W, H);
  // composed at the sprites' own size, laid where the plant is whole
  const pic = { w: framed.w, h: framed.h };
  const imgs = viewImages(cache, { speciesId: def.id, seed, ...pic }, clamp01(opts.growth), defer);
  if (imgs.missing) return { state: 'pending', ready: warm({ width: W, height: H }, opts, PRIORITY.now) };
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  const shown = imgs.a ?? imgs.b;
  const bounds = shown?.bounds;
  const morph = morphBetween(imgs.a?.bounds, imgs.b?.bounds, def.anchor);
  const ink = fadedInk(imgs.a?.bounds, imgs.b?.bounds, imgs.weight, morph);
  const L = keepInside(framed, ink, W, H);
  // a seed too flat to read in a growth-framed view (a dark dab) lies on a mound of soil
  // sized to the frame; seeds painted with their own mound, and water plants, keep theirs
  const bed = opts.framing === 'growth' && !(def.habitats ?? []).every((x) => x === 'water') && bounds && (def.anchor.y - bounds.top) * L.h < H * 0.1 ? seedBedAlpha(opts.growth) : 0;
  const box = { x: L.x, y: L.y, w: L.w, h: L.h };
  const top = bounds ? L.y + bounds.top * L.h : L.baseY - L.h * Math.max(0.2, opts.growth) * 0.8;
  const half = bounds ? ((bounds.right - bounds.left) / 2) * L.w : L.w * 0.25;

  // a soft ground wash under the plant
  const gw = Math.min(W * 0.92, Math.max(half * 2.6, L.w * 0.55, W * 0.3));
  const ground = groundWash(gw);
  // under a plant whose base is off to one side it still ends inside the frame
  const gx = Math.min(Math.max(L.baseX - gw / 2, W * 0.02), W * 0.98 - gw);
  if (ground) ctx.drawImage(ground, gx, L.baseY - (gw * 48) / 200 * 0.6, gw, (gw * 48) / 200);
  if (bed > 0) {
    const bw = Math.min(W * 0.66, H);
    const bh = (bw * BED_BOX.h) / BED_BOX.w;
    const img = seedBed(bw);
    if (img) {
      // its crest under the seed
      ctx.globalAlpha = bed;
      ctx.drawImage(img, L.baseX - bw / 2, L.baseY - bh * (BED_BOX.crest / BED_BOX.h), bw, bh);
      ctx.globalAlpha = 1;
    }
  }

  let rig: WateringRig | null = null;
  let lift = 0;
  if (water !== null) {
    const unit = Math.min(W, H);
    const visibleH = Math.max(unit * 0.1, L.baseY - top);
    const size = Math.max(unit * 0.15, Math.min(unit * 0.23, visibleH * 0.42));
    rig = fitRigToCanvas({ baseX: L.baseX, baseY: L.baseY, top, halfWidth: Math.max(half, unit * 0.04), size, side: 1 }, W, H);
    const ph = wateringTimeline(water);
    lift = ph.lift;
    drawWetSoil(ctx, rig, ph.wet * 0.6);
  }

  if (wilt <= 0) wilting = null;
  if (shown) {
    const fading = imgs.a && imgs.b && imgs.weight > 0;
    // a framed seedling's picture is up to 8× the view: only the part that can show is composed
    const px = pic.w / L.w;
    const seen = { x: (-L.x - REACH * H) * px, y: (-L.y - REACH * H) * px, w: (W + 2 * REACH * H) * px, h: H * (1 + 2 * REACH) * px };
    const part = fading || wilt > 0 ? visiblePart(pic.w, pic.h, inkOf(imgs.a, imgs.b), def.anchor, seen) : null;
    const compose = (buf: Scratch) =>
      crossFade(buf, imgs.a?.image ?? shown.image, fading ? imgs.b!.image : null, imgs.weight, morph, part);
    if (wilt > 0 && part) {
      const picture = wiltingPicture([imgs.a?.image, imgs.b?.image, imgs.weight, part.x, part.y, part.w, part.h, L.w, L.h], part, compose);
      if (picture) drawWithering(ctx, picture, part.w, part.h, box, L.baseX, L.baseY, wilt, seed % 2 === 0 ? 1 : -1, true, part);
    } else {
      const buf = part && scratch('plant-view', part.w, part.h);
      if (buf) compose(buf);
      drawPlant(ctx, buf ? buf.canvas : shown.image, box, L.baseX, L.baseY, { lean: 0, bend: 1, scaleY: 1 + LIFT_SCALE * lift, alpha: 1 }, buf && part && partCrop(box, part));
    }
  }

  if (rig && water !== null) drawWateringFront(ctx, rig, water, seed, { w: W, h: H });
  ctx.restore();
  return { state: 'drawn', frame: plantFrame(L, ink, def.size) };
}
