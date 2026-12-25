import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RecordingCanvas, PaintRecorder } from '../scene/paint-record';
import type { Ctx2D } from './canvas';
import { cutTo, holdParts, holdTo } from './cut';

const BOX = [{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 20 }, { x: 10, y: 20 }];

let uninstall: () => void;
beforeEach(() => (uninstall = new PaintRecorder({ hash: false }).install()));
afterEach(() => uninstall());

/** A context that writes down its calls, each with the blend it is made with. */
function target(w = 100, h = 80): { ctx: Ctx2D; log: string[] } {
  const log: string[] = [];
  const inner = new RecordingCanvas(w, h).getContext() as Record<string, unknown>;
  const ctx = new Proxy(inner, {
    get(t, key) {
      const v = t[key as string];
      if (typeof v !== 'function') return v;
      return (...a: unknown[]) => {
        log.push(`${String(key)}(${a.map((x) => (typeof x === 'object' ? '·' : String(x))).join(',')})${['fill', 'drawImage'].includes(String(key)) ? ` ${String(t.globalCompositeOperation)}` : ''}`);
        return (v as (...b: unknown[]) => unknown)(...a);
      };
    },
    set: (t, key, v) => ((t[key as string] = v), true),
  });
  return { ctx: ctx as unknown as Ctx2D, log };
}

const painted = (log: string[]) => log.filter((l) => /^(fill|drawImage)/.test(l));
const boxes = (log: string[]) => log.filter((l, i) => l.startsWith('rect') && log[i + 1] === 'clip()');

describe('smooth cuts', () => {
  it('cutTo keeps what lies inside one filled path, and never clips', () => {
    const { ctx, log } = target();
    cutTo({ ctx }, BOX, BOX);
    expect(log.filter((l) => l.startsWith('fill'))).toEqual(['fill(nonzero) destination-in']);
    expect(log.some((l) => l.startsWith('clip'))).toBe(false);
  });

  it('cutTo with no shape clears the layer', () => {
    const { ctx, log } = target();
    cutTo({ ctx });
    expect(log).toContain('clearRect(0,0,100,80)');
  });

  it('holdTo copies only the shape’s own pixels and puts the old picture back beyond the edge', () => {
    const { ctx, log } = target();
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    const lay = holdTo(ctx, [BOX]);
    expect(log).toContain('getImageData(19,19,42,22)');
    lay();
    expect(painted(log)).toEqual(['fill(nonzero) destination-in', 'drawImage(·,0,0,42,22,19,19,42,22) lighter']);
    // clips are boxes of whole pixels, which have no edge to smooth
    expect(boxes(log)).toEqual(['rect(19,19,42,22)', 'rect(19,19,42,22)']);
  });

  it('holdTo outside takes the paint off the shapes only, and does not bound the marks', () => {
    const { ctx, log } = target();
    const lay = holdTo(ctx, [BOX], { outside: true });
    expect(boxes(log)).toEqual([]);
    lay();
    expect(painted(log)).toEqual(['fill(nonzero) destination-out', 'drawImage(·,0,0,22,12,9,9,22,12) lighter']);
  });

  it('holdParts copies and lays a large box in bands of rows that meet, and paints what holdTo paints', () => {
    const big = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 500 }, { x: 0, y: 500 }];
    const a = target(1000, 500);
    const parts = holdParts(a.ctx, [big]);
    let pauses = 0;
    let r = parts.next();
    for (; !r.done; r = parts.next()) pauses++;
    expect(a.log.filter((l) => l.startsWith('getImageData'))).toEqual(['getImageData(0,0,1000,131)', 'getImageData(0,131,1000,131)', 'getImageData(0,262,1000,131)', 'getImageData(0,393,1000,107)']);
    for (const _ of r.value()) pauses++;
    expect(pauses).toBe(12);
    const b = target(1000, 500);
    holdTo(b.ctx, [big])();
    expect(b.log).toEqual(a.log);
  });

  it('holdTo stays on the canvas and inside `within`', () => {
    const a = target(20, 15);
    holdTo(a.ctx, [BOX])();
    expect(a.log).toContain('getImageData(9,9,11,6)');
    const b = target();
    holdTo(b.ctx, [BOX], { within: { x: 12, y: 0, w: 5, h: 100 } })();
    expect(b.log).toContain('getImageData(11,9,7,12)');
  });

  it('off the canvas nothing is copied and nothing shows', () => {
    const { ctx, log } = target(5, 5);
    holdTo(ctx, [BOX])();
    expect(log).toContain('rect(9,9,0,0)');
    expect(log.some((l) => /^(getImageData|drawImage|fill)/.test(l))).toBe(false);
    expect(log.filter((l) => l.startsWith('save')).length).toBe(log.filter((l) => l.startsWith('restore')).length);
  });
});
