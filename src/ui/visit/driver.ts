import type { ApiResult } from '../../account/api';
import type { SceneryId } from '../../core/sceneries';
import type { GardenState, Store } from '../../core/state';
import { readSnapshot, snapshotToState, type VisitSnapshot, type VisitWorld } from '../../core/visit';
import type { Visit } from '../../render/view-store';

/** What the visit UI asks of the engine (docs/research/accounts-ux.md §10). */
export interface VisitDriver {
  load(friendId: string): Promise<ApiResult<VisitSnapshot>>;
  /** resolves once the garden is painted; what is below answers for it at once */
  enter(snapshot: VisitSnapshot, label: string): Promise<void>;
  leave(): Promise<void>;
  /** the gardens they have planted */
  gardens(): Array<{ sceneryId: SceneryId; plants: number }>;
  show(id: SceneryId): Promise<void>;
  /** the garden on view, as the garden systems read it */
  state(): GardenState;
  /** after every change of the garden on view; the engine also ends a visit it cannot paint (ADR 0429) */
  onChange(fn: (visiting: boolean) => void): () => void;
  /** draw it at the overview framing; false when it cannot be drawn now */
  draw(target: HTMLCanvasElement): boolean;
}

export interface EngineDeps {
  /** the client's answer, unread */
  fetch(friendId: string): Promise<ApiResult<{ snapshot: unknown }>>;
  world: VisitWorld;
  /** the view store the garden systems read, and its visits (ADR 0418) */
  view: { store: Store; visit: Visit };
  whenReady(): Promise<void>;
  draw(target: HTMLCanvasElement): boolean;
}

export function createVisitDriver({ fetch, world, view, whenReady, draw }: EngineDeps): VisitDriver {
  let shown: VisitSnapshot | null = null;
  return {
    async load(friendId) {
      const answer = await fetch(friendId);
      if (answer.kind !== 'ok') return answer;
      const value = readSnapshot(answer.value.snapshot, world);
      return value ? { ...answer, value } : { kind: 'unreachable', reason: 'bad-answer', status: answer.status };
    },
    enter(snapshot, label) {
      shown = snapshot;
      view.visit.enter(snapshotToState(snapshot), label);
      return whenReady();
    },
    leave() {
      shown = null;
      view.visit.leave();
      return whenReady();
    },
    gardens: () => (shown?.gardens ?? []).map((g) => ({ sceneryId: g.sceneryId, plants: g.plants.length })),
    show(id) {
      if (view.visit.isVisiting()) view.store.dispatch({ type: 'scenery/view', id });
      return whenReady();
    },
    state: () => view.store.get(),
    onChange: (fn) => view.visit.subscribe(() => fn(view.visit.isVisiting())),
    draw,
  };
}
