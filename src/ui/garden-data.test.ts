// @vitest-environment jsdom
import { APP_NAME } from '../core/app-name';
import { describe, expect, it, vi } from 'vitest';
import { createManualClock } from '../core/clock';
import { exportState } from '../core/persistence';
import { createDefaultState, createStore, reducer, type GardenState } from '../core/state';
import { makePlant, T0 } from '../core/testing';
import type { UIContext } from './context';
import { confirmLine, createGardenDataView } from './garden-data';

const garden = (plants: number) => ({ ...createDefaultState(T0), plants: Array.from({ length: plants }, (_, i) => makePlant({ id: `p${i}`, slotId: `s${i}` })) });

function setup(plants: number) {
  const store = createStore(garden(plants), reducer);
  const announce = vi.fn();
  const view = createGardenDataView({ deps: { store, clock: createManualClock(T0) }, announce } as unknown as UIContext);
  document.body.replaceChildren(view.el);
  const file = view.el.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bring = async (text: string) => {
    Object.defineProperty(file, 'files', { value: [{ text: async () => text }], configurable: true });
    file.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r));
  };
  const button = (name: string) => [...view.el.querySelectorAll('button')].find((b) => b.textContent === name)!;
  const confirm = view.el.querySelector<HTMLElement>('.import-confirm')!;
  return { store, view, bring, button, confirm, announce, text: (cls: string) => view.el.querySelector(cls)!.textContent };
}

describe('More › Garden data', () => {
  it('asks before it replaces, with what is lost and what comes', async () => {
    const t = setup(2);
    await t.bring(exportState(garden(1), T0));
    expect(t.text('.confirm-text')).toBe('Replace this garden? It has 2 plants. The file has 1 plant.');
    expect(document.activeElement).toBe(t.button('Cancel'));
    t.button('Cancel').click();
    expect([t.confirm.hidden, t.store.get().plants.length]).toEqual([true, 2]);
    expect(document.activeElement).toBe(t.button('Bring one back'));
    await t.bring(exportState(garden(1), T0));
    t.button('Replace').click();
    expect(t.store.get().plants).toHaveLength(1);
    expect(t.text('.data-status')).toBe('Your garden is back.');
    expect(t.announce).toHaveBeenCalledWith('Your garden is back.');
  });

  it('refuses a file that is no garden and changes nothing; opening again starts clean', async () => {
    const t = setup(1);
    await t.bring('{"nope": true}');
    expect(t.text('.data-error')).toBe(`That file doesn’t look like a ${APP_NAME} garden.`);
    expect([t.confirm.hidden, t.store.get().plants.length]).toEqual([true, 1]);
    t.view.reset();
    expect(t.text('.data-error')).toBe('');
  });

  it('counts in words that read well', () => {
    const flowers = [1, 2].map((n) => ({ id: String(n) })) as unknown as GardenState['pressed'];
    expect(confirmLine(garden(0), { ...garden(2), pressed: flowers }, 1)).toBe(
      'Replace this garden? It has no plants yet. The file has 2 plants and 2 pressed flowers. 1 kind of plant this version doesn’t know yet will be kept.',
    );
  });
});
