import { APP_NAME } from '../../src/core/app-name';
import { writeFile } from 'node:fs/promises';
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { openUi, plantSession, reloadUi, studiedBefore } from './ui-helpers';

const panel = (page: Page, id: string) => page.locator(`section[data-panel-id="${id}"]`);
async function openPanel(page: Page, id: string): Promise<void> {
  await page.locator(`[data-ui="nav"] [data-panel="${id}"]`).click();
  await expect(panel(page, id)).toBeVisible();
}

test.describe('ui · menu, tips and data', () => {
  test('tips show near their control, retire when used, and stay listed in More › Tips', async ({ page }) => {
    await openUi(page);
    // the first visit is about starting: no note at all, and none about sound until one session is done
    const soundTip = page.locator('.tip[data-tip-id="sound"]');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect((await page.evaluate(() => window.sprout!.ui.state())).tips).toEqual([]);
    await studiedBefore(page);
    await expect(soundTip).toBeVisible();
    expect((await page.evaluate(() => window.sprout!.ui.state())).tips).toEqual(['sound']);
    // tips never block clicks
    await expect(page.locator('.tips')).toHaveCSS('pointer-events', 'none');

    // a plant's card is read in peace, and the tip comes back after it
    await page.evaluate(async () => {
      const s = window.sprout!;
      s.camera.autoFocus(false);
      s.addPlants(1);
      await s.plants.settle();
      s.camera.openCard(s.state().plants[0]!.id);
    });
    await expect(page.locator('[data-ui="plant-card"]')).toBeVisible();
    await expect(page.locator('.quiet-line')).not.toHaveClass(/is-in/); // that would hold it back too
    await expect.poll(async () => (await page.evaluate(() => window.sprout!.ui.state())).tips).toEqual([]);
    await page.evaluate(() => window.sprout!.camera.closeCard());
    await expect(soundTip).toBeVisible();

    // turning sound on retires its tip
    await openPanel(page, 'sound');
    await panel(page, 'sound').getByRole('switch', { name: 'Garden sounds' }).click();
    await expect(soundTip).toHaveCount(0);
    expect(await page.evaluate(() => window.sprout!.state().tips.sound)).toBe('seen');

    await openPanel(page, 'more');
    await panel(page, 'more').locator('[data-more="tips"]').click();
    const tips = panel(page, 'more').locator('.hint');
    await expect(tips.and(page.locator('[data-tip-id="sound"]'))).toHaveAttribute('data-retired', 'true');
    await expect(tips.and(page.locator('[data-tip-id="sound"]'))).toContainText('learned');
    expect(await tips.count()).toBeGreaterThanOrEqual(7);
  });

  test('sound toggle persists across reloads', async ({ page }) => {
    await openUi(page);
    const sounds = panel(page, 'sound').getByRole('switch', { name: 'Garden sounds' });
    await openPanel(page, 'sound');
    await expect(sounds).toHaveAttribute('aria-checked', 'false');
    await sounds.click();
    await expect(sounds).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => window.sprout!.state().settings.muted)).toBe(false);
    await page.evaluate(() => window.sprout!.flush());
    await reloadUi(page);
    await openPanel(page, 'sound');
    await expect(sounds).toHaveAttribute('aria-checked', 'true');
    await sounds.click();
    expect(await page.evaluate(() => window.sprout!.state().settings.muted)).toBe(true);
  });

  for (const [permission, line, button] of [
    ['default', 'Not asked yet', 'Turn on'],
    ['granted', 'On, for breaks and the end of a session', 'Turn off'],
    ['denied', 'Blocked in your browser’s settings', null],
  ] as const) {
    test(`More › Notifications with the browser's permission ${permission}`, async ({ page }) => {
      await page.addInitScript((answer) => {
        const w = window as unknown as { __perm: string };
        w.__perm = answer;
        class FakeNotification {
          static get permission() {
            return w.__perm;
          }
          static async requestPermission() {
            return (w.__perm = 'granted');
          }
        }
        Object.defineProperty(window, 'Notification', { configurable: true, value: FakeNotification });
      }, permission);
      await openUi(page);
      if (permission === 'granted') await page.evaluate(() => window.sprout!.setState({ settings: { ...window.sprout!.state().settings, notifications: 'granted' } }));
      await openPanel(page, 'more');
      const more = panel(page, 'more');
      await expect(more.locator('[data-more="notifications"]')).toContainText(line);
      await more.locator('[data-more="notifications"]').click();
      const toggle = more.locator('.notifications-toggle');
      if (!button) return void (await expect(toggle).toBeHidden());
      await expect(toggle).toHaveText(button);
      await toggle.click();
      await expect(more.locator('.notifications-state')).toHaveText(permission === 'granted' ? 'Off' : 'On, for breaks and the end of a session');
      expect(await page.evaluate(() => window.sprout!.state().settings.notifications)).toBe(permission === 'granted' ? 'denied' : 'granted');
    });
  }

  test('the floating timer row follows the widget integration', async ({ page }) => {
    await openUi(page);
    // the real widget (Document PiP): the row exists exactly when it is supported
    const supported = await page.evaluate(() => window.sprout!.widget!.supported());
    await openPanel(page, 'more');
    const row = panel(page, 'more').locator('[data-more="widget"]');
    await expect(row).toHaveCount(supported ? 1 : 0);
    // the fake integration: opening it at once and retiring the tip
    await openUi(page, 'widget=fake');
    await openPanel(page, 'more');
    await expect(row).toContainText('A small window that stays on top of your work');
    await row.click();
    await expect(row).toContainText('Open now');
    expect(await page.evaluate(() => window.sprout!.ui.widget!.opened)).toBe(1);
    expect(await page.evaluate(() => window.sprout!.state().tips.widget)).toBe('seen');
  });

  test('export downloads the garden; import validates, confirms and restores', async ({ page }, info) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.addPlants(4));
    const before = await page.evaluate(() => window.sprout!.state().plants);

    await openPanel(page, 'more');
    const sheet = panel(page, 'more');
    await sheet.locator('[data-more="data"]').click();
    const [download] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Save a copy' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^study-sprout-garden-\d{4}-\d{2}-\d{2}\.json$/);
    const file = info.outputPath('garden.json');
    await download.saveAs(file);

    // wipe, then a broken file is refused with a readable error
    await page.evaluate(() => window.sprout!.reset());
    const bad = info.outputPath('bad.json');
    await writeFile(bad, '{"nope": true}');
    let chooser = await Promise.all([page.waitForEvent('filechooser'), sheet.getByRole('button', { name: 'Bring one back' }).click()]);
    await chooser[0].setFiles(bad);
    await expect(sheet.locator('.data-error')).toContainText(`doesn’t look like a ${APP_NAME} garden`);
    expect(await page.evaluate(() => window.sprout!.state().plants)).toEqual([]);

    chooser = await Promise.all([page.waitForEvent('filechooser'), sheet.getByRole('button', { name: 'Bring one back' }).click()]);
    await chooser[0].setFiles(file);
    await expect(sheet.locator('.import-confirm')).toContainText('It has no plants yet. The file has 4 plants.');
    await sheet.getByRole('button', { name: 'Replace' }).click();
    await expect(sheet.locator('.data-status')).toHaveText('Your garden is back.');
    expect(await page.evaluate(() => window.sprout!.state().plants)).toEqual(before);
  });

  test('a creature arrival gets one quiet line and is recorded', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => {
      window.sprout!.ui.setTimeScale(1);
      window.sprout!.addPlants(3);
    });
    const line = page.locator('.quiet-line');
    await expect(line).toHaveClass(/is-in/);
    // announced on first sight (ADR 0120): the koi is in the pond at once, the dragonfly only visits
    await expect(line).toContainText(/koi/i);
    await expect.poll(() => page.evaluate(() => window.sprout!.state().faunaSeen)).toEqual(expect.arrayContaining(['koi-1']));
  });
});

test.describe('ui · phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('More holds what the bar has no room for: every row in the window and tall enough to tap', async ({ page }) => {
    await openUi(page);
    await openPanel(page, 'more');
    const rows = panel(page, 'more').locator('[data-more]:visible');
    expect(await rows.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.more))).toEqual([
      'gardens',
      'sound',
      // no phone has it, but the browser this runs in may
      ...((await page.evaluate(() => window.sprout!.widget!.supported())) ? ['widget'] : []),
      'notifications',
      ...((await page.evaluate(() => 'wakeLock' in navigator)) ? ['awake'] : []),
      'pressed',
      'data',
      'tips',
    ]);
    for (const row of await rows.all()) {
      const b = (await row.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(390);
      expect(b.y + b.height).toBeLessThanOrEqual(844);
    }
    // the page covers the garden: its own tab leads back to it, and to the timer
    await page.locator('[data-ui="nav"] [data-panel="garden"]').click();
    await expect(panel(page, 'more')).toBeHidden();
    await plantSession(page, { task: 'Vocab', minutes: 25, species: 'fx-violet' });
    await expect(page.locator('[data-ui="timer"]')).toContainText('Vocab');
  });
});
