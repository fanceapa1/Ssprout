import { h } from '../dom';
import type { PreviewCache, PreviewOptions } from '../previews';

/**
 * Plant pictures that paint as they near the window: a progress panel can hold every plant ever grown.
 * The previews paint in the plant view's worker (ADR 0222), pressed ones on this thread, one per task.
 */
export interface Pictures {
  add(speciesId: string, opts: Omit<PreviewOptions, 'dpr'>): HTMLCanvasElement;
  /** forget the canvases handed out: they are leaving the page */
  reset(): void;
  /** every picture asked for so far is painted, or cannot be */
  settle(): Promise<void>;
}

export function createPictures(previews: Pick<PreviewCache, 'paintReady' | 'whenReady'>, o: { eager?: boolean } = {}): Pictures {
  const waiting = new Map<Element, () => Promise<void>>();
  const painting = new Set<Promise<void>>();
  let round = 0;

  const start = (el: Element): void => {
    const paint = waiting.get(el);
    if (!paint) return;
    waiting.delete(el);
    watcher?.unobserve(el);
    const p = paint().finally(() => painting.delete(p));
    painting.add(p);
  };
  const watcher =
    !o.eager && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((seen) => seen.forEach((e) => e.isIntersecting && start(e.target)), { rootMargin: '160px' })
      : null;

  return {
    add(speciesId, opts) {
      const canvas = h('canvas', { 'aria-hidden': 'true', 'data-picture': 'waiting' });
      const mine = round;
      const sized: PreviewOptions = { ...opts, dpr: Math.min(2, window.devicePixelRatio || 1) };
      waiting.set(canvas, async () => {
        let drawn = false;
        try {
          drawn = previews.paintReady(canvas, speciesId, sized);
          if (!drawn && (await previews.whenReady(speciesId, sized)) && mine === round) drawn = previews.paintReady(canvas, speciesId, sized);
        } catch {
          // an unknown species: its place stays empty
        }
        canvas.dataset.picture = drawn ? 'painted' : 'missing';
      });
      if (watcher) watcher.observe(canvas);
      else start(canvas);
      return canvas;
    },
    reset() {
      round++;
      watcher?.disconnect();
      waiting.clear();
    },
    async settle() {
      while (painting.size) await Promise.all(painting);
    },
  };
}
