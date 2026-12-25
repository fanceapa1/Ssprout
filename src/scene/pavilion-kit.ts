/**
 * The engawa painter's small shape and layer helpers. The garden's own copy: importing the coast's
 * kit would load that scenery's chunk on every page. docs/systems/scene.md › The engawa.
 */
import type { Rng } from '../core/rng';
import { bounds, closedResample, createSimplex2D, rgba, type DryOptions, type Painter, type Pigment, type WetLayer } from '../paint';
import type { Pt } from '../render/viewport';
import type { Strokes } from './paint-land';

/** A mark for a wet layer that mixes several pigments. */
export interface Wash {
  poly: readonly Pt[];
  alpha: number;
  pigment: Pigment;
}

export function trace(p: Painter, shape: readonly Pt[]): void {
  p.ctx.beginPath();
  shape.forEach((q, i) => (i ? p.ctx.lineTo(q.x, q.y) : p.ctx.moveTo(q.x, q.y)));
  p.ctx.closePath();
}

/** An opaque underlayer: hides what is behind, so the washes over it read as a solid thing. */
export function fillUnder(p: Painter, shape: readonly Pt[], pigment: Pigment): void {
  p.ctx.save();
  trace(p, shape);
  p.ctx.fillStyle = rgba(pigment);
  p.ctx.fill();
  p.ctx.restore();
}

/**
 * Keep only what lies inside `shapes` (they must not overlap). Not a clip: many marks under one clip each cover its edge
 * pixels again until they are full, and close up the edge is a staircase.
 */
export function cutTo(L: WetLayer, ...shapes: readonly (readonly Pt[])[]): void {
  const c = L.ctx;
  c.save();
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#000';
  c.beginPath();
  c.rect(-1e4, -1e4, 2e4, 2e4);
  for (const shape of shapes) {
    shape.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
    c.closePath();
  }
  c.fill('evenodd');
  c.restore();
}

/** Clip to `shape`; the caller restores. */
export function clipTo(p: Painter, shape: readonly Pt[]): void {
  p.ctx.save();
  trace(p, shape);
  p.ctx.clip();
}

/** A hand-cut outline: resampled and nudged by noise, so no edge is ruled. */
export function rough(poly: readonly Pt[], rng: Rng, amp: number, spacing: number): Pt[] {
  const noise = createSimplex2D(rng.fork('rough'));
  return closedResample(poly, spacing).map((q) => ({ x: q.x + noise(q.x / 12, q.y / 12) * amp, y: q.y + noise(q.y / 12 + 40, q.x / 12) * amp }));
}

export function box(x0: number, y0: number, x1: number, y1: number): Pt[] {
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

export function ellipse(cx: number, cy: number, rx: number, ry: number, n = 24): Pt[] {
  return Array.from({ length: n }, (_, i) => ({ x: cx + Math.cos((i / n) * Math.PI * 2) * rx, y: cy + Math.sin((i / n) * Math.PI * 2) * ry }));
}

/** The strip between two edges over x0..x1. */
export function band(x0: number, x1: number, top: (x: number) => number, low: (x: number) => number, step = 8): Pt[] {
  const xs: number[] = [];
  for (let x = x0; x < x1; x += step) xs.push(x);
  xs.push(x1);
  return [...xs.map((x) => ({ x, y: top(x) })), ...xs.reverse().map((x) => ({ x, y: low(x) }))];
}

/** A shade with a lost lower edge: strips from `top` reaching ever further down, each a thin glaze of the same layer. */
export function fall(x0: number, x1: number, top: (x: number) => number, depth: number, alpha: number, pigment: Pigment, rng: Rng, n = 16): Wash[] {
  const out: Wash[] = [];
  for (let k = 1; k <= n; k++) {
    const d = depth * (k / n);
    const a = rng.range(0, 6);
    const b = rng.range(0, 6);
    out.push({ poly: band(x0, x1, top, (x) => top(x) + d + (Math.sin(x / 21 + a) + 0.6 * Math.sin(x / 8.5 + b)) * depth * 0.03, 6), alpha: 1 - (1 - alpha) ** (1 / n), pigment });
  }
  return out;
}

/** A soft-edged spot: nested blots of one thin glaze. */
export function spot(cx: number, cy: number, rx: number, ry: number, alpha: number, pigment: Pigment, rng: Rng, n = 10): Wash[] {
  return Array.from({ length: n }, (_, k) => {
    const s = 0.3 + (0.7 * (k + 1)) / n;
    return { poly: rough(ellipse(cx, cy, rx * s, ry * s, 26), rng, ry * 0.12, Math.max(1.5, rx * 0.12)), alpha: 1 - (1 - alpha) ** (1 / n), pigment };
  });
}

/** Marks of several pigments wet into one layer and dried once: drying is what costs. */
export function* mixBatch(p: Painter, marks: readonly Wash[], dry: DryOptions): Strokes {
  if (!marks.length) return;
  const r = bounds(marks.flatMap((m) => m.poly));
  const L = p.layer({ x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 });
  // many small marks are rasterised a few at a time, each lot in a part of its own
  for (let i = 0; i < marks.length; i++) {
    L.fill(marks[i]!.poly, marks[i]!.pigment, marks[i]!.alpha);
    if (i % 180 === 179) {
      L.flush();
      yield;
    }
  }
  L.flush();
  yield;
  yield* L.dryParts(dry);
  yield;
}
