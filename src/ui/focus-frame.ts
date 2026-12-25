import { coverZoom, FULL_REACH_ZOOM, maxZoomOf, type FrameOptions } from '../render/camera';
import { createViewport, type Rect } from '../render/viewport';

/**
 * How the growing plant is framed in focus: in the middle of the painting, close, and whole
 * (docs/systems/camera.md › The view during a session). Nothing lies over the painting, so all of it counts. Pure.
 */
export type FocusFrame = Required<Pick<FrameOptions, 'anchorX' | 'anchorY' | 'minZoom' | 'maxZoom'>>;

/** the plant's share of the painting's height, and the closest view that is still too far, unless the plant would not fit */
const FILL = 0.46;
const CLOSE = 1.6;

/** `box`: the full-grown plant, in world units */
export function focusFrame(mount: { w: number; h: number }, box: Rect): FocusFrame {
  const base = createViewport(mount.w, mount.h);
  // closeness is measured from the cover view, however far out a phone rests
  const near = coverZoom(base);
  const w = box.w * base.scale;
  const h = box.h * base.scale;
  const least = Math.max(FULL_REACH_ZOOM * near, Math.min(CLOSE * near, (mount.w * 0.96) / w, (mount.h * 0.92) / h));
  const zoom = Math.min(maxZoomOf(base), Math.max(least, Math.min((mount.w * FILL * 1.6) / w, (mount.h * FILL) / h)));
  return { anchorX: 0.5, anchorY: 0.54, minZoom: zoom, maxZoom: zoom };
}
