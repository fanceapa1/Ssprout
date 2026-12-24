import { describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../../account/api';
import { createEventBus } from '../../core/events';
import { createDefaultState, createStore, reducer } from '../../core/state';
import { T0, makePlant } from '../../core/testing';
import type { VisitSnapshot } from '../../core/visit';
import { createGardenView } from '../../render/view-store';
import { createVisitDriver } from './driver';

/** The visit engine (snapshot, view store) as the visit UI drives it. */

const plant = (slotId: string, speciesId = 'violet') => ({ speciesId, slotId, seed: 7, bloomed: '2026-03' });
const SNAPSHOT: VisitSnapshot = {
  v: 1,
  gardens: [
    { sceneryId: 'japanese-garden', plants: [plant('meadow-1')] },
    { sceneryId: 'waterfall', plants: [plant('bank-1'), plant('bank-2')] },
  ],
};

function setup(answer: ApiResult<{ snapshot: unknown }>) {
  const own = { ...createDefaultState(T0), plants: [makePlant({ id: 'mine' })] };
  const store = createStore(own, reducer);
  const view = createGardenView(store, createEventBus());
  const whenReady = vi.fn(async () => {});
  const driver = createVisitDriver({ fetch: async () => answer, world: { hasSpecies: (id) => id === 'violet' }, view, whenReady, draw: () => true });
  return { driver, store, own, view };
}
const answered = (snapshot: unknown): ApiResult<{ snapshot: unknown }> => ({ kind: 'ok', status: 200, value: { snapshot } });

describe('loading', () => {
  it('leaves out what this app does not know, and takes an unreadable answer for an unreachable one', async () => {
    const strange = { v: 1, gardens: [{ sceneryId: 'japanese-garden', plants: [plant('meadow-1'), plant('meadow-2', 'triffid')] }, { sceneryId: 'moon', plants: [] }] };
    expect(await setup(answered(strange)).driver.load('f')).toMatchObject({ kind: 'ok', value: { gardens: [{ sceneryId: 'japanese-garden', plants: [plant('meadow-1')] }] } });
    expect(await setup(answered({ v: 9 })).driver.load('f')).toMatchObject({ kind: 'unreachable', reason: 'bad-answer' });
  });

  it('passes a refusal on', async () => {
    const no: ApiResult<never> = { kind: 'error', status: 403, message: '', code: 'resting' } as never;
    expect(await setup(no).driver.load('f')).toBe(no);
  });
});

it('shows their fullest garden, turns to another, and leaves yours as it was', async () => {
  const { driver, store, own, view } = setup(answered(SNAPSHOT));
  await driver.enter(SNAPSHOT, "Mika's garden");
  expect(driver.state().scenery).toBe('waterfall');
  expect(driver.gardens()).toEqual([
    { sceneryId: 'japanese-garden', plants: 1 },
    { sceneryId: 'waterfall', plants: 2 },
  ]);
  await driver.show('japanese-garden');
  expect(driver.state().scenery).toBe('japanese-garden');
  await driver.leave();
  expect(view.visit.isVisiting()).toBe(false);
  expect(driver.gardens()).toEqual([]);
  expect(driver.state()).toBe(own);
  expect(store.get()).toBe(own);
  await driver.show('waterfall');
  expect(store.get(), 'turning after leaving never reaches your own garden').toBe(own);
});
