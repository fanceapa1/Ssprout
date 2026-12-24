import type { Page } from '@playwright/test';
import type { SceneryId } from '../../src/core/sceneries';
import { expect, openAt, openDev, test } from './fixtures';

/** The paint workers (ADR 0426): the same picture as the main thread's, painted off it. */

/** The finished landscape with its sky and light, as a hash of the canvas's pixels. */
async function picture(page: Page, scenery: SceneryId, query: string): Promise<{ hash: number; workers: { painted: number; failed: number } | null; mainPlates: number }> {
  await openDev(page, `nopaintcache&e2eat=14:00${query}`);
  return page.evaluate(async (id) => {
    const s = window.sprout!;
    await s.showScenery(id);
    await s.scenePainted();
    s.setTime('noon');
    s.mute({ scene: ['waterSurface'], ambience: ['ambience', 'waterSurface'], plants: '*', fauna: '*' });
    // one still frame asks for the plates of noon, the next one draws them
    for (let i = 0; i < 2; i++) {
      s.settleAmbience();
      await s.freeze();
      await s.scenePainted();
    }
    s.settleAmbience();
    await s.freeze();
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    let hash = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data[i]!, 0x01000193);
    return { hash: hash >>> 0, workers: s.paintWorkers(), mainPlates: s.skyStats()!.paintMs };
  }, scenery);
}

for (const scenery of ['japanese-garden', 'waterfall', 'oasis', 'coast'] as const) {
  test(`the workers paint the picture the main thread paints (${scenery})`, async ({ page }) => {
    test.slow();
    await page.addInitScript(openAt);
    const away = await picture(page, scenery, '');
    expect(away.workers).toMatchObject({ failed: 0 });
    // the paper, a painting, a sky plate and a light plate at least, none of them on the main thread
    expect(away.workers!.painted).toBeGreaterThanOrEqual(4);
    expect(away.mainPlates).toBe(0);
    const here = await picture(page, scenery, '&nopaintworkers');
    expect(here.workers).toBeNull();
    expect(away.hash).toBe(here.hash);
  });
}

test('a first visit draws a landscape before the painting is finished', async ({ page }) => {
  await openDev(page, 'nopaintcache');
  const at = await page.evaluate(() => {
    const mark = (n: string) => performance.getEntriesByName(`sprout:boot:${n}`)[0]!.startTime;
    return { landscape: mark('landscape'), painted: mark('painted') };
  });
  expect(at.landscape).toBeLessThan(at.painted);
});
