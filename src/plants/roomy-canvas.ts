import { PAINTED_ON } from '../paint/canvas';

/**
 * Canvases that keep their memory when their size is set again (ADR 0433). A browser without GPU drawing asks
 * the page's thread for new memory after every resize, and the sprite worker, which sizes a work canvas for each
 * of a plant's 5 to 150 wet layers, waited there for most of its time.
 */

/** The most pixels kept, whatever is asked for, and how many times what is asked for: all are cleared for every layer. */
const KEEP = { pixels: 1 << 16, times: 4 };
/** Where new memory took longer than `WAIT_MS` it is worth clearing more. */
const KEEP_MORE = { pixels: 1 << 18, times: 16 };
const WAIT_MS = 4;
const STEP = 64;
const roomy = (v: number) => Math.ceil(v / STEP) * STEP;

type Rect8 = [number, number, number, number, number, number, number, number];

/** Makes every canvas of this scope roomy. Pixels stay the same: wet layers name the part they read and draw. */
export function useRoomyCanvases(scope: { OffscreenCanvas: typeof OffscreenCanvas } = globalThis): void {
  const Plain = scope.OffscreenCanvas;
  if (typeof OffscreenCanvasRenderingContext2D === 'undefined' || !('reset' in OffscreenCanvasRenderingContext2D.prototype)) return;
  let kept = KEEP;
  class Roomy extends Plain {
    /** the size asked for; once it was set again, the canvas itself may be larger */
    #w: number;
    #h: number;
    constructor(w: number, h: number) {
      super(w, h);
      this.#w = w;
      this.#h = h;
    }
    override get width(): number {
      return this.#w;
    }
    override set width(v: number) {
      this.#w = v;
      this.#clear();
    }
    override get height(): number {
      return this.#h;
    }
    override set height(v: number) {
      this.#h = v;
      const asked = this.#w * v;
      const [w, h] = [super.width, super.height];
      const keep = w * h <= Math.max(kept.pixels, asked * kept.times);
      if (asked <= 1) {
        super.width = this.#w;
        super.height = v;
      } else if (!keep || v > h || this.#w > w) {
        super.width = roomy(keep ? Math.max(w, this.#w) : this.#w);
        super.height = roomy(keep ? Math.max(h, v) : v);
        const t0 = performance.now();
        this.#clear();
        if (performance.now() - t0 > WAIT_MS) kept = KEEP_MORE;
        return;
      }
      this.#clear();
    }
    /** as setting a size does; marks end at the size asked for, since a path cut there is rasterised a little differently */
    #clear(): void {
      const ctx = this.getContext('2d');
      if (!ctx) return;
      ctx.reset();
      ctx.beginPath();
      ctx.rect(0, 0, this.#w, this.#h);
      ctx.clip();
    }
    /** its canvas is larger than what was asked for */
    static larger(c: unknown): c is Roomy {
      return c instanceof Roomy && (c.#ground.width !== c.#w || c.#ground.height !== c.#h);
    }
    get #ground(): { width: number; height: number } {
      return { width: super.width, height: super.height };
    }
  }
  scope.OffscreenCanvas = Roomy;

  // drawn scaled, a part of a canvas ends otherwise than a whole one: cut it out first
  const pen = OffscreenCanvasRenderingContext2D.prototype;
  const draw = pen.drawImage as (this: OffscreenCanvasRenderingContext2D, image: CanvasImageSource, ...at: number[]) => void;
  pen.drawImage = function (this: OffscreenCanvasRenderingContext2D, image: CanvasImageSource, ...at: number[]) {
    if (!Roomy.larger(image)) return draw.call(this, image, ...at);
    const [x, y, w, h, dx, dy, dw, dh] = (at.length < 8 ? [0, 0, image.width, image.height, at[0], at[1], at[2] ?? image.width, at[3] ?? image.height] : at) as Rect8;
    if (w === dw && h === dh) return draw.call(this, image, x, y, w, h, dx, dy, dw, dh);
    const part = new Plain(w, h);
    const ctx = part.getContext('2d', PAINTED_ON)!;
    draw.call(ctx, image, -x, -y);
    draw.call(this, part, 0, 0, w, h, dx, dy, dw, dh);
  } as typeof pen.drawImage;
}
