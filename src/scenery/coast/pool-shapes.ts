/**
 * The rock pools' basins as outlines (GO8): each pool's bowl and lobes as one shape, measured from
 * its centre, so the water, the rims, the shelf's holes and the motion's clip all follow one edge.
 * docs/systems/scenery.md › Coast › Shore.
 */
import type { Pt } from '../../render/viewport';
import { POOLS, type Pool } from './layout';

/** How far the basin reaches from the pool's centre along angle `a` (the farthest bowl or lobe edge). */
export function basinReach(q: Pool, a: number): number {
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  let best = 0;
  for (const e of [{ dx: 0, dy: 0, rx: q.rx, ry: q.ry }, ...q.lobes]) {
    // the ray from the centre against the ellipse: the larger root of a t² + b t + c = 0
    const ox = -e.dx / e.rx;
    const oy = -e.dy / e.ry;
    const vx = ux / e.rx;
    const vy = uy / e.ry;
    const A = vx * vx + vy * vy;
    const B = 2 * (ox * vx + oy * vy);
    const C = ox * ox + oy * oy - 1;
    const d = B * B - 4 * A * C;
    if (d < 0) continue;
    best = Math.max(best, (-B + Math.sqrt(d)) / (2 * A));
  }
  return best;
}

/** The basin's edge pushed out by `ox` across and `oy` down (negative: in), `n` points from angle 0 round through the near side. */
export function basin(q: Pool, ox = 0, oy = 0, n = 48): Pt[] {
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    const t = basinReach(q, a);
    return { x: q.cx + Math.cos(a) * (t + ox), y: q.cy + Math.sin(a) * (t + oy) };
  });
}

/** Is a point inside the basin grown by `ox`, `oy`? */
export function inBasin(q: Pool, x: number, y: number, ox = 0, oy = 0): boolean {
  const a = Math.atan2(y - q.cy, x - q.cx);
  const t = basinReach(q, a);
  const ex = Math.cos(a) * (t + ox);
  const ey = Math.sin(a) * (t + oy);
  return (x - q.cx) ** 2 + (y - q.cy) ** 2 <= ex * ex + ey * ey;
}

/** Is a point in any pool's basin grown by `ox`, `oy`? */
export const inAnyPool = (x: number, y: number, ox = 0, oy = 0): boolean => POOLS.some((q) => inBasin(q, x, y, ox, oy));

/** Each basin's extent across (left and right of its centre). */
export const basinSpan = (q: Pool): [number, number] => [q.cx - basinReach(q, Math.PI), q.cx + basinReach(q, 0)];
