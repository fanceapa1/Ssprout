import type { SpeedClock } from '../core/clock';
import type { Pt, Viewport } from '../render/viewport';
import { loadPainters, getSpecies } from '../plants/registry';
import { contentBounds } from '../plants/sprites';
import { drawPlantView, type PlantViewOptions } from '../plants/view';
import type { Slot } from '../scene/geometry';
import type { UI, UIState, WidgetIntegration } from '../ui';
import { createPreviewCache, type PreviewCache } from '../ui/previews';
import { extendDebug } from './debug';
import { msUntilLocalTime } from './local-time';

/** UI additions to `window.sprout` (docs/systems/ui.md › Debug API). */
declare module './debug' {
  interface SproutDebug {
    /** the pre-paint of the gardens not on view (ADR 0339) */
    gardens: {
      prepaint(): { state: string; reason: string | null };
      /** resolves once every garden not on view is in the paint cache (or the pre-paint was skipped) */
      prepaintReady(): Promise<void>;
    };
    ui: {
      /** what the UI is showing right now */
      state(): UIState;
      /** re-render from the current status (the controller ticks only once a second) */
      refresh(): void;
      /** multiply every UI delay (idle fade, quiet line); 0 = immediate */
      setTimeScale(scale: number): void;
      /** placement markers as the renderer would see them */
      placement(): ReturnType<UI['placement']['current']>;
      /** where each Gardens card's thumbnail comes from: live, stored, painted or waiting (ADR 0285) */
      gardenThumbs(): Array<{ id: string; source: string }>;
      /** resolves once the garden on view has its live thumbnail and every other garden one too */
      gardenThumbsReady(): Promise<void>;
      /** show the finished-plant label for the plant at a world point; returns its text */
      showPlantLabel(world: Pt): string | null;
      /**
       * Where a slot is in the browser window (client CSS pixels, for real pointer hovers and taps
       * in tests): the stage's offset included.
       */
      slotScreen(slotId: string): Pt | null;
      /** the open panel with its views, and every panel */
      panels(): { open: ReturnType<UI['panels']['current']>; list: ReturnType<UI['panels']['list']> };
      /** open a panel as its button would; resolves once it is mounted and still */
      openPanel(id: string): Promise<void>;
      closePanel(): Promise<void>;
      /** resolves once the garden has painted, the open panel is mounted and still, and the fonts are in */
      panelReady(): Promise<void>;
      /**
       * The fade of the controls. `'shown'` holds them, `'faded'` fades them now, `'auto'` gives the fade
       * back to the app. Returns what they are.
       */
      quiet(state?: 'shown' | 'faded' | 'auto'): 'shown' | 'faded';
      layout(): ReturnType<UI['layout']['mode']>;
      /**
       * Resolves once every card on the planting sheet shows its species preview (ADR 0222): the
       * sheet opens at once and its previews fill in as they land. Await it before reading them.
       */
      previewsReady(): Promise<void>;
      /** Paint a plant's picture as the UI does and measure how it sits in its frame (ADR 0445). */
      pictureFit(o: PictureFitOptions): Promise<PictureFit | null>;
      /** the stage's zoom hook (wheel, pinch over the garden), for the camera and tests */
      onZoomGesture(fn: (e: WheelEvent) => void): () => void;
      /** the fake widget (only with `?widget=fake`) */
      widget: { readonly opened: number; isOpen(): boolean; close(): void } | null;
    };
    /** Jump the dev clock forward by `ms` (e.g. into a break or a long pause) and refresh the UI. */
    advance(ms: number): void;
    /**
     * Pin the time of day: jump the dev clock forward to the next local `HH:MM` (later today, else
     * tomorrow; the clock never goes back) and refresh the UI. Returns the new time (epoch ms).
     */
    advanceTo(hhmm: string): number;
  }
}

export interface PictureFitOptions {
  speciesId: string;
  seed: number | string;
  /** canvas pixels */
  width: number;
  height: number;
  growth?: number;
  framing?: PlantViewOptions['framing'];
  pressed?: boolean;
}

/** The bare share of the frame on each side of what is painted, and the picture itself. */
export interface PictureFit {
  left: number;
  top: number;
  right: number;
  bottom: number;
  canvas: HTMLCanvasElement;
}

let pictures: PreviewCache | null = null;

async function pictureFit(o: PictureFitOptions): Promise<PictureFit | null> {
  const canvas = Object.assign(document.createElement('canvas'), { width: o.width, height: o.height });
  if (typeof o.seed === 'string' || o.pressed) {
    pictures ??= createPreviewCache(getSpecies);
    const opts = { w: o.width, h: o.height, seed: o.seed, growth: o.growth, pressed: o.pressed };
    await loadPainters([o.speciesId]);
    if (!(await pictures.whenReady(o.speciesId, opts)) || !pictures.paintReady(canvas, o.speciesId, opts)) return null;
  } else {
    const view = { speciesId: o.speciesId, seed: o.seed, growth: o.growth ?? 1, framing: o.framing, watering: null };
    for (let r = drawPlantView(canvas, view); r.state !== 'drawn'; r = drawPlantView(canvas, view)) if (r.state === 'unknown' || !(await r.ready)) return null;
  }
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, o.width, o.height);
  const b = contentBounds(data, o.width, o.height);
  return b && { left: b.left, top: b.top, right: 1 - b.right, bottom: 1 - b.bottom, canvas };
}

export interface FakeWidget extends WidgetIntegration {
  opened: number;
  close(): void;
}

/** `?dev&widget=fake`: a stand-in floating-timer integration so the menu button can be tested. */
export function createFakeWidget(): FakeWidget {
  let open = false;
  const listeners = new Set<() => void>();
  const w: FakeWidget = {
    supported: true,
    opened: 0,
    open() {
      open = true;
      w.opened++;
      for (const fn of listeners) fn();
    },
    isOpen: () => open,
    close() {
      open = false;
      for (const fn of listeners) fn();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
  return w;
}

export interface UiDebugDeps {
  ui: UI;
  clock: SpeedClock;
  widget: FakeWidget | null;
  viewport(): Viewport;
  /** the viewed garden's slots */
  slots(): readonly Slot[];
}

export function installUiDebug({ ui, clock, widget, viewport, slots }: UiDebugDeps): void {
  let hold: (() => void) | null = null;
  const panelReady = async (): Promise<void> => {
    await ui.panels.ready();
    await document.fonts?.ready;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
  };
  extendDebug({
    gardens: {
      prepaint: () => ui.gardens?.prepaint() ?? { state: 'waiting', reason: null },
      prepaintReady: () => ui.gardens?.prepaintReady() ?? Promise.resolve(),
    },
    ui: {
      state: () => ui.state(),
      refresh: () => ui.refresh(),
      setTimeScale: (s: number) => ui.setTimeScale(s),
      placement: () => ui.placement.current(),
      gardenThumbs: () => ui.gardens?.thumbs() ?? [],
      gardenThumbsReady: () => ui.gardens?.settle() ?? Promise.resolve(),
      showPlantLabel: (p: Pt) => ui.showPlantLabel(p),
      slotScreen(id: string) {
        const s = slots().find((x) => x.id === id);
        if (!s) return null;
        const p = viewport().worldToScreen(s);
        const r = ui.stage.el.querySelector('canvas')?.getBoundingClientRect() ?? ui.stage.el.getBoundingClientRect();
        return { x: p.x + r.left, y: p.y + r.top };
      },
      panels: () => ({ open: ui.panels.current(), list: ui.panels.list() }),
      async openPanel(id: string) {
        ui.panels.open(id);
        await panelReady();
      },
      async closePanel() {
        ui.panels.close();
        await panelReady();
      },
      panelReady,
      quiet(state?: 'shown' | 'faded' | 'auto') {
        if (state === 'shown') hold ??= ui.quiet.hold('dev');
        else if (state) {
          hold?.();
          hold = null;
          if (state === 'faded') ui.quiet.settle();
        }
        return ui.quiet.state();
      },
      layout: () => ui.layout.mode(),
      previewsReady: () => ui.previewsReady(),
      pictureFit,
      onZoomGesture: (fn: (e: WheelEvent) => void) => ui.stage.onZoomGesture(fn),
      widget: widget
        ? {
            get opened() {
              return widget.opened;
            },
            isOpen: () => widget.isOpen(),
            close: () => widget.close(),
          }
        : null,
    },
    advance(ms: number) {
      clock.advance(ms);
      ui.refresh();
    },
    advanceTo(hhmm: string) {
      clock.advance(msUntilLocalTime(clock.now(), hhmm));
      ui.refresh();
      return clock.now();
    },
  });
}
