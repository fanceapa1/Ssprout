import type { Page } from '@playwright/test';
import { expect, test, waitBrowserFrames } from './fixtures';
import { openUi } from './ui-helpers';
import { storedOf } from './paint-store';

/**
 * Pre-painting the gardens not on view (ADR 0339): once the Gardens panel is opened, the other
 * gardens' overview paintings go into the paint cache in idle time, so a switch to one paints no
 * landscape; never on a visit that does not open it. Skipped on save-data; paused while a session runs. The coast is
 * never painted ahead (ADR 0399); every garden's card has a shipped picture (ADR 0446).
 */

const prepaint = (page: Page) => page.evaluate(() => window.sprout!.gardens.prepaint());
const stats = (page: Page) => page.evaluate(() => window.sprout!.scenePrepaint());
/** The panel's cards come into view: what starts the pre-paint. */
const openGardens = (page: Page) => page.evaluate(() => window.sprout!.ui.openPanel('gardens'));
const overviews = async (page: Page) => (await storedOf(page, 'scene')).map((e) => e.key.split('|')[0]).sort();

test.describe('gardens · pre-painting the gardens not on view (ADR 0339)', () => {
  // a small stage paints quickly; the pre-paint works the same at any size
  test.beforeEach(({ page }) => page.setViewportSize({ width: 960, height: 600 }));

  test('nothing is pre-painted while the Gardens panel stays closed', async ({ page }) => {
    await openUi(page);
    // the garden on view has settled and has its picture: what follows it is the pre-paint
    await page.waitForFunction(() => window.sprout!.ui.gardenThumbs().find((t) => t.id === 'japanese-garden')?.source === 'live');
    await waitBrowserFrames(page, 90);
    expect(await prepaint(page)).toEqual({ state: 'waiting', reason: null });
    expect(await stats(page)).toMatchObject({ painted: 0, cached: 0, painting: null });
    expect(await overviews(page)).toEqual(['japanese-garden']);
  });

  test('opening the Gardens panel pre-paints the others; a switch afterwards paints no landscape', async ({ page }) => {
    test.setTimeout(180_000);
    await openUi(page);
    await openGardens(page);
    await page.evaluate(() => window.sprout!.gardens.prepaintReady());
    expect(await prepaint(page)).toEqual({ state: 'done', reason: null });
    expect(await stats(page)).toMatchObject({ painted: 2, cancelled: 0, painting: null });
    expect(await overviews(page)).toEqual(['japanese-garden', 'oasis', 'waterfall']);
    // the cards have their shipped pictures (ADR 0446)
    expect(await page.evaluate(() => window.sprout!.ui.gardenThumbs().filter((t) => t.id !== 'japanese-garden'))).toEqual([
      { id: 'waterfall', source: 'painted' },
      { id: 'oasis', source: 'painted' },
      { id: 'coast', source: 'painted' },
    ]);
    // once per paint version: asked again, nothing is painted
    await page.evaluate(() => window.sprout!.gardens.prepaintReady());
    expect((await stats(page)).painted).toBe(2);
    const before = await page.evaluate(() => window.sprout!.sceneStats());
    await page.evaluate(() => window.sprout!.showScenery('oasis'));
    const after = await page.evaluate(() => window.sprout!.sceneStats());
    expect(after.paints).toBe(before.paints);
    expect(after.cacheHits).toBe(before.cacheHits + 1);
  });

  test('a visitor who never opens the coast neither paints it nor requests its chunks', async ({ page }) => {
    test.setTimeout(180_000);
    const urls: string[] = [];
    page.on('request', (r) => void urls.push(r.url()));
    const coast = async () => {
      const found: string[] = [];
      for (const u of new Set(urls.filter((x) => x.endsWith('.js')))) {
        const map = await page.request.get(`${u}.map`);
        // a worker chunk has no map: the preview server answers with the page
        if (map.ok() && !map.headers()['content-type']?.includes('html')) found.push(...((await map.json()) as { sources: string[] }).sources.filter((s) => /scenery\/coast\/(paint-|painters|sky|light|motion|rock-kit)|sets\/creatures-coast/.test(s)));
      }
      return found;
    };
    await openUi(page);
    await openGardens(page);
    await page.evaluate(() => window.sprout!.gardens.prepaintReady());
    expect(urls.some((u) => /\/thumb-[\w-]+\.webp$/.test(u))).toBe(true);
    expect(await coast()).toEqual([]);
    expect(await overviews(page)).not.toContain('coast');
    await page.evaluate(() => window.sprout!.showScenery('coast'));
    expect((await coast()).length).toBeGreaterThan(0);
  });

  test('nothing is pre-painted on save-data; every garden still has its picture', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'connection', { get: () => ({ saveData: true }), configurable: true }));
    await openUi(page);
    await openGardens(page);
    await page.evaluate(() => window.sprout!.gardens.prepaintReady());
    await page.evaluate(() => window.sprout!.ui.gardenThumbsReady());
    expect(await prepaint(page)).toEqual({ state: 'skipped', reason: 'save-data' });
    expect(await stats(page)).toMatchObject({ painted: 0, cached: 0, painting: null });
    expect(await overviews(page)).toEqual(['japanese-garden']);
    expect(await page.evaluate(() => window.sprout!.ui.gardenThumbs().filter((t) => t.id !== 'japanese-garden').map((t) => t.source))).toEqual(['painted', 'painted', 'painted']);
  });

  test('a session start pauses the pre-paint; it goes on once the session ends', async ({ page }) => {
    test.setTimeout(180_000);
    await openUi(page);
    await openGardens(page);
    await expect.poll(async () => (await stats(page)).painting, { timeout: 30_000 }).not.toBeNull();
    await page.evaluate(() => window.sprout!.start(25));
    await expect.poll(async () => (await prepaint(page)).state).toBe('paused');
    const held = await stats(page);
    await waitBrowserFrames(page, 60);
    expect(await stats(page)).toEqual(held);
    expect((await prepaint(page)).state).toBe('paused');
    await page.evaluate(() => window.sprout!.cancel());
    await page.evaluate(() => window.sprout!.gardens.prepaintReady());
    expect(await stats(page)).toMatchObject({ painted: 2, painting: null });
    expect(await overviews(page)).toEqual(['japanese-garden', 'oasis', 'waterfall']);
  });
});
