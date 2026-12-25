/**
 * Paint kept inside (or outside) a shape with a smooth edge, without `clip()`: on an OffscreenCanvas a
 * clip has no antialiasing, so close up its edge is a staircase. docs/systems/paint.md › Smooth cuts.
 */
import { acquireWork, releaseWork, type Ctx2D } from './canvas';
import type { Pt, Rect } from './geometry';

export interface HoldOptions {
  /** keep the paint off the shapes instead of inside them */
  outside?: boolean;
  /** `evenodd` cuts holes (the outline first, then each hole); by default shapes that overlap are one */
  rule?: CanvasFillRule;
  /** all that will be painted lies in here (user units): less to copy when the shapes are much larger */
  within?: Rect;
}

type Shapes = readonly (readonly Pt[])[];

function fillShapes(ctx: Ctx2D, op: GlobalCompositeOperation, shapes: Shapes, rule: CanvasFillRule): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = op;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  for (const s of shapes) {
    s.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
  }
  ctx.fill(rule);
}

function deviceBox(m: DOMMatrix, shapes: Shapes): { x0: number; y0: number; x1: number; y1: number } {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of shapes) {
    for (const q of s) {
      const x = m.a * q.x + m.c * q.y + m.e;
      const y = m.b * q.x + m.d * q.y + m.f;
      b.x0 = Math.min(b.x0, x);
      b.y0 = Math.min(b.y0, y);
      b.x1 = Math.max(b.x1, x);
      b.y1 = Math.max(b.y1, y);
    }
  }
  return b;
}

/** Clear everything on `on` (a wet layer or a sprite with nothing else on it yet) outside `shapes`. */
export function cutTo(on: { readonly ctx: Ctx2D }, ...shapes: Shapes): void {
  const { ctx } = on;
  ctx.save();
  if (shapes.some((s) => s.length)) fillShapes(ctx, 'destination-in', shapes, 'nonzero');
  else {
    // an empty path paints nothing, whatever the blend
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  ctx.restore();
}

/**
 * Keep what is painted on `ctx` from now until the returned function is called inside `shapes`, over
 * whatever is there already and with any blend: the old picture is put back beyond the edge.
 */
export function holdTo(ctx: Ctx2D, shapes: Shapes, { outside = false, rule = 'nonzero', within }: HoldOptions = {}): () => void {
  const m = ctx.getTransform();
  const boxes = [deviceBox(m, shapes)];
  if (within) {
    const { x, y, w, h } = within;
    boxes.push(deviceBox(m, [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]]));
  }
  const x0 = Math.max(0, ...boxes.map((b) => Math.floor(b.x0) - 1));
  const y0 = Math.max(0, ...boxes.map((b) => Math.floor(b.y0) - 1));
  const w = Math.max(0, Math.min(ctx.canvas.width, ...boxes.map((b) => Math.ceil(b.x1) + 1)) - x0);
  const h = Math.max(0, Math.min(ctx.canvas.height, ...boxes.map((b) => Math.ceil(b.y1) + 1)) - y0);
  const seen = w > 0 && h > 0;
  ctx.save();
  if (!outside) {
    // whole device pixels: a box, not an edge
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(x0, y0, seen ? w : 0, seen ? h : 0);
    ctx.clip();
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  }
  if (!seen) return () => ctx.restore();
  const old = acquireWork(w, h);
  // read, not drawn: drawing a canvas into another first copies the whole of it
  old.ctx.putImageData(ctx.getImageData(x0, y0, w, h), 0, 0);
  return () => {
    old.ctx.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
    fillShapes(old.ctx, outside ? 'destination-in' : 'destination-out', shapes, rule);
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    fillShapes(ctx, outside ? 'destination-out' : 'destination-in', shapes, rule);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(old.canvas, 0, 0, w, h, x0, y0, w, h);
    ctx.restore();
    releaseWork(old);
  };
}
