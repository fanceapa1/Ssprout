// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampPose, composeView, coverZoom, createCamera } from '../render/camera';
import { createViewport } from '../render/viewport';
import { sceneries } from '../scenery/registry';
import type { UIContext } from './context';
import { createPlacement, nearestSpot, SPOT_ZOOM, spotFrame, spotsPose } from './placement';
import type { PlantingDraft } from './types';

const WORDS = { water: 'on the water', shore: 'by the pond', meadow: 'in the meadow', path: 'by the path', back: 'on the far bank', rock: 'on the rocks' };

function setup(o: { layout?: string; size?: [number, number]; none?: boolean } = {}) {
  const root = document.createElement('div');
  root.dataset.layout = o.layout ?? 'desk';
  const camera = createCamera({ base: createViewport(...(o.size ?? [1440, 900]), 1), reducedMotion: true });
  const options = [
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
  return { placement, draft, begin, back, camera, spot, main, line: () => placement.bar.querySelector('.placement-prompt')!.textContent };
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

  it('Esc goes one step back and keeps the draft', () => {
    const p = setup();
    p.spot('free').click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(p.back).toHaveBeenCalledOnce();
    expect(p.draft.slotId).toBe('free');
  });

  it('the bar leaves the spot just chosen when its longer words would cover it', () => {
    const p = setup();
    const at = p.placement.bar.dataset.at;
    vi.spyOn(p.placement.bar, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 20, 600, 60));
    vi.spyOn(p.spot('edge'), 'getBoundingClientRect').mockReturnValue(new DOMRect(900, 30, 44, 44));
    vi.spyOn(p.spot('free'), 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 30, 44, 44));
    p.spot('edge').click();
    expect(p.placement.bar.dataset.at).toBe(at);
    p.spot('free').click();
    expect(p.placement.bar.dataset.at).toBe(at === 'top' ? 'bottom' : 'top');
  });

  it('without a spot it says so', () => {
    expect(setup({ none: true }).line()).toBe('There is no spot for it just now.');
  });

  it('desk: the whole garden shows; a phone shows every spot at once, and goes back afterwards', () => {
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

  it.each(all)('%s: a phone opens on all of them, above the sheet and under the top bar, and a finger finds each', (_id, slots) => {
    const sheet = 150;
    for (const [w, h] of [[390, 844], [430, 932], [375, 667], [320, 568]] as const) {
      const base = createViewport(w, h, 1);
      for (const habitat of new Set(slots.map((s) => s.habitat))) {
        const spots = slots.filter((s) => s.habitat === habitat);
        const view = composeView(base, clampPose(base, spotsPose(base, spots, sheet), undefined, { bottom: sheet }));
        expect(view.scale / base.scale).toBeLessThanOrEqual(SPOT_ZOOM * coverZoom(base) + 1e-9);
        for (const s of spots) {
          const p = view.worldToScreen(s);
          expect(p.x >= 8 && p.x <= w - 8 && p.y >= 60 && p.y <= h - sheet - 11, `${s.id} at ${w}x${h}`).toBe(true);
          expect(nearestSpot(view, spots, { x: p.x + 3, y: p.y - 3 })?.id).toBe(s.id);
        }
      }
    }
  });

  it.each(all)('%s: on desk and rail the bar covers no spot that no pan can free', (_id, slots) => {
    const bar = { w: 600, h: 64, margin: 24 };
    for (const [w, h] of [[1440, 900], [1280, 720], [1920, 1080], [820, 1180], [844, 390], [667, 375]] as const) {
      const base = createViewport(w, h, 1);
      const { side, closer } = spotFrame(base, slots, bar);
      const zoom = closer ? SPOT_ZOOM : 1;
      for (const s of slots) {
        // as far up, down and to the middle as the view may go
        const free = [-400, 0, 400].some((dy) => {
          const p = composeView(base, clampPose(base, { zoom, x: s.x, y: s.y + dy })).worldToScreen(s);
          const edge = side === 'top' ? p.y : h - p.y;
          return p.x >= 8 && p.x <= w - 8 && p.y >= 8 && p.y <= h - 8 && (Math.abs(p.x - w / 2) > bar.w / 2 || edge > bar.margin + bar.h);
        });
        expect(free, `${s.id} at ${w}x${h}, bar at the ${side}`).toBe(true);
      }
    }
  });
});
