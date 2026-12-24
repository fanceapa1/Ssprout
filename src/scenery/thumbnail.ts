/**
 * Garden thumbnails for the dock's Gardens cards (ADR 0285, docs/systems/ui.md › Gardens): a
 * small overview of each garden, always the whole world at the same framing, never a camera still.
 *
 * Where a thumbnail comes from, best first (`THUMB_RANK`):
 * - `live`: the garden on view, drawn by the renderer from its overview painting (`drawOverview`),
 *   with its plants and the sky of the hour; taken once the garden settles, after its plants
 *   change and just before you leave it, then kept for the rest of the visit;
 * - `stored`: the last live (or painted) thumbnail, from the paint cache (`scenery-thumb`);
 * - `painted`: a garden never seen here: made from its overview painting, which the Gardens section
 *   pre-paints into the paint cache in idle time (ADR 0339; no plants, no sky), or painted small
 *   when there is no paint cache;
 * - `waiting`: nothing yet; the card shows a pale wash.
 *
 * A stored thumbnail and a shipped still (ADR 0399) need no painting: `show` puts them on a card at once.
 */
import { paintScene, type Painted, type PaintView, type SceneArt } from '../scene/background';
import { makeCanvas, paperTexture, type AnyCanvas } from '../paint';
import type { PaintCache } from '../paint/persist';
import { WORLD_H, WORLD_W } from '../render/viewport';
import type { SceneryId } from './ids';
import type { Scenery } from './types';

/** The paint-cache kind of a garden's thumbnail; its key is `thumbKey` (ADR 0242: the scenery first). */
export const THUMB_KIND = 'scenery-thumb';

/** Raised when stored thumbnails must not be used again: before 2, a phone kept strips of a garden (ADR 0445). */
const THUMB_VERSION = 2;

export type ThumbSource = 'live' | 'stored' | 'painted' | 'waiting';

/** Higher wins: a lookup or a paint that answers late never replaces a live thumbnail. */
export const THUMB_RANK: Readonly<Record<ThumbSource, number>> = { waiting: 0, painted: 1, stored: 2, live: 3 };

/** Whether a thumbnail from `next` should replace one from `current`. */
export function replaces(current: ThumbSource, next: ThumbSource): boolean {
  return next === 'live' || THUMB_RANK[next] > THUMB_RANK[current];
}

export function thumbKey(id: SceneryId, w: number, h: number): string {
  return `${id}|${w}x${h}|${THUMB_VERSION}`;
}

export interface ThumbnailsOptions<Img> {
  ids: readonly SceneryId[];
  viewed(): SceneryId;
  /** the garden on view at the overview framing, or null when it cannot be drawn now */
  live(): Img | null;
  /** the stored thumbnail of a garden (the paint cache), or null */
  stored(id: SceneryId): Promise<Img | null>;
  /** keep a thumbnail for the next visit */
  store(id: SceneryId, img: Img): void;
  /**
   * pre-paint a garden not on view (ADR 0339); with `thumb`, also hand back its thumbnail (its
   * painting only), or null
   */
  paint(id: SceneryId, thumb: boolean): Promise<Img | null>;
  /** the garden's shipped picture, or null (ADR 0399) */
  still?(id: SceneryId): Promise<Img | null>;
  /** whether the garden's card is in the window: `fill` takes those first */
  onScreen?(id: SceneryId): boolean;
}

export interface Thumbnails<Img> {
  image(id: SceneryId): Img | null;
  source(id: SceneryId): ThumbSource;
  /** take the garden on view now; false when the renderer cannot draw it yet */
  takeLive(): boolean;
  /** what needs no painting: the stored thumbnail, else the shipped still */
  show(id: SceneryId): Promise<void>;
  /**
   * pre-paint every garden not on view and give each without a thumbnail its stored one, else one
   * made from its painting
   */
  fill(): Promise<void>;
  onChange(fn: (id: SceneryId) => void): () => void;
}

export function createThumbnails<Img>(opts: ThumbnailsOptions<Img>): Thumbnails<Img> {
  const got = new Map<SceneryId, { img: Img; source: ThumbSource }>();
  const listeners = new Set<(id: SceneryId) => void>();
  let filling: Promise<void> | null = null;
  const source = (id: SceneryId): ThumbSource => got.get(id)?.source ?? 'waiting';

  const set = (id: SceneryId, img: Img, from: ThumbSource): boolean => {
    if (!replaces(source(id), from)) return false;
    got.set(id, { img, source: from });
    for (const fn of listeners) fn(id);
    return true;
  };

  const looking = new Map<SceneryId, Promise<void>>();
  const lookUp = async (id: SceneryId) => {
    if (source(id) !== 'waiting') return;
    const stored = await opts.stored(id);
    if (stored) return void set(id, stored, 'stored');
    const still = await opts.still?.(id);
    if (still) set(id, still, 'painted');
  };
  const show = (id: SceneryId): Promise<void> => {
    let p = looking.get(id);
    if (!p) looking.set(id, (p = lookUp(id).finally(() => looking.delete(id))));
    return p;
  };

  const fillOne = async (id: SceneryId) => {
    await show(id);
    // the garden on view gets its live thumbnail instead (and is painted already)
    if (opts.viewed() === id) return;
    const painted = await opts.paint(id, source(id) === 'waiting');
    if (painted && set(id, painted, 'painted')) opts.store(id, painted);
  };

  return {
    image: (id) => got.get(id)?.img ?? null,
    source,
    show,
    takeLive() {
      const id = opts.viewed();
      const img = opts.live();
      if (!img) return false;
      set(id, img, 'live');
      opts.store(id, img);
      return true;
    },
    fill() {
      filling ??= (async () => {
        const left = [...opts.ids];
        while (left.length) {
          // asked each time: the window moves while a garden is painted
          const next = Math.max(0, left.findIndex((id) => opts.onScreen?.(id)));
          await fillOne(left.splice(next, 1)[0]!);
        }
      })().finally(() => (filling = null));
      return filling;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** The paint cache as a thumbnail store: lookups and puts under `THUMB_KIND`. */
export function cacheStore(cache: PaintCache, w: number, h: number) {
  return {
    stored: (id: SceneryId) => cache.get(THUMB_KIND, thumbKey(id, w, h)),
    store: (id: SceneryId, img: AnyCanvas) => void cache.put(THUMB_KIND, thumbKey(id, w, h), img),
  };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The world fitted (cover) to a `w`×`h` thumbnail: the paint view `paintThumbnail` paints. */
export function thumbnailView(w: number, h: number): PaintView {
  const scale = Math.max(w / WORLD_W, h / WORLD_H);
  return { rect: { x: (WORLD_W - w / scale) / 2, y: (WORLD_H - h / scale) / 2, w: w / scale, h: h / scale }, scale };
}

/**
 * A painting made a thumbnail at the `thumbnailView` framing: on white, its boulders and tufts on
 * it, the paper multiplied last. The painting may be the small one or a garden's overview.
 */
export function composeThumbnail(res: Painted, w: number, h: number): AnyCanvas {
  const { rect } = res.view;
  const t = thumbnailView(w, h);
  const out = makeCanvas(w, h);
  const g = out.getContext('2d') as Ctx;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  g.setTransform(t.scale, 0, 0, t.scale, -t.rect.x * t.scale, -t.rect.y * t.scale);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(res.canvas as CanvasImageSource, rect.x, rect.y, rect.w, rect.h);
  for (const s of [...res.sprites].sort((a, b) => a.depth - b.depth)) g.drawImage(s.canvas as CanvasImageSource, s.box.x, s.box.y, s.box.w, s.box.h);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.drawImage(paperTexture(w, h, 1) as CanvasImageSource, 0, 0);
  g.globalCompositeOperation = 'source-over';
  return out;
}

/**
 * A garden's painting painted small (`w`×`h` px, the whole world) for a garden never seen here.
 * Cooperative: `yieldTo` between slices of `sliceMs`. No sky plate (painting one is a single long
 * task), so a sky that is all plate (the waterfall's) stays paper.
 */
export async function paintThumbnail(art: SceneArt, w: number, h: number, yieldTo: () => Promise<void>, sliceMs = 10): Promise<AnyCanvas> {
  const res = await paintScene(art, thumbnailView(w, h), { quality: 'draft', yieldTo, sliceMs });
  await yieldTo();
  return composeThumbnail(res, w, h);
}

const covers = (a: PaintView['rect'], b: PaintView['rect']): boolean => a.x <= b.x + 1 && a.y <= b.y + 1 && a.x + a.w >= b.x + b.w - 1 && a.y + a.h >= b.y + b.h - 1;

/** The scene system's pre-paint, as the thumbnails use it (`SceneSystem.prepaint`, ADR 0339). */
export interface Prepainter {
  prepaint(scenery: Scenery, opts: { yieldTo: () => Promise<void>; cancelled?: () => boolean; painting?: boolean }): Promise<{ status: string; painting: Painted | null }>;
}

/**
 * Pre-paint a garden not on view into the paint cache and, with `thumb`, make its thumbnail from
 * that painting. Without a paint cache nothing is pre-painted, and a thumbnail is painted small.
 */
export async function prepaintThumbnail(scene: Prepainter, scenery: Scenery, w: number, h: number, yieldTo: () => Promise<void>, thumb: boolean, cancelled?: () => boolean): Promise<AnyCanvas | null> {
  const r = await scene.prepaint(scenery, { yieldTo, cancelled, painting: thumb });
  if (!thumb || r.status === 'cancelled' || r.status === 'shown') return null;
  // a phone's overview is a portrait strip of the world: the card's picture is painted small instead
  if (r.painting && !covers(r.painting.view.rect, thumbnailView(w, h).rect)) return paintThumbnail(scenery.art, w, h, yieldTo);
  if (!r.painting) return r.status === 'off' ? paintThumbnail(scenery.art, w, h, yieldTo) : null;
  await yieldTo();
  return composeThumbnail(r.painting, w, h);
}
