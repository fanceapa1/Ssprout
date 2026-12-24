import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openUi, plantSession } from './ui-helpers';

/**
 * The Gardens panel (ADR 0244), under the garden's name: choosing one opens it and closes the panel, and the
 * planting flow offers that garden's spots. All four gardens are offered to everyone.
 */

const viewed = (page: Page) => page.evaluate(() => window.sprout!.scenery().viewed);
const ready = (page: Page) => page.evaluate(() => window.sprout!.showScenery(window.sprout!.scenery().viewed));
const section = (page: Page) => page.locator('section[data-panel-id="gardens"]');
const card = (page: Page, id: string) => page.locator(`button.garden-card[data-scenery="${id}"]`);
const timer = (page: Page) => page.locator('[data-ui="timer"]');

async function openGardens(page: Page): Promise<void> {
  if (!(await section(page).isVisible())) await page.locator('[data-ui="garden-name"]').click();
  await expect(section(page)).toBeVisible();
}
/** Opens a garden from its card; the panel closes once it is there. */
async function choose(page: Page, id: string): Promise<void> {
  await openGardens(page);
  await card(page, id).click();
  await expect(section(page)).toBeHidden({ timeout: 60_000 });
}

async function shownSeedlings(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await window.sprout!.plantsReady();
    return window.sprout!.plants.state().seedlings.map((p) => p.id);
  });
}

test.describe('gardens · choosing the garden on view (ADR 0244)', () => {
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

  test('released: without ?dev the Gardens panel offers all four, a new garden opens on the Japanese garden, and the choice is kept', async ({ page }) => {
    // no `?dev`: no debug API, only what a visitor sees
    await page.goto('./');
    await openGardens(page);
    await expect(section(page).locator('button.garden-card')).toHaveCount(4, { timeout: 30_000 });
    expect(await page.evaluate(() => 'sprout' in window)).toBe(false);
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'waterfall')).toContainText('Rocky waterfall');
    await expect(card(page, 'oasis')).toContainText('Ksar oasis');
    await expect(card(page, 'coast')).toContainText('Greek coast');
    await choose(page, 'waterfall');
    await expect(page.locator('[data-ui="garden-name"]')).toHaveText('Rocky waterfall');
    // saved with the garden: a reload opens on the waterfall
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('studysprout:v1') ?? '{}').scenery)).toBe('waterfall');
    await page.reload();
    await openGardens(page);
    await expect(card(page, 'waterfall')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'false');
  });

  test('released: without ?dev the coast opens, takes a session, survives a reload, and the way back works', async ({ page }) => {
    test.setTimeout(120_000);
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('studysprout:v1') ?? '{}') as { scenery?: string; session?: { sceneryId: string } | null });
    await page.goto('./');
    await choose(page, 'coast');
    await plantSession(page, { species: 'sea-daffodil' });
    await expect.poll(async () => (await stored()).session?.sceneryId).toBe('coast');
    await page.reload();
    await expect(page.locator('[data-ui="garden-name"]')).toHaveText('Greek coast', { timeout: 30_000 });
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await choose(page, 'japanese-garden');
    await expect.poll(async () => (await stored()).scenery).toBe('japanese-garden');
    await expect(timer(page)).toContainText('Growing on the Greek coast');
  });

  test('lists the four gardens with what grows there, the one on view marked; choosing the waterfall switches and closes the panel', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.addPlants(2));
    await openGardens(page);
    await expect(section(page).getByRole('heading', { name: 'Gardens' })).toBeFocused();
    await expect(section(page).locator('button.garden-card')).toHaveCount(4);
    await expect(card(page, 'japanese-garden')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'japanese-garden')).toContainText(/Japanese garden2 plants.*Open now/);
    await expect(card(page, 'waterfall')).toHaveText('Rocky waterfallNo plants yetOpen');
    await expect(card(page, 'waterfall')).toHaveAccessibleDescription(/\w/);
    await expect(card(page, 'waterfall')).toHaveAttribute('aria-pressed', 'false');
    await choose(page, 'waterfall');
    await expect(page.locator('[data-ui="garden-name"]')).toBeFocused();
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
    await choose(page, 'waterfall');
    await ready(page);
    const waterfallSlots = await page.evaluate(() => window.sprout!.slots().map((s) => s.id));
    await plantSession(page, { species: 'fx-violet', begin: false });
    // the spot is named in this garden's words
    await expect(page.locator('.placement-bar')).toContainText(/plunge pool|by the pool|grassy banks|beside the trail|the cliff|mossy ledges/i);
    const markerIds = await page.locator('button.marker[data-slot-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-slot-id')!));
    expect(markerIds.length).toBeGreaterThan(0);
    for (const id of markerIds) expect(waterfallSlots).toContain(id);
    await page.locator('.placement-bar').getByRole('button', { name: 'Begin' }).click();
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    const session = await page.evaluate(() => window.sprout!.state().session!);
    expect(session.sceneryId).toBe('waterfall');
    expect(waterfallSlots).toContain(session.slotId);
    expect(await shownSeedlings(page)).toContain(session.id);

    await choose(page, 'japanese-garden');
    await ready(page);
    expect(await viewed(page)).toBe('japanese-garden');
    expect(await shownSeedlings(page)).not.toContain(session.id);
    // the session keeps counting in its own garden
    expect(await page.evaluate(() => window.sprout!.state().session?.sceneryId)).toBe('waterfall');

    // the timer offers the way back to the plant's garden
    const away = timer(page).getByRole('button', { name: 'Go there' });
    await expect(timer(page)).toContainText('Growing in the rocky waterfall');
    await away.click();
    await ready(page);
    expect(await viewed(page)).toBe('waterfall');
    await expect(away).toBeHidden();
  });

  test('phone: a plant whose coast spots are all outside the crop still shows one, and can be planted', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openUi(page);
    await choose(page, 'coast');
    await ready(page);
    await plantSession(page, { species: 'sea-daffodil' });
    expect(await page.evaluate(() => window.sprout!.state().session?.sceneryId)).toBe('coast');
  });

  test('keyboard operable: Tab to a card, Enter chooses it', async ({ page }) => {
    await openUi(page);
    await openGardens(page);
    await card(page, 'japanese-garden').focus();
    await page.keyboard.press('Tab');
    await expect(card(page, 'waterfall')).toBeFocused();
    await page.keyboard.press('Enter');
    await ready(page);
    expect(await viewed(page)).toBe('waterfall');
    // the panel has closed: its opener has the focus and opens it again
    await expect(page.locator('[data-ui="garden-name"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await card(page, 'japanese-garden').focus();
    await page.keyboard.press('Space');
    await ready(page);
    expect(await viewed(page)).toBe('japanese-garden');
  });

  test('phone width: the cards stack, inside the page, from the garden’s name and from More', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openUi(page);
    await openGardens(page);
    const boxes = await section(page).locator('button.garden-card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    expect(boxes).toHaveLength(4);
    for (const b of boxes) {
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(390);
    }
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.top).toBeGreaterThanOrEqual(boxes[i - 1]!.bottom - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await choose(page, 'waterfall');
    expect(await viewed(page)).toBe('waterfall');
    const more = page.locator('section[data-panel-id="more"]');
    await page.locator('[data-ui="nav"] [data-panel="more"]').click();
    await expect(more.locator('[data-more="gardens"]')).toContainText('Rocky waterfall is open');
    await more.locator('[data-more="gardens"]').click();
    await card(page, 'japanese-garden').click();
    await expect(more).toBeHidden({ timeout: 60_000 });
    expect(await viewed(page)).toBe('japanese-garden');
  });
});

test.describe('gardens · each garden’s flora (ADR 0250)', () => {
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

  const sheet = (page: Page) => page.locator('section[data-panel-id="start"]');
  async function listed(page: Page): Promise<string[]> {
    await timer(page).locator('[data-act="start"]').click();
    await expect(sheet(page)).toBeVisible();
    const ids = await sheet(page).locator('[data-species-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.speciesId!));
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    return ids.sort();
  }
  const flora = (page: Page, id: 'japanese-garden' | 'waterfall') => page.evaluate((s) => window.sprout!.flora(s).sort(), id);

  test('the waterfall’s start panel lists its own flora and the fixtures; the garden keeps its own', async ({ page }) => {
    await openUi(page);
    const garden = await listed(page);
    expect(garden).toEqual(await flora(page, 'japanese-garden'));
    expect(garden).toContain('lotus');

    await choose(page, 'waterfall');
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

  test('the pressed flowers are one book; with two gardens in it, each flower names its garden', async ({ page }) => {
    await openUi(page);
    const book = page.locator('section[data-panel-id="more"]');
    const press = (gardens: Array<[string, 'japanese-garden' | 'waterfall']>) =>
      page.evaluate((list) => {
        const now = window.sprout!.now();
        const pressed = list.map(([speciesId, sceneryId]) => ({ speciesId, sceneryId, seed: 1, plantedAt: now - 86_400_000, removedAt: now, taskName: '' }));
        window.sprout!.setState({ pressed });
      }, gardens);
    const openBook = async (count: number) => {
      await page.locator('[data-ui="nav"] [data-panel="more"]').click();
      await book.locator('[data-more="pressed"]').click();
      await expect(book.locator('.pressed-flower')).toHaveCount(count);
    };

    await press([['lotus', 'japanese-garden']]);
    await openBook(1);
    await expect(book.locator('.pressed-garden')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(book).toBeHidden();

    await press([
      ['lotus', 'japanese-garden'],
      ['violet', 'waterfall'],
    ]);
    await openBook(2);
    await expect(book.locator('.pressed-flower[data-scenery-id="japanese-garden"] .pressed-garden')).toHaveText('Japanese garden');
    await expect(book.locator('.pressed-flower[data-scenery-id="waterfall"] .pressed-garden')).toHaveText('Rocky waterfall');
    await expect(book.locator('.t-micro').first()).toHaveAttribute('lang', 'ja-Latn');
  });
});
