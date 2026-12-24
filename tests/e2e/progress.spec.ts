import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openUi } from './ui-helpers';

/**
 * The Progress panel (docs/systems/progress.md): what studying added up to. The sessions are laid
 * around the page's own "now", by calendar days, so it holds at any hour (`E2E_CLOCK`).
 */
interface Studied {
  /** calendar days before today */
  back: number;
  minutes: number;
  task: string;
  early?: boolean;
  /** still stands in the garden, at this spot */
  slot?: string;
}

/** Sessions that began at 00:05 on their day; today's too, so none lies ahead of the clock. */
async function studied(page: Page, list: Studied[]): Promise<void> {
  await page.evaluate((sessions) => {
    const at = new Date(window.sprout!.now());
    const log = sessions.map((s, i) => {
      const startedAt = new Date(at.getFullYear(), at.getMonth(), at.getDate() - s.back, 0, 5 + i).getTime();
      return {
        id: `p${i}`,
        outcome: s.early ? ('cancelled' as const) : ('completed' as const),
        taskName: s.task,
        speciesId: 'violet',
        sceneryId: 'japanese-garden' as const,
        slotId: s.slot ?? 'meadow-1',
        seed: i + 1,
        plan: null,
        goalMinutes: 50,
        focusedMinutes: s.minutes,
        startedAt,
        endedAt: startedAt + s.minutes * 60_000,
      };
    });
    const plants = log
      .filter((_, i) => sessions[i]!.slot)
      .map((e) => ({ id: e.id, speciesId: e.speciesId, sceneryId: e.sceneryId, slotId: e.slotId, seed: e.seed, plantedAt: e.startedAt, sessionMinutes: 50, taskName: e.taskName, completedAt: e.endedAt }));
    window.sprout!.setState({ log, plants });
    window.sprout!.ui.refresh();
  }, list);
}

async function openProgress(page: Page) {
  await page.locator('[data-ui="nav"] [data-panel="progress"]').click();
  const panel = page.locator('section[data-panel-id="progress"]');
  await expect(panel).toBeVisible();
  return panel;
}

test.describe('progress', () => {
  test('before the first session it says one thing', async ({ page }) => {
    await openUi(page);
    const panel = await openProgress(page);
    await expect(panel.getByText('Your finished sessions will add up here.')).toBeVisible();
    await expect(panel.locator('.progress-chart')).toHaveCount(0);
  });

  test('today’s and yesterday’s studying: total, bar, the day’s sessions, all time', async ({ page }) => {
    await openUi(page);
    await studied(page, [
      { back: 1, minutes: 50, task: 'Essay draft' },
      { back: 0, minutes: 50, task: 'Biology ch. 4' },
      { back: 0, minutes: 25, task: 'biology ch. 4', early: true },
    ]);
    const panel = await openProgress(page);
    const today = panel.locator('button.progress-col[data-current]');
    await expect(today).toHaveAccessibleName(/, 1 h 15 min, 1 plant$/);
    await expect(today.locator('.progress-time')).toHaveText('1:15');
    await expect(today.locator('canvas[data-picture="painted"]')).toHaveCount(1);

    await today.click();
    const sessions = panel.locator('.progress-day li');
    await expect(sessions).toHaveCount(2);
    await expect(sessions.nth(1)).toContainText('25 min, Ended early');
    await expect(today).toBeFocused();

    await panel.getByRole('button', { name: 'All time' }).click();
    await expect(panel.locator('.progress-total')).toHaveText('2 h 5 min');
    await expect(panel.locator('.progress-task')).toHaveText([/biology ch\. 4.*1 h 15 min/i, /Essay draft.*50 min/]);
  });

  test('last week is one arrow away, and the arrow stops there', async ({ page }) => {
    await openUi(page);
    await studied(page, [{ back: 7, minutes: 50, task: 'Kanji' }]);
    const panel = await openProgress(page);
    await expect(panel.locator('.progress-total')).toHaveText('Nothing this week.');
    const previous = panel.getByRole('button', { name: 'Previous week' });
    await previous.click();
    await expect(panel.locator('.progress-total')).toHaveText('50 min');
    await expect(previous).toHaveAttribute('aria-disabled', 'true');
    await panel.getByRole('button', { name: 'Next week' }).click();
    await expect(panel.locator('.progress-total')).toHaveText('Nothing this week.');
  });

  test('a plant opens its card in the garden', async ({ page }) => {
    await openUi(page);
    await studied(page, [{ back: 0, minutes: 50, task: 'Kanji', slot: 'meadow-1' }]);
    await page.evaluate(() => window.sprout!.plantsReady());
    const panel = await openProgress(page);
    await panel.locator('.progress-plant[data-plant-id="p0"]').click();
    await expect(panel).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.sprout!.ui.state().plantCard?.id)).toBe('p0');
  });

  test('the pressed flowers open inside the panel and lead back', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => {
      const now = window.sprout!.now();
      window.sprout!.setState({ pressed: [{ id: 'x', speciesId: 'violet', sceneryId: 'japanese-garden', seed: 1, plantedAt: now - 86_400_000, removedAt: now, taskName: 'Kanji' }] });
    });
    const panel = await openProgress(page);
    const row = panel.getByRole('button', { name: /Pressed flowers/ });
    await row.click();
    await expect(panel.locator('.pressed-flower')).toHaveCount(1);
    await expect(panel.locator('.pressed-flower canvas')).toHaveAttribute('data-picture', 'painted');
    await page.keyboard.press('Escape');
    await expect(row).toBeFocused();
  });

  test('fits every layout without scrolling sideways', async ({ page }) => {
    await openUi(page);
    await studied(page, [0, 1, 2, 3].map((back) => ({ back, minutes: 50, task: `A long name for what was studied ${back}` })));
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [844, 390],
    ] as const) {
      await page.setViewportSize({ width, height });
      const panel = await openProgress(page);
      expect(await panel.locator('.shell-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }
  });
});
