// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCamera } from '../render/camera';
import { createViewport } from '../render/viewport';
import type { UIContext } from './context';
import type { PlantCard } from './plant-card';
import type { PlantLabels } from './plant-labels';
import type { TimerState } from './session/timer-view';
import { createStage } from './stage';
import { createStageCamera, type StageCamera } from './stage-camera';
import type { PlacementHighlight } from './types';

/** What moves the view by itself during a session (docs/systems/camera.md), on the real camera. */
const slot = { id: 's1', x: 800, y: 600, scale: 1, habitat: 'meadow', maxSize: 'small' };
const session = (id: string) => ({ id, speciesId: 'violet', slotId: 's1', sceneryId: 'japanese-garden', unplaced: false });
let made: StageCamera | null = null;

function setup() {
  document.body.innerHTML = '<div id="ui"><section class="stage"><canvas></canvas></section></div>';
  const root = document.querySelector<HTMLElement>('#ui')!;
  const stageEl = root.querySelector<HTMLElement>('.stage')!;
  const canvas = root.querySelector('canvas')!;
  const camera = createCamera({ base: createViewport(1440, 900), reducedMotion: true });
  const state = { session: null as ReturnType<typeof session> | null, waiting: [], plants: [], scenery: 'japanese-garden' };
  const heard = new Map<string, (e: unknown) => void>();
  const page = { mode: 'garden' as string, visiting: false };
  let place: (h: PlacementHighlight) => void = () => {};
  const ctx = {
    deps: {
      root,
      store: { get: () => state },
      bus: { on: (type: string, fn: (e: unknown) => void) => (heard.set(type, fn), () => {}) },
      getSpecies: () => ({ size: { w: 86, h: 86 }, anchor: { x: 0.5, y: 0.92 } }),
      slots: () => [slot],
    },
    layout: { mode: () => 'desk' },
    mode: () => page.mode,
    openDialogs: () => [],
    changed() {},
    guest: null,
  } as unknown as UIContext;
  const card = { el: document.createElement('div'), isOpen: () => false, current: () => null, close() {}, onClose: () => () => {}, inset: () => ({}) } as unknown as PlantCard;
  const emphasize = vi.fn();
  const hitTest = vi.fn(() => null);
  const stageCamera = createStageCamera(ctx, {
    stage: createStage(stageEl, canvas),
    integration: { camera, hitTest, follows: () => !page.visiting, emphasize },
    card,
    labels: { hide() {} } as unknown as PlantLabels,
    placement: { subscribe: (fn) => ((place = fn), () => {}) },
    timer: () => ({ x: 40, y: 690, width: 325, height: 174 }),
  });
  made = stageCamera;
  return {
    camera,
    canvas,
    page,
    state,
    emphasize,
    hitTest,
    follow: (s: TimerState) => stageCamera.follow(s),
    start(id: string) {
      state.session = session(id);
      heard.get('session:start')!({ session: state.session });
    },
    placing: (active: boolean) => place({ active, speciesId: null, slots: [{ id: 's1', x: 800, y: 600, occupied: false }], focused: null, selected: null }),
    close: () => !camera.isOverview(),
  };
}
afterEach(() => {
  made?.dispose();
  made = null;
});

describe('the view during a session', () => {
  it('is close on the plant in focus, on the whole garden in a break, and back', () => {
    const t = setup();
    t.start('a');
    expect(t.close()).toBe(true);
    const plant = t.camera.pose();
    t.follow('focus');
    t.follow('break');
    expect(t.close()).toBe(false);
    t.follow('focus');
    expect(t.camera.pose()).toEqual(plant);
  });

  it('stays through a pause, the end question and the end, and opens out when nothing runs', () => {
    const t = setup();
    t.start('a');
    for (const s of ['paused', 'still', 'ending', 'done'] as const) {
      t.follow(s);
      expect(t.close()).toBe(true);
    }
    t.state.session = null;
    t.follow('idle');
    expect(t.close()).toBe(false);
  });

  it('stays where the person put it, until the next start', () => {
    const t = setup();
    t.start('a');
    t.follow('focus');
    t.camera.panBy(40, 0);
    const mine = t.camera.pose();
    t.follow('break');
    t.follow('focus');
    expect(t.camera.pose()).toEqual(mine);
    t.start('b');
    expect(t.camera.pose()).not.toEqual(mine);
    t.follow('break');
    expect(t.close()).toBe(false);
  });

  it('"Whole garden" counts as moving the view', () => {
    const t = setup();
    t.start('a');
    made!.controls.querySelector<HTMLElement>('[data-zoom="whole"]')!.click();
    t.follow('break');
    t.follow('focus');
    expect(t.close()).toBe(false);
  });

  it('finds the plant of a session that was running when the page opened', () => {
    const t = setup();
    t.state.session = session('a');
    t.follow('focus');
    expect(t.close()).toBe(true);
  });

  it('goes back to the plant when choosing a spot for another is given up', () => {
    const t = setup();
    t.start('a');
    t.follow('focus');
    t.page.mode = 'placement';
    t.placing(true);
    t.follow('focus');
    expect(t.close()).toBe(false);
    t.page.mode = 'garden';
    t.placing(false);
    t.follow('focus');
    expect(t.close()).toBe(true);
  });

  it('leaves a visited garden alone', () => {
    const t = setup();
    t.page.visiting = true;
    t.state.session = session('a');
    t.follow('focus');
    expect(t.close()).toBe(false);
  });
});

describe('finished plants during focus', () => {
  it('step back while the plant grows, and come back in a break, a pause and while choosing a spot', () => {
    const t = setup();
    const last = () => t.emphasize.mock.lastCall?.[0];
    t.start('a');
    t.follow('focus');
    expect(last()).toBe('a');
    t.follow('ending');
    expect(last()).toBe('a');
    for (const s of ['break', 'paused', 'done'] as const) {
      t.follow(s);
      expect(last()).toBeNull();
      t.follow('focus');
      expect(last()).toBe('a');
    }
    t.placing(true);
    expect(last()).toBeNull();
  });
});

describe('a tap that only brings the controls back', () => {
  it('presses nothing in the garden, but a drag that starts with it pans', () => {
    const t = setup();
    t.start('a');
    const finger = (type: string, x: number) => t.canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', bubbles: true, cancelable: true, clientX: x, clientY: 10 }));
    window.addEventListener('pointerdown', (e) => e.preventDefault(), { capture: true });
    const pressed = t.hitTest.mock.calls.length;
    finger('pointerdown', 10);
    finger('pointerup', 10);
    expect(t.hitTest.mock.calls.length).toBe(pressed);
    const from = t.camera.pose();
    finger('pointerdown', 10);
    finger('pointermove', 60);
    expect(t.camera.pose().x).toBeLessThan(from.x);
  });
});
