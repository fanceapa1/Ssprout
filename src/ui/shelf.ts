import type { PlantFrame } from '../plants/view';

/**
 * Plants standing on a drawn line (docs/systems/ui.md › Starting a session): each as wide as it is
 * painted, and as tall beside the others of its shelf as it grows in the garden.
 */

/** A little of a plant may hang below the line it stands on: front leaves, fallen petals. */
const HANG = 0.08;
/** A picture is enlarged no more than this over the size it was painted at. */
const SHARP = 1.2;
/** Its longer side is at least this many px, however small it grows. */
const LEAST = 40;
/** Room for the brush ring round the plant. */
const RING = { x: 20, y: 12 };

/** The line a plant stands on, in the px of its canvas. */
export const groundOf = (f: PlantFrame, hang = HANG): number => Math.min(f.bottom, Math.max(f.baseY, f.bottom - hang * (f.bottom - f.top)));

const widthOf = (f: PlantFrame): number => (f.right - f.left) / f.scale;
/** From the line to its top, in units of the garden. */
export const heightOf = (f: PlantFrame): number => (groundOf(f) - f.top) / f.scale;

/** CSS px per unit of the garden, the same for a whole shelf, so that all of it fits `room`. */
export function shelfScale(plants: readonly PlantFrame[], room: { w: number; h: number }): number {
  return Math.min(...plants.map((f) => Math.min(room.h / heightOf(f), room.w / widthOf(f))));
}

/** The shelf's scale, or a little more for a plant too small to be seen by it; never a blurred one. */
export function plantScale(f: PlantFrame, shelf: number, dpr: number): number {
  return Math.min((f.scale / dpr) * SHARP, Math.max(shelf, LEAST / Math.max(widthOf(f), heightOf(f))));
}

/** A plant's place before it is painted: most of its box, on the waiting plot. */
export function guessFrame(size: { w: number; h: number } | undefined, W: number, H: number): PlantFrame {
  const w = (size?.w ?? 100) * 0.75;
  const h = (size?.h ?? 100) * 0.75;
  const scale = Math.min((W * 0.86) / w, (H * 0.86) / h);
  const bottom = H * 0.97;
  return { left: (W - w * scale) / 2, right: (W + w * scale) / 2, top: bottom - h * scale, bottom, baseY: bottom, scale };
}

/** Lay `canvas` in `box` so that the plant stands on the box's lower edge; returns the box's width. */
export function standIn(box: HTMLElement, canvas: HTMLCanvasElement, f: PlantFrame, scale: number, hang = HANG): number {
  const k = scale / f.scale;
  const ground = groundOf(f, hang);
  const width = Math.ceil((f.right - f.left) * k) + RING.x;
  const px = (v: number): string => `${Math.round(v * 100) / 100}px`;
  Object.assign(box.style, { width: px(width), height: px(Math.ceil((ground - f.top) * k) + RING.y) });
  Object.assign(canvas.style, {
    width: px(canvas.width * k),
    height: px(canvas.height * k),
    left: px(width / 2 - ((f.left + f.right) / 2) * k),
    bottom: px((ground - canvas.height) * k),
  });
  return width;
}
