/**
 * Painted creature parts: each part is painted once with the watercolour engine into a small
 * transparent canvas (a `Sprite`) and composed per frame with plain `drawImage` transforms.
 */
import { createRng, type Rng } from '../core/rng';
import { gpuEpoch } from '../paint/gpu-loss';
import { sealed, type Picture } from '../paint/seal';
import { createPainter, drain, makeCanvas, PAINTED_ON, PIGMENTS, type AnyCanvas, type Painter, type PaintParts, type Pigment } from '../paint';

export interface Sprite {
  img: Picture;
  /** box size in world units */
  w: number;
  h: number;
  /** anchor (origin of the painting coordinates) inside the box, world units from the top-left */
  ox: number;
  oy: number;
}

export interface SpriteBox {
  w: number;
  h: number;
  ox: number;
  oy: number;
}

/** Paint `paint(p, rng)` in sprite-local world units (origin = anchor) at `res` px per unit. */
export function paintSprite(res: number, box: SpriteBox, seed: number, paint: (p: Painter, rng: Rng) => void): Sprite {
  const img = makeCanvas(box.w * res, box.h * res);
  const p = createPainter(img, { seed, quality: 'normal' });
  p.ctx.setTransform(res, 0, 0, res, box.ox * res, box.oy * res);
  paint(p, createRng(seed));
  return { img: sealed(img), ...box };
}

/** `paintSprite` for a big sprite: `paint` pauses between and inside its marks (ADR 0427). */
export function* paintSpriteParts(res: number, box: SpriteBox, seed: number, paint: (p: Painter, rng: Rng) => PaintParts): PaintParts<Sprite> {
  const img = makeCanvas(box.w * res, box.h * res);
  const p = createPainter(img, { seed, quality: 'normal' });
  p.ctx.setTransform(res, 0, 0, res, box.ox * res, box.oy * res);
  yield* paint(p, createRng(seed));
  return { img: sealed(img), ...box };
}

/**
 * A softened, cooler copy (seen through deeper water): the sprite drawn small and back up
 * (a cheap blur that works on every canvas), then tinted with a cool glaze over its own pixels.
 */
export function deepCopy(s: Sprite, res: number, tint: Pigment = PIGMENTS.celadonDeep, tintAlpha = 0.2, blur = 3): Sprite {
  const W = Math.max(1, Math.ceil(s.w * res));
  const H = Math.max(1, Math.ceil(s.h * res));
  const small = makeCanvas(Math.max(1, W / blur), Math.max(1, H / blur));
  const sctx = small.getContext('2d', PAINTED_ON) as CanvasRenderingContext2D;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(s.img as CanvasImageSource, 0, 0, small.width, small.height);
  const out = makeCanvas(W, H);
  const o = out.getContext('2d', PAINTED_ON) as CanvasRenderingContext2D;
  o.imageSmoothingQuality = 'high';
  o.globalAlpha = 0.55;
  o.drawImage(s.img as CanvasImageSource, 0, 0, W, H);
  o.globalAlpha = 1;
  o.drawImage(small as CanvasImageSource, 0, 0, W, H);
  o.globalCompositeOperation = 'source-atop';
  o.globalAlpha = tintAlpha;
  o.fillStyle = tint;
  o.fillRect(0, 0, W, H);
  return { ...s, img: sealed(out) };
}

/** Draw a sprite with its anchor at (x, y), rotated, scaled and faded. */
export function drawSprite(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, rot = 0, sx = 1, sy = sx, alpha = 1): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, alpha);
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  ctx.drawImage(s.img as CanvasImageSource, -s.ox, -s.oy, s.w, s.h);
  ctx.restore();
}

const isParts = <V>(v: V | PaintParts<V>): v is PaintParts<V> => typeof (v as { next?: unknown } | null)?.next === 'function';

/** A set of parts painted an entry at a time, pausing after each (and inside an entry made in parts): what `ArtCache.getParts` takes (ADR 0392). */
export function* paintSet<T extends object>(plan: { [K in keyof T]: () => T[K] | PaintParts<T[K]> }): Generator<void, T, undefined> {
  const out = {} as T;
  for (const k of Object.keys(plan) as (keyof T)[]) {
    const made = plan[k]();
    out[k] = isParts(made) ? yield* made : made;
    yield;
  }
  return out;
}

/** A list of sprites, pausing after each. */
export function* paintEach<K, T>(keys: readonly K[], make: (key: K) => T): PaintParts<T[]> {
  const out: T[] = [];
  for (const k of keys) {
    out.push(make(k));
    yield;
  }
  return out;
}

/** A creature's composed picture on the frame's sheet: its top-left corner, px. */
export interface SheetCell {
  canvas: AnyCanvas;
  x: number;
  y: number;
}

const NO_CELL: SheetCell = { canvas: { width: 0, height: 0 } as AnyCanvas, x: 0, y: 0 };

/** The sheet's width, px: three koi side by side at the overview. */
const SHEET_W = 1024;

/** A queued part: how it is made, and whether `make` returns its pieces (a generator). */
interface Queued {
  make: (res: number) => unknown;
  parts: boolean;
}

/**
 * Painted parts cached per key and resolution. The resolution follows the view: the overview's
 * pixel scale, or a resting close view's (ADR 0188). A part missing at the current resolution is
 * painted at once only when no other resolution has it; otherwise the copy at the other
 * resolution keeps drawing and the sharp one is queued for idle time (`paintPending`), so a
 * camera coming to rest never stalls a frame. Two resolutions are kept at most (the current one
 * and the one before it), so memory stays bounded and a return to the overview repaints nothing.
 * A part made in pieces (`getParts`) is painted at once when it must be, and a piece at a time
 * from the queue, so a big set of sprites spreads over idle callbacks (ADR 0391).
 */
export class ArtCache {
  private maps = new Map<number, Map<string, unknown>>();
  private _res = 2;
  private queue = new Map<string, Queued>();
  /** the queued part being painted in pieces, and what is left of it */
  private piece: { key: string; parts: Generator<void, unknown, undefined>; n: number } | null = null;
  /** pieces, and sets made in one go, that took over 8 ms from the queue, by `key#piece` or `key` (the longest of each, ms): what to split next */
  readonly slow = new Map<string, number>();
  /** number of parts painted since creation (perf / tests) */
  painted = 0;
  /** whether `getPartsSoon` leaves a first paint to idle time (the running app; ADR 0394) */
  stagger = false;
  /** keys painted at some resolution before: they are never left out of a frame */
  private known = new Set<string>();

  get res(): number {
    return this._res;
  }

  /** The bucket a pixel scale paints at (small resizes keep the cache). */
  static bucket(pxPerUnit: number): number {
    return Math.max(1.5, Math.min(6, Math.round(pxPerUnit * 4) / 4));
  }

  /** Device px per world unit to paint at. */
  setRes(pxPerUnit: number): void {
    const r = ArtCache.bucket(pxPerUnit);
    if (r === this._res) return;
    const prev = this._res;
    this._res = r;
    this.queue.clear();
    this.piece = null;
    for (const k of [...this.maps.keys()]) if (k !== r && k !== prev) this.maps.delete(k);
  }

  get<T>(key: string, make: (res: number) => T): T {
    return this.lookup(key, { make, parts: false }) as T;
  }

  /** `get` for a part made in pieces: `make` pauses between them (each sprite of a set, ADR 0391). */
  getParts<T>(key: string, make: (res: number) => Generator<void, T, undefined>): T {
    return this.lookup(key, { make, parts: true }) as T;
  }

  /**
   * `getParts` for a creature that may wait: with `stagger` on, a key never painted before is queued
   * and null returned until its pieces are in, so a first appearance is not one long frame (ADR 0394).
   */
  getPartsSoon<T>(key: string, make: (res: number) => Generator<void, T, undefined>): T | null {
    return this.lookup(key, { make, parts: true }, true);
  }

  private lookup<T>(key: string, q: Queued, soon = false): T | null {
    const map = this.mapFor(this._res);
    let v = map.get(key) as T | undefined;
    if (v !== undefined) return v;
    for (const [res, other] of this.maps) {
      if (res === this._res) continue;
      const old = other.get(key) as T | undefined;
      if (old !== undefined) {
        if (this.piece?.key !== key) this.queue.set(key, q);
        return old;
      }
    }
    if (soon && this.stagger && !this.known.has(key)) {
      if (this.piece?.key !== key) this.queue.set(key, q);
      return null;
    }
    const made = q.make(this._res);
    v = (q.parts ? drain(made as Generator<void, T, undefined>) : made) as T;
    map.set(key, v);
    this.known.add(key);
    this.painted++;
    return v;
  }

  /** parts waiting to be painted at the current resolution (one being painted in pieces included) */
  get pending(): number {
    return this.queue.size + (this.piece ? 1 : 0);
  }

  /** Paint queued parts (or pieces of them) until `budgetMs` has passed; returns how many are left. */
  paintPending(budgetMs: number, now: () => number = () => performance.now()): number {
    const t0 = now();
    const map = this.mapFor(this._res);
    for (;;) {
      if (!this.piece) {
        const next = this.queue.entries().next();
        if (next.done) break;
        const [key, q] = next.value;
        this.queue.delete(key);
        if (map.has(key)) continue;
        if (q.parts) this.piece = { key, parts: q.make(this._res) as Generator<void, unknown, undefined>, n: 0 };
        else {
          const t = now();
          map.set(key, q.make(this._res));
          this.known.add(key);
          this.painted++;
          this.time(key, now() - t);
        }
      }
      const piece = this.piece;
      if (piece) {
        const t = now();
        const r = piece.parts.next();
        this.time(`${piece.key}#${piece.n++}`, now() - t);
        if (r.done) {
          this.piece = null;
          this.known.add(piece.key);
          if (!map.has(piece.key)) {
            map.set(piece.key, r.value);
            this.painted++;
          }
        }
      }
      if (now() - t0 >= budgetMs) break;
    }
    return this.pending;
  }

  private time(id: string, ms: number): void {
    if (ms > 8) this.slow.set(id, Math.max(ms, this.slow.get(id) ?? 0));
  }

  private mapFor(res: number): Map<string, unknown> {
    let m = this.maps.get(res);
    if (!m) this.maps.set(res, (m = new Map()));
    return m;
  }

  /** the frame's work canvas and the cells handed out on it, row by row */
  private sheet: { canvas: AnyCanvas; x: number; y: number; row: number } | null = null;
  private epoch = 0;
  private cells = new Map<object, SheetCell[]>();
  private sheetOpen = false;

  /**
   * Between `openSheet` and `closeSheet` every multi-part creature composes into its own cell of
   * one canvas before any is laid down: a frame then uploads one picture, not one each (ADR 0427).
   * `fresh` false goes on with the cells already there.
   */
  openSheet(fresh = true): void {
    if (fresh) this.clearSheet();
    this.sheetOpen = true;
  }

  closeSheet(): void {
    this.sheetOpen = false;
  }

  /** set while a creature's look is worked out (`lookOf`): takes a cell's painter, and nothing is composed */
  rehearsal: ((paint: (ctx: CanvasRenderingContext2D, x: number, y: number) => void) => void) | null = null;

  /** `owner`'s `n`th picture this frame, `px` square: composed by `paint` (origin: the cell's corner) unless it is there. */
  cell(owner: object, n: number, px: number, paint: (ctx: CanvasRenderingContext2D, x: number, y: number) => void): SheetCell {
    if (this.rehearsal) {
      this.rehearsal(paint);
      return NO_CELL;
    }
    if (!this.sheetOpen) this.clearSheet();
    const known = this.cells.get(owner)?.[n];
    if (known) return known;
    const size = Math.max(16, Math.ceil(px));
    const s = (this.sheet ??= { canvas: makeCanvas(Math.max(SHEET_W, size), size), x: 0, y: 0, row: 0 });
    if (s.x > 0 && s.x + size > s.canvas.width) {
      s.x = 0;
      s.y += s.row + 1;
      s.row = 0;
    }
    const w = Math.max(s.canvas.width, size);
    const h = Math.max(s.canvas.height, s.y + size);
    if (w > s.canvas.width || h > s.canvas.height) {
      const grown = makeCanvas(w, h);
      if (this.cells.size) (grown.getContext('2d') as CanvasRenderingContext2D).drawImage(s.canvas as CanvasImageSource, 0, 0);
      s.canvas = grown;
      for (const list of this.cells.values()) for (const c of list) if (c) c.canvas = grown;
    }
    const cell: SheetCell = { canvas: s.canvas, x: s.x, y: s.y };
    const ctx = s.canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(cell.x, cell.y, size, size);
    ctx.clip();
    paint(ctx, cell.x, cell.y);
    ctx.restore();
    s.x += size + 1;
    s.row = Math.max(s.row, size);
    const list = this.cells.get(owner) ?? [];
    list[n] = cell;
    this.cells.set(owner, list);
    return cell;
  }

  private clearSheet(): void {
    this.cells.clear();
    if (this.epoch !== gpuEpoch()) {
      this.epoch = gpuEpoch();
      this.sheet = null;
    }
    const s = this.sheet;
    if (!s) return;
    const used = s.y + s.row;
    s.x = s.y = s.row = 0;
    if (used === 0) return;
    // back from a close view: the next frame makes one its own size
    if (s.canvas.height > SHEET_W / 4 && s.canvas.height > used * 2) {
      this.sheet = null;
      return;
    }
    const ctx = s.canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, s.canvas.width, used + 1);
  }

  has(key: string): boolean {
    return this.maps.get(this._res)?.has(key) ?? false;
  }

  /** parts held, at every resolution */
  get size(): number {
    return [...this.maps.values()].reduce((n, m) => n + m.size, 0);
  }

  /** Let go of the parts whose key matches, at every resolution, queued or painted. */
  drop(match: RegExp): void {
    for (const m of [...this.maps.values(), this.queue]) for (const k of [...m.keys()]) if (match.test(k)) m.delete(k);
    for (const k of [...this.known]) if (match.test(k)) this.known.delete(k);
    if (this.piece && match.test(this.piece.key)) this.piece = null;
  }

  clear(): void {
    this.maps.clear();
    this.queue.clear();
    this.piece = null;
    this.known.clear();
  }
}
