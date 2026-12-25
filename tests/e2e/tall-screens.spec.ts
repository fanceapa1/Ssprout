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

  test('oasis: the tall palms stand whole above the world, and one painting serves every view (ADR 0434)', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDev(page);
    const got = await page.evaluate(async () => {
      const s = window.sprout!;
      if (s.scenery().viewed !== 'oasis') await s.showScenery('oasis');
      s.camera.autoFocus(false);
      s.setWeather('sun');
      s.setTime('noon');
      const at = async (y: number) => {
        s.camera.glideTo({ zoom: 1, x: 1300, y }, { animate: false });
        await s.camera.settle();
        await s.scenePainted();
      };
      await at(500);
      s.settleAmbience();
      await s.lightReady();
      const first = s.sceneStats();
      await s.freeze();
      const c = document.querySelector<HTMLCanvasElement>('#garden')!;
      const ctx = c.getContext('2d')!;
      const box = c.getBoundingClientRect();
      const k = c.width / box.width;
      /** mean grey of a world rect */
      const grey = (x: number, y: number, w: number, h: number) => {
        const a = s.camera.toClient({ x, y });
        const b = s.camera.toClient({ x: x + w, y: y + h });
        const { data } = ctx.getImageData(Math.round((a.x - box.left) * k), Math.round((a.y - box.top) * k), Math.round((b.x - a.x) * k), Math.round((b.y - a.y) * k));
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
        return sum / (data.length / 4);
      };
      // the tallest crown's heart beside open sky, just over the world's top and just under it
      const over = grey(1130, -40, 40, 34) - grey(1410, -40, 70, 34);
      const under = grey(1130, 6, 40, 34) - grey(1410, 6, 70, 34);
      s.unfreeze();
      for (const y of [700, 300, 700, 500]) await at(y);
      const last = s.sceneStats();
      return { over, under, top: first.lastView!.rect.y, paints: last.paints - first.paints, same: JSON.stringify(last.lastView) === JSON.stringify(first.lastView) };
    });
    console.log('palms against the sky:', JSON.stringify(got));
    expect(got.top).toBeLessThan(-100);
    expect(got.over).toBeGreaterThan(12);
    expect(got.under).toBeGreaterThan(12);
    expect(got).toMatchObject({ paints: 0, same: true });
  });
});

test.describe('a phone pinched out to the whole garden', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });

  test('the light and the rain cover all it shows, not only the resting view', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDev(page);
    for (const [light, weather] of [['night', 'sun'], ['sunset', 'sun'], ['noon', 'rain']] as const) {
      const got = await page.evaluate(
        async ([light, weather]) => {
          const s = window.sprout!;
          s.unfreeze();
          s.camera.autoFocus(false);
          s.setWeather(weather);
          s.setTime(light);
          s.camera.overview({ animate: false });
          await s.camera.settle();
          const rest = s.camera.state().view.visible;
          s.camera.zoomTo(0.01, undefined, { animate: false });
          await s.camera.settle();
          s.settleAmbience();
          await s.scenePainted();
          await s.lightReady();
          await s.freeze();
          const c = document.querySelector<HTMLCanvasElement>('#garden')!;
          const { visible } = s.camera.state().view;
          const k = c.height / visible.h;
          const ctx = c.getContext('2d')!;
          const mean = (x: number, y: number, w: number, h: number) => {
            const { data } = ctx.getImageData(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
            let sum = 0;
            for (let i = 0; i < data.length; i += 4) sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
            return sum / (data.length / 4);
          };
          // across the edges of the resting view: its top and bottom, and its left side on the paper below
          const [top, bottom, left] = [(rest.y - visible.y) * k, (rest.y + rest.h - visible.y) * k, (rest.x - visible.x) * k];
          const low = (1300 - visible.y) * k;
          // the step across a line, less how the picture goes on changing just beside it
          const step = (at: (d: number) => number) => Math.abs(at(-5) - at(1)) - Math.min(Math.abs(at(-13) - at(-5)), Math.abs(at(1) - at(9)));
          return {
            rest: rest.w,
            wide: visible.w,
            top: step((d) => mean(0, top + d, c.width, 4)),
            bottom: step((d) => mean(0, bottom + d, c.width, 4)),
            left: step((d) => mean(left + d, low, 4, 200)),
          };
        },
        [light, weather] as const,
      );
      console.log(`${light} ${weather}: ${JSON.stringify(got)}`);
      expect(got.wide).toBeGreaterThan(got.rest + 300);
      for (const at of ['top', 'bottom', 'left'] as const) expect.soft(got[at], `${light}, ${weather}: ${at}`).toBeLessThan(3);
    }
  });
});
