import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFrameBudget, sharpenShare } from './frame-budget';

const SHARES = { scene: 5, light: 3, fauna: 3 };

/** a budget whose frames come when the test says so */
function rig(over: Partial<Parameters<typeof createFrameBudget>[0]> = {}) {
  let t = 0;
  const frames: Array<() => void> = [];
  const budget = createFrameBudget({ frameMs: 12, shares: SHARES, now: () => t, onFrame: (cb) => frames.push(cb), later: (cb) => cb(), ...over });
  return {
    budget,
    advance: (ms: number) => void (t += ms),
    frame: () => frames.splice(0).forEach((cb) => cb()),
    pending: () => frames.length,
  };
}

describe('frame budget (ADR 0396)', () => {
  it('lets a kind alone spend the whole frame, then asks it to wait', () => {
    const { budget } = rig();
    const scene = budget.share('scene');
    expect(scene.left()).toBe(12);
    scene.spend(7);
    expect(scene.left()).toBe(5);
    scene.spend(5.5);
    expect(scene.left()).toBeLessThan(0);
  });

  it('resolves nextFrame after the frame starts, and gives the next frame a fresh budget', async () => {
    const { budget, frame } = rig();
    const scene = budget.share('scene');
    scene.spend(12);
    let woke = false;
    void scene.nextFrame().then(() => (woke = true));
    await Promise.resolve();
    expect(woke).toBe(false);
    frame();
    await Promise.resolve();
    expect(woke).toBe(true);
    expect(scene.left()).toBe(12);
  });

  it('carries the overrun of a long part into the next frames', () => {
    const { budget, frame } = rig();
    const fauna = budget.share('fauna');
    fauna.spend(28);
    frame();
    expect(budget.spent()).toBe(16);
    expect(fauna.left()).toBeLessThan(0);
    void fauna.nextFrame();
    frame();
    expect(budget.spent()).toBe(4);
    expect(fauna.left()).toBe(8);
  });

  it('keeps a share for a kind that has asked lately, until it has been served', () => {
    const { budget } = rig();
    const scene = budget.share('scene');
    const light = budget.share('light');
    const fauna = budget.share('fauna');
    light.left();
    fauna.left();
    expect(scene.left()).toBe(12 - 3 - 3);
    light.spend(2);
    expect(scene.left()).toBe(12 - 2 - 3);
    fauna.spend(3);
    expect(scene.left()).toBe(12 - 5);
  });

  it('a kind with no work stops holding a share after a moment', () => {
    const { budget, advance } = rig();
    budget.share('light').left();
    expect(budget.share('scene').left()).toBe(9);
    advance(200);
    expect(budget.share('scene').left()).toBe(12);
  });

  it('two kinds in one frame never add up to more than the frame', () => {
    const { budget, frame } = rig();
    const scene = budget.share('scene');
    const fauna = budget.share('fauna');
    const light = budget.share('light');
    const total: number[] = [];
    for (let f = 0; f < 20; f++) {
      let used = 0;
      for (const k of [scene, fauna, light]) {
        const allow = Math.min(k === scene ? 12 : 8, k.left());
        if (allow > 0) {
          const ms = Math.min(allow, 4);
          k.spend(ms);
          used += ms;
        }
      }
      total.push(used);
      frame();
    }
    expect(Math.max(...total)).toBeLessThanOrEqual(12);
    expect(total.reduce((a, b) => a + b, 0)).toBeGreaterThan(20 * 8);
  });

  it('gives no share where there are no animation frames, so unit tests paint as before', () => {
    expect(sharpenShare('scene')).toBeNull();
  });

  describe('without animation frames', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('assumes a frame after the fallback delay', async () => {
      const budget = createFrameBudget({ frameMs: 12, shares: SHARES, onFrame: undefined, fallbackMs: 40 });
      const scene = budget.share('scene');
      scene.spend(12);
      let woke = false;
      void scene.nextFrame().then(() => (woke = true));
      await vi.advanceTimersByTimeAsync(39);
      expect(woke).toBe(false);
      await vi.advanceTimersByTimeAsync(5);
      expect(woke).toBe(true);
    });
  });
});
