import { describe, expect, it } from 'vitest';
import { WORLD_H } from '../render/viewport';
import { drawRunOn, drawSkyOn, laidDown, onPixelRows, pastSides, pastWorld, RUN_ON, runOnFade, runOnNoise, runOnPixels } from './run-on';

describe('the wash past the world (ADR 0432)', () => {
  const noise = runOnNoise();

  it('is whole at the edge, gone at its reach, and never steps on the way', () => {
    // below, a tongue may stop crisply: within some 20 units, still far from a line
    for (const [side, most] of [['above', 0.04], ['below', 0.06]] as const) {
      const reach = RUN_ON[side];
      for (let x = 0; x < 1600; x += 53) {
        expect(runOnFade(noise, x, 0, side)).toBe(1);
        expect(runOnFade(noise, x, reach, side)).toBeLessThan(0.02);
        for (let d = 1; d <= reach; d++) expect(Math.abs(runOnFade(noise, x, d, side) - runOnFade(noise, x, d - 1, side))).toBeLessThan(most);
      }
    }
  });

  it('has a front that wanders, below by more than a hand’s breadth: no level band (seam 4)', () => {
    const half = Array.from({ length: 60 }, (_, i) => {
      let d = 0;
      while (runOnFade(noise, i * 25, d, 'below') > 0.5) d++;
      return d;
    });
    expect(Math.max(...half) - Math.min(...half)).toBeGreaterThan(80);
  });

  it('goes on in the colour of the edge and spreads as it goes', () => {
    const w = 60;
    const edge = new Uint8ClampedArray(w * 4);
    for (let x = 0; x < w; x++) edge.set(x < 30 ? [200, 100, 40, 200] : [40, 100, 200, 100], x * 4);
    const px = runOnPixels(edge, w, 40, { from: (x) => x, r: (d) => 1 + d * 0.4, left: () => 1 });
    const at = (x: number, y: number) => [...px.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
    expect(at(5, 0)).toEqual([200, 100, 40, 200]);
    expect(at(55, 0)).toEqual([40, 100, 200, 100]);
    const spread = (y: number) => Math.abs(at(27, y)[3]! - at(32, y)[3]!);
    expect(spread(0)).toBe(100);
    expect(spread(39)).toBeLessThan(40);
  });

  it('leaves bare paper bare', () => {
    expect(runOnPixels(new Uint8ClampedArray(80), 20, 10, { from: (x) => x + 3, r: () => 2, left: () => 1 }).every((v) => v === 0)).toBe(true);
  });

  it('is for views past the world only', () => {
    expect(pastWorld({ x: 0, y: 0, w: 1600, h: WORLD_H })).toEqual({ above: false, below: false });
    expect(pastWorld({ x: 500, y: -150, w: 600, h: 1300 })).toEqual({ above: true, below: true });
  });
});

/** A context that records what it is asked, with a device transform of `d` px per unit, moved by `f`. */
function recorder(d: number, f: number) {
  const calls: Array<[string, ...unknown[]]> = [];
  const own: Record<string, unknown> = { getTransform: () => ({ a: d, d, e: 130.4, f }) };
  const ctx = new Proxy(own, { get: (t, k) => t[k as string] ?? ((...a: unknown[]) => void calls.push([k as string, ...a])) });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('pictures that meet past the world', () => {
  it('end on whole device rows', () => {
    const { ctx } = recorder(1.37, 200.4);
    const r = onPixelRows(ctx, { x: 0, y: 0, w: 1600, h: WORLD_H });
    for (const y of [r.y, r.y + r.h]) expect(Math.abs(y * 1.37 + 200.4 - Math.round(y * 1.37 + 200.4))).toBeLessThan(1e-6);
    expect(Math.abs(r.y)).toBeLessThan(0.5);
  });

  it('the sky is drawn once as it is, unless the view comes near its top', () => {
    const { ctx, calls } = recorder(1.3, 197);
    const drawn: unknown[][] = [];
    const visible = { x: 500, y: -110, w: 600, h: 1300 };
    drawSkyOn(ctx, { x: 0, y: -240, w: 1600, h: 740 }, visible, { drawSky: (_c, ...a) => void drawn.push(a), stats: () => ({ composes: 1 }) });
    expect(drawn).toEqual([[visible]]);
    expect(calls).toEqual([]);
  });

  it('nothing runs on above the world under a painting that goes on there itself (ADR 0448)', () => {
    const { ctx, calls } = recorder(1.3, 197);
    const from = (y: number) => ({ canvas: { width: 1600, height: 1000 - y } as HTMLCanvasElement, view: { rect: { x: 0, y, w: 1600, h: 1000 - y }, scale: 1 } });
    const above = { x: 0, y: -456, w: 1100, h: 1000 };
    // a close painting from -180 laid over an overview that starts at the world's top, and one that starts at -180 itself
    drawRunOn(ctx, from(0), above, 1, from(-180));
    drawRunOn(ctx, from(-180), above, 1);
    expect(calls.filter(([k]) => k === 'drawImage')).toEqual([]);
  });

  it('a painting is laid down to its last whole row, both ends on whole device rows (seam 11)', () => {
    const { ctx } = recorder(3.545, 200.4);
    const shown = (scale: number) => ({ canvas: { width: 10, height: Math.ceil(WORLD_H * scale) } as HTMLCanvasElement, view: { rect: { x: 0, y: 0, w: 1600, h: WORLD_H }, scale } });
    expect(laidDown(ctx, shown(1.5)).rows).toBe(1500);
    const phone = laidDown(ctx, shown(0.70909));
    expect(phone.rows).toBe(709);
    expect(Math.abs(phone.y + phone.h - (709 / 710) * WORLD_H)).toBeLessThan(0.5 / 3.545 + 1e-9);
    for (const y of [phone.y, phone.y + phone.h]) expect(Math.abs(y * 3.545 + 200.4 - Math.round(y * 3.545 + 200.4))).toBeLessThan(1e-6);
  });

  it('beside the world a pulled view gets the mirror image, any other view one drawing as it is (seam 10)', () => {
    const inside = recorder(1.3, 0);
    const got: unknown[] = [];
    const rest = { x: 0, y: 0, w: 1600, h: 1000 };
    pastSides(inside.ctx, rest, (v) => got.push(v));
    pastSides(inside.ctx, undefined, (v) => got.push(v));
    expect(got).toEqual([rest, undefined]);
    expect(inside.calls).toEqual([]);

    got.length = 0;
    const pulled = recorder(1.3, 0);
    pastSides(pulled.ctx, { x: -100, y: 0, w: 1100, h: 2000 }, (v) => got.push(v));
    expect(got).toEqual([{ x: -100, y: 0, w: 1100, h: 2000 }, { x: -1000, y: 0, w: 1100, h: 2000 }]);
    expect(pulled.calls).toContainEqual(['translate', 0, 0]);
    expect(pulled.calls).toContainEqual(['scale', -1, 1]);
  });
});
