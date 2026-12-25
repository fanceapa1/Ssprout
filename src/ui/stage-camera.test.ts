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

function setup(o: { size?: [number, number]; still?: boolean } = {}) {
  document.body.innerHTML = '<div id="ui"><section class="stage"><canvas></canvas></section></div>';
  const root = document.querySelector<HTMLElement>('#ui')!;
  const stageEl = root.querySelector<HTMLElement>('.stage')!;
  const canvas = root.querySelector('canvas')!;
  const camera = createCamera({ base: createViewport(...(o.size ?? [1440, 900])), reducedMotion: o.still ?? true });
  const state = { session: null as ReturnType<typeof session> | null, waiting: [], plants: [] as object[], scenery: 'japanese-garden' };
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
  const opened = vi.fn(() => true);
  const card = { el: document.createElement('div'), isOpen: () => false, current: () => null, close() {}, open: opened, onClose: () => () => {}, inset: () => ({}) } as unknown as PlantCard;
  const emphasize = vi.fn();
  const hitTest = vi.fn(() => null);
  const stageCamera = createStageCamera(ctx, {
    stage: createStage(stageEl, canvas),
    integration: { camera, hitTest, follows: () => !page.visiting, emphasize },
    card,
    labels: { hide() {} } as unknown as PlantLabels,
    placement: { subscribe: (fn) => ((place = fn), () => {}) },
  });
  made = stageCamera;
  return {
    camera,
    canvas,
    page,
    state,
    emphasize,
    hitTest,
    opened,
    button: (zoom: string) => stageCamera.controls.querySelector<HTMLButtonElement>(`[data-zoom="${zoom}"]`)!,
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
  it('offers the way out while close, and from the resting view the way back to the plant', () => {
    const t = setup();
    const shown = () => ['whole', 'plant'].filter((z) => !t.button(z).hidden);
    t.follow('idle');
    expect(shown()).toEqual([]);
    t.start('p1');
    t.follow('focus');
    expect(shown()).toEqual(['whole']);
    const { zoom } = t.camera.pose();
    t.button('whole').click();
    t.follow('focus');
    expect([t.close(), shown()]).toEqual([false, ['plant']]);
    t.button('plant').click();
    expect([t.camera.pose().zoom, shown()]).toEqual([zoom, ['whole']]);
    t.follow('break');
    expect([t.close(), shown()], 'the view follows the session again').toEqual([false, ['plant']]);
    t.state.session = null;
    t.follow('idle');
    expect(shown()).toEqual([]);
  });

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

  it('frames the plant again when the phone is turned, unless the person moved the view', () => {
    const t = setup({ size: [390, 844] });
    t.start('a');
    t.follow('focus');
    t.camera.setBase(createViewport(844, 390));
    const kept = t.camera.pose();
    t.follow('focus');
    expect(t.camera.pose()).not.toEqual(kept);
    const at = t.camera.view().worldToScreen({ x: slot.x, y: slot.y - 40 });
    expect(at.x).toBeGreaterThan(365);
    expect(at.x).toBeLessThan(844);
    expect(at.y).toBeGreaterThan(0);
    expect(at.y).toBeLessThan(390);
    t.camera.panBy(40, 0);
    t.camera.setBase(createViewport(390, 844));
    const mine = t.camera.pose();
    t.follow('focus');
    expect(t.camera.pose()).toEqual(mine);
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
    const hush = (e: Event) => e.preventDefault();
    window.addEventListener('pointerdown', hush, { capture: true });
    const pressed = t.hitTest.mock.calls.length;
    finger('pointerdown', 10);
    finger('pointerup', 10);
    expect(t.hitTest.mock.calls.length).toBe(pressed);
    const from = t.camera.pose();
    finger('pointerdown', 10);
    finger('pointermove', 60);
    expect(t.camera.pose().x).toBeLessThan(from.x);
    window.removeEventListener('pointerdown', hush, { capture: true });
  });
});

describe('fingers', () => {
  const PHONE: [number, number] = [390, 844];
  const touch = (canvas: HTMLElement, type: string, x: number, y: number, id = 1, isPrimary = id === 1) =>
    canvas.dispatchEvent(new PointerEvent(type, { pointerId: id, isPrimary, pointerType: 'touch', bubbles: true, cancelable: true, clientX: x, clientY: y }));
  const tap = (canvas: HTMLElement, x: number, y: number) => {
    touch(canvas, 'pointerdown', x, y);
    touch(canvas, 'pointerup', x, y);
  };

  it('a tap within 20 px of a tiny plant opens it, once it is clear that no second tap follows', () => {
    vi.useFakeTimers();
    try {
      const t = setup({ size: PHONE });
      t.state.plants = [{ ...session('small') }];
      const at = t.camera.view().worldToScreen({ x: slot.x, y: slot.y - 30 });
      tap(t.canvas, at.x + 17, at.y);
      expect(t.opened).not.toHaveBeenCalled();
      vi.advanceTimersByTime(400);
      expect(t.opened).toHaveBeenCalledWith('small', expect.anything());
      t.opened.mockClear();
      tap(t.canvas, at.x + 60, at.y);
      vi.advanceTimersByTime(400);
      expect(t.opened).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a double tap beside a plant zooms in there, and the next one goes back', () => {
    const t = setup({ size: PHONE });
    t.state.plants = [{ ...session('small') }];
    const at = t.camera.view().worldToScreen({ x: slot.x, y: slot.y - 30 });
    for (let i = 0; i < 2; i++) tap(t.canvas, at.x + 17, at.y);
    expect(t.camera.pose().zoom).toBeGreaterThan(2);
    expect(t.opened).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++) tap(t.canvas, 60, 200);
    expect(t.camera.isOverview()).toBe(true);
  });

  it('the second tap held and pulled down zooms in with one thumb', () => {
    const t = setup({ size: PHONE });
    tap(t.canvas, 200, 300);
    touch(t.canvas, 'pointerdown', 200, 300);
    touch(t.canvas, 'pointermove', 200, 310);
    touch(t.canvas, 'pointermove', 200, 430);
    expect(t.camera.pose().zoom).toBeGreaterThan(2);
    const { zoom } = t.camera.pose();
    touch(t.canvas, 'pointermove', 200, 370);
    expect(t.camera.pose().zoom).toBeLessThan(zoom);
    touch(t.canvas, 'pointerup', 200, 370);
    expect(t.camera.pose().zoom).toBeGreaterThan(1.2);
  });

  it('one finger of a pinch lifts: the other goes on dragging without a jump', () => {
    const t = setup({ size: PHONE });
    touch(t.canvas, 'pointerdown', 150, 300, 1);
    touch(t.canvas, 'pointerdown', 250, 300, 2);
    touch(t.canvas, 'pointermove', 50, 300, 1);
    touch(t.canvas, 'pointermove', 350, 300, 2);
    const before = t.camera.pose();
    expect(before.zoom).toBeCloseTo(3);
    touch(t.canvas, 'pointerup', 50, 300, 1);
    expect(t.camera.pose()).toEqual(before);
    touch(t.canvas, 'pointermove', 340, 300, 2);
    const px = t.camera.base().scale * before.zoom;
    expect((t.camera.pose().x - before.x) * px).toBeCloseTo(10);
  });

  it('a finger whose lift was never told does not make the next drag a pinch', () => {
    const t = setup({ size: PHONE });
    touch(t.canvas, 'pointerdown', 150, 300, 1);
    touch(t.canvas, 'pointermove', 170, 300, 1);
    const before = t.camera.pose();
    // no pointerup; the next touch is the first finger on the screen again
    touch(t.canvas, 'pointerdown', 250, 500, 7, true);
    touch(t.canvas, 'pointermove', 220, 500, 7, true);
    const { zoom, x } = t.camera.pose();
    expect(zoom).toBeCloseTo(before.zoom, 6);
    expect((x - before.x) * t.camera.base().scale * zoom).toBeCloseTo(30);
    // a second finger beside it is still a pinch
    touch(t.canvas, 'pointerdown', 320, 500, 8, false);
    touch(t.canvas, 'pointermove', 370, 500, 8, false);
    expect(t.camera.pose().zoom).toBeGreaterThan(zoom * 1.2);
  });

  it('a touch that stops a running view does not press the plant under it', () => {
    const t = setup({ size: PHONE, still: false });
    t.camera.glideTo({ zoom: 3, x: 800, y: 560 }, { animate: false });
    t.camera.grab();
    t.camera.release({ x: 900, y: 0 });
    t.camera.update(0.05);
    const asked = t.hitTest.mock.calls.length;
    tap(t.canvas, 200, 300);
    expect(t.camera.coasting()).toBe(false);
    expect(t.hitTest.mock.calls.length).toBe(asked);
  });
});
