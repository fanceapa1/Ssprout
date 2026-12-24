/**
 * Foreground sprites for the `entities` layer: boulders and grass tufts that plants may stand
 * behind. Each is painted once (per paint scale) onto its own transparent canvas and drawn
 * every frame at its world box, depth-sorted by base y.
 */
import { createRng } from '../core/rng';
import { createPainter, makeCanvas, type AnyCanvas, type Quality } from '../paint';
import type { Rect } from '../render/viewport';
import type { Rock } from './geometry';
import type { TuftSpec } from './layout';
import { TUFT_DRY, tuftInto } from './paint-garden-ground';
import { rockBox, tuftBox } from './sprite-boxes';

export interface Sprite {
  id: string;
  /** world box the canvas covers */
  box: Rect;
  /** sort key: base y */
  depth: number;
  canvas: AnyCanvas;
}

export { rockBox, tuftBox };

function spriteCanvas(box: Rect, scale: number, seed: number | string, quality: Quality) {
  const canvas = makeCanvas(box.w * scale, box.h * scale);
  const p = createPainter(canvas, { seed, quality });
  p.ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  return { canvas, p };
}

/** How a scenery paints its boulders: the world box a rock's sprite covers, and its painter. */
export interface RockSprites {
  box(r: Rock): Rect;
  paint(r: Rock, seed: number, scale: number, quality: Quality): Generator<void, Sprite, undefined>;
}

/** A foreground grass tuft. */
export function paintTuftSprite(t: TuftSpec, index: number, seed: number, scale: number, quality: Quality = 'normal'): Sprite {
  const box = tuftBox(t);
  const id = `tuft-${index}`;
  const { canvas, p } = spriteCanvas(box, scale, `${seed}:${id}`, quality);
  const rng = createRng(`${seed}:${id}`);
  const L = p.layer(box);
  tuftInto(L, t, rng);
  L.dry(TUFT_DRY);
  return { id, box, depth: t.y, canvas };
}
