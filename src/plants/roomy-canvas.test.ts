import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoomyCanvases } from './roomy-canvas';

/** a canvas that notes the sizes its memory was made for */
class Plain {
  made: string[] = [];
  resets = 0;
  private w: number;
  private h: number;
  constructor(w: number, h: number) {
    [this.w, this.h] = [w, h];
  }
  get width() { return this.w; }
  set width(v: number) { this.w = v; this.made.push(`${this.w}x${this.h}`); }
  get height() { return this.h; }
  set height(v: number) { this.h = v; this.made.push(`${this.w}x${this.h}`); }
  getContext() { return { reset: () => void this.resets++, beginPath() {}, rect() {}, clip() {} }; }
}

describe('roomy canvases (ADR 0433)', () => {
  const scope = { OffscreenCanvas: Plain as unknown as typeof OffscreenCanvas };
  beforeEach(() => {
    drawn = [];
    vi.stubGlobal('OffscreenCanvasRenderingContext2D', class { reset() {} drawImage(image: unknown, ...at: number[]) { drawn.push([image, ...at]); } });
    scope.OffscreenCanvas = Plain as unknown as typeof OffscreenCanvas;
    useRoomyCanvases(scope);
  });
  afterEach(() => vi.unstubAllGlobals());
  let drawn: unknown[][] = [];
  const resize = (c: OffscreenCanvas, w: number, h: number) => ((c.width = w), (c.height = h));

  it('are only cleared while they are large enough and not far too large', () => {
    const c = new scope.OffscreenCanvas(1, 1);
    const p = c as unknown as Plain;
    resize(c, 130, 200);
    expect(p.made.at(-1)).toBe('192x256');
    p.made.length = 0;
    p.resets = 0;
    resize(c, 10, 15);
    expect([c.width, c.height, p.made.length]).toEqual([10, 15, 0]);
    expect(p.resets).toBeGreaterThan(0);
    resize(c, 10, 300);
    expect(p.made.at(-1)).toBe('192x320');
  });

  it('give the memory of a large layer back for a small one, and all of it at 1×1', () => {
    const c = new scope.OffscreenCanvas(1, 1);
    const p = c as unknown as Plain;
    resize(c, 600, 500);
    expect(p.made.at(-1)).toBe('640x512');
    resize(c, 20, 20);
    expect(p.made.at(-1)).toBe('64x64');
    resize(c, 1, 1);
    expect(p.made.at(-1)).toBe('1x1');
  });

  it('are drawn as the size asked for; a scaled draw takes a canvas of just that part', () => {
    const c = new scope.OffscreenCanvas(1, 1);
    resize(c, 10, 20);
    const ctx = new OffscreenCanvasRenderingContext2D();
    ctx.drawImage(c, 3, 4);
    ctx.drawImage(c, 0, 0, 10, 20, 3, 4, 10, 20);
    expect(drawn).toEqual([[c, 0, 0, 10, 20, 3, 4, 10, 20], [c, 0, 0, 10, 20, 3, 4, 10, 20]]);
    ctx.drawImage(c, 0, 0, 10, 20, 3, 4, 20, 40);
    const [part, ...at] = drawn.at(-1)!;
    expect(part).not.toBe(c);
    expect([(part as Plain).width, (part as Plain).height, ...at]).toEqual([10, 20, 0, 0, 10, 20, 3, 4, 20, 40]);
  });
});
