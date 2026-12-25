import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { act, openUi, panel, plantSession, setMinutes, timer } from './ui-helpers';

/**
 * Planning ahead and starting without thinking about it (ADR 0450): Return never saves a plan, Today and
 * Tomorrow, the last names, breaks from 50 minutes on, minus and plus, a passed plan's way back, and the
 * next plan on the resting garden.
 */

/** the plan form, a view of the calendar's panel */
const form = (page: Page) => page.locator('section[data-panel-id="calendar"][data-view="plan"]');
const plans = (page: Page) => page.evaluate(() => window.sprout!.schedule.list().map((s) => [s.name, s.date, s.time]));
/** the dev clock's local day, `ahead` calendar days on */
const day = (page: Page, ahead = 0) =>
  page.evaluate((n) => {
    const now = new Date(window.sprout!.now());
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, 12);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, ahead);

async function open(page: Page): Promise<void> {
  await openUi(page);
  await page.evaluate(() => {
    window.sprout!.advanceTo('14:10');
    window.sprout!.calendar.setView('day');
    window.sprout!.ui.refresh();
  });
}
async function planForm(page: Page) {
  await page.evaluate(() => window.sprout!.ui.openPanel('calendar'));
  await page.locator('[data-act="plan"]').click();
  await expect(form(page)).toBeVisible();
  return form(page);
}

test.describe('planning', () => {
  test('Return in the name saves nothing; Tomorrow at nine is one press, and the garden names it', async ({ page }) => {
    await open(page);
    const sheet = await planForm(page);
    await sheet.getByLabel('What will you study?').fill('Statistics ch. 5');
    await page.keyboard.press('Enter');
    await expect(sheet.locator('#sched-date')).toBeFocused();
    expect(await plans(page)).toEqual([]);
    await sheet.getByRole('button', { name: 'Tomorrow', exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'Tomorrow', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Save plan' }).click();
    await expect(sheet).toHaveCount(0);
    expect(await plans(page)).toEqual([['Statistics ch. 5', await day(page, 1), '09:00']]);
    await page.keyboard.press('Escape');
    await expect(timer(page).locator('.timer-next')).toHaveText(/^Next: Statistics ch\. 5, tomorrow 0?9:00/);
    // the next form offers the name again
    const again = await planForm(page);
    await again.getByRole('button', { name: 'Statistics ch. 5' }).click();
    await expect(again.getByLabel('What will you study?')).toHaveValue('Statistics ch. 5');
  });

  test('what is chosen has one ring in every row of the form, and the questions are lighter than their answers', async ({ page }) => {
    await open(page);
    const sheet = await planForm(page);
    await sheet.locator('[data-length="50"]').click();
    const look = await sheet.evaluate((el) => {
      const mark = (n: Element) => getComputedStyle(n, '::after');
      // the build puts the small picture into the stylesheet, so its file name is gone
      const probe = el.appendChild(document.createElement('i'));
      probe.style.maskImage = 'var(--ring)';
      const ring = getComputedStyle(probe).maskImage;
      probe.remove();
      const answers = [...el.querySelectorAll('.sched-form :is([role="radio"], .sched-days button)')];
      const on = (n: Element) => n.matches('[aria-checked="true"], [aria-pressed="true"]');
      return {
        rows: answers.filter(on).length,
        marks: [...new Set(answers.map((n) => `${on(n)} ${mark(n).opacity} ${ring !== 'none' && mark(n).maskImage === ring}`))].sort(),
        inks: [...new Set([el.querySelector('.field-label')!, answers.find(on)!].map((n) => getComputedStyle(n).color))].length,
      };
    });
    expect(look).toEqual({ rows: 4, marks: ['false 0 true', 'true 1 true'], inks: 2 });
    // a length of one's own takes the ring from the others
    await sheet.getByLabel('Another length, in minutes').fill('70');
    await sheet.getByLabel('Another length, in minutes').press('Enter');
    await expect(sheet.locator('[data-length][aria-checked="true"]')).toHaveCount(0);
    await expect.poll(() => sheet.locator('.sched-other').evaluate((n) => getComputedStyle(n, '::after').opacity)).toBe('1');
  });

  test('a passed plan starts now, or moves to tomorrow at its hour', async ({ page }) => {
    await open(page);
    await page.evaluate((date) => window.sprout!.schedule.add({ name: 'Past papers', date, time: '10:00', lengthMinutes: 50 }), await day(page));
    await page.evaluate(() => window.sprout!.ui.openPanel('calendar'));
    const block = page.locator('section[data-panel-id="calendar"] .cal-block[data-status="missed"]');
    await block.click();
    await form(page).getByRole('button', { name: 'Start now' }).click();
    await expect(panel(page, 'start').getByLabel('What are you studying?')).toHaveValue('Past papers');
    await expect(panel(page, 'start').locator('[data-plan-id="pomodoro"]')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.sprout!.ui.openPanel('calendar'));
    await block.click();
    await form(page).getByRole('button', { name: 'Move to tomorrow' }).click();
    await expect(form(page)).toHaveCount(0);
    expect(await plans(page)).toEqual([['Past papers', await day(page, 1), '10:00']]);
  });
});

test.describe('starting', () => {
  test('a session begun by hand counts as the plan of its name, and the plan never asks again (ADR 0456)', async ({ page }) => {
    await open(page);
    await page.evaluate((date) => window.sprout!.schedule.add({ name: 'Past papers', date, time: '15:00', lengthMinutes: 50 }), await day(page));
    const status = () => page.evaluate(() => window.sprout!.schedule.occurrences().map((o) => o.status));
    await plantSession(page, { task: 'past papers', minutes: 80, species: 'fx-violet' });
    expect(await status()).toEqual(['started']);
    await page.evaluate(() => window.sprout!.advance(80 * 60_000 + 1000));
    await expect(timer(page)).toHaveAttribute('data-state', 'done');
    await expect(timer(page)).not.toContainText('was planned for');
    expect(await status()).toEqual(['done']);
  });

  test('minus and plus; breaks from 50 minutes on, with their tip, until Unbroken is chosen', async ({ page }) => {
    await open(page);
    await act(page, 'start').click();
    const sheet = panel(page, 'start');
    const tips = () => page.evaluate(() => window.sprout!.ui.state().tips);
    await setMinutes(page, 25);
    await sheet.getByRole('button', { name: 'Five minutes less' }).click();
    await expect(sheet.locator('input.duration')).toHaveValue('20');
    // the tips before it are learnt, so the one about breaks would be next
    await page.evaluate(() => window.sprout!.setState({ tips: { task: 'seen', duration: 'seen', notifications: 'seen', sound: 'seen' } }));
    await page.evaluate(() => window.sprout!.ui.refresh());
    await expect.poll(tips).not.toContain('plan');
    await setMinutes(page, 50);
    await expect(sheet.locator('[data-plan-id="pomodoro"]')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(tips).toContain('plan');
    await sheet.locator('[data-plan-id="unbroken"]').click();
    await setMinutes(page, 90);
    await expect(sheet.locator('[data-plan-id="unbroken"]')).toHaveAttribute('aria-checked', 'true');
  });
});

test.describe('planning · touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Return puts the keyboard away and leaves the form', async ({ page }) => {
    await open(page);
    const sheet = await planForm(page);
    const name = sheet.getByLabel('What will you study?');
    await name.tap();
    await name.fill('Kanji');
    await page.keyboard.press('Enter');
    await expect(name).not.toBeFocused();
    await expect(sheet).toBeVisible();
    expect(await plans(page)).toEqual([]);
    for (const b of [...(await sheet.locator('.sched-days button').all()), sheet.locator('.shell-foot .btn-main')]) {
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
});
