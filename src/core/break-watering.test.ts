import { describe, expect, it } from 'vitest';
import { EVERYWHERE } from '../plants/biomes';
import type { SpeciesDef } from '../plants/types';
import type { Slot } from '../scene/geometry';
import { createManualClock } from './clock';
import { createSessionController, type StartOptions } from './controller';
import { createEventBus, type EventMap } from './events';
import { exportState, importState } from './persistence';
import { BREAK_WATER_DELAY_MS } from './session';
import { createDefaultState, createReducer, createStore, type GardenState } from './state';
import { MIN, T0 } from './testing';

/**
 * Breaks water the plant by themselves (SPEC §2, ADR 0441): once per break, shortly after it
 * starts, never while paused, and with no burst for breaks that were skipped or slept through.
 */
const VIOLET: SpeciesDef = {
  id: 'violet',
  name: 'violet',
  range: EVERYWHERE,
  tier: 1,
  habitats: ['meadow'],
  sizeClass: 'small',
  size: { w: 10, h: 10 },
  anchor: { x: 0.5, y: 1 },
  description: '',
  bloomColor: '#fff',
  pollinators: true,
  draw: () => {},
};
const SLOTS: Slot[] = ['meadow-1', 'meadow-2'].map((id) => ({ id, x: 0, y: 0, habitat: 'meadow', maxSize: 'large', scale: 1 }));
const DELAY = BREAK_WATER_DELAY_MS;

/** An app opened at `at` with `initial`; `waters` are the block indexes of the break waterings shown. */
function open(initial: GardenState = createDefaultState(T0), at = T0) {
  const clock = createManualClock(at);
  const reducer = createReducer({ getSpecies: () => VIOLET, getSlot: (_sc, id) => SLOTS.find((s) => s.id === id) });
  const store = createStore(initial, reducer);
  const bus = createEventBus();
  let tick = () => {};
  const ticker = {
    start(fn: () => void) {
      tick = fn;
      return () => {
        tick = () => {};
      };
    },
  };
  const controller = createSessionController({ store, clock, bus, species: [VIOLET], slots: SLOTS, ticker, seed: 1 });
  // like the app: the garden, Your plant, the widget and the sound listen once the controller exists
  const events: EventMap['session:water'][] = [];
  bus.on('session:water', (e) => events.push(e));
  const to = (ms: number) => {
    clock.set(T0 + ms);
    tick();
  };
  return { clock, store, controller, to, events, waters: () => events.filter((e) => e.blockIndex % 2 === 1).map((e) => e.blockIndex) };
}

/** What a reload gives back: the saved document, parsed and validated. */
function saved(state: GardenState): GardenState {
  const r = importState(exportState(state, T0), { now: T0 });
  if (!r.ok) throw new Error('the saved garden did not load');
  return r.state;
}

const POM: StartOptions = { taskName: 'A', goalMinutes: 90, planId: 'pomodoro', speciesId: 'violet', slotId: 'meadow-1' }; // 30 · (5) · 25 · (5) · 25
const BREAK_1 = 30 * MIN;
const BREAK_2 = 60 * MIN;

describe('automatic break watering', () => {
  it('waters shortly after each break starts, once per break, with nothing to call', () => {
    const { controller, store, to, events, waters } = open();
    controller.start(POM);
    to(BREAK_1 + DELAY - 1);
    expect(waters()).toEqual([]);
    to(BREAK_1 + DELAY);
    expect(events.at(-1)).toEqual({ blockIndex: 1, sessionId: store.get().session!.id, auto: true });
    expect(controller.status().timeline!.watered).toBe(true);
    for (let s = 4; s < 300; s += 7) to(BREAK_1 + s * 1000);
    expect(waters()).toEqual([1]);
    to(BREAK_2 + 5000);
    to(BREAK_2 + 6000);
    expect(waters()).toEqual([1, 3]);
    expect(store.get().session!.waterings).toEqual([1, 3]);
  });

  it('a reload never waters the same break twice, and one before the watering still gets it', () => {
    const first = open();
    first.controller.start(POM);
    first.to(BREAK_1 + 1000);
    // reloaded before the watering: it comes in the new page
    const second = open(saved(first.store.get()), T0 + BREAK_1 + 2000);
    second.to(BREAK_1 + 4000);
    expect(second.waters()).toEqual([1]);
    // reloaded after it: nothing more in this break
    const third = open(saved(second.store.get()), T0 + BREAK_1 + 5000);
    third.to(BREAK_1 + 60_000);
    expect(third.waters()).toEqual([]);
    expect(third.store.get().session!.waterings).toEqual([1]);
  });

  it('time away: breaks slept through are let go, and only the break of the return is watered', () => {
    const { controller, store, to, waters } = open();
    controller.start(POM);
    to(5 * MIN);
    to(BREAK_2 + 2 * MIN); // the first break passed unseen; back in the second
    to(BREAK_2 + 2 * MIN + 1000);
    expect(waters()).toEqual([3]);
    expect(store.get().session!.waterings).toEqual([3]);

    const later = open();
    later.controller.start(POM);
    later.to(5 * MIN);
    later.to(70 * MIN); // back in the last focus block: both breaks are over
    expect(later.waters()).toEqual([]);
    expect(later.store.get().session!.waterings).toEqual([]);
  });

  it('opened again in the middle of a break: that break is recorded once', () => {
    const first = open();
    first.controller.start(POM);
    const back = open(saved(first.store.get()), T0 + BREAK_1 + 2 * MIN);
    back.to(BREAK_1 + 3 * MIN);
    expect(back.store.get().session!.waterings).toEqual([1]);
    expect(back.waters().length).toBeLessThanOrEqual(1);
  });

  it('waits while paused and waters after the resume', () => {
    const { controller, store, clock, to, waters } = open();
    controller.start(POM);
    to(BREAK_1 + 1000);
    controller.pause();
    to(BREAK_1 + 60 * MIN);
    expect(waters()).toEqual([]);
    expect(store.get().session!.waterings).toEqual([]);
    controller.resume();
    const resumed = clock.now() - T0;
    to(resumed + DELAY - 1001);
    expect(waters()).toEqual([]);
    to(resumed + DELAY - 1000);
    expect(waters()).toEqual([1]);
  });

  it('a break skipped at once is not watered, then or later; the next break is', () => {
    const { controller, store, to, waters } = open();
    controller.start(POM);
    to(BREAK_1 + 1000);
    expect(controller.skipBreak()).toBe(true);
    to(BREAK_1 + 10_000);
    expect(waters()).toEqual([]);
    const next = BREAK_1 + 1000 + 25 * MIN;
    to(next + DELAY);
    expect(waters()).toEqual([3]);
    expect(store.get().session!.waterings).toEqual([3]);
  });

  it('several sessions: only the active one is watered; a waiting one gets it when switched back to', () => {
    const { controller, store, clock, to, waters, events } = open();
    controller.start(POM);
    const a = store.get().session!.id;
    to(BREAK_1 + 1000);
    controller.start({ ...POM, taskName: 'B', slotId: 'meadow-2' }); // A waits in its break
    const b = store.get().session!.id;
    to(BREAK_1 + 20 * MIN);
    expect(waters()).toEqual([]);
    to(BREAK_1 + 1000 + BREAK_1 + DELAY); // B's own first break
    expect(events.filter((e) => e.blockIndex === 1).map((e) => e.sessionId)).toEqual([b]);
    controller.switchTo(a);
    to(clock.now() - T0 + DELAY);
    expect(events.filter((e) => e.blockIndex === 1).map((e) => e.sessionId)).toEqual([b, a]);
  });

  it('the same clock gives the same waterings, and growth never depends on them', () => {
    const run = (step: number) => {
      const g = open();
      g.controller.start(POM);
      for (let t = 0; t < 80 * MIN; t += step) g.to(t);
      g.to(80 * MIN);
      return g;
    };
    const fine = run(1000);
    expect(fine.waters()).toEqual([1, 3]);
    expect(run(1000).events).toEqual(fine.events);
    const coarse = run(20 * MIN); // ticks that miss the first break altogether
    expect(coarse.controller.status().timeline!.growth).toBe(fine.controller.status().timeline!.growth);
  });
});
