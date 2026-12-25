// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampPose, composeView, createCamera } from '../render/camera';
import { createViewport } from '../render/viewport';
import { sceneries } from '../scenery/registry';
import type { UIContext } from './context';
import { anyOutside, createPlacement, SPOT_ZOOM } from './placement';
import type { PlantingDraft } from './types';

const WORDS = { water: 'on the water', shore: 'by the pond', meadow: 'in the meadow', path: 'by the path', back: 'on the far bank', rock: 'on the rocks' };

interface Spot {
  slot: { id: string; habitat: string; x: number; y: number };
  occupiedBy?: { speciesId: string };
}

function setup(o: { layout?: string; size?: [number, number]; none?: boolean; spots?: Spot[] } = {}) {
  const root = document.createElement('div');
  root.dataset.layout = o.layout ?? 'desk';
  const camera = createCamera({ base: createViewport(...(o.size ?? [1440, 900]), 1), reducedMotion: true });
  const options: Spot[] = o.spots ?? [
    { slot: { id: 'free', habitat: 'shore', x: 700, y: 600 } },
    { slot: { id: 'edge', habitat: 'meadow', x: 90, y: 700 } },
    { slot: { id: 'taken', habitat: 'meadow', x: 900, y: 700 }, occupiedBy: { speciesId: 'camellia' } },
  ];
  const deps = {
    root,
    controller: { placementOptions: () => (o.none ? [] : options) },
    getSpecies: (id: string) => ({ iris: { name: 'Japanese Iris' }, camellia: { name: 'Camellia' } })[id],
    habitatWords: () => WORDS,
    viewport: () => camera.view(),
    camera: { camera },
  };
  const previews = { paintReady: () => true };
  const ctx = { deps, previews, changed: () => {} } as unknown as UIContext;
  const draft: PlantingDraft = { taskName: '', goalMinutes: 75, planId: 'p', speciesId: 'iris', slotId: null };
  const begin = vi.fn();
  const back = vi.fn();
  const placement = createPlacement(ctx, draft, { begin, back });
  root.append(placement.layer, placement.bar);
  document.body.append(root);
  placement.open();
  const spot = (id: string) => placement.layer.querySelector<HTMLButtonElement>(`[data-slot-id="${id}"]`)!;
  const main = placement.bar.querySelector<HTMLButtonElement>('.begin')!;
  return { placement, draft, begin, back, camera, spot, main, line: () => placement.bar.querySelector('.placement-prompt')!.textContent.replace('\n', ' ') };
}

afterEach(() => document.body.replaceChildren());

describe('choosing a spot', () => {
  it('the bar says what is chosen, and Begin waits for a spot', () => {
    const p = setup();
    expect([p.line(), p.main.textContent, p.main.getAttribute('aria-disabled')]).toEqual(['Choose a spot', 'Begin 75 min', 'true']);
    p.main.click();
    expect(p.begin).not.toHaveBeenCalled();
    p.spot('free').click();
    expect(p.line()).toBe('By the pond. Pick another circle to move it.');
    p.spot('taken').click();
    expect([p.line(), p.draft.slotId]).toEqual(['Replaces Camellia. It will be pressed and kept.', 'taken']);
    p.main.click();
    expect(p.begin).toHaveBeenCalledOnce();
  });

  it('names every spot, and pressing one twice begins', () => {
    const p = setup();
    expect(p.spot('free').getAttribute('aria-label')).toBe('Plant here, by the pond');
    expect(p.spot('taken').getAttribute('aria-label')).toBe('Replace Camellia, in the meadow');
    p.spot('taken').click();
    p.spot('free').click();
    p.spot('free').dispatchEvent(new MouseEvent('dblclick'));
    expect([p.draft.slotId, p.begin.mock.calls.length], 'two circles pressed quickly').toEqual(['free', 0]);
    p.spot('free').click();
    p.spot('free').dispatchEvent(new MouseEvent('dblclick'));
    expect([p.draft.slotId, p.begin.mock.calls.length]).toEqual(['free', 1]);
  });

  it('with a mouse: a spot out of view is not seen, the line says how to see more, and the keyboard brings it in', () => {
    const p = setup({ size: [1236, 552], spots: [{ slot: { id: 'near', habitat: 'shore', x: 800, y: 500 } }, { slot: { id: 'low', habitat: 'path', x: 800, y: 980 } }] });
    expect(p.line()).toBe('Choose a spot. Drag the garden for more.');
    const low = p.spot('low');
    expect([low.hidden, low.hasAttribute('data-unseen'), document.activeElement === p.spot('near')]).toEqual([false, true, true]);
    low.focus();
    const view = p.camera.view();
    expect(view.worldToScreen({ x: 800, y: 980 }).y).toBeLessThanOrEqual(view.cssH - 12);
    low.click();
    expect(p.draft.slotId).toBe('low');
  });

  it('a spot keeps the focus while the view moves: it is never hidden on the way', async () => {
    const p = setup();
    const hidden: string[] = [];
    const watch = new MutationObserver((all) => hidden.push(...all.map((m) => (m.target as HTMLElement).dataset.slotId!)));
    watch.observe(p.placement.layer, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    p.camera.glideTo({ zoom: 1.6, x: 700, y: 600 }, { animate: false });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    expect(hidden).toEqual([]);
    watch.disconnect();
  });

  it('Esc goes one step back and keeps the draft', () => {
    const p = setup();
    p.spot('free').click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(p.back).toHaveBeenCalledOnce();
    expect(p.draft.slotId).toBe('free');
  });

  it('without a spot it says so', () => {
    expect(setup({ none: true }).line()).toBe('There is no spot for it just now.');
  });

  const at = (id: string, x: number, y: number): Spot => ({ slot: { id, habitat: 'meadow', x, y } });
  const phone = { layout: 'phone', size: [366, 399] as [number, number] };
  /** a finger on the painting, whichever button lies there */
  const finger = (p: ReturnType<typeof setup>, on: Element, x: number, y: number) =>
    on.dispatchEvent(new MouseEvent('click', { detail: 1, clientX: x, clientY: y, bubbles: true }));

  it('a finger: spots too close to tell apart share a circle that opens, and none is chosen by it', () => {
    const p = setup({ ...phone, spots: [at('a', 500, 700), at('b', 520, 700), at('far', 1500, 700), at('c', 900, 800)] });
    const group = p.placement.layer.querySelector<HTMLButtonElement>('.marker-group')!;
    expect([group.dataset.spots, group.textContent, group.getAttribute('aria-label')]).toEqual(['a b', '2', '2 spots close together, in the meadow. Show them closer']);
    expect([p.spot('a').hidden, p.spot('b').hidden]).toEqual([true, true]);
    const { x, y } = p.camera.view().worldToScreen({ x: 510, y: 700 });
    finger(p, group, x, y);
    expect([p.draft.slotId, p.placement.layer.querySelector('.marker-group'), p.spot('a').hidden, p.spot('b').hidden]).toEqual([null, null, false, false]);
    const [a, b] = [500, 520].map((wx) => p.camera.view().worldToScreen({ x: wx, y: 700 }).x);
    expect(b! - a!).toBeGreaterThanOrEqual(30);
  });

  it('a finger: a spot beyond the edge has a mark on it, which brings it in and chooses nothing', () => {
    const p = setup({ ...phone, spots: [at('a', 300, 700), at('b', 360, 700), at('c', 420, 700), at('far', 1500, 700)] });
    expect(p.line()).toBe('Choose a spot. Drag the garden for more.');
    const far = p.spot('far');
    expect([far.hidden, far.hasAttribute('data-away')]).toEqual([false, true]);
    finger(p, far, 357, p.camera.view().worldToScreen({ x: 1500, y: 700 }).y);
    expect(p.draft.slotId).toBeNull();
    const view = p.camera.view();
    expect(view.worldToScreen({ x: 1500, y: 700 }).x).toBeLessThanOrEqual(view.cssW - 12);
  });

  it('a finger: a spot chosen at the painting’s edge moves in', async () => {
    const p = setup({ ...phone, spots: [at('a', 300, 700), at('b', 360, 700), at('c', 420, 700), at('d', 900, 700)] });
    p.camera.glideTo({ zoom: p.camera.pose().zoom, x: 900 - 170 / p.camera.view().scale, y: 700 }, { animate: false });
    const before = p.camera.view().worldToScreen({ x: 900, y: 700 });
    expect(before.x).toBeGreaterThan(366 - 44);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    finger(p, p.spot('d'), before.x, before.y);
    expect(p.draft.slotId).toBe('d');
    expect(p.camera.view().worldToScreen({ x: 900, y: 700 }).x).toBeLessThanOrEqual(366 - 43.9);
  });

  it('a finger beside a circle means the nearest one', () => {
    const p = setup({ ...phone, spots: [at('a', 500, 700), at('b', 570, 700)] });
    const { x, y } = p.camera.view().worldToScreen({ x: 500, y: 700 });
    finger(p, p.spot('b'), x + 6, y);
    expect(p.draft.slotId).toBe('a');
  });

  it('desk: the whole garden shows; a phone comes closer, and goes back afterwards', () => {
    expect(setup().camera.isOverview()).toBe(true);
    const p = setup({ layout: 'phone', size: [390, 844] });
    expect(p.camera.isOverview()).toBe(false);
    for (const x of [90, 700, 900]) {
      const at = p.camera.view().worldToScreen({ x, y: 650 }).x;
      expect(at).toBeGreaterThanOrEqual(22);
      expect(at).toBeLessThanOrEqual(390 - 22);
    }
    p.placement.close();
    expect(p.camera.isOverview()).toBe(true);
  });

  it('leaves the view alone once a session has taken it to its plant', () => {
    const p = setup({ layout: 'phone', size: [390, 844] });
    p.camera.focusRect({ x: 600, y: 500, w: 80, h: 120 }, { reason: 'session' });
    const { zoom } = p.camera.pose();
    p.placement.close();
    expect(p.camera.pose().zoom).toBeCloseTo(zoom);
  });
});

describe('every spot of every garden can be pressed', () => {
  const all = sceneries(new URLSearchParams()).map((s) => [s.id, s.geometry.slots] as const);

  it.each(all)('%s: with a mouse every spot is seen, or a drag brings it in', (_id, slots) => {
    for (const [w, h] of [[1396, 732], [1132, 552], [1876, 912], [776, 776], [506, 362], [339, 347]] as const) {
      const base = createViewport(w, h, 1);
      const zoom = anyOutside(base, slots) ? SPOT_ZOOM : 1;
      for (const s of slots) {
        const p = composeView(base, clampPose(base, { zoom, x: s.x, y: s.y })).worldToScreen(s);
        expect(p.x >= 6 && p.x <= w - 6 && p.y >= 6 && p.y <= h - 6, `${s.id} at ${w}x${h}`).toBe(true);
      }
    }
  });
});
