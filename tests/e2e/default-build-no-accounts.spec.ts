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
