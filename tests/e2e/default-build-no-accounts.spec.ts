import { expect, openDev, test } from './fixtures';
import { openNav } from './ui-helpers';

/**
 * The default build has no account layer: `?accounts` changes nothing and `sprout.account` does
 * not exist (the accounts build is tested by accounts-harness.spec.ts, docs/TESTING.md › Account specs).
 */
test('the default build ignores ?accounts and has no sprout.account', async ({ page }) => {
  await openDev(page, 'accounts');
  expect(await page.evaluate(() => window.sprout!.account)).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem('studysprout:account'))).toBeNull();
});

test('the default build has Garden data without the account’s rows: the entry, its line and the view', async ({ page }) => {
  await openDev(page, 'accounts');
  const more = await openNav(page, 'more');
  const entry = more.locator('[data-more="data"]');
  await expect(entry.locator('.list-line')).toHaveText('Save a copy, or bring one back');
  await entry.click();
  await expect(more.getByRole('heading', { name: 'Garden data' })).toBeVisible();
  await expect(more.locator('.data-view > *')).toHaveCount(5);
  await expect(more.locator('.acct, .sheet-account, [data-part="backup"]')).toHaveCount(0);
});
