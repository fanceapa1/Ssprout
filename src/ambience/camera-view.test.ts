import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Rect } from '../paint/geometry';
import { gardenScene } from '../scene/geometry';

vi.mock('./cast', () => ({
  createCastLight: () => ({
    update: () => true,
    canvas: { width: 640, height: 400 },
    has: () => true,
    prepare: () => {},
    setDetail: () => {},
    paintDetailStep: () => false,
    detail: () => null,
    version: () => 0,
    stats: () => ({ plates: 1, composes: 1, paintMs: 0, detail: null, detailMs: 0 }),
  }),
}));

import { createAmbience } from './ambience';
import { only, pinnedState } from './daylight';
import { RAIN, rainTarget, weatherArea } from './sim';

const calls: Array<[string, unknown[]]> = [];
/** a 2D context that takes every call, and notes them with `log` */
function fakeContext(canvas: object, log = false): CanvasRenderingContext2D {
  const own: Record<string, unknown> = {
    canvas,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return new Proxy(own, { get: (t, k) => t[k as string] ?? ((...a: unknown[]) => void (log && calls.push([k as string, a]))), set: () => true }) as unknown as CanvasRenderingContext2D;
}
class FakeCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return fakeContext(this);
  }
}
beforeAll(() => void vi.stubGlobal('OffscreenCanvas', FakeCanvas));
afterAll(() => void vi.unstubAllGlobals());

/** An upright phone at 390 × 844: what it shows at rest, and pinched out to the whole garden. */
const REST: Rect = { x: 250, y: -456, w: 1100, h: 2380 };
const OUT: Rect = { x: 0, y: -600, w: 1600, h: 3463 };

describe('the weather’s area for a camera', () => {
  it('is the overview’s own for every view inside it', () => {
    for (const v of [REST, { x: 400, y: 100, w: 300, h: 600 }]) expect(weatherArea(REST, v)).toBe(REST);
    const desk = { x: 0, y: 90, w: 1600, h: 820 };
    expect(weatherArea(desk, { x: 700, y: 200, w: 500, h: 260 })).toBe(desk);
  });

  it('holds a view past it, on the world’s width, and stays put through small pans', () => {
    const a = weatherArea(REST, OUT);
    expect([a.x, a.w]).toEqual([0, 1600]);
    expect(a.y).toBeLessThanOrEqual(OUT.y);
    expect(a.y + a.h).toBeGreaterThanOrEqual(OUT.y + OUT.h);
    const seen = new Set<string>();
    for (let x = 250; x >= 0; x -= 5) seen.add(JSON.stringify(weatherArea(REST, { ...REST, x })));
    expect(seen.size).toBeLessThanOrEqual(3);
  });

  it('gets no more than three worlds of rain, however far out', () => {
    for (const layer of RAIN.layers) expect(rainTarget(layer, weatherArea(REST, OUT))).toBe(layer.count * 3);
  });
});

describe('a phone pinched out past its resting view', () => {
  const amb = createAmbience({ scene: { ...gardenScene }, seed: 'pinched', area: REST });
  const draw = (fn: (ctx: CanvasRenderingContext2D) => void) => {
    calls.length = 0;
    fn(fakeContext({ width: 780, height: 1688 }, true));
    return calls;
  };

  it('has the night’s light over all it shows', () => {
    amb.update({ dt: 0, phase: 'idle', weather: null, emitters: [], light: pinnedState(only('night')), visible: OUT });
    const drawn = draw((ctx) => amb.drawLighting(ctx, 1, OUT)).filter(([k, a]) => k === 'drawImage' && a.length === 9);
    // [canvas, source ×4, x, y, w, h]: the light above the world and below it
    const [above, below] = drawn.map(([, a]) => ({ y: a[6] as number, h: a[8] as number }));
    expect(above!.y).toBeLessThanOrEqual(OUT.y);
    expect(above!.y + above!.h).toBeCloseTo(0, 6);
    expect(below!.y).toBeCloseTo(1000, 6);
    expect(below!.y + below!.h).toBeGreaterThanOrEqual(OUT.y + OUT.h);
  });

  it('has the rain’s grey over all it shows', () => {
    amb.preview = 'rain';
    amb.settle();
    amb.update({ dt: 0, phase: 'idle', weather: null, emitters: [], light: pinnedState(only('midday')), visible: OUT });
    const fills = draw((ctx) => amb.drawAir(ctx, OUT)).filter(([k]) => k === 'fillRect');
    expect(fills.map(([, a]) => a)).toContainEqual([OUT.x, OUT.y, OUT.w, OUT.h]);
  });
});
