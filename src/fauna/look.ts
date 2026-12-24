/**
 * Where a creature's pictures land and how far they move from one frame to the next, without drawing
 * them: what the renderer needs to redraw only its part of the stage (ADR 0427, docs/systems/fauna.md).
 */
import type { Rect } from '../render/viewport';
import type { ArtCache } from './sprite';
import type { Ctx } from './types';

type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const nothing = () => {};

export interface Look {
  /** the world rect its pictures cover (`w` 0: none) */
  rect: Rect;
  /** each picture: the image, its alpha and its four corners, in drawing order */
  marks: { image: unknown; alpha: number; quad: number[] }[];
}

/** A context that paints nothing and notes where images would land. Anything it lacks throws. */
class LookContext {
  globalAlpha = 1;
  private m: M = [1, 0, 0, 1, 0, 0];
  private kept: { m: M; alpha: number }[] = [];
  readonly save = () => void this.kept.push({ m: this.m, alpha: this.globalAlpha });
  readonly beginPath = nothing;
  readonly closePath = nothing;
  readonly moveTo = nothing;
  readonly lineTo = nothing;
  readonly rect = nothing;
  readonly ellipse = nothing;
  readonly clip = nothing;

  constructor(private readonly put: (image: unknown, alpha: number, quad: number[]) => void) {}

  restore(): void {
    const k = this.kept.pop();
    if (!k) return;
    this.m = k.m;
    this.globalAlpha = k.alpha;
  }
  translate(x: number, y: number): void {
    this.m = mul(this.m, [1, 0, 0, 1, x, y]);
  }
  rotate(a: number): void {
    const c = Math.cos(a);
    const s = Math.sin(a);
    this.m = mul(this.m, [c, s, -s, c, 0, 0]);
  }
  scale(x: number, y: number): void {
    this.m = mul(this.m, [x, 0, 0, y, 0, 0]);
  }
  transform(...n: M): void {
    this.m = mul(this.m, n);
  }
  getTransform(): Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'> {
    const [a, b, c, d, e, f] = this.m;
    return { a, b, c, d, e, f };
  }
  setTransform(...n: M | [Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>]): void {
    this.m = n.length === 1 ? [n[0].a, n[0].b, n[0].c, n[0].d, n[0].e, n[0].f] : n;
  }
  drawImage(image: { width: number; height: number }, ...a: number[]): void {
    const [x, y, w, h] = (a.length === 8 ? a.slice(4) : a.length === 4 ? a : [a[0], a[1], image.width, image.height]) as [number, number, number, number];
    const m = this.m;
    const quad: number[] = [];
    for (const [px, py] of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as const) quad.push(m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]);
    this.put(image, this.globalAlpha, quad);
  }
}

/** How `draw` would look, in world units; null when it uses more than images and transforms. */
export function lookOf(art: ArtCache, draw: (ctx: Ctx) => void): Look | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const marks: Look['marks'] = [];
  const stage = new LookContext((image, alpha, quad) => {
    marks.push({ image, alpha, quad });
    x0 = Math.min(x0, quad[0]!, quad[2]!, quad[4]!, quad[6]!);
    x1 = Math.max(x1, quad[0]!, quad[2]!, quad[4]!, quad[6]!);
    y0 = Math.min(y0, quad[1]!, quad[3]!, quad[5]!, quad[7]!);
    y1 = Math.max(y1, quad[1]!, quad[3]!, quad[5]!, quad[7]!);
  });
  // the pieces of a picture composed on the frame's sheet: they move, but do not widen the rect
  const res = art.res;
  art.rehearsal = (paint) => paint(new LookContext((image, alpha, quad) => marks.push({ image, alpha, quad: quad.map((v) => v / res) })) as unknown as Ctx, 0, 0);
  try {
    draw(stage as unknown as Ctx);
  } catch {
    return null;
  } finally {
    art.rehearsal = null;
  }
  return { rect: x1 < x0 ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, marks };
}

/** Alpha a second past which a fade is drawn at the full rate. */
const FAST_FADE = 3;

/**
 * The fastest move between two looks `dt` seconds apart: world units a second of the picture corner that
 * went farthest. Infinity for a quick fade, another set of pictures, or (`wings`) a changed picture.
 */
export function paceBetween(a: Look, b: Look, dt: number, wings: boolean): number {
  if (a.marks.length !== b.marks.length) return Infinity;
  let far = 0;
  for (const [i, p] of a.marks.entries()) {
    const q = b.marks[i]!;
    if (Math.abs(q.alpha - p.alpha) > FAST_FADE * dt || (wings && q.image !== p.image)) return Infinity;
    for (let j = 0; j < 8; j += 2) far = Math.max(far, (q.quad[j]! - p.quad[j]!) ** 2 + (q.quad[j + 1]! - p.quad[j + 1]!) ** 2);
  }
  return Math.sqrt(far) / dt;
}
