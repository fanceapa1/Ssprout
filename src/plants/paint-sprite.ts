import { createRng } from '../core/rng';
import { createPainter, makeCanvas } from '../paint';
import { PAINTED_ON } from '../paint/canvas';
import type { SpeciesDef } from './types';

/**
 * Painting one plant sprite. What this file and a species' own file import decides the pixels, so together
 * they are that species' version in the sprite store (`sprite-version.ts`): keep caches and queues out of here.
 */

export const GROWTH_STEPS = 24;

/** Growth value of a step. */
export const stepGrowth = (step: number): number => Math.max(0, Math.min(GROWTH_STEPS, step)) / GROWTH_STEPS;

export interface SpriteSpec {
  speciesId: string;
  seed: number;
  /** growth step 0..GROWTH_STEPS */
  step: number;
  /** pixel size */
  w: number;
  h: number;
}

/** Painted content inside a sprite, as fractions of its box (resolution independent). */
export interface SpriteBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /**
   * Every pixel with any paint (alpha > 0), padded by `INK_PAD` and clamped, in sprite pixels:
   * what a draw needs to cover. The rest of the box is bare and is not blitted (ADR 0207).
   */
  ink?: PixelRect;
}

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bare pixels kept round the ink: bilinear sampling at the crop's edge reads only bare pixels. */
export const INK_PAD = 2;

/**
 * The pixel rect holding every pixel with alpha > 0, padded by `pad` and clamped to the image;
 * null when the image is bare. Scans in from each side and stops at the first paint, so a full
 * sprite costs little more than its margins.
 */
export function inkRect(data: ArrayLike<number>, w: number, h: number, pad = INK_PAD): PixelRect | null {
  const a = (x: number, y: number) => data[(y * w + x) * 4 + 3] ?? 0;
  const rowHas = (y: number) => {
    for (let x = 0; x < w; x++) if (a(x, y) > 0) return true;
    return false;
  };
  let top = 0;
  while (top < h && !rowHas(top)) top++;
  if (top >= h) return null;
  let bottom = h - 1;
  while (bottom > top && !rowHas(bottom)) bottom--;
  const colHas = (x: number) => {
    for (let y = top; y <= bottom; y++) if (a(x, y) > 0) return true;
    return false;
  };
  let left = 0;
  while (left < w - 1 && !colHas(left)) left++;
  let right = w - 1;
  while (right > left && !colHas(right)) right--;
  const x0 = Math.max(0, left - pad);
  const y0 = Math.max(0, top - pad);
  const x1 = Math.min(w, right + 1 + pad);
  const y1 = Math.min(h, bottom + 1 + pad);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Bounding box of pixels with alpha > threshold, as fractions; null when empty. */
export function contentBounds(data: ArrayLike<number>, w: number, h: number, threshold = 10): SpriteBounds | null {
  let left = w;
  let right = -1;
  let top = h;
  let bottom = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if ((data[row + x * 4 + 3] ?? 0) > threshold) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
  }
  if (right < 0) return null;
  return { left: left / w, top: top / h, right: (right + 1) / w, bottom: (bottom + 1) / h };
}

type AnyCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Paint one sprite now (main thread or worker). Null when no canvas is available. */
export function paintSprite(def: SpeciesDef, spec: SpriteSpec): { canvas: HTMLCanvasElement | OffscreenCanvas; bounds: SpriteBounds | null } | null {
  let canvas: HTMLCanvasElement | OffscreenCanvas;
  try {
    canvas = makeCanvas(spec.w, spec.h);
  } catch {
    return null;
  }
  const p = createPainter(canvas, { seed: spec.seed });
  def.draw(p, createRng(spec.seed).fork(def.id), { w: spec.w, h: spec.h, growth: stepGrowth(spec.step) });
  layBodyTwice(canvas);
  let bounds: SpriteBounds | null = null;
  try {
    const ctx = canvas.getContext('2d') as AnyCtx | null;
    if (ctx) {
      const data = ctx.getImageData(0, 0, spec.w, spec.h).data;
      bounds = contentBounds(data, spec.w, spec.h);
      const ink = bounds && inkRect(data, spec.w, spec.h);
      if (bounds && ink) bounds.ink = ink;
    }
  } catch {
    bounds = null;
  }
  return { canvas, bounds };
}

/**
 * A plant sprite's body laid twice (ADR 0187): the sprite is transparent watercolour painted on
 * white, and laid once over the landscape it let a third of it through — the hill line and the
 * banks crossed leaves and petals seen close. Doubled, it reads as solid paint (the landscape keeps
 * a ninth) while its washes, pooled edges and overlaps stay the painting's. Done once when the
 * sprite is painted, so it costs nothing per frame.
 */
export const SPRITE_BODY = 1;

function layBodyTwice(canvas: HTMLCanvasElement | OffscreenCanvas): void {
  if (SPRITE_BODY <= 0) return;
  let copy: HTMLCanvasElement | OffscreenCanvas;
  try {
    copy = makeCanvas(canvas.width, canvas.height);
  } catch {
    return;
  }
  // in main memory like the sprite: a worker does not wait for a busy GPU
  const cctx = copy.getContext('2d', PAINTED_ON) as AnyCtx | null;
  const ctx = canvas.getContext('2d') as AnyCtx | null;
  if (!cctx || !ctx) return;
  cctx.drawImage(canvas as CanvasImageSource, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = SPRITE_BODY;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(copy as CanvasImageSource, 0, 0);
  ctx.restore();
}
