import type { Page } from '@playwright/test';
import { expect, openAt, openDev, test } from './fixtures';

/**
 * The GPU goes and comes back with every canvas on it blank (ADR 0431). The browser here paints without
 * one, so the loss is played: each canvas not in main memory is cleared and told so.
 */
declare global {
  interface Window {
    __gpu: { lose(silent?: boolean): number; bitmaps: string[]; slowPatterns: number };
  }
}

function playGpu(): void {
  type Any = HTMLCanvasElement | OffscreenCanvas;
  const onGpu: WeakRef<Any>[] = [];
  const known = new WeakSet<object>();
  const inMemory = (c: Any) => (c.getContext('2d') as CanvasRenderingContext2D | null)?.getContextAttributes().willReadFrequently === true;
  for (const P of [HTMLCanvasElement.prototype, OffscreenCanvas.prototype] as HTMLCanvasElement[]) {
    const get = P.getContext;
    P.getContext = function (this: HTMLCanvasElement, kind: string, opts?: CanvasRenderingContext2DSettings) {
      const ctx = get.call(this, kind, opts);
      if (kind === '2d' && !known.has(this)) {
        known.add(this);
        if (!opts?.willReadFrequently) onGpu.push(new WeakRef<Any>(this));
      }
      return ctx;
    } as typeof get;
  }
  const bitmaps: string[] = [];
  const seal = OffscreenCanvas.prototype.transferToImageBitmap;
  OffscreenCanvas.prototype.transferToImageBitmap = function () {
    // a bitmap of a canvas on the GPU is lost with it
    if (!inMemory(this)) bitmaps.push(`${this.width}x${this.height} ${new Error().stack?.split('\n')[2]?.trim() ?? ''}`);
    return seal.call(this);
  };
  const pattern = CanvasRenderingContext2D.prototype.createPattern;
  CanvasRenderingContext2D.prototype.createPattern = function (image, repeat) {
    // filling from a picture in main memory took the coast to 15 frames a second
    if (image instanceof ImageBitmap || inMemory(image as Any)) window.__gpu.slowPatterns++;
    return pattern.call(this, image, repeat);
  };
  window.__gpu = {
    slowPatterns: 0,
    bitmaps,
    lose(silent = false) {
      const all = onGpu.map((r) => r.deref()).filter((c): c is Any => !!c && c.width > 0);
      for (const c of all) c.width = Number(c.width);
      if (!silent) for (const type of ['contextlost', 'contextrestored']) for (const c of all) c.dispatchEvent(new Event(type));
      return all.length;
    },
  };
}

/** Keep the stage as it is now; then how much it has changed since (share of the pixels, %). */
const keep = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    (window as unknown as { __kept: Uint8ClampedArray }).__kept = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  });
const changed = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    const a = (window as unknown as { __kept: Uint8ClampedArray }).__kept;
    const b = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > 8) n++;
    return (100 * n) / a.length;
  });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(openAt);
  await page.addInitScript(playGpu);
});

for (const scenery of ['japanese-garden', 'waterfall', 'oasis', 'coast'] as const) {
  test(`the garden is there again after a lost GPU: at noon, at night, close up, with a session (${scenery})`, async ({ page }) => {
    test.slow();
    await openDev(page, 'nopaintworkers&e2eat=14:00');
    await page.evaluate(async (id) => {
      const s = window.sprout!;
      await s.showScenery(id);
      s.addPlants(12);
      s.start(25);
      await s.plantsReady();
      await s.scenePainted();
    }, scenery);
    for (const [phase, close] of [['noon', false], ['night', false], ['sunset', true]] as const) {
      await page.evaluate(
        async ({ phase, close }) => {
          const s = window.sprout!;
          s.unfreeze();
          s.setTime(phase);
          s.camera.autoFocus(false);
          if (close) s.camera.glideTo({ x: 760, y: 560, zoom: 2.2 }, { animate: false });
          else s.camera.overview({ animate: false });
          await s.camera.settle();
          await s.plants.settle();
          await s.scenePainted();
          s.settleAmbience();
          await s.camera.settle();
          await s.freeze();
          await s.freeze();
        },
        { phase, close },
      );
      await keep(page);
      const before = await page.evaluate(() => window.sprout!.gpuEpoch());
      expect(await page.evaluate(() => window.__gpu.lose())).toBeGreaterThan(3);
      await expect.poll(() => page.evaluate(() => window.sprout!.gpuEpoch()), { timeout: 20_000 }).toBeGreaterThan(before);
      await expect.poll(() => changed(page), { timeout: 20_000, message: `${phase}: pixels changed (%)` }).toBeLessThan(0.3);
    }
    expect(await page.evaluate(() => [window.__gpu.bitmaps, window.__gpu.slowPatterns])).toEqual([[], 0]);
  });
}

test('a page shown again with blank layers and no event draws them again; one with its layers does not', async ({ page }) => {
  await openDev(page, 'nopaintworkers&e2eat=14:00');
  await page.evaluate(async () => {
    const s = window.sprout!;
    await s.scenePainted();
    s.setTime('noon');
    s.settleAmbience();
    await s.freeze();
  });
  await keep(page);
  const show = () => page.evaluate(() => (document.dispatchEvent(new Event('visibilitychange')), window.sprout!.gpuEpoch()));
  const before = await page.evaluate(() => window.sprout!.gpuEpoch());
  expect(await show()).toBe(before);
  await page.evaluate(() => window.__gpu.lose(true));
  expect(await show()).toBe(before + 1);
  expect(await changed(page)).toBeLessThan(0.3);
});

test('the floating timer paints its plant again', async ({ page }) => {
  await openDev(page, 'nopaintworkers&e2eat=14:00');
  await page.evaluate(async () => {
    const s = window.sprout!;
    s.start(25);
    s.advance(10 * 60_000);
    await s.widget.mountHarness();
    // finished: no tick draws the card any more
    s.completeSession();
  });
  /** painted pixels of the card, after clearing it and letting a few frames pass, or as it is */
  const ink = (clear = false) =>
    page.evaluate(async (clear) => {
      const c = document.querySelector<HTMLIFrameElement>('#sprout-widget-harness')!.contentDocument!.querySelector<HTMLCanvasElement>('canvas.ss-art')!;
      if (clear) {
        c.width = Number(c.width);
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
      }
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) n++;
      return n;
    }, clear);
  // the plant is painted in a worker, then grows in
  await expect.poll(() => ink(), { timeout: 30_000 }).toBeGreaterThan(200);
  // once it has, a cleared card stays clear: nothing draws it by itself
  await expect.poll(() => ink(true), { timeout: 20_000 }).toBe(0);
  await page.evaluate(() => {
    window.__gpu.lose();
    const c = document.querySelector<HTMLIFrameElement>('#sprout-widget-harness')!.contentDocument!.querySelector<HTMLCanvasElement>('canvas.ss-art')!;
    c.dispatchEvent(new Event('contextrestored'));
  });
  await expect.poll(() => ink(), { timeout: 20_000 }).toBeGreaterThan(200);
});
