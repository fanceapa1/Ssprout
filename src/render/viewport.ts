/**
 * World ↔ screen mapping. The world is a fixed 1600×1000 logical canvas; the screen shows it
 * with "cover" scaling (fills the canvas, crops overflow) centred on a focus point, clamped so
 * we never show outside the world's width. Exception (ADR 0123): a tall portrait screen shows at
 * least `MIN_VISIBLE_W` of the world's width, so phones see the pond's banks and the plants on
 * them. An upright phone rests at `REST_W` of the width (ADR 0444), the painting above the timer,
 * sky running on over it and paper under it. Screen coordinates are CSS pixels.
 */
import { GARDEN_VIEW } from '../scenery/japanese-garden/view';
import type { Pt, Rect } from './points';

export type { Pt, Rect };

export const WORLD_W = 1600;
export const WORLD_H = 1000;
export const MAX_DPR = 2;
/** What stays in view when portrait screens crop the sides: the default scenery's focus (the pond centre). */
export const DEFAULT_FOCUS: Pt = GARDEN_VIEW.focus;
/** Narrowest slice of the world a cover view shows (world units); close views are measured from it. */
export const MIN_VISIBLE_W = 600;
/** How much of the world's width an upright phone shows at rest: 600 to `WORLD_W` (all of it). */
export const REST_W = 1100;
/** CSS px of an upright phone under its top bar, and under the timer and the navigation. */
export const PHONE_BARS = { top: 60, bottom: 226 };
/** World units of sky a phone may show above the world: beyond, the mirrored sky has cut-outs in it. */
export const SKY_ABOVE = 600;

export interface Viewport {
  /** canvas size in CSS pixels */
  readonly cssW: number;
  readonly cssH: number;
  /** device pixel ratio, capped at MAX_DPR */
  readonly dpr: number;
  /** canvas backing-store size in device pixels */
  readonly pixelW: number;
  readonly pixelH: number;
  /** CSS pixels per world unit */
  readonly scale: number;
  /** device pixels per world unit (scale × dpr) — use for cache resolution */
  readonly pixelScale: number;
  /** CSS-pixel position of the world origin */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly focus: Pt;
  /** the part of the world that is visible, in world units */
  readonly visible: Rect;
  worldToScreen(p: Pt): Pt;
  screenToWorld(p: Pt): Pt;
  /** Set ctx's transform so drawing happens in world units on a canvas of pixelW×pixelH. */
  applyTo(ctx: CanvasRenderingContext2D): void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Offset (CSS px) that puts `focus` at the screen centre without leaving the world. */
function axisOffset(screen: number, scaled: number, focus: number, scale: number): number {
  if (scaled <= screen) return (screen - scaled) / 2;
  return clamp(screen / 2 - focus * scale, screen - scaled, 0);
}

/** An upright phone's window (the UI's phone layout, held upright). */
export const uprightPhone = (cssW: number, cssH: number): boolean => cssW < 720 && cssH > cssW;

/** CSS px per world unit of the cover view: what closeness is measured from, on every window. */
export function coverScale(cssW: number, cssH: number): number {
  return Math.min(Math.max(cssW / WORLD_W, cssH / WORLD_H), Math.max(cssW / MIN_VISIBLE_W, cssW / WORLD_W));
}

/** Where the world's top stands on an upright phone: its middle halfway between the bars, if the sky reaches. */
export const phoneTop = (cssH: number, scale: number): number =>
  Math.min((PHONE_BARS.top + cssH - PHONE_BARS.bottom - WORLD_H * scale) / 2, SKY_ABOVE * scale);

export function createViewport(
  cssW: number,
  cssH: number,
  devicePixelRatio = 1,
  focus: Pt = DEFAULT_FOCUS,
): Viewport {
  const w = Math.max(1, cssW);
  const h = Math.max(1, cssH);
  const dpr = clamp(Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1, 1, MAX_DPR);
  const phone = uprightPhone(w, h);
  const scale = phone ? w / REST_W : coverScale(w, h);
  const offsetX = axisOffset(w, WORLD_W * scale, focus.x, scale);
  const offsetY = phone ? phoneTop(h, scale) : axisOffset(h, WORLD_H * scale, focus.y, scale);
  return viewportFrom({ cssW: w, cssH: h, dpr, scale, offsetX, offsetY, focus });
}

/**
 * A viewport from its raw numbers (CSS size, DPR, CSS px per world unit, the world origin's CSS
 * position). `createViewport` derives them by cover scaling; the camera composes zoomed views
 * with the same shape (src/render/camera.ts).
 */
export function viewportFrom(v: { cssW: number; cssH: number; dpr: number; scale: number; offsetX: number; offsetY: number; focus: Pt }): Viewport {
  const { cssW: w, cssH: h, dpr, scale, offsetX, offsetY, focus } = v;
  const pixelScale = scale * dpr;
  return {
    cssW: w,
    cssH: h,
    dpr,
    pixelW: Math.round(w * dpr),
    pixelH: Math.round(h * dpr),
    scale,
    pixelScale,
    offsetX,
    offsetY,
    focus: { ...focus },
    visible: { x: -offsetX / scale, y: -offsetY / scale, w: w / scale, h: h / scale },
    worldToScreen: (p) => ({ x: p.x * scale + offsetX, y: p.y * scale + offsetY }),
    screenToWorld: (p) => ({ x: (p.x - offsetX) / scale, y: (p.y - offsetY) / scale }),
    applyTo(ctx) {
      ctx.setTransform(pixelScale, 0, 0, pixelScale, offsetX * dpr, offsetY * dpr);
    },
  };
}
