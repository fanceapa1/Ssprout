import { describe, expect, it } from 'vitest';
import { gpuEpoch, recoveryWait, watchGpu } from './gpu-loss';

function setUp(blank = false) {
  const canvas = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const timers: { fn: () => void; ms: number }[] = [];
  let t = 0;
  let draws = 0;
  const state = { blank };
  const end = watchGpu({
    canvas,
    doc: doc as unknown as Document,
    blank: () => state.blank,
    redraw: () => draws++,
    now: () => t,
    after: (fn, ms) => timers.push({ fn, ms }),
  });
  return { canvas, doc, timers, state, end, draws: () => draws, wait: (ms: number) => (t += ms), restore: () => canvas.dispatchEvent(new Event('contextrestored')) };
}

describe('a lost GPU (ADR 0431)', () => {
  it('draws again at once when the GPU is back, in a new epoch', () => {
    const w = setUp();
    const before = gpuEpoch();
    w.restore();
    expect(gpuEpoch()).toBe(before + 1);
    expect(w.draws()).toBe(1);
  });

  it('draws again when the page is shown with blank layers, and not when they are there', () => {
    const w = setUp();
    w.doc.dispatchEvent(new Event('visibilitychange'));
    expect(w.draws()).toBe(0);
    w.state.blank = true;
    w.doc.visibilityState = 'hidden';
    w.doc.dispatchEvent(new Event('visibilitychange'));
    expect(w.draws()).toBe(0);
    w.doc.visibilityState = 'visible';
    w.doc.dispatchEvent(new Event('visibilitychange'));
    expect(w.draws()).toBe(1);
  });

  it('lets a GPU that keeps failing be: longer and longer waits, one draw for all losses meanwhile', () => {
    expect([0, 1, 2, 3, 4, 9].map(recoveryWait)).toEqual([0, 0, 1000, 2000, 4000, 30_000]);
    const w = setUp();
    w.restore();
    w.restore();
    expect(w.draws()).toBe(2);
    for (let i = 0; i < 20; i++) w.restore();
    expect(w.draws()).toBe(2);
    expect(w.timers.map((x) => x.ms)).toEqual([1000]);
    w.timers.shift()!.fn();
    expect(w.draws()).toBe(3);
    w.restore();
    expect(w.timers.map((x) => x.ms)).toEqual([2000]);
    // a quiet minute, and the next loss is a first one again
    w.timers.shift()!.fn();
    w.wait(60_001);
    w.restore();
    expect(w.draws()).toBe(5);
  });

  it('stops with its owner, also a draw it still owed', () => {
    const w = setUp();
    for (let i = 0; i < 3; i++) w.restore();
    w.end();
    w.timers[0]!.fn();
    w.restore();
    expect(w.draws()).toBe(2);
  });
});
