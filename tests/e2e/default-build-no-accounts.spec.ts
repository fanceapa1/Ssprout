import { expect, openDev, test } from './fixtures';

/**
 * The default build has no account layer: `?accounts` changes nothing and `sprout.account` does
 * not exist (the accounts build is tested by accounts-harness.spec.ts, docs/TESTING.md › Account specs).
 */
test('the default build ignores ?accounts and has no sprout.account', async ({ page }) => {
  await openDev(page, 'accounts');
  expect(await page.evaluate(() => window.sprout!.account)).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem('studysprout:account'))).toBeNull();
});

test('the default build keeps Garden data as it was: the entry, its note and the sheet', async ({ page }) => {
  await openDev(page, 'accounts');
  const entry = page.locator('.tool-list').getByRole('button', { name: 'Garden data' });
  await expect(entry.locator('.tool-note')).toHaveText('Save a copy of your garden, or bring one back.');
  await page.locator('.menu').getByRole('button', { name: 'Garden data' }).click();
  const sheet = page.locator('dialog[data-dialog="data"]');
  await expect(sheet.locator('.title')).toHaveText('Garden data');
  await expect(sheet.locator('.sheet-body > *')).toHaveCount(5);
  await expect(sheet.locator('.acct, .sheet-account')).toHaveCount(0);
});
