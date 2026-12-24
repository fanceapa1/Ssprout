/**
 * The wet layers' work-canvas pool gives its memory back after a quiet period (devlog 158): the
 * pooled canvases shrink to 1×1 once no layer was released for `WORK_QUIET_MS`, and grow again on demand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaintRecorder, RecordingCanvas } from '../scene/paint-record';
import { WORK_QUIET_MS, acquireWork, releaseWork, trimWork, workPixels } from './canvas';

describe('work-canvas pool trim', () => {
  let uninstall: () => void = () => {};
  beforeEach(() => {
    uninstall = new PaintRecorder({ hash: false }).install();
  });
  afterEach(() => {
    vi.useRealTimers();
    uninstall();
  });

  it('shrinks the pooled canvases once a whole quiet period passes without a wet layer', () => {
    vi.useFakeTimers();
    releaseWork(acquireWork(300, 200));
    expect(workPixels()).toBe(300 * 200);
    vi.advanceTimersByTime(WORK_QUIET_MS - 1);
    // a layer released just before the period ends keeps the canvases for another period
    releaseWork(acquireWork(300, 200));
    vi.advanceTimersByTime(WORK_QUIET_MS);
    expect(workPixels()).toBe(300 * 200);
    vi.advanceTimersByTime(WORK_QUIET_MS);
    expect(workPixels()).toBe(1);
  });

  it('sizes a trimmed canvas again when a layer borrows it', () => {
    const a = acquireWork(120, 80);
    const b = acquireWork(64, 64);
    releaseWork(a);
    releaseWork(b);
    expect(trimWork()).toBe(120 * 80 + 64 * 64 - 2);
    expect(workPixels()).toBe(2);
    const c = acquireWork(50, 40);
    expect([c.canvas.width, c.canvas.height]).toEqual([50, 40]);
    releaseWork(c);
  });
});

it('a wet layer works in main memory: its pixels are read back for every drying', () => {
  const uninstall = new PaintRecorder({ hash: false }).install();
  const asked = vi.spyOn(RecordingCanvas.prototype, 'getContext');
  // more than the pool holds, so at least one is new
  const items = Array.from({ length: 6 }, () => acquireWork(8, 8));
  expect(asked.mock.calls.length).toBeGreaterThan(0);
  for (const call of asked.mock.calls as unknown[][]) expect(call).toEqual(['2d', { willReadFrequently: true }]);
  items.forEach(releaseWork);
  asked.mockRestore();
  uninstall();
});
