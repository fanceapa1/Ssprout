import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openUi, plantSession } from './ui-helpers';

/**
 * The dock's Gardens section (ADR 0244): choosing a garden switches the one on view, and the
 * planting flow offers that garden's spots. All four gardens are offered to everyone.
 */

const viewed = (page: Page) => page.evaluate(() => window.sprout!.scenery().viewed);
const ready = (page: Page) => page.evaluate(() => window.sprout!.showScenery(window.sprout!.scenery().viewed));
const section = (page: Page) => page.locator('.dock-section[data-section="gardens"]');
const card = (page: Page, id: string) => section(page).locator(`button.garden-card[data-scenery="${id}"]`);

async function shownSeedlings(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await window.sprout!.plantsReady();
    return window.sprout!.plants.state().seedlings.map((p) => p.id);
  });
}

test.describe('gardens · choosing the garden on view (ADR 0244)', () => {
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

  test('released: without ?dev the Gardens section offers all four, a new garden opens on the Japanese garden, and the choice is kept', async ({ page }) => {
    // no `?dev`: no debug API, only what a visitor sees
    await page.goto('./');
    await expect(section(page).locator('button.garden-card')).toHaveCount(4, { timeout: 30_000 });
    expect(await page.evaluate(() => 'sprout' in window)).toBe(false);
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'waterfall')).toContainText('Rocky waterfall');
    await expect(card(page, 'oasis')).toContainText('Ksar oasis');
    await expect(card(page, 'coast')).toContainText('Greek coast');
    await card(page, 'waterfall').click();
    await expect(card(page, 'waterfall')).toHaveAttribute('aria-pressed', 'true');
    // saved with the garden: a reload opens on the waterfall
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('studysprout:v1') ?? '{}').scenery)).toBe('waterfall');
    await page.reload();
    await expect(card(page, 'waterfall')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'false');
  });

  test('released: without ?dev the coast opens, takes a session, survives a reload, and the way back works', async ({ page }) => {
    test.setTimeout(120_000);
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('studysprout:v1') ?? '{}') as { scenery?: string; session?: { sceneryId: string } | null });
    await page.goto('./');
    await card(page, 'coast').click({ timeout: 30_000 });
    await expect(card(page, 'coast')).toHaveAttribute('aria-pressed', 'true');
    await plantSession(page, { species: 'sea-daffodil' });
    await expect.poll(async () => (await stored()).session?.sceneryId).toBe('coast');
    await page.reload();
    await expect(card(page, 'coast')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await expect(page.locator('.panel')).toHaveAttribute('data-view', 'focus');
    await card(page, 'japanese-garden').click();
    await expect.poll(async () => (await stored()).scenery).toBe('japanese-garden');
    await expect(page.locator('[data-ui="pill"] button.pill-away')).toContainText('Growing on the Greek coast');
  });

  test('lists the four gardens, the one on view marked; choosing the waterfall switches', async ({ page }) => {
    await openUi(page);
    await expect(section(page).getByRole('heading', { name: 'Gardens' })).toBeVisible();
    await expect(section(page).locator('button.garden-card')).toHaveCount(4);
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'japanese-garden')).toContainText('Japanese garden');
    await expect(card(page, 'waterfall')).toContainText('Rocky waterfall');
    await expect(card(page, 'waterfall')).toHaveAttribute('aria-pressed', 'false');
    await card(page, 'waterfall').click();
    await ready(page);
    expect(await viewed(page)).toBe('waterfall');
    await expect(card(page, 'waterfall')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'false');
    // the garden left behind keeps its live overview (ADR 0285)
    await page.evaluate(() => window.sprout!.ui.gardenThumbsReady());
    expect(await page.evaluate(() => window.sprout!.ui.gardenThumbs())).toEqual([
      { id: 'japanese-garden', source: 'live' },
      { id: 'waterfall', source: 'live' },
      { id: 'oasis', source: 'painted' },
      // its shipped still (ADR 0399)
      { id: 'coast', source: 'painted' },
    ]);
  });

  test('plants in the waterfall through the real flow, and switching back hides its seedling', async ({ page }) => {
    await openUi(page);
    await card(page, 'waterfall').click();
    await ready(page);
    const waterfallSlots = await page.evaluate(() => window.sprout!.slots().map((s) => s.id));
    await page.locator('.panel').getByRole('button', { name: 'Start studying' }).click();
    const sheet = page.locator('dialog[data-dialog="planting"]');
    await expect(sheet.locator('.plant-card[data-species-id="fx-violet"] .plant-habitat')).toContainText(/plunge pool|by the pool|grassy banks|beside the trail|the cliff|mossy ledges/);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await plantSession(page, { species: 'fx-violet', begin: false });
    const markerIds = await page.locator('button.marker[data-slot-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-slot-id')!));
    expect(markerIds.length).toBeGreaterThan(0);
    for (const id of markerIds) expect(waterfallSlots).toContain(id);
    await page.locator('.placement-bar').getByRole('button', { name: 'Begin' }).click();
    await expect(page.locator('.panel')).toHaveAttribute('data-view', 'focus');
    const session = await page.evaluate(() => window.sprout!.state().session!);
    expect(session.sceneryId).toBe('waterfall');
    expect(waterfallSlots).toContain(session.slotId);
    expect(await shownSeedlings(page)).toContain(session.id);

    await card(page, 'japanese-garden').click();
    await ready(page);
    expect(await viewed(page)).toBe('japanese-garden');
    expect(await shownSeedlings(page)).not.toContain(session.id);
    // the session keeps counting in its own garden
    expect(await page.evaluate(() => window.sprout!.state().session?.sceneryId)).toBe('waterfall');

    // the pill offers the way back to the seedling's garden
    const away = page.locator('[data-ui="pill"] button.pill-away');
    await expect(away).toBeVisible();
    await expect(away).toContainText('Growing in the rocky waterfall');
    await away.click();
    await ready(page);
    expect(await viewed(page)).toBe('waterfall');
    await expect(away).toBeHidden();
  });

  test('phone: a plant whose coast spots are all outside the crop still shows one, and can be planted', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openUi(page);
    await card(page, 'coast').click();
    await ready(page);
    await page.locator('.panel').getByRole('button', { name: 'Start studying' }).click();
    const sheet = page.locator('dialog[data-dialog="planting"]');
    await sheet.locator('.plant-card[data-species-id="sea-daffodil"]').click();
    await sheet.getByRole('button', { name: 'Choose a spot' }).click();
    await page.evaluate(() => window.sprout!.camera.settle());
    await page.locator('button.marker[data-slot-id]:not([hidden])').first().click();
    await page.locator('.placement-bar').getByRole('button', { name: 'Begin' }).click();
    await expect(page.locator('.panel')).toHaveAttribute('data-view', 'focus');
    expect(await page.evaluate(() => window.sprout!.state().session?.sceneryId)).toBe('coast');
  });

  test('keyboard operable: Tab to a card, Enter chooses it', async ({ page }) => {
    await openUi(page);
    await card(page, 'japanese-garden').focus();
    await page.keyboard.press('Tab');
    await expect(card(page, 'waterfall')).toBeFocused();
    await page.keyboard.press('Enter');
    await ready(page);
    expect(await viewed(page)).toBe('waterfall');
    await page.keyboard.press('Shift+Tab');
    await expect(card(page, 'japanese-garden')).toBeFocused();
    await page.keyboard.press('Space');
    await ready(page);
    expect(await viewed(page)).toBe('japanese-garden');
  });

  test('phone width: the cards stack, inside the page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openUi(page);
    await page.evaluate(() => window.sprout!.ui.dockReady());
    const boxes = await section(page).locator('button.garden-card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    expect(boxes).toHaveLength(4);
    for (const b of boxes) {
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(390);
    }
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.top).toBeGreaterThanOrEqual(boxes[i - 1]!.bottom - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await card(page, 'waterfall').click();
    await ready(page);
    expect(await viewed(page)).toBe('waterfall');
  });
});

test.describe('gardens · each garden’s flora (ADR 0250)', () => {
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

  const sheet = (page: Page) => page.locator('dialog[data-dialog="planting"]');
  async function listed(page: Page): Promise<string[]> {
    await page.locator('.panel').getByRole('button', { name: 'Start studying' }).click();
    await expect(sheet(page)).toBeVisible();
    const ids = await sheet(page).locator('.plant-card').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.speciesId!));
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    return ids.sort();
  }
  const flora = (page: Page, id: 'japanese-garden' | 'waterfall') => page.evaluate((s) => window.sprout!.flora(s).sort(), id);

  test('the waterfall’s planting sheet lists its own flora and the fixtures; the garden keeps its own', async ({ page }) => {
    await openUi(page);
    const garden = await listed(page);
    expect(garden).toEqual(await flora(page, 'japanese-garden'));
    expect(garden).toContain('lotus');

    await card(page, 'waterfall').click();
    await ready(page);
    const falls = await listed(page);
    expect(falls).toEqual(await flora(page, 'waterfall'));
    expect(falls).not.toContain('lotus');
    // the species shared by biology (the art tasks add the waterfall's own)
    for (const id of ['japanese-maple', 'maidenhair-fern', 'susuki-grass', 'violet', 'wild-strawberry']) expect(falls).toContain(id);
    // the dev fixtures grow everywhere
    const fixtures = (ids: string[]) => ids.filter((id) => id.startsWith('fx-'));
    expect(fixtures(falls).length).toBeGreaterThan(0);
    expect(fixtures(falls)).toEqual(fixtures(garden));
  });

  test('the herbarium is one book; with two gardens in it, each specimen names its garden', async ({ page }) => {
    await openUi(page);
    const book = page.locator('dialog[data-dialog="herbarium"]');
    const press = (gardens: Array<[string, 'japanese-garden' | 'waterfall']>) =>
      page.evaluate((list) => {
        const now = window.sprout!.now();
        const pressed = list.map(([speciesId, sceneryId]) => ({ speciesId, sceneryId, seed: 1, plantedAt: now - 86_400_000, removedAt: now, taskName: '' }));
        window.sprout!.setState({ pressed });
      }, gardens);
    const openBook = async (count: number) => {
      await page.locator('.menu').getByRole('button', { name: 'Pressed flowers' }).click();
      await expect(book.locator('.specimen')).toHaveCount(count);
    };

    await press([['lotus', 'japanese-garden']]);
    await openBook(1);
    await expect(book.locator('.specimen-garden')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(book).toBeHidden();

    await press([
      ['lotus', 'japanese-garden'],
      ['violet', 'waterfall'],
    ]);
    await openBook(2);
    await expect(book.locator('.specimen[data-scenery-id="japanese-garden"] .specimen-garden')).toHaveText('in the Japanese garden');
    await expect(book.locator('.specimen[data-scenery-id="waterfall"] .specimen-garden')).toHaveText('in the rocky waterfall');
    await expect(book.locator('.specimen-native').first()).toHaveAttribute('lang', 'ja-Latn');
  });
});
