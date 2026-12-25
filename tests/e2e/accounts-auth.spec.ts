import { readFile } from 'node:fs/promises';
import { apiUrl, expect, look, namedWithGarden, ok, test, type Device } from './accounts-helpers';

/**
 * Signing up, logging in and resetting a password through the dialogs (ADR 0425,
 * docs/research/accounts-ux.md §4) against the real API. Every device's sync engine runs; tests
 * wait on `settled()`, never on time. docs/TESTING.md › Account specs.
 */
const code = (d: Device) => d.dialog('recovery-code').locator('.account-code span');
const words = async (d: Device) => (await code(d).allTextContents()).join(' ');

async function keepCode(d: Device): Promise<void> {
  await d.dialog('recovery-code').getByLabel("I've saved my recovery code").check();
  await d.dialog('recovery-code').getByRole('button', { name: 'Continue' }).click();
  await expect(d.dialog('recovery-code')).toBeHidden();
}

test.describe('signing up and logging in', () => {
  test.describe.configure({ timeout: 90_000 });

  test('signs up, keeps the recovery code, and the garden is saved', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const own = await a.study();
    await a.backedUp();
    await a.account().getByRole('button', { name: 'Sign up' }).click();
    const form = a.dialog('sign-up');
    await expect(form.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expect(form.getByLabel('Username')).toBeFocused();
    await expect(form.getByText('Your garden is saved to your new account as it is.')).toBeVisible();
    await look(a, 'sign-up');
    await form.getByLabel('Username').fill('a');
    await form.getByLabel('Password', { exact: true }).fill('short');
    await form.getByRole('button', { name: 'Sign up' }).click();
    await expect(form.locator('[data-field="username"] .field-error')).toHaveText('Use 3–32 letters or numbers, with at least one letter. You can use . - _ between them.');
    await expect(form.locator('[data-field="password"] .field-error')).toHaveText('Use at least 8 characters.');
    await expect(form.getByLabel('Username')).toBeFocused();
    await look(a, 'sign-up-errors');
    await form.getByLabel('Username').fill(user.name);
    await form.getByLabel('Password', { exact: true }).fill(user.password);
    await form.getByRole('button', { name: 'Show password' }).click();
    await expect(form.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await form.getByLabel('Password', { exact: true }).press('Enter');

    const saved = a.dialog('recovery-code');
    await expect(saved.getByRole('heading', { name: 'Save your recovery code' })).toBeFocused();
    await expect(code(a)).toHaveCount(6);
    const key = await words(a);
    await look(a, 'recovery-code');
    const [download] = await Promise.all([a.page.waitForEvent('download'), saved.getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toBe('study-sprout-recovery-code.txt');
    const text = await readFile((await download.path())!, 'utf8');
    expect(text).toContain(`Recovery code: ${key}`);
    expect(text).toContain(`Username: ${user.name}`);
    await saved.getByRole('button', { name: 'Continue' }).click();
    await expect(saved.getByText("Tick the box once you've saved your code.")).toBeVisible();

    // closed too soon: the menu keeps the way back to it
    await a.page.keyboard.press('Escape');
    await expect(saved).toBeHidden();
    await expect(a.toast()).toContainText('Account created. Your garden is now saved to your account.');
    await expect(a.account()).toHaveAttribute('data-mark', 'attention');
    await look(a, 'account-created');
    await a.choose('recovery-code');
    expect(await words(a)).toBe(key);
    await keepCode(a);
    await expect(a.page.getByRole('button', { name: `Account: ${user.name}`, exact: true })).toBeFocused();

    expect(await a.settled()).toMatchObject({ state: 'idle', unsynced: false });
    expect((await a.garden()).logIds).toEqual([own]);
    await expect(await a.syncLine()).toHaveText(/^Saved/);
    // the code opens the account on another device
    const b = await device();
    expect(ok(await b.page.evaluate(({ n, k }) => window.sprout!.account!.signIn(n, { gardenKey: k }), { n: user.name, k: key.toUpperCase().replace(/ /g, '-') })).username).toBe(user.name);
  });

  test('a taken username is said at the username, and nothing typed is lost', async ({ device, newUser }) => {
    const user = newUser();
    await namedWithGarden(await device(), user);
    const b = await device();
    await b.account().getByRole('button', { name: 'Sign up' }).click();
    const form = b.dialog('sign-up');
    await form.getByLabel('Username').fill(user.name);
    await form.getByLabel('Password', { exact: true }).fill('another quiet phrase');
    await form.getByRole('button', { name: 'Sign up' }).click();
    await expect(form.locator('[data-field="username"] .field-error')).toHaveText('That username is taken. Try another.');
    await expect(form.getByLabel('Username')).toBeFocused();
    await expect(form.getByLabel('Username')).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByLabel('Password', { exact: true })).toHaveValue('another quiet phrase');
    // to log in instead: the username comes along
    await form.getByRole('button', { name: 'Log in' }).click();
    await expect(form).toBeHidden();
    await expect(b.dialog('log-in').getByLabel('Username')).toHaveValue(user.name);
    await expect(b.dialog('log-in').getByLabel('Password', { exact: true })).toBeFocused();
  });

  test('a second device logs in and holds the same garden', async ({ device, newUser }) => {
    const user = newUser();
    const { logIds } = await namedWithGarden(await device(), user);
    const b = await device();
    await b.account().getByRole('button', { name: 'Log in' }).click();
    const form = b.dialog('log-in');
    await form.getByLabel('Username').fill(user.name);
    await form.getByLabel('Password', { exact: true }).fill('not the password at all');
    await form.getByRole('button', { name: 'Log in' }).click();
    await expect(form.getByRole('alert').filter({ hasText: 'Wrong' })).toHaveText('Wrong username or password.');
    await expect(form.getByLabel('Password', { exact: true })).toBeFocused();
    await look(b, 'log-in-wrong');
    await form.getByLabel('Password', { exact: true }).fill(user.password);
    await form.getByRole('button', { name: 'Log in' }).click();
    await expect(form).toBeHidden();
    // the garden is there when the dialog closes
    expect((await b.garden()).logIds).toEqual(logIds);
    await expect(b.toast()).toContainText(`Welcome back, ${user.name}.`);
    await expect(b.page.getByRole('button', { name: `Account: ${user.name}` })).toBeFocused();
    await expect(await b.syncLine()).toHaveText(/^Saved/);
  });

  test('forgot password: a new password and a new code, and the other devices are logged out', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { code: key } = await namedWithGarden(a, user);
    const b = await device();
    await b.account().getByRole('button', { name: 'Log in' }).click();
    await b.dialog('log-in').getByLabel('Username').fill(user.name);
    await b.dialog('log-in').getByRole('button', { name: 'Forgot password?' }).click();
    const form = b.dialog('reset-password');
    await expect(form.getByLabel('Username')).toHaveValue(user.name);
    await form.getByText("I don't have my recovery code").click();
    await expect(form.getByText("We can't reset your password without it")).toBeVisible();
    await look(b, 'reset-password');
    await form.getByLabel('Recovery code').fill('moss wren plum stone kite river');
    await form.getByLabel('New password', { exact: true }).fill('a recovered quiet phrase');
    await form.getByRole('button', { name: 'Reset password' }).click();
    await expect(form.getByRole('alert').filter({ hasText: 'match' })).toHaveText("That username and recovery code don't match.");
    await form.getByLabel('Recovery code').fill(key);
    await form.getByRole('button', { name: 'Reset password' }).click();
    await expect(code(b)).toHaveCount(6);
    expect(await words(b)).not.toBe(key);
    await keepCode(b);
    await expect(b.toast()).toContainText("Password changed. You're logged in.");
    expect(await b.settled()).toMatchObject({ state: 'idle' });

    expect(await b.page.evaluate(({ n, k }) => window.sprout!.account!.signIn(n, { gardenKey: k }), { n: user.name, k: key })).toMatchObject({ code: 'bad_credentials' });
    await a.sync();
    expect(await a.settled()).toMatchObject({ state: 'paused', reason: 'device-removed' });
    await expect(a.account()).toHaveAttribute('data-state', 'guest');
    await expect(a.toast()).toContainText('You were logged out on this device. Log in to keep your garden in sync.');
    await look(a, 'logged-out-elsewhere');
    await a.toast().getByRole('button', { name: 'Log in' }).click();
    await expect(a.dialog('log-in').getByLabel('Username')).toHaveValue(user.name);
    expect((await a.garden()).logIds).toHaveLength(1);
  });

  test('offline: the dialogs and the sync line say so, and the timer never waits on it', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    // the studied session moved the dev clock 25 minutes on: not this device's clock, so no word about it
    await expect(await a.syncLine()).toHaveText(/^Saved · /);
    await a.page.route(`${apiUrl()}/**`, (route) => route.abort('internetdisconnected'));
    await a.sync();
    expect(await a.settled()).toMatchObject({ state: 'offline', reason: 'network' });
    await expect(await a.syncLine()).toHaveText('Offline. Changes are saved in this browser and will sync later.');
    await expect(a.account().locator(':scope > [role="status"]')).toHaveText('Offline. Changes are saved in this browser and will sync later.');
    await expect(a.account()).toHaveAttribute('data-mark', 'none');
    await a.page.unroute(`${apiUrl()}/**`);
    await a.page.route(`${apiUrl()}/**`, (route) => route.fulfill({ status: 503, body: 'down for a moment' }));
    await a.sync();
    expect(await a.settled()).toMatchObject({ state: 'offline', reason: 'server' });
    expect(await a.page.evaluate(() => window.sprout!.start(25))).toBeTruthy();
    await a.page.unroute(`${apiUrl()}/**`);
    await a.sync();
    expect(await a.settled()).toMatchObject({ state: 'idle' });
    await expect(await a.syncLine()).toHaveText(/^Saved/);

    const b = await device();
    await b.page.route(`${apiUrl()}/**`, (route) => route.abort('internetdisconnected'));
    await b.account().getByRole('button', { name: 'Log in' }).click();
    await b.dialog('log-in').getByLabel('Username').fill(user.name);
    await b.dialog('log-in').getByLabel('Password', { exact: true }).fill(user.password);
    await b.dialog('log-in').getByRole('button', { name: 'Log in' }).click();
    await expect(b.dialog('log-in').getByRole('alert').filter({ hasText: "Can't" })).toHaveText("Can't connect. Check your internet connection and try again.");
    await expect(b.dialog('log-in').getByLabel('Password', { exact: true })).toHaveValue(user.password);
  });

  test('signing up works with the keyboard alone', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const press = (key: string) => a.page.keyboard.press(key);
    await a.account().getByRole('button', { name: 'Sign up' }).focus();
    await press('Enter');
    await expect(a.dialog('sign-up').getByLabel('Username')).toBeFocused();
    await a.page.keyboard.type(user.name);
    await press('Tab');
    await a.page.keyboard.type(user.password);
    await press('Enter');
    const saved = a.dialog('recovery-code');
    await expect(saved.getByRole('heading')).toBeFocused();
    await press('Tab');
    await expect(saved.getByRole('button', { name: 'Close' })).toBeFocused();
    await press('Tab');
    await expect(saved.getByRole('button', { name: 'Copy' })).toBeFocused();
    await press('Tab');
    await press('Tab');
    await expect(saved.getByRole('checkbox')).toBeFocused();
    await press('Space');
    await press('Tab');
    await press('Enter');
    await expect(saved).toBeHidden();
    await expect(a.page.getByRole('button', { name: `Account: ${user.name}` })).toBeFocused();
  });
});
