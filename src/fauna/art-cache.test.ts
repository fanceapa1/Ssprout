import { afterEach, describe, expect, it, vi } from 'vitest';
import { createViewport } from '../render/viewport';
import type { CameraView } from '../render/camera';
import { sealed } from '../paint/seal';
import { ArtCache, paintSet } from './sprite';
import { faunaResolution } from './system';

const part = (res: number) => ({ res });

describe('fauna art cache across resolutions (ADR 0188)', () => {
  it('paints a part at once the first time it is needed', () => {
    const c = new ArtCache();
    c.setRes(2);
    expect(c.get('bee', part)).toEqual({ res: 2 });
    expect(c.painted).toBe(1);
    expect(c.pending).toBe(0);
  });

  it('keeps drawing the old part when the resolution rises, and paints the sharp one in idle time', () => {
    const c = new ArtCache();
    c.setRes(2);
    c.get('bee', part);
    c.setRes(5.4);
    expect(c.get('bee', part)).toEqual({ res: 2 }); // no stall: the old copy draws this frame
    expect(c.pending).toBe(1);
    expect(c.paintPending(10)).toBe(0);
    expect(c.get('bee', part)).toEqual({ res: 5.5 });
    expect(c.painted).toBe(2);
  });

  it('returns to the overview without repainting, and keeps at most two resolutions', () => {
    const c = new ArtCache();
    c.setRes(2);
    c.get('bee', part);
    c.setRes(5);
    c.paintPending(10, () => 0);
    c.get('bee', part);
    c.paintPending(10);
    c.setRes(2);
    expect(c.get('bee', part)).toEqual({ res: 2 });
    expect(c.pending).toBe(0);
    c.setRes(4);
    c.setRes(3);
    // only the current and the previous resolution are kept: 2 and 5 are gone, so it paints anew
    expect(c.get('bee', part)).toEqual({ res: 3 });
  });

  it('paints within a time budget', () => {
    const c = new ArtCache();
    c.setRes(2);
    for (let i = 0; i < 5; i++) c.get(`p${i}`, part);
    c.setRes(4);
    for (let i = 0; i < 5; i++) c.get(`p${i}`, part);
    let t = 0;
    const left = c.paintPending(2, () => (t += 1));
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(5);
  });
});

describe('dropping parts (devlog 261)', () => {
  it('lets go of the matching parts at every resolution, painted or queued, and of nothing else', () => {
    const art = new ArtCache();
    art.setRes(2);
    for (const k of ['koi:1', 'koi:2', 'frog']) art.get(k, () => ({ k }));
    art.setRes(4);
    for (const k of ['koi:1', 'frog']) art.get(k, () => ({ k }));
    expect([art.size, art.pending]).toEqual([3, 2]);
    art.drop(/^koi:/);
    expect([art.size, art.pending]).toEqual([1, 1]);
    art.paintPending(1000);
    expect([art.has('koi:1'), art.has('frog')]).toEqual([false, true]);
  });
});

describe('a part made in pieces (GO5, ADR 0391)', () => {
  /** a set of three sprites, one per piece; `log` records what was painted */
  const log: string[] = [];
  function* set(res: number): Generator<void, { res: number; n: number }, undefined> {
    for (let i = 0; i < 3; i++) {
      log.push(`${res}:${i}`);
      yield;
    }
    return { res, n: 3 };
  }

  it('paints a part made in pieces at once when no other resolution has it', () => {
    log.length = 0;
    const c = new ArtCache();
    c.setRes(2);
    expect(c.getParts('cat', set)).toEqual({ res: 2, n: 3 });
    expect(log).toEqual(['2:0', '2:1', '2:2']);
    expect(c.pending).toBe(0);
  });

  it('paints the sharp copy a piece at a time in idle time, the old copy drawing meanwhile', () => {
    log.length = 0;
    const c = new ArtCache();
    c.setRes(2);
    c.getParts('cat', set);
    c.setRes(4);
    expect(c.getParts('cat', set)).toEqual({ res: 2, n: 3 });
    expect(c.pending).toBe(1);
    // a budget of 0 ms: one piece per call
    expect(c.paintPending(0, () => 0)).toBe(1);
    expect(c.getParts('cat', set)).toEqual({ res: 2, n: 3 });
    expect(c.pending).toBe(1);
    c.paintPending(0, () => 0);
    c.paintPending(0, () => 0);
    expect(c.paintPending(0, () => 0)).toBe(0);
    expect(c.getParts('cat', set)).toEqual({ res: 4, n: 3 });
    expect(log).toEqual(['2:0', '2:1', '2:2', '4:0', '4:1', '4:2']);
    expect(c.painted).toBe(2);
  });

  it('drops a piece under way when the resolution changes again', () => {
    log.length = 0;
    const c = new ArtCache();
    c.setRes(2);
    c.getParts('cat', set);
    c.setRes(4);
    c.getParts('cat', set);
    c.paintPending(0, () => 0);
    c.setRes(2);
    expect(c.pending).toBe(0);
    expect(c.getParts('cat', set)).toEqual({ res: 2, n: 3 });
  });
});

describe('a first paint waits for idle time (GO5b, ADR 0394)', () => {
  function* set(res: number): Generator<void, { res: number }, undefined> {
    for (let i = 0; i < 3; i++) yield;
    return { res };
  }
  const step = (c: ArtCache) => c.paintPending(0, () => 0);

  it('paints at once while `stagger` is off', () => {
    const c = new ArtCache();
    c.setRes(2);
    expect(c.getPartsSoon('owl', set)).toEqual({ res: 2 });
    expect(c.pending).toBe(0);
  });

  it('returns null and queues the key once, then the part after its pieces are in', () => {
    const c = new ArtCache();
    c.setRes(2);
    c.stagger = true;
    expect(c.getPartsSoon('owl', set)).toBeNull();
    expect(c.getPartsSoon('owl', set)).toBeNull();
    expect(c.pending).toBe(1);
    expect(step(c)).toBe(1);
    expect(c.getPartsSoon('owl', set)).toBeNull();
    expect(c.pending).toBe(1);
    step(c);
    step(c);
    expect(step(c)).toBe(0);
    expect(c.getPartsSoon('owl', set)).toEqual({ res: 2 });
    expect(c.painted).toBe(1);
  });

  it('draws the copy at another resolution rather than nothing', () => {
    const c = new ArtCache();
    c.setRes(2);
    c.getPartsSoon('owl', set);
    c.stagger = true;
    c.setRes(4);
    expect(c.getPartsSoon('owl', set)).toEqual({ res: 2 });
  });

  it('paints a key it has painted before at once when both resolutions have lost it', () => {
    const c = new ArtCache();
    c.setRes(2);
    c.getPartsSoon('owl', set);
    c.stagger = true;
    c.setRes(4);
    c.setRes(6);
    expect(c.getPartsSoon('owl', set)).toEqual({ res: 6 });
  });

  it('forgets a piece under way and what it has painted on clear', () => {
    const c = new ArtCache();
    c.setRes(2);
    c.stagger = true;
    c.getPartsSoon('owl', set);
    step(c);
    c.clear();
    expect(c.pending).toBe(0);
    expect(c.getPartsSoon('owl', set)).toBeNull();
  });
});

describe('a set painted an entry at a time (GO5b, ADR 0392)', () => {
  it('pauses after each entry, in order, and returns them all', () => {
    const order: string[] = [];
    const parts = paintSet<{ a: number; b: string }>({ a: () => (order.push('a'), 1), b: () => (order.push('b'), 'x') });
    expect(parts.next().done).toBe(false);
    expect(order).toEqual(['a']);
    expect(parts.next().done).toBe(false);
    const end = parts.next();
    expect(end.done).toBe(true);
    expect(end.value).toEqual({ a: 1, b: 'x' });
  });
});

describe('fauna resolution follows a resting camera', () => {
  const overview = createViewport(1440, 900, 2);
  const cam = (zoom: number, overviewPose: boolean): CameraView => {
    const v = { ...overview, pixelScale: overview.pixelScale * zoom };
    return { view: () => v, detailView: () => v, detailVersion: 1, moving: () => false, isOverview: () => overviewPose };
  };

  it('uses the overview scale at the overview and the close view scale when zoomed', () => {
    expect(faunaResolution(overview, null)).toBe(overview.pixelScale);
    expect(faunaResolution(overview, cam(1, true))).toBe(overview.pixelScale);
    expect(faunaResolution(overview, cam(3, false))).toBeCloseTo(overview.pixelScale * 3);
  });
});

describe('the frame\'s sheet (ADR 0427)', () => {
  /** a canvas that only counts what is cleared and copied */
  const counts = { clears: 0, copies: 0 };
  class FakeCanvas {
    constructor(public width: number, public height: number) {}
    getContext = () => ({ save() {}, restore() {}, setTransform() {}, beginPath() {}, rect() {}, clip() {}, clearRect: () => counts.clears++, drawImage: () => counts.copies++ });
  }
  afterEach(() => vi.unstubAllGlobals());
  const cache = () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    counts.clears = counts.copies = 0;
    return new ArtCache();
  };

  it('gives every picture its own cell of one canvas, composed once a frame', () => {
    const c = cache();
    const owners = [{}, {}, {}, {}, {}];
    let composed = 0;
    const frame = () => {
      c.openSheet();
      const first = owners.map((o) => c.cell(o, 0, 300, () => composed++));
      const again = owners.map((o) => c.cell(o, 0, 300, () => composed++));
      c.closeSheet();
      expect(again).toEqual(first);
      return first;
    };
    const cells = frame();
    expect(composed).toBe(5);
    expect(new Set(cells.map((q) => q.canvas)).size).toBe(1);
    for (const a of cells) for (const b of cells) if (a !== b) expect(Math.abs(a.x - b.x) >= 300 || Math.abs(a.y - b.y) >= 300).toBe(true);
    expect(cells.every((q) => q.x + 300 <= q.canvas.width && q.y + 300 <= q.canvas.height)).toBe(true);
    // the next frame clears the sheet and composes again, on the same canvas
    expect(frame()[0]!.canvas).toBe(cells[0]!.canvas);
    expect(composed).toBe(10);
  });

  it('composes afresh on every call outside a frame', () => {
    const c = cache();
    let composed = 0;
    const o = {};
    c.cell(o, 0, 100, () => composed++);
    c.cell(o, 0, 100, () => composed++);
    expect(composed).toBe(2);
  });

  it('seals a painted canvas into a bitmap where the browser can', () => {
    const bitmap = {};
    expect(sealed({ transferToImageBitmap: () => bitmap } as unknown as OffscreenCanvas)).toBe(bitmap);
    const plain = { width: 1 } as unknown as HTMLCanvasElement;
    expect(sealed(plain)).toBe(plain);
  });
});
