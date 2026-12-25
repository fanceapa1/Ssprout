// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultState, createStore, reducer, type GardenState } from '../core/state';
import { makePlant, T0 } from '../core/testing';
import type { SceneryId } from '../scenery/ids';
import type { UIContext } from './context';
import { createGardensSection, gardenLine, gardensPanel } from './gardens-section';
import type { Panel } from './shell/panels';
import type { UIDeps } from './types';

const CHOICES = [
  { id: 'japanese-garden' as const, name: 'Japanese garden', blurb: 'A pond and an engawa.' },
  { id: 'waterfall' as const, name: 'Rocky waterfall', blurb: 'A gorge.' },
  { id: 'coast' as const, name: 'Greek coast', blurb: 'A cove.', still: 'coast.webp' , prepaint: false},
];
const entry = (sceneryId: SceneryId, focusedMinutes: number) => ({ sceneryId, focusedMinutes }) as GardenState['log'][number];

function setup(deps: Partial<UIDeps> = {}) {
  const store = createStore({ ...createDefaultState(T0), plants: [makePlant()], log: [entry('japanese-garden', 75)] }, reducer);
  const controller = { showScenery: vi.fn((id: SceneryId) => void store.dispatch({ type: 'scenery/view', id })) };
  const section = createGardensSection({ deps: { store, controller, ...deps } } as unknown as UIContext, CHOICES);
  const card = (id: SceneryId) => section.el.querySelector<HTMLButtonElement>(`[data-scenery="${id}"]`)!;
  const mark = (id: SceneryId) => card(id).querySelector('.garden-mark')!.textContent;
  const line = (id: SceneryId) => card(id).querySelector('.garden-line')!.textContent;
  return { store, controller, section, card, mark, line };
}

describe('gardenLine', () => {
  const plants = [makePlant({ id: 'a' }), makePlant({ id: 'b', slotId: 'b' })];
  it('counts what stands there and every minute studied for it, ended early too', () => {
    const log = [entry('japanese-garden', 60), entry('waterfall', 500), entry('japanese-garden', 40)];
    expect(gardenLine({ plants, log }, 'japanese-garden')).toBe('2 plants, 1 h 40 min');
    expect(gardenLine({ plants: [plants[0]!], log: [] }, 'japanese-garden')).toBe('1 plant');
  });
  it('never says zero', () => {
    expect(gardenLine({ plants, log: [entry('waterfall', 20)] }, 'waterfall')).toBe('No plants yet');
  });
});

describe('the garden cards', () => {
  it('say what grows in each garden and which one is open; the blurb is their description', () => {
    const t = setup();
    expect([t.line('japanese-garden'), t.mark('japanese-garden')]).toEqual(['1 plant, 1 h 15 min', 'Open now']);
    expect([t.line('waterfall'), t.mark('waterfall')]).toEqual(['No plants yet', 'Open']);
    expect(t.card('japanese-garden').getAttribute('aria-pressed')).toBe('true');
    const blurb = t.section.el.querySelector(`#${t.card('coast').getAttribute('aria-describedby')}`)!;
    expect([blurb.textContent, (blurb as HTMLElement).hidden, t.card('coast').contains(blurb)]).toEqual(['A cove.', true, false]);
    t.section.dispose();
  });

  it('open their garden, but not the one that is open', () => {
    const t = setup();
    t.card('japanese-garden').click();
    expect(t.controller.showScenery).not.toHaveBeenCalled();
    t.card('waterfall').click();
    expect(t.controller.showScenery).toHaveBeenCalledWith('waterfall');
    t.section.dispose();
  });

  it('say Opening… once the wait is worth it, and why a garden could not be opened', () => {
    const t = setup();
    t.section.setOpening({ id: 'coast', phase: 'opening' }, false);
    expect([t.card('coast').getAttribute('aria-busy'), t.mark('coast')]).toEqual(['true', 'Open']);
    t.section.setOpening({ id: 'coast', phase: 'opening' }, true);
    expect([t.card('coast').dataset.state, t.mark('coast')]).toEqual(['opening', 'Opening…']);
    t.section.setOpening({ id: 'coast', phase: 'offline' }, true);
    expect([t.card('coast').hasAttribute('aria-busy'), t.mark('coast')]).toEqual([false, 'Try again']);
    expect(t.line('coast')).toBe('You’re offline, so the Greek coast couldn’t be opened.');
    t.section.setOpening(null, false);
    expect([t.line('coast'), t.mark('coast')]).toEqual(['No plants yet', 'Open']);
    t.section.dispose();
  });

  it('come back to the panel when More had borrowed them', () => {
    const t = setup();
    const def = gardensPanel(t.section);
    const [body, elsewhere] = [document.createElement('div'), document.createElement('div')];
    def.mount(body, {} as Panel);
    elsewhere.append(t.section.el);
    def.onOpen!();
    expect(body.contains(t.section.el)).toBe(true);
    t.section.dispose();
  });
});

describe('the picture of the garden on view', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

  it('is not drawn under a page that covers the garden, but after it, or once its card is seen', async () => {
    const seen: Array<() => void> = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private fn: (entries: { isIntersecting: boolean; target: Element }[]) => void) {}
        observe(target: Element) {
          if (target instanceof HTMLButtonElement) seen.push(() => this.fn([{ isIntersecting: true, target }]));
        }
        disconnect() {}
      },
    );
    const drawOverview = vi.fn(() => true);
    const t = setup({ drawOverview });
    t.section.start();
    t.section.setCovered(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(drawOverview).toHaveBeenCalledTimes(0);
    t.section.setCovered(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(drawOverview).toHaveBeenCalledTimes(1);

    t.section.setCovered(true);
    t.store.dispatch({ type: 'scenery/view', id: 'waterfall' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(drawOverview).toHaveBeenCalledTimes(1);
    for (const tell of seen) tell();
    await vi.advanceTimersByTimeAsync(5000);
    expect(drawOverview).toHaveBeenCalledTimes(2);
    t.section.dispose();
  });
});

describe('the pre-paint', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('waits until the cards are about to be seen, and leaves out a garden that is not painted ahead', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false }));
    const seen: Array<(entries: { isIntersecting: boolean; target: Element }[]) => void> = [];
    const near: Array<{ target: Element; tell(): void }> = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(fn: (typeof seen)[number]) {
          seen.push(fn);
        }
        observe(target: Element) {
          const fn = seen.at(-1)!;
          near.push({ target, tell: () => fn([{ isIntersecting: true, target }]) });
        }
        disconnect() {}
      },
    );
    const paintOverview = vi.fn(async () => null);
    const t = setup({ drawOverview: () => true, paintOverview });
    t.section.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect([paintOverview.mock.calls.length, t.section.prepaint().state]).toEqual([0, 'waiting']);
    near.find((n) => n.target === t.section.el)!.tell();
    await vi.advanceTimersByTimeAsync(3000);
    expect(paintOverview.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['waterfall']);
    expect(t.section.prepaint()).toEqual({ state: 'done', reason: null });
    t.section.dispose();
    vi.unstubAllGlobals();
  });
});
