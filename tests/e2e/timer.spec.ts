import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openUi, plantSession } from './ui-helpers';

/** The buttons gone, as after some seconds without input; what wakes them then keeps them for the rest of the test. */
async function fade(page: Page): Promise<void> {
  await page.mouse.move(5, 300); // the pointer that pressed Begin rests on no control
  await page.evaluate(() => {
    window.sprout!.ui.setTimeScale(20);
    window.sprout!.ui.quiet('faded');
  });
  await expect(page.locator('#ui')).toHaveAttribute('data-quiet', 'faded');
}

test.describe('the timer block · touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a tap where Pause will be only brings the buttons back; the next one presses it', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Biology ch. 4', minutes: 50, species: 'fx-iris' });
    const timer = page.locator('[data-ui="timer"]');
    const pause = timer.locator('[data-act="pause"]');
    const box = (await pause.boundingBox())!;
    await fade(page);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('#ui')).toHaveAttribute('data-quiet', 'shown');
    expect(await page.evaluate(() => window.sprout!.state().session?.pausedAt)).toBeNull();
    // the button is where it was: the block moved, not the button
    expect(await pause.boundingBox()).toEqual(box);
    await pause.click();
    await expect(timer).toHaveAttribute('data-state', 'paused');
  });
});

test.describe('the timer block', () => {
  test('faded buttons are in the accessibility tree, and Tab brings them back', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Biology ch. 4', minutes: 50, species: 'fx-iris' });
    const timer = page.locator('[data-ui="timer"]');
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      // a tip about a button keeps that button on screen: none here
      window.sprout!.setState({ tips: { widget: 'seen', sound: 'seen', notifications: 'seen', switch: 'seen', schedule: 'seen' } });
      window.sprout!.ui.refresh();
    });
    await fade(page);
    await expect(timer.locator('.timer-acts')).toHaveCSS('opacity', '0');
    for (const name of ['Pause', 'End']) await expect(timer.getByRole('button', { name, exact: true })).toHaveCount(1);
    await timer.locator('[data-act="end"]').focus();
    await expect(page.locator('#ui')).toHaveAttribute('data-quiet', 'shown');
    await expect(timer.locator('.timer-acts')).toHaveCSS('opacity', '1');
  });

  test('the buttons fade though the mouse was left where it pressed: one lies under it now', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Biology ch. 4', minutes: 50, species: 'fx-iris' });
    const timer = page.locator('[data-ui="timer"]');
    await timer.locator('[data-act="pause"]').click();
    await timer.locator('[data-act="resume"]').click();
    await expect.poll(() => timer.locator('[data-act="pause"]').evaluate((b) => b.matches(':hover'))).toBe(true);
    await page.evaluate(() => window.sprout!.ui.quiet('auto'));
    await expect(page.locator('#ui')).toHaveAttribute('data-quiet', 'faded');
  });

  test('Done stays until it is closed, and is not told again after a reload', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Biology ch. 4', minutes: 25, species: 'fx-violet' });
    await page.evaluate(() => window.sprout!.completeSession());
    const timer = page.locator('[data-ui="timer"]');
    await expect(timer).toHaveAttribute('data-state', 'done');
    await expect(timer).toContainText('Your Wood Violet has bloomed.');
    await timer.locator('[data-act="close"]').click();
    await expect(timer).toHaveAttribute('data-state', 'idle');
    await page.reload();
    await expect(timer).toHaveAttribute('data-state', 'idle');
  });
});
