import { describe, expect, it } from 'vitest';
import { loadAllCreatures } from './creatures/registry';
import { createEventBus } from '../core/events';
import { createDefaultState, createStore, reducer, type PlantInstance } from '../core/state';
import { gardenScene } from '../scene/geometry';
import { JAPANESE_FAUNA } from '../scenery/japanese-garden/fauna';
import type { Scenery } from '../scenery/types';
import { WATERFALL_WILDLIFE } from '../scenery/waterfall/fauna';
import { waterfallScene } from '../scenery/waterfall/geometry';
import { createViewport } from '../render/viewport';
import { createGardenView } from '../render/view-store';
import type { SystemContext } from '../render/types';
import { createFaunaSystem, sightedFauna } from './system';
import type { TargetSpecies } from './targets';
import type { Creature } from './types';

const at = (kind: Creature['kind'], x: number, y: number, extra: Partial<Creature> = {}) => ({ kind, x, y, forced: false, done: false, ...extra }) as Creature;
const view = { x: 0, y: 0, w: 1600, h: 1000 };

// every garden's creatures (ADR 0346)
await loadAllCreatures();

describe('sightedFauna', () => {
  it('maps creatures in view to their unlock ids, counting koi', () => {
    const ids = sightedFauna([at('koi', 800, 560), at('koi', 900, 600), at('dragonfly', 700, 500), at('bird', 600, 450)], view, JAPANESE_FAUNA);
    expect([...ids].sort()).toEqual(['dragonfly', 'koi-1', 'koi-2', 'small-birds']);
  });

  it('ignores creatures out of view, leaving, or spawned by hand', () => {
    const ids = sightedFauna([at('heron', -200, 600), at('swallow', 800, 100, { done: true }), at('bee', 800, 600, { forced: true })], view, JAPANESE_FAUNA);
    expect(ids.size).toBe(0);
  });

  it('a row naming a variant is only sighted by a creature of that variant', () => {
    const rows = [
      { id: 'iwana-1', kind: 'iwana', variant: 'iwana' },
      { id: 'iwana-2', kind: 'iwana', variant: 'yamame' },
      { id: 'dragonfly', kind: 'dragonfly', variant: 'aka' },
    ];
    expect([...sightedFauna([at('iwana', 800, 600, { variant: 'yamame' }), at('dragonfly', 700, 500, { variant: 'shiokara' })], view, rows)]).toEqual(['iwana-2']);
  });
});

describe('fauna arrivals', () => {
  const flower: TargetSpecies = { pollinators: true, habitats: ['meadow'], size: { w: 60, h: 90 }, anchor: { x: 0.5, y: 0.95 }, bloomColor: '#e8a7a9' };
  const plants = (n: number): PlantInstance[] =>
    gardenScene.slots.slice(0, n).map((s, i) => ({ id: `p${i}`, speciesId: 'flower', sceneryId: 'japanese-garden', slotId: s.id, seed: i + 1, plantedAt: 0, sessionMinutes: 25, taskName: 't', completedAt: 1 }));

  it('emits fauna:arrived once, when a newly unlocked koi is first in view — not on unlock', () => {
    const store = createStore(createDefaultState(0), reducer);
    const bus = createEventBus();
    const arrived: string[] = [];
    bus.on('fauna:arrived', ({ id, sceneryId }) => arrived.push(`${sceneryId}/${id}`));
    const system = createFaunaSystem({ species: () => flower, seed: 3 });
    const ctx = { viewport: createViewport(1600, 1000), store, bus, clock: { now: () => 12 * 3600_000 }, scene: gardenScene, reducedMotion: false } as unknown as SystemContext;
    system.init!(ctx);
    store.dispatch({ type: 'state/replace', state: { ...store.get(), plants: plants(3) } });
    // unlocking alone says nothing
    expect(arrived).toEqual([]);
    for (let i = 0; i < 40; i++) system.update!({ t: i * 0.1, dt: 0.1, now: 12 * 3600_000 });
    expect(arrived.filter((id) => id.endsWith('/koi-1'))).toEqual(['japanese-garden/koi-1']);
    system.dispose!();
  });

  it('shows a visited garden’s creatures without announcing them, and still announces yours later (ADR 0418)', () => {
    const noon = 12 * 3600_000;
    const store = createStore(createDefaultState(0), reducer);
    const bus = createEventBus();
    const view = createGardenView(store, bus);
    const arrived: string[] = [];
    bus.on('fauna:arrived', ({ id }) => arrived.push(id));
    const system = createFaunaSystem({ species: () => flower, seed: 3 });
    const scenery = { id: 'japanese-garden', fauna: { unlocks: JAPANESE_FAUNA } } as unknown as Scenery;
    const init = () =>
      system.init!({ viewport: createViewport(1600, 1000), store: view.store, bus: view.bus, visit: view.visit.id(), clock: { now: () => noon }, scene: gardenScene, scenery, reducedMotion: false } as unknown as SystemContext);
    const run = () => {
      for (let i = 0; i < 80; i++) system.update!({ t: i * 0.1, dt: 0.1, now: noon });
    };
    init();
    run();
    const always = system.unlocked().map((r) => r.id);
    expect(always).not.toContain('koi-1');
    const guest = { ...createDefaultState(0), plants: plants(6) };
    view.visit.enter(guest, 'Mika');
    init();
    run();
    expect(system.unlocked().map((r) => r.id)).toContain('koi-1');
    expect(system.sim!.creatures.some((c) => c.kind === 'koi')).toBe(true);
    expect(arrived).toEqual([]);
    view.visit.leave();
    init();
    expect(system.unlocked().map((r) => r.id)).toEqual(always);
    expect(system.sim!.creatures).toEqual([]);
    store.dispatch({ type: 'state/replace', state: { ...store.get(), plants: plants(3) } });
    run();
    expect(arrived).toContain('koi-1');
    system.dispose!();
  });

  it('keeps no painted fish of a garden it has left (devlog 261)', () => {
    const noon = 12 * 3600_000;
    const store = createStore({ ...createDefaultState(0), plants: plants(6) }, reducer);
    const system = createFaunaSystem({ species: () => flower, seed: 3 });
    const scenery = { id: 'japanese-garden', fauna: { unlocks: JAPANESE_FAUNA } } as unknown as Scenery;
    const fish = (visit: number) => {
      system.init!({ viewport: createViewport(1600, 1000), store, bus: createEventBus(), visit, clock: { now: () => noon }, scene: gardenScene, scenery, reducedMotion: false } as unknown as SystemContext);
      system.update!({ t: 0, dt: 0.1, now: noon });
      const { art } = system.sim!.world;
      for (const c of system.sim!.creatures) if (c.kind === 'koi') art.get(`koi:${(c as unknown as { seed: number }).seed}:x`, () => ({}));
      return art.size;
    };
    const first = fish(0);
    expect(first).toBeGreaterThan(0);
    for (let visit = 1; visit <= 6; visit++) expect(fish(visit)).toBe(first);
    system.dispose!();
  });

  it('announces a creature per garden: a dragonfly seen in the garden is still new at the waterfall, once', () => {
    const noon = 12 * 3600_000;
    const waterfallPlants = waterfallScene.slots
      .slice(0, 6)
      .map((s, i) => ({ id: `w${i}`, speciesId: 'flower', sceneryId: 'waterfall' as const, slotId: s.id, seed: i + 1, plantedAt: 0, sessionMinutes: 25, taskName: 't', completedAt: 1 }));
    const run = (faunaSeen: string[]) => {
      const store = createStore({ ...createDefaultState(0), scenery: 'waterfall', plants: waterfallPlants, faunaSeen }, reducer);
      const bus = createEventBus();
      const arrived: string[] = [];
      bus.on('fauna:arrived', ({ id, sceneryId }) => arrived.push(`${sceneryId}/${id}`));
      const system = createFaunaSystem({ species: () => flower, seed: 5 });
      const scenery = { id: 'waterfall', fauna: WATERFALL_WILDLIFE } as unknown as Scenery;
      const ctx = { viewport: createViewport(1600, 1000), store, bus, clock: { now: () => noon }, scene: waterfallScene, scenery, reducedMotion: false } as unknown as SystemContext;
      system.init!(ctx);
      const [dragonfly] = system.sim!.spawn('dragonfly', { forced: false });
      for (let i = 0; i < 80; i++) system.update!({ t: i * 0.1, dt: 0.1, now: noon });
      system.dispose!();
      return { arrived, ids: system.unlocked().map((r) => r.id), variant: dragonfly?.variant };
    };
    const first = run(['dragonfly']);
    expect(first.ids).toContain('dragonfly');
    // the waterfall's dragonflies are aka-tombo
    expect(first.variant).toBe('aka');
    expect(first.arrived).toContain('waterfall/dragonfly');
    // after the quiet line has recorded it there (a reload): not again
    expect(run(['dragonfly', 'waterfall:dragonfly']).arrived).not.toContain('waterfall/dragonfly');
  });
});
