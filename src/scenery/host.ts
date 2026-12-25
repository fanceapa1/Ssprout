/**
 * Shows the garden the store says is on view (`state.scenery`) and brings an active session's
 * garden into view when it becomes active (ADR 0243); during a visit, the visited garden, and
 * afterwards yours where you left it (ADR 0418). docs/systems/scenery.md › Switching, Visits.
 */
import type { SceneryId } from '../core/sceneries';
import type { GardenState, Store } from '../core/state';
import type { Camera, CameraPose } from '../render/camera';
import type { GardenView } from '../render/view-store';
import { createOpening, type OpeningSource } from './opening';
import type { Scenery } from './types';

export interface SceneryHost {
  /** the scenery on view (what the renderer shows or is switching to) */
  viewed(): Scenery;
  /** resolves when the garden on view is ready (painted or taken from the paint cache) */
  whenReady(): Promise<void>;
  /** the switch under way, or the one that failed (ADR 0429) */
  opening: OpeningSource;
  dispose(): void;
}

export interface SceneryHostOptions {
  /** the home store: sessions bring their garden here, visit or not */
  store: Store;
  /** what the garden systems read (default: the home store) */
  view?: Pick<GardenView, 'store' | 'visit'>;
  renderer: {
    setScenery(s: Scenery, visit?: number): Promise<void>;
    whenReady(): Promise<void>;
    sceneryFailed?(): boolean;
    uncover?(): void;
    camera?: Pick<Camera, 'state' | 'glideTo'>;
  };
  getScenery(id: SceneryId): Scenery;
}

export function createSceneryHost(opts: SceneryHostOptions): SceneryHost {
  const { store, view, renderer, getScenery } = opts;
  const shown = view?.store ?? store;
  let visit = 0;
  let viewed = getScenery(shown.get().scenery);
  let ready: Promise<void> = renderer.whenReady();
  /** where the camera was in your garden when the visit began (null: the overview) */
  let left: { scenery: SceneryId; pose: CameraPose | null } | null = null;
  /** a home state about to be followed by its session's garden: not worth showing */
  let passing: GardenState | null = null;
  const opening = createOpening();
  /** the last garden that painted: where a failed switch goes back to */
  let good = { id: viewed.id, visit };
  let goingBack = false;
  const goBack = () => {
    goingBack = true;
    // never write a visited garden's id into yours
    if (good.visit === visit) shown.dispatch({ type: 'scenery/view', id: good.id });
    else if (visit !== 0) view?.visit.leave();
    goingBack = false;
    good = { id: viewed.id, visit };
    // the way back always ends: what cannot be loaded there is left out
    const back = ready;
    void back.then(() => void (ready === back && renderer.uncover?.()));
  };

  const show = (state: GardenState) => {
    const next = getScenery(state.scenery);
    const whose = view?.visit.id() ?? 0;
    if (next.id === viewed.id && whose === visit) return;
    const cam = renderer.camera;
    if (visit === 0 && whose !== 0 && cam) {
      const s = cam.state();
      left = { scenery: viewed.id, pose: s.target ?? (s.overview ? null : s.pose) };
    }
    const back = visit !== 0 && whose === 0 ? left : null;
    visit = whose;
    viewed = next;
    ready = renderer.setScenery(next, whose);
    if (!goingBack) {
      const painted = ready.then(() => !renderer.sceneryFailed?.());
      opening.follow(next.id, painted, (ok) => (ok ? void (good = { id: next.id, visit: whose }) : goBack()));
    }
    if (whose === 0) left = null;
    if (back?.pose && back.scenery === next.id) cam?.glideTo(back.pose, { animate: false });
  };

  const offHome = store.subscribe((next, prev) => {
    // an active session from another garden brings its garden with it (applied before its glide)
    const s = next.session;
    if (s && !s.unplaced && s.id !== prev.session?.id && s.sceneryId !== next.scenery) {
      passing = next;
      store.dispatch({ type: 'scenery/view', id: s.sceneryId });
    }
  });
  const offView = shown.subscribe((next) => {
    if (next !== passing) show(next);
    passing = null;
  });
  show(shown.get());

  return {
    viewed: () => viewed,
    whenReady: () => ready,
    opening,
    dispose() {
      offHome();
      offView();
    },
  };
}
