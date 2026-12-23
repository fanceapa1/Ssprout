/**
 * What the garden systems read (ADR 0418, docs/systems/scenery.md › Visits): the home store
 * normally, someone else's garden during a visit. Your own store never learns of the visit.
 */
import type { EventBus, EventName, Handler } from '../core/events';
import { createStore, type Action, type GardenState, type Listener, type Store } from '../core/state';

export interface Visit {
  /** Show `state` in place of your garden (from another visit too); `state` is never changed. */
  enter(state: GardenState, label: string): void;
  /** Back to your garden; nothing happens when you are home. */
  leave(): void;
  isVisiting(): boolean;
  /** whose garden it is and what it shows now, or null at home */
  current(): { label: string; state: GardenState } | null;
  /** 0 at home, else a number of its own for every `enter` */
  id(): number;
  /** called after `enter`, `leave` and a change of garden inside the visit */
  subscribe(fn: () => void): () => void;
}

export interface GardenView {
  /** during a visit only `scenery/view` does anything, and only to the visit */
  store: Store;
  /** silent both ways during a visit */
  bus: EventBus;
  visit: Visit;
}

/** A visit can only change which of its gardens is on view. */
const visitReducer = (s: GardenState, a: Action): GardenState => (a.type === 'scenery/view' && a.id !== s.scenery ? { ...s, scenery: a.id } : s);

export function createGardenView(home: Store, bus: EventBus): GardenView {
  let guest: { id: number; label: string; store: Store } | null = null;
  let visits = 0;
  const listeners = new Set<{ fn: Listener<GardenState, Action> }>();
  const watchers = new Set<() => void>();

  const tell = (next: GardenState, prev: GardenState, action: Action) => {
    for (const l of [...listeners]) l.fn(next, prev, action);
    for (const fn of [...watchers]) fn();
  };
  const swap = (to: typeof guest) => {
    const prev = store.get();
    guest = to;
    const next = store.get();
    tell(next, prev, { type: 'state/replace', state: next });
  };

  const store: Store = {
    get: () => (guest ? guest.store.get() : home.get()),
    dispatch: (action) => (guest ? guest.store : home).dispatch(action),
    subscribe(fn) {
      const l = { fn };
      listeners.add(l);
      // its own place among the home listeners: the order at home is as without a view store
      const off = home.subscribe((next, prev, action) => {
        if (!guest) fn(next, prev, action);
      });
      return () => {
        listeners.delete(l);
        off();
      };
    },
  };

  const wrapped = new WeakMap<object, unknown>();
  const atHome = <K extends EventName>(fn: Handler<K>): Handler<K> => {
    let w = wrapped.get(fn) as Handler<K> | undefined;
    if (!w) wrapped.set(fn, (w = (payload) => void (guest || fn(payload))));
    return w;
  };
  const viewBus: EventBus = {
    on: (name, fn) => bus.on(name, atHome(fn)),
    once(name, fn) {
      const off = viewBus.on(name, (payload) => {
        off();
        fn(payload);
      });
      return off;
    },
    off: (name, fn) => bus.off(name, atHome(fn)),
    emit: (name, payload) => void (guest || bus.emit(name, payload)),
    clear: () => bus.clear(),
  };

  return {
    store,
    bus: viewBus,
    visit: {
      enter: (state, label) => swap({ id: ++visits, label, store: createStore(state, visitReducer, tell) }),
      leave() {
        if (guest) swap(null);
      },
      isVisiting: () => guest !== null,
      current: () => guest && { label: guest.label, state: guest.store.get() },
      id: () => guest?.id ?? 0,
      subscribe(fn) {
        watchers.add(fn);
        return () => {
          watchers.delete(fn);
        };
      },
    },
  };
}
