/**
 * Where a painting runs on past the world's top and bottom, which only tall screens show (ADRs
 * 0123, 0432): its last rows bleed on into bare paper and thin out along a wandering front.
 */
import { createRng } from '../core/rng';
import { createSimplex2D, makeCanvas, PAINTED_ON, type PaintImage } from '../paint';
import type { Noise2D } from '../paint/noise';
import { sealed, type Picture } from '../paint/seal';
import { WORLD_H, type Rect } from '../render/viewport';
import type { PaintView } from './background';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** How far a wash runs on past the world's top and bottom before it is paper (world units). */
export const RUN_ON = { above: 150, below: 120 } as const;
/** The painting's last rows whose colour runs on (world units). */
const TAKEN = 4;
/** Strip pixels per world unit: a wash this soft needs no more. */
const RUN_ON_SCALE = 0.5;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export const runOnNoise = (): Noise2D => createSimplex2D(createRng('run-on'));

/** What is left of a wash `d` units past the edge at `x`: 1 at the edge, 0 from `reach` on, a front that wanders. */
export function runOnFade(noise: Noise2D, x: number, d: number, reach: number): number {
  return 1 - smooth((d / reach) * (1.4 + 0.26 * noise(x / 150, 4.5) + 0.12 * noise(x / 34, d / 40)));
}

/** Whether a view shows anything above or below the world. */
export const pastWorld = (v: Rect): { above: boolean; below: boolean } => ({ above: v.y < -0.01, below: v.y + v.h > WORLD_H + 0.01 });

/** `r` with its top and bottom on whole device rows, so two pictures that meet there leave no pale row between them. */
export function onPixelRows(ctx: Ctx, r: Rect): Rect {
  const { d, f } = ctx.getTransform();
  if (!(d > 0)) return r;
  const at = (y: number) => (Math.round(y * d + f) - f) / d;
  const y = at(r.y);
  return { ...r, y, h: at(r.y + r.h) - y };
}

/**
 * `h` rows of a wash that runs on from `edge` (one RGBA row, `w` px): the further out, the wider
 * the colours have spread into each other; `left(x, d)` is how much pigment is left. Row 0 is at the edge.
 */
export function runOnPixels(edge: ArrayLike<number>, w: number, h: number, left: (x: number, d: number) => number): Uint8ClampedArray {
  // running sums of the premultiplied colour, so any spread costs the same
  const sums = new Float64Array((w + 1) * 4);
  for (let x = 0; x < w; x++) {
    const a = edge[x * 4 + 3]!;
    for (let c = 0; c < 4; c++) sums[(x + 1) * 4 + c] = sums[x * 4 + c]! + (c < 3 ? edge[x * 4 + c]! * a : a);
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let d = 0; d < h; d++) {
    const r = Math.round(1 + d * 0.4);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const a = sums[x1 * 4 + 3]! - sums[x0 * 4 + 3]!;
      if (a <= 0) continue;
      const i = (d * w + x) * 4;
      for (let c = 0; c < 3; c++) out[i + c] = (sums[x1 * 4 + c]! - sums[x0 * 4 + c]!) / a;
      out[i + 3] = (a / (x1 - x0)) * left(x, d + 0.5);
    }
  }
  return out;
}

type Side = 'above' | 'below';
/** A painting as the scene draws it. */
interface Shown {
  canvas: PaintImage;
  view: PaintView;
}

/** The wash past one end of a painting; null when the painting stops short of that end. */
export function runOnStrip({ canvas, view }: Shown, side: Side): Picture | null {
  const { rect, scale } = view;
  if (side === 'above' ? rect.y > 0.5 : rect.y + rect.h < WORLD_H - 0.5) return null;
  const w = Math.max(1, Math.round(rect.w * RUN_ON_SCALE));
  const h = RUN_ON[side] * RUN_ON_SCALE;
  const strip = makeCanvas(w, h);
  const ctx = strip.getContext('2d', PAINTED_ON) as Ctx | null;
  if (!ctx) return null;
  const taken = TAKEN * scale;
  ctx.drawImage(canvas as CanvasImageSource, 0, side === 'above' ? 0 : rect.h * scale - taken, rect.w * scale, taken, 0, 0, w, 1);
  const edge = ctx.getImageData(0, 0, w, 1).data;
  const noise = runOnNoise();
  const px = runOnPixels(edge, w, h, (x, d) => runOnFade(noise, rect.x + x / RUN_ON_SCALE, d / RUN_ON_SCALE, RUN_ON[side]));
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray(y * w * 4, (y + 1) * w * 4), (side === 'above' ? h - 1 - y : y) * w * 4);
  ctx.putImageData(img, 0, 0);
  return sealed(strip);
}

const strips = new WeakMap<object, Partial<Record<Side, Picture | null>>>();

/**
 * Draw what runs on past the world in `visible` (nothing for a view inside it). Added with `lighter`:
 * a painting's last device row covers only a part of it, and this covers exactly the rest.
 */
export function drawRunOn(ctx: Ctx, painting: Shown, visible: Rect, alpha: number): void {
  const past = pastWorld(visible);
  if (alpha <= 0 || (!past.above && !past.below)) return;
  let made = strips.get(painting.canvas);
  if (!made) strips.set(painting.canvas, (made = {}));
  const { x, w } = painting.view.rect;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  for (const side of ['above', 'below'] as const) {
    if (!past[side]) continue;
    const strip = (made[side] ??= runOnStrip(painting, side));
    if (strip) ctx.drawImage(strip as CanvasImageSource, x, side === 'above' ? -RUN_ON.above : WORLD_H, w, RUN_ON[side]);
  }
  ctx.restore();
}

/**
 * Draw a sky plate whose top is at `top`: where a very tall screen sees past it, the sky runs on,
 * mirrored there. The two meet on a whole device row, so no pale row is left between them.
 */
export function drawSkyOn(ctx: Ctx, top: number, visible: Rect | undefined, draw: (visible?: Rect) => void): void {
  if (!visible || visible.y >= top) return draw(visible);
  const { d, f } = ctx.getTransform();
  const axis = (Math.ceil(top * d + f - 1e-6) - f) / d;
  const { x, y, w, h } = visible;
  for (const above of [false, true]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 1, above ? y - 1 : axis, w + 2, above ? axis - y + 1 : h);
    ctx.clip();
    if (above) {
      ctx.translate(0, 2 * axis);
      ctx.scale(1, -1);
    }
    draw(above ? undefined : visible);
    ctx.restore();
  }
}
