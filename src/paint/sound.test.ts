import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeCanvas, type AnyCanvas } from './canvas';
import { checkPictures, unusable, watchPicture } from './sound';

/**
 * A canvas that does what the trial needs: whole-canvas fills, `multiply` under a clip that keeps the
 * middle 72 %, and reads. `drops`: like the phone, it lays nothing for a clipped `multiply`.
 */
function canvasOf(w: number, h: number, drops = false) {
  const px = new Uint8ClampedArray(w * h * 4);
  const events = new Map<string, () => void>();
  const state = { lost: false };
  let clipped = false;
  let op = 'source-over';
  const all = (f: (i: number, inside: boolean) => void) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f((y * w + x) * 4, Math.hypot(x / w - 0.5, y / h - 0.5) < 0.36);
  };
  const ctx = {
    canvas: null as unknown,
    fillStyle: '',
    set globalCompositeOperation(v: string) {
      op = v;
    },
    save: () => {},
    restore: () => ((clipped = false), (op = 'source-over')),
    setTransform: () => {},
    beginPath: () => {},
    lineTo: () => {},
    closePath: () => {},
    clip: () => (clipped = true),
    fillRect: () => all((i) => px.set(ctx.fillStyle === '#ece4d5' ? [236, 228, 213, 255] : [120, 60, 30, 153], i)),
    clearRect: () => px.fill(0),
    drawImage: () => {
      if (drops && clipped && op === 'multiply') return;
      all((i, inside) => inside && px.set([161, 119, 93, 255], i));
    },
    getImageData: (x: number, y: number, rw: number, rh: number) => ({ data: px.slice((y * w + x) * 4, (y * w + x + rw * rh) * 4) }),
    isContextLost: () => state.lost,
  };
  const canvas = { width: w, height: h, getContext: () => ctx, addEventListener: (t: string, f: () => void) => events.set(t, f) };
  ctx.canvas = canvas;
  return { canvas: canvas as unknown as AnyCanvas, px, state, event: (t: string) => events.get(t)?.() };
}

describe('whether a picture can be trusted (ADR 0426)', () => {
  const real = (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas;
  beforeEach(() => {
    checkPictures();
    (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = class {
      constructor(w: number, h: number) {
        return canvasOf(w, h).canvas as unknown as object;
      }
    };
  });
  afterEach(() => {
    checkPictures(false);
    (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = real;
  });
  /** something on it: one grey line right across */
  const paint = (c: { px: Uint8ClampedArray }) => c.px.fill(200);

  it('tries the canvas itself, and leaves it clear for the painter', () => {
    const c = canvasOf(120, 80);
    const judge = watchPicture(c.canvas)!;
    expect(c.px.every((v) => v === 0)).toBe(true);
    paint(c);
    expect(judge()).toBeNull();
  });
  it('knows a canvas that drops clipped washes, whatever is painted on it; the picture can still be shown', () => {
    const c = canvasOf(120, 80, true);
    const judge = watchPicture(c.canvas)!;
    expect(c.px.every((v) => v === 0)).toBe(true);
    paint(c);
    expect(judge()).toEqual({ kind: 'clip', detail: '120x80, 236 for 161' });
    expect(unusable(judge()!)).toBe(false);
  });
  it('sees a lost canvas, also one the browser has given back empty', () => {
    const a = canvasOf(120, 80);
    const first = watchPicture(a.canvas)!;
    paint(a);
    a.state.lost = true;
    expect(first()).toMatchObject({ kind: 'lost' });
    const b = canvasOf(120, 80);
    const second = watchPicture(b.canvas)!;
    b.event('contextlost');
    paint(b);
    expect(second()).toMatchObject({ kind: 'lost' });
    expect(unusable(second()!)).toBe(true);
  });
  it('sees a picture with nothing on it, but one faint mark is enough, and a close view of the sky may be bare', () => {
    const c = canvasOf(120, 80);
    const judge = watchPicture(c.canvas)!;
    expect(judge()).toMatchObject({ kind: 'bare' });
    expect(judge({ mayBeBare: true })).toBeNull();
    // the row in the middle of the first of the 24 read
    c.px.set([254, 255, 255, 3], 120 * 4 + 40);
    expect(judge()).toBeNull();
  });
  it('looks at nothing until it is turned on', () => {
    checkPictures(false);
    expect(watchPicture(makeCanvas(40, 40))).toBeNull();
  });
});
