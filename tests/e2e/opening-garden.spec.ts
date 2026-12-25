import type { Page, Route } from '@playwright/test';
import { expect, openDev, test, waitFrames } from './fixtures';

/**
 * Opening another garden (ADR 0429): the card and a message say so while it is painted, a second
 * choice wins, and one that cannot be painted leaves the garden that was there.
 */

const card = (page: Page, id: string) => page.locator(`button.garden-card[data-scenery="${id}"]`);
const label = (page: Page) => page.locator('.stage-opening');
const mark = (page: Page, id: string) => card(page, id).locator('.garden-mark');
const panel = (page: Page) => page.locator('section[data-panel-id="gardens"]');
async function openGardens(page: Page): Promise<void> {
  await page.locator('[data-ui="garden-name"]').click();
  await expect(panel(page)).toBeVisible();
}
const viewed = (page: Page) => page.evaluate(() => window.sprout!.scenery().viewed);
const settled = (page: Page) => page.evaluate(() => window.sprout!.showScenery(window.sprout!.scenery().viewed));

/** Hold every script asked for from now on: a garden's painters cannot land until `release`. */
async function holdScripts(page: Page): Promise<() => Promise<void>> {
  const held: Route[] = [];
  let open = false;
  await page.route('**/*.js', (route) => (open ? route.continue() : void held.push(route)));
  return async () => {
    open = true;
    await Promise.all(held.splice(0).map((r) => r.continue()));
  };
}

test.describe('gardens · opening one (ADR 0429)', () => {
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1470, height: 752 }));

  test('the card and the stage say it is opening, a second choice wins, and both clear once it is painted', async ({ page }) => {
    test.setTimeout(120_000);
    await openDev(page);
    const release = await holdScripts(page);
    await expect(label(page)).toBeHidden();

    await openGardens(page);
    await card(page, 'coast').click();
    await expect(label(page)).toHaveText('Opening the Greek coast…');
    await expect(card(page, 'coast')).toHaveAttribute('aria-busy', 'true');
    await expect(mark(page, 'coast')).toHaveText('Opening…');
    const ring = card(page, 'coast').locator('.opening-ring');
    await expect(ring).toBeVisible();
    await expect(ring).toHaveCSS('animation-name', 'opening-turn');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(ring).toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: null });
    await expect(page.locator('.ui-live')).toHaveText('Opening the Greek coast…');

    await card(page, 'oasis').click();
    await expect(label(page)).toHaveText('Opening the ksar oasis…');
    await expect(card(page, 'oasis')).toHaveAttribute('aria-busy', 'true');
    await expect(card(page, 'coast')).not.toHaveAttribute('aria-busy');
    await expect(mark(page, 'coast')).toHaveText('Open');
    // the panel stays until the garden is there
    await expect(panel(page)).toBeVisible();

    await release();
    await settled(page);
    expect(await viewed(page)).toBe('oasis');
    await expect(label(page)).toHaveText('The ksar oasis is open.');
    await expect(panel(page)).toBeHidden();
    await expect(card(page, 'oasis')).not.toHaveAttribute('aria-busy');
    await expect(mark(page, 'oasis')).toHaveText('Open now');
    await expect(page.locator('.ui-live')).toHaveText('The ksar oasis is open.');
  });

  test('offline, a garden never painted says so and the one on view stays; online it opens', async ({ page, context, errors }) => {
    test.setTimeout(120_000);
    await openDev(page);
    await context.setOffline(true);
    await openGardens(page);
    await card(page, 'coast').click();
    await expect(label(page)).toHaveText('You’re offline, so the Greek coast couldn’t be opened.', { timeout: 30_000 });
    await expect(mark(page, 'coast')).toHaveText('Try again');
    await expect(card(page, 'coast')).toContainText('You’re offline, so the Greek coast couldn’t be opened.');
    await expect(panel(page)).toBeVisible();
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'true');
    await settled(page);
    expect(await viewed(page)).toBe('japanese-garden');
    await expect.poll(() => page.evaluate(() => window.sprout!.scenery().fade), { timeout: 15_000 }).toBe(0);
    // the failed load itself is logged
    errors.length = 0;

    await context.setOffline(false);
    await card(page, 'coast').click();
    await expect(mark(page, 'coast')).toHaveText('Open now', { timeout: 60_000 });
    await expect(panel(page)).toBeHidden();
    errors.length = 0;
  });

  test('offline, the way back ends though nothing of the garden left was stored or can be loaded; so does a visit’s', async ({ page, context, errors }) => {
    test.setTimeout(120_000);
    // no paint cache, and the page itself never loaded the painters: a worker painted the garden
    await openDev(page, 'nopaintcache');
    await context.setOffline(true);
    const back = async () => {
      await expect(label(page)).toHaveAttribute('data-phase', 'offline', { timeout: 30_000 });
      await settled(page);
      expect(await viewed(page)).toBe('japanese-garden');
      await expect.poll(() => page.evaluate(() => window.sprout!.scenery().fade), { timeout: 15_000 }).toBe(0);
      // live, with its landscape: false while it is covered or its painting is missing
      expect(await page.evaluate(() => window.sprout!.drawGarden(document.createElement('canvas')))).toBe(true);
      expect((await page.evaluate(() => window.sprout!.sceneStats())).paints).toBe(1);
      await waitFrames(page, 3);
    };
    await openGardens(page);
    await card(page, 'coast').click();
    await back();

    await page.evaluate(() => {
      const s = window.sprout!;
      return s.visit.enter({ ...structuredClone(s.state()), session: null, waiting: [], scenery: 'coast' }, 'Mika');
    });
    await back();
    expect(await page.evaluate(() => window.sprout!.visit.current())).toBeNull();
    errors.length = 0;

    await context.setOffline(false);
    await card(page, 'coast').click();
    await expect(mark(page, 'coast')).toHaveText('Open now', { timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => window.sprout!.scenery().fade), { timeout: 15_000 }).toBe(0);
    expect((await page.evaluate(() => window.sprout!.paintWorkers()))!.painted).toBeGreaterThan(1);
    errors.length = 0;
  });

  test('phone: the offline label keeps 16 px from the stage edges', async ({ page, context, errors }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await openDev(page);
    await context.setOffline(true);
    await openGardens(page);
    await card(page, 'coast').click();
    await expect(label(page)).toHaveAttribute('data-phase', 'offline', { timeout: 30_000 });
    const gaps = await label(page).evaluate((el) => {
      const [a, b] = [el.getBoundingClientRect(), el.parentElement!.getBoundingClientRect()];
      return [a.left - b.left, b.right - a.right];
    });
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(15.5);
    errors.length = 0;
  });
});
