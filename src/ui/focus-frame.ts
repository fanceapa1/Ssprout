import { composeView, framePose, FULL_REACH_ZOOM, MAX_ZOOM, MIN_ZOOM, type FrameOptions } from '../render/camera';
import { createViewport, WORLD_H, WORLD_W, type Rect } from '../render/viewport';
import { washAt, washDown, washReach } from './session/wash';
import type { LayoutMode } from './shell/layout';

/**
 * Where the growing plant stands in the view: the middle of what the timer and the pale area behind it
 * leave free, and never past what is painted (docs/systems/camera.md › The view during a session). Pure.
 */
export type FocusFrame = Pick<FrameOptions, 'inset' | 'anchorX' | 'anchorY' | 'minZoom' | 'maxZoom'>;

/** the most of the timer's wash that may lie over the plant */
export const CLEAR = 0.15;
/** CSS px that *Done* may need beyond the running timer: a longer first line, and a note (the plant, a planned session) */
export const DONE_ROOM: Record<LayoutMode, { x: number; y: number }> = { desk: { x: 30, y: 56 }, phone: { x: 0, y: 60 }, rail: { x: 0, y: 62 } };
/**
 * How far a phone's view may go below the world, where the painting runs on (ADR 0432): CSS px that are under the
 * dense wash even when the block has settled, and world units above them, where the soft edge lies and colour is left.
 */
export const BELOW = { hidden: 146, seen: 60 };
/** the navigation at the right of a phone on its side */
const RAIL = 72;
/** the plant's share of the free height, and the closest view that is still too far, unless the plant would not fit */
const FILL = 0.46;
const CLOSE = 1.6;

/** The strongest wash over a plant's box on the stage: at its lower left corner, for the timer in the window's. */
export function washOver(mode: LayoutMode, timer: Rect, plant: Rect): number {
  return washAt(washReach(mode), plant.x - timer.x - timer.w, timer.y - plant.y - plant.h);
}

/** The share of a plant's height, from its foot up, that has more than `CLEAR` of the wash over it. */
export function washedFoot(mode: LayoutMode, timer: Rect, plant: Rect): number {
  const steps = 40;
  let n = 0;
  while (n < steps && washOver(mode, timer, { ...plant, h: plant.h * (1 - n / steps) }) > CLEAR + 1e-3) n++;
  return n / steps;
}

/** The part of a plant's box that is on the painting: a tree at its edge is cut there. */
export function painted(box: Rect): Rect {
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  return { x, y, w: Math.min(WORLD_W, box.x + box.w) - x, h: Math.min(WORLD_H, box.y + box.h) - y };
}

/** `text`: the timer's block and text with its buttons shown, in stage px; `box`: the full-grown plant, in world units. */
export function focusFrame(stage: { w: number; h: number }, mode: LayoutMode, text: Rect, box: Rect): FocusFrame {
  const base = createViewport(stage.w, stage.h);
  const room = DONE_ROOM[mode];
  const timer = { x: text.x, y: text.y - room.y, w: text.w + room.x, h: text.h + room.y };
  const reach = washReach(mode);
  const part = painted(box);
  const w = box.w * base.scale;
  const h = box.h * base.scale;
  const end = stage.w - (mode === 'rail' ? RAIL : 0);
  const top = Math.max(80, timer.y - reach.y * washDown(CLEAR));
  const side = mode === 'phone' ? 0 : Math.min(end - 80, timer.x + timer.w + reach.x * washDown(CLEAR));

  const at = (zoom: number, x: number, y: number, bottom = 0): FocusFrame => ({
    anchorX: x / stage.w,
    anchorY: y / (stage.h - bottom),
    minZoom: zoom,
    maxZoom: zoom,
    ...(bottom > 0 ? { inset: { bottom } } : {}),
  });
  /** the plant in the middle of a part of the stage */
  function within(area: Rect, ax: number, ay: number, least = 0): FocusFrame {
    const fit = Math.max(FULL_REACH_ZOOM, Math.min(CLOSE, (area.w * 0.96) / w, (area.h * 0.92) / h));
    const zoom = Math.min(MAX_ZOOM, Math.max(least, fit, Math.min((area.w * FILL * 1.6) / w, (area.h * FILL) / h)));
    return at(zoom, area.x + area.w * ax, area.y + area.h * ay);
  }
  /** how far a frame is from good: wash over its foot (over its upper half: worst), or part of it outside the window or under the navigation */
  function fault(frame: FocusFrame): number {
    const view = composeView(base, framePose(base, box, frame));
    const p = view.worldToScreen(part);
    const plant = { x: p.x, y: p.y, w: part.w * view.scale, h: part.h * view.scale };
    const seen = (from: number, size: number, to: number) => Math.max(0, Math.min(from + size, to) - Math.max(from, 0)) / size;
    const gone = 1 - seen(plant.x, plant.w, end) * seen(plant.y, plant.h, stage.h);
    const foot = washedFoot(mode, timer, plant);
    return foot + (foot > 0.5 ? 1 : 0) + (gone > 0.02 ? gone : 0);
  }

  const whole = { x: 0, y: 0, w: end, h: stage.h };
  const above = { ...whole, h: top };
  const beside = { ...whole, x: side, w: end - side };
  const bottom = stage.h - top;
  // near the painting's lower edge: close enough for the ground under the plant to reach behind the timer
  const ground = Math.min((top * 0.96) / h, (end * 0.96) / w, bottom / Math.max(1, (WORLD_H - box.y - box.h) * base.scale));
  const upright = mode === 'phone' || stage.h > stage.w;
  const ax = upright ? 0.5 : mode === 'rail' ? 0.6 : 0.54;
  /** near the painting's edges: every closeness down to the whole garden and every place, the nearest to the usual view first */
  function* anywhere(): Generator<FocusFrame> {
    const usual = within(upright ? above : beside, 0.5, 0.5).minZoom!;
    const zooms = Array.from({ length: 21 }, (_, i) => MIN_ZOOM + (i * (MAX_ZOOM - MIN_ZOOM)) / 20);
    zooms.sort((a, b) => Math.abs(Math.log(a / usual)) - Math.abs(Math.log(b / usual)));
    for (const zoom of zooms) {
      // a tablet's timer leaves room beside it, a phone's does not
      for (const area of mode === 'phone' ? [above] : upright ? [above, beside] : [beside, above]) {
        for (const x of [0.5, 0.7, 0.3]) for (const y of [0.5, 0.35, 0.65]) yield at(zoom, area.x + area.w * x, area.h * y);
        // as high as it goes
        yield at(zoom, area.x + area.w / 2, 8 + (h * zoom) / 2);
        yield at(zoom, end - 8 - (w * zoom) / 2, area.h / 2);
      }
    }
  }
  /** a phone: some way below the world, as little as will do */
  function* below(): Generator<FocusFrame> {
    const usual = within(above, 0.5, 0.5).minZoom!;
    for (const k of [0.4, 0.7, 1]) {
      for (const zoom of [usual, (usual * 2 + MAX_ZOOM) / 3, (usual + MAX_ZOOM * 2) / 3, MAX_ZOOM, (usual + FULL_REACH_ZOOM) / 2, FULL_REACH_ZOOM]) {
        const scale = base.scale * zoom;
        const shown = Math.max(0, base.visible.y + base.visible.h - WORLD_H) * scale;
        for (const y of [0.5, 0.35]) yield at(zoom, stage.w / 2, top * y, (BELOW.hidden + BELOW.seen * scale) * k - shown);
        yield at(zoom, stage.w / 2, 8 + (h * zoom) / 2, (BELOW.hidden + BELOW.seen * scale) * k - shown);
      }
    }
  }
  function* ways(): Generator<FocusFrame> {
    if (!upright) yield within(whole, ax, 0.5);
    if (!upright) yield within(beside, 0.5, 0.5);
    yield within(above, ax, upright ? 0.54 : 0.5);
    yield within(above, ax, 0.5, ground);
    yield* anywhere();
    if (mode === 'phone') yield* below();
  }
  let best: FocusFrame | null = null;
  let least = Infinity;
  for (const way of ways()) {
    const f = fault(way);
    if (f < least - 1e-6) [best, least] = [way, f];
    if (f <= 0) break;
  }
  return best!;
}
