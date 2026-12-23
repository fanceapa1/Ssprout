import { describe, expect, it } from 'vitest';
import { createEventBus } from '../core/events';
import { createDefaultState, createStore, reducer } from '../core/state';
import { makeSession, makeUnplaced, T0 } from '../core/testing';
import type { CameraPose } from '../render/camera';
import { createGardenView } from '../render/view-store';
import { createSceneryHost } from './host';
import { getScenery } from './registry';
import type { Scenery } from './types';

function setup() {
  const state = {
    ...createDefaultState(T0),
    session: makeSession({ id: 'pond', slotId: 'meadow-1' }),
    waiting: [makeSession({ id: 'falls', sceneryId: 'waterfall', slotId: 'ledge-1' })],
  };
  const store = createStore(state, reducer);
  const shown: string[] = [];
  const renderer = {
    setScenery: (s: Scenery) => (shown.push(s.id), Promise.resolve()),
    whenReady: () => Promise.resolve(),
  };
  const host = createSceneryHost({ store, renderer, getScenery });
  return { store, shown, host };
}

describe('scenery host (ADR 0243)', () => {
  it('shows the garden state.scenery names', () => {
    const { store, shown, host } = setup();
    store.dispatch({ type: 'scenery/view', id: 'waterfall' });
    expect(shown).toEqual(['waterfall']);
    expect(host.viewed().id).toBe('waterfall');
    store.dispatch({ type: 'scenery/view', id: 'japanese-garden' });
    expect(shown).toEqual(['waterfall', 'japanese-garden']);
  });

  it('brings an active session’s garden into view when it becomes active', () => {
    const { store, shown } = setup();
    store.dispatch({ type: 'session/switch', id: 'falls', now: T0 + 1000 });
    expect(store.get().session?.id).toBe('falls');
    expect(store.get().scenery).toBe('waterfall');
    expect(shown).toEqual(['waterfall']);
  });

  it('does not follow an unplaced session to its garden: it has no seedling to show', () => {
    const { store, shown } = setup();
    store.dispatch({ type: 'state/replace', state: { ...store.get(), waiting: [makeUnplaced({ id: 'lost', sceneryId: 'waterfall', slotId: 'ledge-1' })] } });
    store.dispatch({ type: 'session/switch', id: 'lost', now: T0 + 1000 });
    expect(store.get().session?.id).toBe('lost');
    expect(store.get().scenery).toBe('japanese-garden');
    expect(shown).toEqual([]);
  });
});

describe('scenery host during a visit (ADR 0418)', () => {
  function visiting(pose: CameraPose | null = null) {
    const { store } = setup();
    const view = createGardenView(store, createEventBus());
    const shown: string[] = [];
    let at = pose;
    const camera = {
      state: () => ({ pose: at ?? { zoom: 1, x: 800, y: 500 }, target: null, overview: at === null }) as never,
      glideTo: (p: CameraPose) => void (at = p),
    };
    const renderer = {
      setScenery: (s: Scenery, visit = 0) => (shown.push(`${visit ? 'theirs' : 'mine'}:${s.id}`), (at = null), Promise.resolve()),
      whenReady: () => Promise.resolve(),
      camera,
    };
    const host = createSceneryHost({ store, view, renderer, getScenery });
    const guest = { ...createDefaultState(T0), scenery: 'japanese-garden' as const };
    return { store, view, shown, host, guest, pose: () => at, move: (p: CameraPose) => (at = p) };
  }
  const CLOSE = { zoom: 2, x: 700, y: 600 };

  it('switches for a visit even in the same scenery, follows the visit’s gardens, and comes back', () => {
    const { store, view, shown, host, guest } = visiting();
    const mine = store.get();
    view.visit.enter(guest, 'Mika');
    view.store.dispatch({ type: 'scenery/view', id: 'waterfall' });
    expect(host.viewed().id).toBe('waterfall');
    view.visit.leave();
    expect(shown).toEqual(['theirs:japanese-garden', 'theirs:waterfall', 'mine:japanese-garden']);
    expect(store.get()).toBe(mine);
  });

  it('returns the camera to where it was, whatever happened to it in the visits between', () => {
    const { view, guest, pose, move } = visiting(CLOSE);
    view.visit.enter(guest, 'Mika');
    expect(pose()).toBeNull();
    move({ zoom: 3, x: 200, y: 300 });
    view.visit.enter(guest, 'Noor');
    view.visit.leave();
    expect(pose()).toEqual(CLOSE);
  });

  it('coming home does not take you to your session’s garden when you had looked away from it', () => {
    const { store, view, guest } = visiting();
    store.dispatch({ type: 'scenery/view', id: 'waterfall' }); // the active session grows in the Japanese garden
    const mine = store.get();
    view.visit.enter(guest, 'Mika');
    view.visit.leave();
    expect(store.get()).toBe(mine);
  });

  it('a session that became active at home meanwhile has its garden on view when you come back, at the overview', () => {
    const { store, view, shown, guest, pose } = visiting(CLOSE);
    view.visit.enter(guest, 'Mika');
    store.dispatch({ type: 'session/switch', id: 'falls', now: T0 + 1000 });
    expect(shown).toEqual(['theirs:japanese-garden']);
    view.visit.leave();
    expect(shown).toEqual(['theirs:japanese-garden', 'mine:waterfall']);
    expect(pose()).toBeNull();
  });
});
