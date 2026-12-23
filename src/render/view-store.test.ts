import { describe, expect, it, vi } from 'vitest';
import { createManualClock } from '../core/clock';
import { createSessionController, type Ticker } from '../core/controller';
import { createEventBus } from '../core/events';
import { createSaver, type StorageLike } from '../core/persistence';
import { createDefaultState, createReducer, createStore, type GardenState } from '../core/state';
import { snapshotToState, visitSnapshot } from '../core/visit';
import { makePlant, makeSession, MIN, T0 } from '../core/testing';
import { getSpecies, allSpecies } from '../plants/registry';
import { gardenScene } from '../scene/geometry';
import { createGardenView } from './view-store';

const theirs = (over: Partial<GardenState> = {}): GardenState => ({
  ...createDefaultState(T0),
  scenery: 'waterfall',
  plants: [makePlant({ id: 'theirs-1', sceneryId: 'waterfall', slotId: 'ledge-1' }), makePlant({ id: 'theirs-2' })],
  ...over,
});

/** A home with a session under way, saved like the app's. */
function home() {
  const saved: string[] = [];
  const storage: StorageLike = { getItem: () => null, setItem: (_k, v) => void saved.push(v) };
  const saver = createSaver(storage);
  const clock = createManualClock(T0);
  const bus = createEventBus();
  const reducer = createReducer({ getSpecies, getSlot: (_g, id) => gardenScene.slots.find((s) => s.id === id) });
  const store = createStore({ ...createDefaultState(T0), plants: [makePlant({ slotId: 'meadow-2' })], session: makeSession() }, reducer, (next) => saver.schedule(next));
  let tick = () => {};
  const ticker: Ticker = { start: (fn) => ((tick = fn), () => (tick = () => {})) };
  createSessionController({ store, clock, bus, species: allSpecies(), slots: gardenScene.slots, ticker });
  return { saved, saver, clock, bus, store, tick: () => tick(), view: createGardenView(store, bus) };
}

describe('the garden view (ADR 0418)', () => {
  it('is the home store while you are home', () => {
    const { store, view } = home();
    const seen: string[] = [];
    view.store.subscribe((next, prev, action) => seen.push(`${prev.scenery}>${next.scenery}:${action.type}`));
    expect(view.store.get()).toBe(store.get());
    view.store.dispatch({ type: 'scenery/view', id: 'waterfall' });
    expect(store.get().scenery).toBe('waterfall');
    expect(seen).toEqual(['japanese-garden>waterfall:scenery/view']);
    expect(view.visit.isVisiting()).toBe(false);
    expect(view.visit.current()).toBeNull();
    expect(view.visit.id()).toBe(0);
  });

  it('shows the visited garden and changes nothing but which of its gardens is on view', () => {
    const { store, view } = home();
    const mine = store.get();
    const guest = theirs();
    const before = JSON.stringify(guest);
    const seen: string[] = [];
    view.store.subscribe((next) => seen.push(next.plants.map((p) => p.id).join()));
    view.visit.enter(guest, 'Mika');
    expect(view.store.get()).toBe(guest);
    expect(view.visit.current()).toEqual({ label: 'Mika', state: guest });
    for (const action of [
      { type: 'state/reset', now: T0 },
      { type: 'fauna/seen', id: 'koi-1' },
      { type: 'session/complete', now: T0 + 99 * MIN },
      { type: 'settings/update', patch: { muted: true } },
    ] as const) view.store.dispatch(action);
    expect(view.store.get()).toBe(guest);
    view.store.dispatch({ type: 'scenery/view', id: 'japanese-garden' });
    expect(view.store.get()).toEqual({ ...guest, scenery: 'japanese-garden' });
    expect(JSON.stringify(guest)).toBe(before);
    expect(store.get()).toBe(mine);
    view.visit.leave();
    expect(view.store.get()).toBe(mine);
    expect(seen).toEqual(['theirs-1,theirs-2', 'theirs-1,theirs-2', 'p1']);
  });

  it('shows the server’s snapshot: finished plants, no session, no task names (ADR 0417)', () => {
    const { store, view } = home();
    view.visit.enter(snapshotToState(visitSnapshot(theirs())), 'Mika');
    const { plants, session, waiting, log } = view.store.get();
    expect(plants.map((p) => `${p.sceneryId}/${p.slotId}`).sort()).toEqual(['japanese-garden/meadow-1', 'waterfall/ledge-1']);
    expect([session, waiting, log, plants.map((p) => p.taskName)]).toEqual([null, [], [], ['', '']]);
    view.visit.leave();
    expect(view.store.get()).toBe(store.get());
  });

  it('keeps home changes from the garden systems until you are back', () => {
    const { store, view } = home();
    const seen = vi.fn();
    view.store.subscribe(seen);
    view.visit.enter(theirs(), 'Mika');
    seen.mockClear();
    store.dispatch({ type: 'session/pause', now: T0 + MIN });
    expect(seen).not.toHaveBeenCalled();
    view.visit.leave();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0]![0].session.pausedAt).toBe(T0 + MIN);
  });

  it('silences the bus for the garden systems, both ways, and only for them', () => {
    const { bus, view } = home();
    const garden = vi.fn();
    const once = vi.fn();
    const timer = vi.fn();
    const arrived = vi.fn();
    view.bus.on('session:water', garden);
    view.bus.once('session:water', once);
    bus.on('session:water', timer);
    bus.on('fauna:arrived', arrived);
    const water = { blockIndex: 0, sessionId: 's1', auto: true };
    view.visit.enter(theirs(), 'Mika');
    bus.emit('session:water', water);
    view.bus.emit('fauna:arrived', { id: 'koi-1', sceneryId: 'japanese-garden' });
    expect([garden, once, timer, arrived].map((f) => f.mock.calls.length)).toEqual([0, 0, 1, 0]);
    view.visit.leave();
    bus.emit('session:water', water);
    bus.emit('session:water', water);
    expect([garden, once, timer].map((f) => f.mock.calls.length)).toEqual([2, 1, 3]);
    view.bus.off('session:water', garden);
    bus.emit('session:water', water);
    expect(garden).toHaveBeenCalledTimes(2);
  });

  it('a session completing at home during a visit leaves the same document, byte for byte, as without the visit', () => {
    const run = (visiting: boolean) => {
      const h = home();
      const completed = vi.fn();
      h.bus.on('session:complete', completed);
      if (visiting) h.view.visit.enter(theirs(), 'Mika');
      h.clock.advance(10 * MIN);
      h.tick();
      if (visiting) h.view.store.dispatch({ type: 'scenery/view', id: 'japanese-garden' });
      h.clock.advance(20 * MIN);
      h.tick();
      expect(completed).toHaveBeenCalledTimes(1);
      if (visiting) h.view.visit.leave();
      h.saver.flush();
      return h.saved.at(-1)!;
    };
    const plain = run(false);
    expect(JSON.parse(plain).session).toBeNull();
    expect(plain).toContain('"id":"s1"');
    expect(run(true)).toBe(plain);
  });

  it('saves nothing and tells the home listeners (the sync engine) nothing', () => {
    const { store, saver, saved, view } = home();
    const sync = vi.fn();
    store.subscribe(sync);
    view.visit.enter(theirs(), 'Mika');
    view.store.dispatch({ type: 'scenery/view', id: 'oasis' });
    view.visit.enter(theirs({ scenery: 'oasis' }), 'Noor');
    view.visit.leave();
    saver.flush();
    expect(sync).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
  });

  it('goes from one visit to the next, tells its watchers, and leaving twice is harmless', () => {
    const { view } = home();
    const log: Array<string | undefined> = [];
    const off = view.visit.subscribe(() => log.push(view.visit.current()?.label));
    view.visit.leave();
    view.visit.enter(theirs(), 'Mika');
    const first = view.visit.id();
    view.visit.enter(theirs(), 'Noor');
    expect(view.visit.id()).not.toBe(first);
    view.visit.leave();
    view.visit.leave();
    expect(log).toEqual(['Mika', 'Noor', undefined]);
    off();
    view.visit.enter(theirs(), 'Mika');
    expect(log).toHaveLength(3);
  });

  it('keeps no home listener per visit, and lets go of an unsubscribed one', () => {
    const { store, bus } = home();
    let live = 0;
    const counted = { ...store, subscribe: (fn: Parameters<typeof store.subscribe>[0]) => (live++, ((off) => () => (live--, off()))(store.subscribe(fn))) };
    const view = createGardenView(counted, bus);
    const seen = vi.fn();
    const off = view.store.subscribe(seen);
    for (let i = 0; i < 20; i++) {
      view.visit.enter(theirs(), 'Mika');
      view.visit.leave();
    }
    expect(live).toBe(1);
    expect(seen).toHaveBeenCalledTimes(40);
    off();
    view.visit.enter(theirs(), 'Mika');
    expect(live).toBe(0);
    expect(seen).toHaveBeenCalledTimes(40);
  });
});
