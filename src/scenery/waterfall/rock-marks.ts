/**
 * Marks for the waterfall's rock: shapes cut by hand, and many of them wet in one layer. The same
 * small helpers as the coast's `rock-kit.ts`, kept here because importing that file makes this
 * garden's visitors load the coast's chunk. docs/systems/scenery.md › Waterfall › Painting.
 */
import type { Rng } from '../../core/rng';
import { bounds, closedResample, rgba, type DryOptions, type Painter, type Pigment } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { ROCK_NOISE } from './cliff-form';

export interface Mark {
  poly: readonly Pt[];
  alpha: number;
}

/** A mark with its own pigment, for a layer that mixes several. */
export interface Wash extends Mark {
  pigment: Pigment;
}

/** An opaque underlayer: hides what is behind, so no paper shows where a wash stops short of the edge. */
export function fillUnder(p: Painter, shape: readonly Pt[], pigment: Pigment): void {
  p.ctx.save();
  p.ctx.beginPath();
  shape.forEach((q, i) => (i ? p.ctx.lineTo(q.x, q.y) : p.ctx.moveTo(q.x, q.y)));
  p.ctx.closePath();
  p.ctx.fillStyle = rgba(pigment);
  p.ctx.fill();
  p.ctx.restore();
}

/** Clip to `shape`; the caller restores. */
export function clipTo(p: Painter, shape: readonly Pt[]): void {
  p.ctx.save();
  p.ctx.beginPath();
  shape.forEach((q, i) => (i ? p.ctx.lineTo(q.x, q.y) : p.ctx.moveTo(q.x, q.y)));
  p.ctx.closePath();
  p.ctx.clip();
}

/** A hand-cut outline: resampled and nudged by noise, so no edge is ruled. */
export function rough(poly: readonly Pt[], amp = 1.2, spacing = 4): Pt[] {
  return closedResample(poly, spacing).map((q) => ({ x: q.x + ROCK_NOISE(q.x / 12, q.y / 12) * amp, y: q.y + ROCK_NOISE(q.y / 12 + 40, q.x / 12) * amp }));
}

export function box(x0: number, y0: number, x1: number, y1: number): Pt[] {
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

/** A band between two edges over x0..x1, its ends cut on a slant. */
export function band(x0: number, x1: number, top: (x: number) => number, low: (x: number) => number, step = 8): Pt[] {
  const xs: number[] = [];
  for (let x = x0; x < x1; x += step) xs.push(x);
  xs.push(x1);
  return [...xs.map((x) => ({ x, y: top(x) })), ...xs.reverse().map((x) => ({ x, y: low(x) }))];
}

/** A tapering streak from `a` down to `b`, `w` wide at its head. */
export function streak(a: Pt, b: Pt, w: number, rng: Rng): Pt[] {
  const n = 6;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const hw = (w / 2) * (1 - t * 0.85) * (0.8 + rng.next() * 0.4);
    const x = a.x + (b.x - a.x) * t + Math.sin(t * 5 + a.x) * w * 0.15;
    const y = a.y + (b.y - a.y) * t;
    left.push({ x: x - hw, y });
    right.push({ x: x + hw, y });
  }
  return [...left, ...right.reverse()];
}

/** Pay now for what the painting has queued: the browser saves several layers up for one long part. A one-pixel read; pixels are unchanged. */
export function* settle(p: Painter): Strokes {
  p.ctx.getImageData(0, 0, 1, 1);
  yield;
}

/** Marks of several pigments wet into one layer (they run together) and dried once: one drying pass instead of one per pigment. */
export function* mixBatch(p: Painter, marks: readonly Wash[], dry: DryOptions): Strokes {
  if (!marks.length) return;
  const r = bounds(marks.flatMap((m) => m.poly));
  const L = p.layer({ x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 });
  for (const [i, m] of marks.entries()) {
    L.fill(m.poly, m.pigment, m.alpha);
    if (i % 400 !== 399) continue;
    L.flush();
    yield;
  }
  L.flush();
  yield;
  yield* L.dryParts(dry);
  yield;
  yield* settle(p);
}

/** Lifts (paper put back) wet together and dried once, painted over what is there. */
export function* liftBatch(p: Painter, marks: readonly Mark[], pigment: Pigment, dry: DryOptions = {}): Strokes {
  yield* mixBatch(p, marks.map((m) => ({ ...m, pigment })), { edge: 0.1, granulation: 0.1, flow: 0.2, darken: 0, ...dry, blend: 'source-over' });
}
