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

describe('scenery host › opening (ADR 0429)', () => {
  function slow() {
    const store = createStore(createDefaultState(T0), reducer);
    const switches: Array<{ id: string; finish: (ok?: boolean) => Promise<void> }> = [];
    let broken = false;
    let uncovered = 0;
    const renderer = {
      setScenery(s: Scenery) {
        broken = false;
        let done!: () => void;
        const ready = new Promise<void>((r) => (done = r));
        switches.push({ id: s.id, finish: async (ok = true) => void ((broken = !ok), done(), await new Promise((r) => setTimeout(r))) });
        return ready;
      },
      whenReady: () => Promise.resolve(),
      sceneryFailed: () => broken,
      uncover: () => void uncovered++,
    };
    const host = createSceneryHost({ store, renderer, getScenery });
    const choose = (id: Scenery['id']) => store.dispatch({ type: 'scenery/view', id });
    return { store, host, switches, choose, uncovered: () => uncovered };
  }

  it('is pending from the choice until the garden has painted', async () => {
    const { host, switches, choose } = slow();
    let told = 0;
    host.opening.subscribe(() => told++);
    expect(host.opening.get()).toBeNull();
    choose('coast');
    expect(host.opening.get()).toEqual({ id: 'coast', phase: 'opening' });
    await switches[0]!.finish();
    expect(host.opening.get()).toBeNull();
    expect(told).toBe(2);
  });

  it('follows the second choice: the first one finishing says nothing', async () => {
    const { host, switches, choose } = slow();
    choose('coast');
    choose('oasis');
    await switches[0]!.finish();
    expect(host.opening.get()).toEqual({ id: 'oasis', phase: 'opening' });
    await switches[1]!.finish();
    expect(host.opening.get()).toBeNull();
  });

  it('goes back to the last painted garden when one cannot be painted, and keeps saying so', async () => {
    const { store, host, switches, choose } = slow();
    choose('waterfall');
    await switches[0]!.finish();
    choose('coast');
    choose('oasis');
    await switches[2]!.finish(false);
    expect(store.get().scenery).toBe('waterfall');
    expect(switches.map((s) => s.id)).toEqual(['waterfall', 'coast', 'oasis', 'waterfall']);
    expect(host.opening.get()).toEqual({ id: 'oasis', phase: 'failed' });
    await switches[3]!.finish();
    expect(host.opening.get()).toEqual({ id: 'oasis', phase: 'failed' });
  });

  it('the way back ends though that garden fails too: its old frame is let go', async () => {
    const { host, switches, choose, uncovered } = slow();
    choose('coast');
    await switches[0]!.finish(false);
    expect(host.viewed().id).toBe('japanese-garden');
    expect(uncovered()).toBe(0);
    await switches[1]!.finish(false);
    expect(uncovered()).toBe(1);
  });

  it('a choice made on the way back keeps its cover', async () => {
    const { switches, choose, uncovered } = slow();
    choose('coast');
    await switches[0]!.finish(false);
    choose('oasis');
    await switches[1]!.finish(false);
    expect(uncovered()).toBe(0);
  });

  it('a garden chosen again while another opens, and failing, is uncovered: there is nowhere else to go', async () => {
    const { switches, choose, uncovered } = slow();
    choose('coast');
    choose('japanese-garden');
    await switches[1]!.finish(false);
    expect(switches).toHaveLength(2);
    expect(uncovered()).toBe(1);
  });

  it('leaves a visit that cannot be painted', async () => {
    const { store } = setup();
    const view = createGardenView(store, createEventBus());
    let broken = false;
    let uncovered = 0;
    const renderer = {
      setScenery: () => ((broken = true), Promise.resolve()),
      whenReady: () => Promise.resolve(),
      sceneryFailed: () => broken,
      uncover: () => void uncovered++,
    };
    const host = createSceneryHost({ store, view, renderer, getScenery });
    view.visit.enter(createDefaultState(T0), 'Mika');
    await host.whenReady();
    await new Promise((r) => setTimeout(r));
    expect(view.visit.isVisiting()).toBe(false);
    expect(host.opening.get()?.phase).toBe('failed');
    expect(uncovered).toBe(1);
  });
});

describe('scenery host › after a failed visit (ADR 0429)', () => {
  it('goes back to your garden from then on, not to the visit before it', async () => {
    const { store } = setup();
    const view = createGardenView(store, createEventBus());
    let broken = false;
    const renderer = {
      setScenery: (s: Scenery) => ((broken = s.id === 'coast'), Promise.resolve()),
      whenReady: () => Promise.resolve(),
      sceneryFailed: () => broken,
    };
    createSceneryHost({ store, view, renderer, getScenery });
    const settle = () => new Promise((r) => setTimeout(r));
    view.visit.enter({ ...createDefaultState(T0), scenery: 'waterfall' }, 'Mika');
    await settle();
    view.visit.enter({ ...createDefaultState(T0), scenery: 'coast' }, 'Ren');
    await settle();
    expect(view.visit.isVisiting()).toBe(false);
    store.dispatch({ type: 'scenery/view', id: 'coast' });
    await settle();
    expect(store.get().scenery).toBe('japanese-garden');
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
