import { openDev } from './fixtures';
import { apiUrl, expect, look, namedWithGarden, test } from './accounts-helpers';

/**
 * Settings, log out, delete and automatic backup (ADR 0425, docs/research/accounts-ux.md §5, §6)
 * against the real API. docs/TESTING.md › Account specs.
 */
test.describe('settings', () => {
  test.describe.configure({ timeout: 90_000 });

  test('changing the password logs the other device out', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    const b = await device();
    await b.logIn(user);

    await a.choose('settings');
    const settings = a.dialog('settings');
    await expect(settings.getByRole('tab')).toHaveText(['Profile', 'Account', 'Devices', 'Data']);
    await expect(settings.getByRole('heading', { name: 'Settings' })).toBeFocused();
    await expect(settings.locator('[data-row="username"]')).toContainText(user.name);
    await look(a, 'settings-account');
    await settings.getByRole('button', { name: 'Change password' }).click();
    await expect(settings.getByRole('heading', { name: 'Change password' })).toBeFocused();
    await settings.getByLabel('New password', { exact: true }).fill('a fresh lantern phrase');
    await look(a, 'settings-password');
    await settings.getByRole('button', { name: 'Change password' }).click();
    await expect(settings.getByText('Password changed. 1 other device was logged out.')).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Change password' })).toBeFocused();

    await b.sync();
    expect(await b.settled()).toMatchObject({ state: 'paused', reason: 'device-removed' });
    await expect(b.account()).toHaveAttribute('data-state', 'guest');
    await expect(b.toast()).toContainText('You were logged out on this device.');
    expect((await b.garden()).logIds).toHaveLength(1);
  });

  test('lists the devices and logs one out', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    const b = await device();
    await b.logIn(user);
    await a.choose('settings');
    const settings = a.dialog('settings');
    const devicesTab = settings.getByRole('tab', { name: 'Devices' });
    const before = await devicesTab.boundingBox();
    await devicesTab.click();
    const rows = settings.locator('[data-device-id]');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'This device' })).toHaveCount(1);
    expect(await devicesTab.boundingBox(), 'the tabs stay under the pointer').toEqual(before);
    await look(a, 'settings-devices');
    await rows.filter({ hasText: 'Last active' }).getByRole('button').click();
    await expect(rows).toHaveCount(1);
    await expect(settings.getByRole('status').filter({ hasText: 'was logged out' })).toBeVisible();
    // the other device is opened later: refused before its account button is there, and told so
    await b.page.reload();
    await expect(b.toast()).toContainText('You were logged out on this device.');
    await b.toast().getByRole('button', { name: 'Log in' }).click();
    await expect(b.dialog('log-in').getByLabel('Username')).toHaveValue(user.name);
  });

  test('a new recovery code, and back in Settings', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    await a.choose('settings');
    const settings = a.dialog('settings');
    await expect(settings.locator('[data-row="recovery-code"]')).toContainText("We can't show your code again.");
    await settings.getByRole('button', { name: 'Get a new code' }).click();
    await settings.getByLabel('Password', { exact: true }).fill(user.password);
    await settings.getByRole('button', { name: 'Get new code' }).click();
    await a.dialog('recovery-code').getByRole('checkbox').check();
    await a.dialog('recovery-code').getByRole('button', { name: 'Continue' }).click();
    await expect(settings.getByText("You have a new recovery code. The old one doesn't work any more.")).toBeVisible();
    await settings.getByRole('button', { name: 'Delete account…' }).click();
    await a.dialog('delete-account').getByRole('button', { name: 'Cancel' }).click();
    await expect(settings.locator('[data-row="delete"]')).toBeVisible();
  });

  test('downloads what the server stores', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    await a.choose('settings');
    await a.dialog('settings').getByRole('tab', { name: 'Data' }).click();
    await expect(a.dialog('settings').getByRole('button', { name: 'Export garden' })).toBeVisible();
    await look(a, 'settings-data');
    const [download] = await Promise.all([a.page.waitForEvent('download'), a.dialog('settings').getByRole('button', { name: 'Download my account data' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^study-sprout-account-\d{4}-\d{2}-\d{2}\.json$/);
  });

  test('logging out: the garden leaves this browser and comes back with the next login', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { logIds } = await namedWithGarden(a, user);
    await a.choose('log-out');
    const ask = a.dialog('log-out');
    await expect(ask).toContainText('It will be removed from this browser until you log in again.');
    await look(a, 'log-out');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    expect(await a.status()).toMatchObject({ signedIn: true });
    await a.choose('log-out');
    await ask.getByRole('button', { name: 'Log out' }).click();
    await expect(a.toast()).toContainText("You're logged out.");
    await expect(a.account().getByRole('button', { name: 'Log in' })).toBeFocused();
    expect(await a.status()).toMatchObject({ signedIn: false, hasToken: false });
    expect((await a.garden()).logIds).toEqual([]);
    expect(await a.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('studysprout:backup:')))).toEqual([]);
    await a.logIn(user);
    expect((await a.garden()).logIds).toEqual(logIds);
  });

  test('logging out with study time not saved yet asks once more, and going anyway keeps a copy here', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    await a.page.route(`${apiUrl()}/**`, (route) => route.abort('internetdisconnected'));
    const unsent = await a.study();
    await a.choose('log-out');
    const ask = a.dialog('log-out');
    await ask.getByRole('button', { name: 'Log out' }).click();
    await expect(ask).toContainText("Some changes aren't saved to your account yet.");
    await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await look(a, 'log-out-unsaved');
    const [download] = await Promise.all([a.page.waitForEvent('download'), ask.getByRole('button', { name: 'Download a copy' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^study-sprout-garden-/);
    await ask.getByRole('button', { name: 'Cancel' }).click();
    expect(await a.status()).toMatchObject({ signedIn: true });
    await a.choose('log-out');
    await ask.getByRole('button', { name: 'Log out' }).click();
    await ask.getByRole('button', { name: 'Log out anyway' }).click();
    await expect(a.account()).toHaveAttribute('data-state', 'guest');
    const backups = await a.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('studysprout:backup:')).map((k) => localStorage.getItem(k)!));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toContain(unsent);
  });

  test('deletes the account with the password, and the garden stays in this browser', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { logIds } = await namedWithGarden(a, user);
    await a.choose('settings');
    await a.dialog('settings').getByRole('button', { name: 'Delete account…' }).click();
    const ask = a.dialog('delete-account');
    await expect(ask).toContainText("You can't undo it.");
    await look(a, 'delete-account');
    await ask.getByLabel('Password', { exact: true }).fill('not it at all');
    await ask.getByRole('button', { name: 'Delete account' }).click();
    await expect(ask.locator('[data-field="current-password"] .kit-error')).toHaveText("That password isn't right.");
    await ask.getByLabel('Password', { exact: true }).fill(user.password);
    await ask.getByRole('button', { name: 'Delete account' }).click();
    await expect(a.toast()).toContainText('Your account was deleted. Your garden is still in this browser.');
    expect((await a.garden()).logIds).toEqual(logIds);
    expect(await a.status()).toMatchObject({ signedIn: false });
    const b = await device();
    expect(await b.signIn(user)).toMatchObject({ kind: 'error', code: 'bad_credentials' });
  });
});

test.describe('Garden data with accounts on', () => {
  test.describe.configure({ timeout: 90_000 });

  test('a guest turns the automatic backup off and on; a person has no such row', async ({ device, newUser }) => {
    const a = await device();
    const openData = () => a.page.locator('.menu').getByRole('button', { name: 'Garden data' }).click();
    await openData();
    const row = a.dialog('data').locator('[data-part="backup"]');
    const toggle = row.getByRole('switch', { name: 'Automatic backup' });
    await expect(row).toContainText('Starts after your first finished session.');
    await expect(toggle).toBeChecked();
    await a.page.keyboard.press('Escape');
    await a.study();
    await a.backedUp();
    const token = await a.token();
    await openData();
    await expect(row).toContainText('Your garden is backed up online. Only this browser can open the backup.');
    await look(a, 'garden-data');
    await toggle.click();
    await expect(row.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await row.getByRole('button', { name: 'Turn off' }).click();
    await expect(toggle).not.toBeChecked();
    await expect(row).toContainText('Your garden is only in this browser.');
    const gone = await a.page.request.get(`${apiUrl()}/v1/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(gone.status()).toBe(401);
    await toggle.click();
    await expect(toggle).toBeChecked();
    expect(await a.settled()).toMatchObject({ state: 'idle' });
    expect(await a.status()).toMatchObject({ signedIn: true, claimed: false });
    await a.claim(newUser());
    await expect(row).toBeHidden();
  });

  test('built with accounts but run without ?accounts, Garden data and the corner are as they were', async ({ device }) => {
    const a = await device();
    const plain = await a.context.newPage();
    await openDev(plain, 'fixtures');
    await plain.locator('.menu').getByRole('button', { name: 'Garden data' }).click();
    const data = plain.locator('dialog[data-dialog="data"]');
    await expect(data.locator('.title')).toHaveText('Garden data');
    await expect(data.locator('.sheet-body > *')).toHaveCount(5);
    await expect(plain.locator('[data-ui="account"], [data-part="backup"]')).toHaveCount(0);
  });
});
