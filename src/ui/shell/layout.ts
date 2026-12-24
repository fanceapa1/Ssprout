/** The one layout switch, for CSS and JS alike (docs/research/ui-revamp.md §2). */
export type LayoutMode = 'desk' | 'phone' | 'rail';

/** `rail` is a phone on its side; tablets are `desk` both ways. Sizes are the window's, in CSS px. */
export function layoutModeFor(w: number, h: number): LayoutMode {
  return h < 500 && w >= 560 ? 'rail' : w < 720 ? 'phone' : 'desk';
}

export interface Layout {
  mode(): LayoutMode;
  onChange(fn: (m: LayoutMode) => void): () => void;
  dispose(): void;
}

/** Keeps `data-layout` on the UI root at the window's mode. */
export function createLayout(root: HTMLElement): Layout {
  const listeners = new Set<(m: LayoutMode) => void>();
  const read = (): LayoutMode => layoutModeFor(window.innerWidth, window.innerHeight);
  let mode = read();
  root.dataset.layout = mode;

  const onResize = (): void => {
    const next = read();
    if (next === mode) return;
    mode = next;
    root.dataset.layout = next;
    for (const fn of [...listeners]) fn(next);
  };
  window.addEventListener('resize', onResize);

  return {
    mode: () => mode,
    onChange: (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    dispose() {
      window.removeEventListener('resize', onResize);
      listeners.clear();
    },
  };
}
