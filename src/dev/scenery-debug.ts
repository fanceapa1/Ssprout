import type { SceneryId } from '../core/sceneries';
import type { GardenState, Store } from '../core/state';
import type { GardenView } from '../render/view-store';
import type { SceneryHost } from '../scenery/host';
import type { Scenery } from '../scenery/types';
import { extendDebug } from './debug';

declare module './debug' {
  interface SproutDebug {
    /** The garden on view and the sceneries these URL flags offer (both, since S17). */
    scenery(): { viewed: SceneryId; available: SceneryId[]; fade: number };
    /** Show another garden (as `scenery/view`); resolves once it is ready. Rejects an unavailable id. */
    showScenery(id: SceneryId): Promise<void>;
    /** Draw the garden on view as its card shows it, before the torn edge; false while it cannot be drawn. */
    drawGarden(target: HTMLCanvasElement): boolean;
    /** Someone else's garden in place of yours, in memory only (ADR 0418). */
    visit: {
      /** show `state`; resolves once it is ready (as `leave` and `view`) */
      enter(state: GardenState, label?: string): Promise<void>;
      leave(): Promise<void>;
      /** another garden of the visited person's */
      view(id: SceneryId): Promise<void>;
      current(): { label: string; state: GardenState } | null;
    };
  }
}

/** `?dev` hooks for switching sceneries (ADR 0243). */
export function installSceneryDebug(deps: { store: Store; view: GardenView; host: SceneryHost; available: readonly Scenery[]; fade: () => number; draw: (target: HTMLCanvasElement) => boolean }): void {
  extendDebug({
    scenery: () => ({ viewed: deps.host.viewed().id, available: deps.available.map((s) => s.id), fade: deps.fade() }),
    showScenery: async (id: SceneryId) => {
      if (!deps.available.some((s) => s.id === id)) throw new Error(`scenery "${id}" is not available`);
      deps.store.dispatch({ type: 'scenery/view', id });
      await deps.host.whenReady();
    },
    drawGarden: (target: HTMLCanvasElement) => deps.draw(target),
    visit: {
      enter(state: GardenState, label = 'A garden') {
        deps.view.visit.enter(state, label);
        return deps.host.whenReady();
      },
      leave() {
        deps.view.visit.leave();
        return deps.host.whenReady();
      },
      view(id: SceneryId) {
        if (deps.view.visit.isVisiting()) deps.view.store.dispatch({ type: 'scenery/view', id });
        return deps.host.whenReady();
      },
      current: () => deps.view.visit.current(),
    },
  });
}
