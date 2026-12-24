import type { Page } from '@playwright/test';
import type { SceneryId } from '../../src/core/sceneries';
import { expect, openAt, openDev, test } from './fixtures';

/**
 * On an Android phone everything multiplied under a clip was missing: the cliff, the sky (ADR 0426).
 * Here every such draw on a GPU canvas is dropped, which gives that phone's picture.
 */
declare global {
  interface Window {
    __clipped: { memory: number; gpu: string[]; stage: number };
  }
}

function likeThatPhone(): void {
  window.__clipped = { memory: 0, gpu: [], stage: 0 };
  for (const P of [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype] as CanvasRenderingContext2D[]) {
    type State = { cut: boolean; saved: boolean[]; shape: boolean };
    const states = new WeakMap<object, State>();
    const of = (c: object): State => states.get(c) ?? (states.set(c, { cut: false, saved: [], shape: false }), states.get(c)!);
    const { save, restore, beginPath, lineTo, ellipse, clip, drawImage } = P;
    P.save = function () {
      of(this).saved.push(of(this).cut);
      save.call(this);
    };
    P.restore = function () {
      of(this).cut = of(this).saved.pop() ?? of(this).cut;
      restore.call(this);
    };
    P.beginPath = function () {
      of(this).shape = false;
      beginPath.call(this);
    };
    P.lineTo = function (x, y) {
      of(this).shape = true;
      lineTo.call(this, x, y);
    };
    P.ellipse = function (...a: Parameters<typeof ellipse>) {
      of(this).shape = true;
      ellipse.apply(this, a);
    };
    // a clip to a plain rectangle is a scissor, not a shape
    P.clip = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (typeof a[0] === 'object' || of(this).shape) of(this).cut = true;
      (clip as (...b: unknown[]) => void).apply(this, a);
    } as typeof clip;
    P.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (of(this).cut && this.globalCompositeOperation === 'multiply') {
        const onStage = (this.canvas as HTMLCanvasElement).id === 'garden';
        if (this.getContextAttributes().willReadFrequently) window.__clipped.memory++;
        else {
          if (onStage) window.__clipped.stage++;
          else window.__clipped.gpu.push(`${this.canvas.width}x${this.canvas.height}`);
          return;
        }
      }
      (drawImage as (...b: unknown[]) => void).apply(this, a);
    } as typeof drawImage;
  }
}

async function picture(page: Page, scenery: SceneryId): Promise<number> {
  await openDev(page, 'nopaintcache&nopaintworkers&e2eat=14:00');
  return page.evaluate(async (id) => {
    const s = window.sprout!;
    await s.showScenery(id);
    await s.scenePainted();
    s.setTime('noon');
    s.mute({ scene: ['waterSurface'], ambience: ['ambience', 'waterSurface'], plants: '*', fauna: '*' });
    const still = async () => {
      for (let i = 0; i < 2; i++) {
        s.settleAmbience();
        await s.freeze();
        await s.scenePainted();
      }
      s.settleAmbience();
      await s.freeze();
      const c = document.querySelector<HTMLCanvasElement>('#garden')!;
      return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    };
    const data = await still();
    let hash = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data[i]!, 0x01000193);
    return hash >>> 0;
  }, scenery);
}

for (const scenery of ['japanese-garden', 'waterfall', 'oasis', 'coast'] as const) {
  test(`a GPU that drops clipped multiplies does not change the picture (${scenery})`, async ({ page, context }) => {
    test.slow();
    await page.addInitScript(openAt);
    const sound = await picture(page, scenery);
    const phone = await context.newPage();
    await phone.addInitScript(openAt);
    await phone.addInitScript(likeThatPhone);
    const broken = await picture(phone, scenery);
    // a closer view paints its own landscape, sky and light
    await phone.evaluate(async () => {
      const s = window.sprout!;
      s.unfreeze();
      s.camera.autoFocus(false);
      s.camera.glideTo({ x: 700, y: 420, zoom: 2.4 }, { animate: false });
      await s.camera.settle();
      await s.scenePainted();
    });
    const seen = await phone.evaluate(() => window.__clipped);
    expect(seen.memory).toBeGreaterThan(0);
    expect(seen.gpu).toEqual([]);
    expect(broken).toBe(sound);
  });
}
