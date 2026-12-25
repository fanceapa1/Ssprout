/**
 * Where a painting runs on past the world's top and bottom, which only tall screens show (ADRs
 * 0123, 0432): its last rows bleed on into bare paper and thin out along a wandering front.
 */
import { createRng } from '../core/rng';
import { createSimplex2D, makeCanvas, PAINTED_ON, type PaintImage } from '../paint';
import { gpuEpoch } from '../paint/gpu-loss';
import type { Noise2D } from '../paint/noise';
import { sealed, type Picture } from '../paint/seal';
import { WORLD_H, WORLD_W, type Rect } from '../render/viewport';
import type { PaintView } from './background';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** World units a wash sways aside, and spreads, for each unit it runs on. */
const SWAY = 0.7;
const SPREADING = 0.8;

export type Side = 'above' | 'below';

/** How far a wash runs on past its painting's top and bottom before it is paper (world units). */
export const RUN_ON = { above: 150, below: 320 } as const;
/** The painting's last rows whose colour runs on (world units). */
const TAKEN = 4;
/** Strip pixels per world unit, across and outward: a wash this soft needs no more. */
const RUN_ON_SCALE = { x: 0.5, y: { above: 0.5, below: 0.25 } } as const;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export const runOnNoise = (): Noise2D => createSimplex2D(createRng('run-on'));

/**
 * What is left of a wash `d` units past the edge at `x`: 1 at the edge, 0 from its reach on. Above, a
 * front that wanders a little; below, tongues that stop early or late, crisp here and soft there.
 */
export function runOnFade(noise: Noise2D, x: number, d: number, side: Side): number {
  const reach = RUN_ON[side];
  if (side === 'above') return 1 - smooth((d / reach) * (1.4 + 0.26 * noise(x / 150, 4.5) + 0.12 * noise(x / 34, d / 40)));
  const front = reach * (0.6 + 0.26 * noise(x / 330, 4.5) + 0.13 * noise(x / 95, 9.5));
  const soft = 0.72 + 0.2 * noise(x / 210, 17.5);
  const at = d + 26 * smooth(d / 60) * noise(x / 70, d / 45);
  return (1 - smooth((at - front * (1 - soft)) / (front * soft))) * (1 - 0.3 * smooth(d / reach));
}

/** Whether a view shows anything above or below the world. */
export const pastWorld = (v: Rect): { above: boolean; below: boolean } => ({ above: v.y < -0.01, below: v.y + v.h > WORLD_H + 0.01 });

/**
 * Draw what covers the world's width, and where a finger pulls the view past a side, its mirror image
 * beside it until the view springs back. The side is moved onto a whole device column (less than a pixel).
 */
export function pastSides(ctx: Ctx, visible: Rect | undefined, draw: (visible?: Rect) => void): void {
  const sides = visible ? [visible.x < -0.01 && 0, visible.x + visible.w > WORLD_W + 0.01 && WORLD_W].filter((x) => x !== false) : [];
  if (!visible || !sides.length) return draw(visible);
  const { a, e } = ctx.getTransform();
  const at = sides[0]! * a + e;
  ctx.save();
  ctx.translate((Math.round(at) - at) / a, 0);
  draw(visible);
  for (const x of sides) {
    ctx.save();
    ctx.translate(2 * x, 0);
    ctx.scale(-1, 1);
    draw({ ...visible, x: 2 * x - visible.x - visible.w });
    ctx.restore();
  }
  ctx.restore();
}

/** `r` with its top and bottom on whole device rows, so two pictures that meet there leave no pale row between them. */
export function onPixelRows(ctx: Ctx, r: Rect): Rect {
  const { d, f } = ctx.getTransform();
  if (!(d > 0)) return r;
  const at = (y: number) => (Math.round(y * d + f) - f) / d;
  const y = at(r.y);
  return { ...r, y, h: at(r.y + r.h) - y };
}

/** Where the colour `d` rows past the edge at `x` came from (`from`, px), how wide it has spread (`r`, px) and what is `left` of it. */
export interface Flow {
  from(x: number, d: number): number;
  r(d: number): number;
  left(x: number, d: number): number;
}

/**
 * `h` rows of a wash that runs on from `edge` (one RGBA row, `w` px): the further out, the wider
 * the colours have spread into each other. Row 0 is at the edge.
 */
export function runOnPixels(edge: ArrayLike<number>, w: number, h: number, { from, r: spread, left }: Flow): Uint8ClampedArray {
  // running sums of the premultiplied colour, so any spread costs the same
  const sums = new Float64Array((w + 1) * 4);
  for (let x = 0; x < w; x++) {
    const a = edge[x * 4 + 3]!;
    for (let c = 0; c < 4; c++) sums[(x + 1) * 4 + c] = sums[x * 4 + c]! + (c < 3 ? edge[x * 4 + c]! * a : a);
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let d = 0; d < h; d++) {
    const r = Math.round(spread(d));
    for (let x = 0; x < w; x++) {
      const at = Math.min(w - 1, Math.max(0, Math.round(from(x, d))));
      const x0 = Math.max(0, at - r);
      const x1 = Math.min(w, at + r + 1);
      const a = sums[x1 * 4 + 3]! - sums[x0 * 4 + 3]!;
      if (a <= 0) continue;
      const i = (d * w + x) * 4;
      for (let c = 0; c < 3; c++) out[i + c] = (sums[x1 * 4 + c]! - sums[x0 * 4 + c]!) / a;
      out[i + 3] = (a / (x1 - x0)) * left(x, d + 0.5);
    }
  }
  return out;
}

/** A painting as the scene draws it. */
interface Shown {
  canvas: PaintImage;
  view: PaintView;
}

/**
 * Where a painting is laid in a view past its ends: down to its last whole pixel row (the one after it is
 * only partly covered), with both ends on whole device rows. The strips start there: a GPU leaves a pale
 * line between two pictures that each cover a part of the same row.
 */
export function laidDown(ctx: Ctx, { canvas, view: { rect, scale } }: Shown): { rows: number; y: number; h: number } {
  const rows = Math.max(1, Math.min(canvas.height, Math.floor(rect.h * scale + 1e-6)));
  const { y, h } = onPixelRows(ctx, { ...rect, h: (rows / canvas.height) * rect.h });
  return { rows, y, h };
}

/** The wash past one end of a painting; null when it stops short of that end, or goes on above the world by itself. */
export function runOnStrip({ canvas, view }: Shown, side: Side): Picture | null {
  const { rect, scale } = view;
  if (side === 'above' ? Math.abs(rect.y) > 0.5 : rect.y + rect.h < WORLD_H - 0.5) return null;
  const [kx, ky] = [RUN_ON_SCALE.x, RUN_ON_SCALE.y[side]];
  const w = Math.max(1, Math.round(rect.w * kx));
  const h = RUN_ON[side] * ky;
  const strip = makeCanvas(w, h);
  const ctx = strip.getContext('2d', PAINTED_ON) as Ctx | null;
  if (!ctx) return null;
  const taken = TAKEN * scale;
  ctx.drawImage(canvas as CanvasImageSource, 0, side === 'above' ? 0 : Math.floor(rect.h * scale + 1e-6) - taken, rect.w * scale, taken, 0, 0, w, 1);
  const edge = ctx.getImageData(0, 0, w, 1).data;
  const noise = runOnNoise();
  const px = runOnPixels(edge, w, h, {
    from: (x, d) => x + SWAY * (d / ky) * kx * noise((rect.x + x / kx) / 90, d / ky / 60 + 31.5),
    r: (d) => 1 + SPREADING * (d / ky) * kx,
    left: (x, d) => runOnFade(noise, rect.x + x / kx, d / ky, side),
  });
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray(y * w * 4, (y + 1) * w * 4), (side === 'above' ? h - 1 - y : y) * w * 4);
  ctx.putImageData(img, 0, 0);
  return sealed(strip);
}

const strips = new WeakMap<object, Partial<Record<Side, Picture | null>>>();

/**
 * Draw what runs on past `painting` in `visible` (nothing for a view inside it), from the ends of `at`
 * (another painting of the same garden laid over it). Added with `lighter`, as two paintings are while
 * one fades into the other.
 */
export function drawRunOn(ctx: Ctx, painting: Shown, visible: Rect, alpha: number, at: Shown = painting): void {
  const { y: top } = at.view.rect;
  // laid over by a painting that goes on further up, this one's top has nothing to run on
  const past = { above: visible.y < top - 0.01 && Math.abs(top - painting.view.rect.y) < 1, below: pastWorld(visible).below };
  if (alpha <= 0 || (!past.above && !past.below)) return;
  let ends = strips.get(painting.canvas);
  if (!ends) strips.set(painting.canvas, (ends = {}));
  const { x, w } = painting.view.rect;
  const laid = laidDown(ctx, at);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  for (const side of ['above', 'below'] as const) {
    if (!past[side]) continue;
    const strip = (ends[side] ??= runOnStrip(painting, side));
    if (strip) ctx.drawImage(strip as CanvasImageSource, x, side === 'above' ? laid.y - RUN_ON.above : laid.y + laid.h, w, RUN_ON[side]);
  }
  ctx.restore();
}

/** How far a spread edge reaches (world units): past any view. */
export const SPREAD = 2100;
/** Its rows, this far apart; each has been halved in width so many times, the last one for all that follow. */
const SPREAD_STEP = 20;
const SPREAD_ROWS = [2, 3, 4, 5, 5, 6] as const;
const SPREAD_H = SPREAD / SPREAD_STEP + 1;

/**
 * An edge row of a picture, spread into itself further and further out, for what has no end of its own
 * (a sky, the light): its few rows are stretched over `SPREAD` units, so each blends into the next.
 * `edge` paints the picture with that row on row 0, on a GPU canvas: nothing is read back.
 */
function spreadEdge(w: number, side: Side, halved: readonly number[], edge: (ctx: Ctx) => void): Picture | null {
  const most = Math.max(...halved);
  const canvas = makeCanvas(w, SPREAD_H + most + 1);
  const ctx = canvas.getContext('2d') as Ctx | null;
  if (!ctx) return null;
  edge(ctx);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 1, w, canvas.height);
  ctx.imageSmoothingEnabled = true;
  const wide = (k: number) => Math.max(2, Math.round(w / 2 ** k));
  const copy = (sx: number, sy: number, sw: number, dy: number, dw: number) => ctx.drawImage(canvas as CanvasImageSource, sx, sy, sw, 1, 0, dy, dw, 1);
  copy(0, 0, w, SPREAD_H, w);
  for (let k = 1; k <= most; k++) copy(0, SPREAD_H + k - 1, wide(k - 1), SPREAD_H + k, wide(k));
  ctx.clearRect(0, 0, w, SPREAD_H);
  for (let i = 0; i < SPREAD_H; i++) {
    const k = halved[Math.min(i, halved.length - 1)]!;
    copy(0.5, SPREAD_H + k, wide(k) - 1, side === 'above' ? SPREAD_H - 1 - i : i, w);
  }
  return sealed(canvas);
}

/** Lay a spread edge from `y` outward over `x … x + w`, in the context's compositing. */
export function drawSpread(ctx: Ctx, spread: Picture, side: Side, x: number, y: number, w: number): void {
  ctx.drawImage(spread as CanvasImageSource, 0, 0.5, spread.width, SPREAD_H - 1, x, side === 'above' ? y - SPREAD : y, w, SPREAD);
}

/** Pictures made from another one, made again when its `version` (or the GPU, ADR 0431) has moved on. */
const made = new WeakMap<object, Record<string, { version: string; picture: Picture | null }>>();
function madeOf(of: object, name: string, version: string | number, make: () => Picture | null): Picture | null {
  let held = made.get(of);
  if (!held) made.set(of, (held = {}));
  const v = `${version}|${gpuEpoch()}`;
  if (held[name]?.version !== v) held[name] = { version: v, picture: make() };
  return held[name]!.picture;
}

/** The spread edge of `of`, a picture that is `w` px wide. */
export function spreadOf(of: object, version: string | number, side: Side, w: number, edge: (ctx: Ctx) => void): Picture | null {
  return madeOf(of, side, version, () => spreadEdge(w, side, SPREAD_ROWS, edge));
}

/** What `drawSkyOn` needs of a sky (`SkyLight`). */
interface SkyOn {
  /** the sky, or its part from `top` down */
  drawSky(ctx: Ctx, visible?: Rect, top?: number): void;
  stats(): { composes: number };
}

/** The top of a sky plate dissolves over this much into the even wash above it (world units). */
export const SKY_END = 120;
/** The wash above a sky has the colours this far under the plate's top, where its washes are whole, blurred this often. */
const SKY_ROW = { at: 50, halved: [8] } as const;
/** Pixels per world unit of what is made of a sky. */
const SKY_PX = 0.5;

/** The top `SKY_END` units of a sky, dissolved into the wash above it: clouds do not end at a line there. */
function skyEnd(rect: Rect, sky: SkyOn, wash: Picture): Picture | null {
  const w = Math.ceil(rect.w * SKY_PX);
  const h = SKY_END * SKY_PX;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d') as Ctx | null;
  if (!ctx) return null;
  ctx.setTransform(SKY_PX, 0, 0, SKY_PX, -rect.x * SKY_PX, -rect.y * SKY_PX);
  sky.drawSky(ctx);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(0,0,0,${smooth(i / 7.5 - 0.05)})`);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-over';
  drawSpread(ctx, wash, 'above', 0, h, w);
  return sealed(canvas);
}

/**
 * Draw a sky plate that covers `rect`. Where a view comes near its top or past it, the plate dissolves
 * there into an even wash of its own colours that goes on above. The parts meet on whole device rows:
 * no pale row between them, and no clip.
 */
export function drawSkyOn(ctx: Ctx, rect: Rect, visible: Rect | undefined, sky: SkyOn): void {
  if (!visible || visible.y >= rect.y + SKY_END) return sky.drawSky(ctx, visible);
  const { d, f } = ctx.getTransform();
  const row = (y: number) => (Math.round(y * d + f) - f) / d;
  const [top, low] = [row(rect.y), row(rect.y + SKY_END)];
  sky.drawSky(ctx, visible, low);
  const version = sky.stats().composes;
  const wash = madeOf(sky, 'above', version, () =>
    spreadEdge(Math.ceil(rect.w * SKY_PX), 'above', SKY_ROW.halved, (c) => {
      c.setTransform(SKY_PX, 0, 0, SKY_PX, -rect.x * SKY_PX, -(rect.y + SKY_ROW.at) * SKY_PX);
      sky.drawSky(c, undefined, rect.y + SKY_ROW.at);
    }),
  );
  const end = wash && madeOf(sky, 'end', version, () => skyEnd(rect, sky, wash));
  if (!wash || !end) return;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(end as CanvasImageSource, rect.x, top, rect.w, low - top);
  if (visible.y < top) drawSpread(ctx, wash, 'above', rect.x, top, rect.w);
  ctx.restore();
}
