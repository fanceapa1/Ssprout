/** The garden being opened, as the scenery host reports it (ADR 0429, docs/systems/scenery.md). */
import type { SceneryId } from '../core/sceneries';

export interface Opening {
  id: SceneryId;
  /** `offline` and `failed`: it could not be painted; the garden before it is back */
  phase: 'opening' | 'offline' | 'failed';
}

export interface OpeningSource {
  get(): Opening | null;
  subscribe(fn: () => void): () => void;
}

export function createOpening() {
  let value: Opening | null = null;
  let latest = 0;
  const listeners = new Set<() => void>();
  const set = (next: Opening | null) => {
    value = next;
    for (const fn of [...listeners]) fn();
  };
  return {
    get: () => value,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    /** A switch to `id` began; `end` is told how it went unless another one began meanwhile. */
    follow(id: SceneryId, painted: Promise<boolean>, end: (ok: boolean) => void): void {
      const n = ++latest;
      set({ id, phase: 'opening' });
      void painted.then((ok) => {
        if (n !== latest) return;
        end(ok);
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        set(ok ? null : { id, phase: offline ? 'offline' : 'failed' });
      });
    },
  };
}
