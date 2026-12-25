import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';

/**
 * A phone's upright mount sees past the world's top, and pinched out past its foot (ADRs 0123, 0448): the sky and the ground run on there,
 * so no straight line shows where the painting ends (ADR 0432).
 */

/**
 * The step in the still frame across the world's top and bottom rows: how far the mean colour of
 * the 4 device rows on one side is from the 4 on the other, less how it goes on changing just beside.
 */
async function steps(page: Page, light: 'noon' | 'sunset' | 'night'): Promise<{ top: number; bottom: number }> {
  return page.evaluate(async (at) => {
    const s = window.sprout!;
    s.unfreeze();
    s.setWeather('sun');
    s.setTime(at);
    // pinched out: both ends of the world are inside the painting's mount
    s.camera.glideTo({ zoom: 0, x: 800, y: 500 }, { animate: false });
    await s.camera.settle();
    s.settleAmbience();
    await s.scenePainted();
    await s.lightReady();
    await s.freeze();
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    const { width: W } = c;
    // device px of the world's top row, and per world unit, at the view on the stage
    const { view } = s.camera.state();
    const k = (view.scale * W) / c.clientWidth;
    const top = -view.visible.y * k;
    const ctx = c.getContext('2d')!;
    // the middle 420 world units: at the oasis's side the palms' crowns end at the world's top
    const w = Math.round(420 * k);
    const x0 = Math.round((W - w) / 2);
    const mean = (y: number) => {
      const { data } = ctx.getImageData(x0, Math.round(y), w, 4);
      const sum = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) for (let j = 0; j < 3; j++) sum[j]! += (data[i + j]! * data[i + 3]! + 255 * (255 - data[i + 3]!)) / 255;
      return sum.map((v) => v / (w * 4));
    };
    const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    const step = (y: number) => {
      const [a, b, d, e] = [mean(y - 13), mean(y - 5), mean(y + 1), mean(y + 9)] as [number[], number[], number[], number[]];
      return far(b, d) - Math.min(far(a, b), far(d, e));
    };
    return { top: step(top), bottom: step(top + 1000 * k) };
  }, light);
}

test.describe('tall phones: no line where the painting ends (ADR 0432)', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

  for (const garden of ['japanese-garden', 'waterfall', 'oasis', 'coast'] as const) {
    test(`${garden}: the sky and the ground run on past the world, by day and night`, async ({ page }) => {
      test.slow();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openDev(page);
      await page.evaluate(async (id) => {
        const s = window.sprout!;
        if (s.scenery().viewed !== id) await s.showScenery(id);
      }, garden);
      for (const light of ['noon', 'sunset', 'night'] as const) {
        const got = await steps(page, light);
        console.log(`${garden} ${light}: top ${got.top.toFixed(2)}, bottom ${got.bottom.toFixed(2)}`);
        expect.soft(got.top, `${light}: the top`).toBeLessThan(2);
        expect.soft(got.bottom, `${light}: the bottom`).toBeLessThan(2.5);
      }
    });
  }
});
