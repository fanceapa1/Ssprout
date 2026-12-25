import type { Clock } from '../core/clock';
import type { EventBus } from '../core/events';
import type { Store } from '../core/state';
import type { SceneGeometry } from '../scene/geometry';
import type { Scenery } from '../scenery/types';
import type { CameraView } from './camera';
import type { Rect, Viewport } from './viewport';

/**
 * Back → front. `background` and `paper` are cached per resize; the rest redraw every frame.
 * `lights` comes after the light plate: living lights (fireflies) stay paper under the night (ADR 0280).
 */
export type LayerId =
  | 'background'
  | 'underwater'
  | 'waterSurface'
  | 'entities'
  | 'air'
  | 'ambience'
  | 'lighting'
  | 'lights'
  | 'paper';

export const LAYERS: readonly LayerId[] = [
  'background',
  'underwater',
  'waterSurface',
  'entities',
  'air',
  'ambience',
  'lighting',
  'lights',
  'paper',
];

export const CACHED_LAYERS: readonly LayerId[] = ['background', 'paper'];

export interface FrameInfo {
  /** animation time in seconds since the renderer started (does not advance while frozen) */
  t: number;
  /** seconds since the previous frame, clamped (0 for the first frame and renderOnce) */
  dt: number;
  /** epoch ms via Clock */
  now: number;
  /**
   * The world → screen mapping this frame (or this layer) is drawn with: the camera's view, or
   * the overview while the renderer builds its overview cache (ADR 0161). Absent in old tests.
   */
  view?: Viewport;
  /** the world rect this pass redraws, when it is only a part of the view: what lies outside may be left out (ADR 0427) */
  area?: Rect;
}

export interface Drawable {
  /** sort key (base y in world units); lower is drawn first */
  depth: number;
  draw(ctx: CanvasRenderingContext2D, f: FrameInfo): void;
}

export interface System {
  id: string;
  /** without it there is no garden to show: a failed init keeps the last one up (ADR 0429) */
  required?: boolean;
  /** called once and on every resize (not on camera moves); may prerender caches at viewport.scale */
  init?(ctx: SystemContext): void | Promise<void>;
  update?(f: FrameInfo): void;
  /**
   * Whether nothing it draws now moves fast or fades, and no change waits for its next update: while
   * every system is calm the renderer draws every other frame (ADR 0427). Left out: never calm.
   */
  calm?(): boolean;
  /**
   * Asked after `update` of a system that is not calm while the rest of the stage is: a world rect round
   * each of its fast things, where it was last drawn and where it is now, so only those are redrawn
   * between two calm frames (ADR 0427). Null, or left out: the whole stage.
   */
  patch?(): readonly Rect[] | null;
  /** draw directly into a layer (ctx already transformed to world units) */
  draw?(layer: LayerId, ctx: CanvasRenderingContext2D, f: FrameInfo): void;
  /** contribute depth-sorted drawables to the `entities` layer */
  entities?(f: FrameInfo): Drawable[];
  /** a garden switch is over and the garden on view is shown: what was kept to go back to the last one can go */
  arrived?(): void;
  dispose?(): void;
  /** dev: resolves when nothing the last frame lacked is still on its way (a still frame is drawn again after it) */
  settled?(): Promise<void>;
}

export interface SystemContext {
  /** the overview (cover) viewport: size caches from it; the camera zooms on top (ADR 0160) */
  viewport: Viewport;
  /** the live camera: this frame's view and the view to keep detail sharp for (absent in old tests) */
  camera?: CameraView;
  store: Store;
  bus: EventBus;
  clock: Clock;
  /** the garden on view's geometry (`scenery.geometry` when a scenery is set) */
  scene: SceneGeometry;
  /** the scenery on view: init runs again with the new one after `renderer.setScenery` (ADR 0243) */
  scenery?: Scenery;
  /** 0 or absent at home, else a number per visit: init runs again when whose garden it is changes (ADR 0418) */
  visit?: number;
  reducedMotion: boolean;
  /** the system can be drawn from now on, though its init is still under way (a first look, ADR 0426) */
  drawable?(): void;
}
