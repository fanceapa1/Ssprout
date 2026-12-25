import { describe, expect, it } from 'vitest';
import { BELOW, centreRange, clampPose, createCamera, minZoomOf, overviewPose } from './camera';
import { EDGE_GIVE, FLING_TAU, give, pulled, ZOOM_GIVE } from './hand';
import { createViewport, WORLD_H, WORLD_W } from './viewport';

const phone = createViewport(390, 844, 3);
const at = { x: 195, y: 300 };
const by = (dx: number, dy: number) => ({ x: at.x + dx, y: at.y + dy });
const open = (reducedMotion = false) => createCamera({ base: phone, reducedMotion });
/** close enough that there is room on every side */
const close = { zoom: 3.5, x: 800, y: 560 };
function run(cam: ReturnType<typeof open>, seconds: number, dt = 1 / 60): void {
  for (let t = 0; t < seconds; t += dt) cam.update(dt);
}
const inside = (cam: ReturnType<typeof open>): boolean => {
  const p = cam.pose();
  const q = clampPose(phone, p);
  return Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.zoom - q.zoom) < 1e-6;
};

describe('give', () => {
  it('follows about half at first, then less and less, and never passes its most', () => {
    expect(give(1, 100)).toBeCloseTo(0.55, 1);
    expect(give(200, 100)).toBeLessThan(100);
    expect(give(200, 100) - give(190, 100)).toBeLessThan(give(20, 100) - give(10, 100));
    expect([give(-5, 100), give(50, 0)]).toEqual([0, 0]);
    for (const over of [3, 40, 400]) expect(pulled(give(over, 100), 100)).toBeCloseTo(over, 6);
  });
});

describe('a finger on the painting', () => {
  it('moves it 1:1 at rest, where the sides are off the screen', () => {
    const cam = open();
    const under = cam.view().screenToWorld(at);
    cam.grab();
    cam.drag(at, by(-60, 0));
    expect(cam.view().worldToScreen(under).x).toBeCloseTo(at.x - 60);
    expect(cam.isOverview()).toBe(false);
  });

  it('two fingers zoom about their middle and carry it along, in one movement', () => {
    const cam = open();
    cam.glideTo(close, { animate: false });
    const under = cam.view().screenToWorld(at);
    cam.grab();
    cam.drag(at, by(30, -20), 1.3);
    const now = cam.view().worldToScreen(under);
    expect(now.x).toBeCloseTo(at.x + 30);
    expect(now.y).toBeCloseTo(at.y - 20);
    expect(cam.pose().zoom).toBeCloseTo(3.5 * 1.3);
  });

  it('a pinch out ends at the whole garden, gives way a little past it, and comes back', () => {
    const cam = open();
    cam.grab();
    cam.drag(at, at, 0.2);
    const least = minZoomOf(phone);
    expect(cam.pose().zoom).toBeLessThan(least);
    expect(cam.pose().zoom).toBeGreaterThan(least * Math.exp(-ZOOM_GIVE.out));
    cam.release();
    run(cam, 1.5);
    expect(cam.pose().zoom).toBeCloseTo(least);
    expect(cam.moving()).toBe(false);
  });

  it('pinched out past the limit, every window shrinks about its middle', () => {
    for (const [w, h] of [[844, 390], [768, 1024], [1024, 768], [390, 844]] as const) {
      const base = createViewport(w, h, 2);
      const cam = createCamera({ base });
      const m = { x: w / 2, y: h / 2 };
      cam.glideTo({ zoom: 0.01, x: 800, y: 500 }, { animate: false });
      const before = cam.view().visible;
      cam.grab();
      for (let i = 0; i < 8; i++) cam.drag(m, m, 0.8);
      const { visible } = cam.view();
      expect(visible.w).toBeGreaterThan(before.w * 1.03);
      expect(visible.x + visible.w / 2).toBeCloseTo(before.x + before.w / 2);
      if (w > 720) expect(visible.y + visible.h / 2).toBeCloseTo(before.y + before.h / 2);
      const bare = { left: Math.max(0, -visible.x), right: Math.max(0, visible.x + visible.w - WORLD_W) };
      expect(bare.left).toBeCloseTo(bare.right);
    }
  });

  it('pulls back along the same way it was pulled past an edge', () => {
    const cam = open();
    cam.glideTo(close, { animate: false });
    cam.grab();
    const start = cam.pose();
    for (let i = 0; i < 40; i++) cam.drag(at, by(50, 0));
    const px = phone.scale * close.zoom;
    const { x0 } = centreRange(phone, close.zoom);
    expect(cam.pose().x).toBeLessThan(x0);
    expect((x0 - cam.pose().x) * px).toBeLessThan(390 * EDGE_GIVE);
    for (let i = 0; i < 40; i++) cam.drag(at, by(-50, 0));
    expect(cam.pose().x).toBeCloseTo(start.x, 3);
  });

  it('an axis with nothing off the screen stays put', () => {
    const cam = open();
    const { y } = overviewPose(phone);
    cam.grab();
    cam.drag(at, by(-30, 200));
    expect(cam.pose().y).toBeCloseTo(y);
  });
});

describe('letting go', () => {
  it('runs on in the same direction, slows down exponentially and rests', () => {
    const cam = open();
    cam.glideTo(close, { animate: false });
    const x = cam.pose().x;
    cam.grab();
    cam.release({ x: -400, y: 0 });
    expect(cam.coasting()).toBe(true);
    cam.update(1 / 60);
    const first = cam.pose().x - x;
    run(cam, FLING_TAU);
    const before = cam.pose().x;
    cam.update(1 / 60);
    // one time constant later it goes 1/e as fast
    expect((cam.pose().x - before) / first).toBeCloseTo(Math.exp(-1), 1);
    run(cam, 4);
    expect(cam.moving()).toBe(false);
    // it stops a little early: below 12 px a second nothing is seen to move
    expect((cam.pose().x - x) * phone.scale * close.zoom / (400 * FLING_TAU)).toBeGreaterThan(0.95);
    expect(cam.state().reason).not.toBe('session');
  });

  it('covers the same way at 60 and at 120 frames a second', () => {
    const end = (dt: number): number => {
      const cam = open();
      cam.glideTo(close, { animate: false });
      cam.grab();
      cam.release({ x: 700, y: -300 });
      run(cam, 5, dt);
      return cam.pose().x;
    };
    expect(end(1 / 60)).toBeCloseTo(end(1 / 120), 0);
  });

  it('runs a little past an edge and springs back inside', () => {
    for (const speed of [{ x: 9000, y: 0 }, { x: -9000, y: 9000 }, { x: 0, y: -5000 }]) {
      const cam = open();
      cam.glideTo(close, { animate: false });
      cam.grab();
      cam.release(speed);
      let out = 0;
      for (let t = 0; t < 4; t += 1 / 60) {
        cam.update(1 / 60);
        const p = cam.pose();
        const q = clampPose(phone, p);
        out = Math.max(out, Math.hypot(p.x - q.x, p.y - q.y) * phone.scale * p.zoom);
      }
      expect(out).toBeGreaterThan(5);
      expect(out).toBeLessThan(100);
      expect(inside(cam)).toBe(true);
      expect(cam.moving()).toBe(false);
    }
  });

  it('a card that closes while the view runs on under it does not make it jump', () => {
    const steps = [true, false].map((closes) => {
      const cam = open();
      cam.setInset({ bottom: 400 });
      cam.glideTo({ zoom: 3, x: 800, y: 700 }, { animate: false });
      cam.grab();
      cam.release({ x: 0, y: -3000 });
      cam.update(0.016);
      if (closes) cam.setInset(null);
      let most = 0;
      for (let i = 0; i < 300 && cam.moving(); i++) {
        const { y } = cam.pose();
        cam.update(1 / 60);
        most = Math.max(most, Math.abs(cam.pose().y - y) * phone.scale * 3);
      }
      if (closes) expect(inside(cam)).toBe(true);
      return most;
    });
    expect(steps[0]).toBeLessThanOrEqual(steps[1]! + 1);
  });

  it('a new touch stops it where it is, also on the way back from an edge', () => {
    const cam = open();
    cam.glideTo(close, { animate: false });
    cam.grab();
    cam.release({ x: 3000, y: 0 });
    run(cam, 0.35);
    cam.grab();
    const here = cam.pose();
    run(cam, 1);
    expect(cam.pose()).toEqual(here);
    cam.drag(at, at);
    expect(cam.pose().x).toBeCloseTo(here.x, 4);
  });

  it('settle() ends a fling where it would have ended', () => {
    const [a, b] = [open(), open()];
    for (const cam of [a, b]) {
      cam.glideTo(close, { animate: false });
      cam.grab();
      cam.release({ x: 500, y: 200 });
    }
    a.settle();
    run(b, 5);
    expect(a.pose().x).toBeCloseTo(b.pose().x, 3);
    expect(a.moving()).toBe(false);
  });

  it('reduced motion: stops at the edge, does not run on, and turns round at once', () => {
    const cam = open(true);
    cam.glideTo(close, { animate: false });
    cam.grab();
    for (let i = 0; i < 40; i++) cam.drag(at, by(50, 0));
    const { x0 } = centreRange(phone, close.zoom);
    expect(cam.pose().x).toBeCloseTo(x0);
    cam.drag(at, by(-20, 0));
    expect((cam.pose().x - x0) * phone.scale * close.zoom).toBeCloseTo(20);
    cam.release({ x: -2000, y: 0 });
    expect(cam.coasting()).toBe(false);
  });

  it('a glide takes over from a fling, and the painting never leaves the screen', () => {
    const cam = open();
    cam.grab();
    cam.drag(at, by(0, 0), 3);
    cam.release({ x: 0, y: -6000 });
    run(cam, 0.2);
    cam.overview();
    expect(cam.coasting()).toBe(false);
    run(cam, 3);
    expect(cam.isOverview()).toBe(true);
    expect(cam.view().worldToScreen({ x: 0, y: WORLD_H }).y).toBeLessThan(844 - BELOW.hidden);
  });
});
