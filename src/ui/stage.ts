import { h } from './dom';

/**
 * The garden stage: the painting, mounted on the page (ADR 0448). Its place and size are mount.css's: they
 * change with the window and the layout only, never with a panel, a fade or a phone's address bar.
 * - `layer`: what sits on the painting (markers, labels, the plant card, zoom). Positions inside it
 *   are the renderer viewport's CSS pixels (`viewport.worldToScreen`).
 * - `onZoomGesture`: the wheel and the trackpad pinch over the garden, for the camera.
 */
export interface Stage {
  readonly el: HTMLElement;
  readonly layer: HTMLElement;
  readonly canvas: HTMLCanvasElement | null;
  /** wheel and trackpad pinch over the garden; returns an unsubscribe */
  onZoomGesture(fn: (e: WheelEvent) => void): () => void;
  dispose(): void;
}

const GESTURES = ['gesturestart', 'gesturechange', 'gestureend'];

export function createStage(el: HTMLElement, canvas: HTMLCanvasElement | null): Stage {
  const layer = h('div.stage-ui');
  // the painting's edge: the page's paper, torn, over the canvas's straight one
  const edge = h('div.stage-edge', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  el.append(edge, layer);
  const zoom = new Set<(e: WheelEvent) => void>();

  const onWheel = (e: WheelEvent) => {
    if (zoom.size === 0) return;
    // a plain wheel over a control or a card on the painting is that control's
    const pinch = e.ctrlKey || e.metaKey;
    if (!pinch && e.target instanceof Element && e.target.closest('[data-ui]') !== el.closest('[data-ui]')) return;
    e.preventDefault();
    for (const fn of [...zoom]) fn(e);
  };
  el.addEventListener('wheel', onWheel, { passive: false });
  // Safari on iOS zooms the page by its own gesture events
  const onGesture = (e: Event) => e.preventDefault();
  for (const type of GESTURES) el.addEventListener(type, onGesture, { passive: false });

  return {
    el,
    layer,
    canvas,
    onZoomGesture(fn) {
      zoom.add(fn);
      return () => {
        zoom.delete(fn);
      };
    },
    dispose() {
      el.removeEventListener('wheel', onWheel);
      for (const type of GESTURES) el.removeEventListener(type, onGesture);
      layer.remove();
      edge.remove();
    },
  };
}
