import { readFile } from 'node:fs/promises';
import { openDev } from './fixtures';
import { accountSheet, apiUrl, expect, ok, test, type Device, type User } from './accounts-helpers';

/**
 * The "Garden & sign-in" sheet (U9, ADR 0412) against the real API: what a person sees and does,
 * on one or two devices (browser contexts). Every device's sync engine runs; tests wait on
 * `sprout.account.settled()`, never on time. docs/TESTING.md › Account sheet.
 */

const field = (d: Device, form: string, label: string | RegExp) => d.sheet().locator(`form[data-form="${form}"]`).getByLabel(label);

/** A device named through the debug hook, with one session studied and the garden on the server. */
async function namedWithGarden(d: Device, user: User): Promise<{ logId: string; key: string }> {
  ok(await d.create('Chrome on Mac'));
  const logId = await d.study();
  const { gardenKey } = ok(await d.claim(user));
  await d.page.evaluate(() => window.sprout!.account!.sync());
  expect(await d.settled()).toMatchObject({ state: 'idle', unsynced: false });
  return { logId, key: gardenKey };
}

async function signInThroughSheet(d: Device, user: User): Promise<void> {
  await d.openSheet();
  await d.sheet().getByRole('button', { name: 'Sign in', exact: true }).click();
  await field(d, 'signIn', 'Your sign-in name').fill(user.name);
  await field(d, 'signIn', 'Your password').fill(user.password);
  await d.sheet().getByRole('button', { name: 'Open my garden' }).click();
  await expect(d.sheet().locator('[data-part="devices"]')).toBeVisible();
}

test.describe('the Garden & sign-in sheet', () => {
  test.describe.configure({ timeout: 40_000 });

  test('names a garden and shows its key once, to copy or keep as a file', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await a.openSheet();
    await expect(a.statusLine()).toHaveText('Only on this device for now.');
    await expect(a.sheet().locator('[data-part="data"]').getByRole('button', { name: 'Export garden' })).toBeVisible();
    await field(a, 'claim', 'A sign-in name (only you see it)').fill(user.name);
    await field(a, 'claim', /^A password/).fill(user.password);
    await field(a, 'claim', /^A password/).press('Enter');

    const words = a.sheet().locator('.acct-key-word');
    await expect(words).toHaveCount(6);
    const key = (await words.allTextContents()).join(' ');
    await expect(a.sheet().getByRole('heading', { name: 'Your garden key' })).toBeFocused();
    const [download] = await Promise.all([a.page.waitForEvent('download'), a.sheet().getByRole('button', { name: 'Download as a file' }).click()]);
    expect(download.suggestedFilename()).toBe('study-sprout-garden-key.txt');
    const text = await readFile((await download.path())!, 'utf8');
    expect(text).toContain(`Garden key: ${key}`);
    expect(text).toContain(`Sign-in name: ${user.name}`);
    await a.sheet().getByRole('button', { name: 'I’ve kept it' }).click();

    expect(await a.settled()).toMatchObject({ state: 'idle', unsynced: false });
    await expect(a.statusLine()).toHaveText('Kept safe · in step · just now.');
    await expect(a.sheet().locator('.acct-who')).toHaveText(`Signed in as ${user.name}.`);
    await expect(a.sheet().locator('.acct-device[data-current="true"]')).toContainText('this device');
    await expect(a.sheet().locator('[data-part="claim"]')).toBeHidden();

    // the key opens the garden on another device
    const b = await device();
    expect(ok(await b.page.evaluate(({ n, k }) => window.sprout!.account!.signIn(n, { gardenKey: k }), { n: user.name, k: key.toUpperCase().replace(/ /g, '-') })).username).toBe(user.name);
  });

  test('a taken name is said at the name, and nothing else is lost', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    const b = await device();
    await b.openSheet();
    await field(b, 'claim', 'A sign-in name (only you see it)').fill(user.name);
    await field(b, 'claim', /^A password/).fill('another quiet phrase');
    await b.sheet().getByRole('button', { name: 'Keep my garden', exact: true }).click();
    await expect(b.sheet().locator('form[data-form="claim"] .acct-error')).toHaveText('That name is already taken. Try another.');
    await expect(field(b, 'claim', 'A sign-in name (only you see it)')).toBeFocused();
    await expect(field(b, 'claim', /^A password/)).toHaveValue('another quiet phrase');
    await expect(field(b, 'claim', 'A sign-in name (only you see it)')).toHaveAttribute('aria-invalid', 'true');
  });

  test('a second device signs in by name and password and holds the same garden', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { logId } = await namedWithGarden(a, user);

    const b = await device();
    await b.openSheet();
    await b.sheet().getByRole('button', { name: 'Sign in', exact: true }).click();
    await field(b, 'signIn', 'Your sign-in name').fill(user.name);
    await field(b, 'signIn', 'Your password').fill('not the password at all');
    await b.sheet().getByRole('button', { name: 'Open my garden' }).click();
    await expect(b.sheet().locator('form[data-form="signIn"] .acct-error')).toHaveText("That name and password don't open a garden.");
    await field(b, 'signIn', 'Your password').fill(user.password);
    await b.sheet().getByRole('button', { name: 'Open my garden' }).click();
    await expect(b.sheet().locator('.acct-who')).toHaveText(`Signed in as ${user.name}.`);
    expect(await b.settled()).toMatchObject({ state: 'idle' });
    expect((await b.garden()).logIds).toEqual([logId]);
    await expect(b.statusLine()).toHaveText(/^Kept safe · in step · /);
    await expect(b.sheet().locator('.acct-device')).toHaveCount(2);
    await expect(b.sheet().locator('.acct-device[data-current="false"]')).toContainText('Chrome on Mac');
  });

  test('a device with its own garden is never replaced: it waits for a choice (U11)', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    const b = await device();
    const own = await b.study();
    await b.backedUp(); // its silent account (U11)
    await signInThroughSheet(b, user);
    expect(await b.settled()).toMatchObject({ state: 'paused', reason: 'unlinked' });
    await expect(b.statusLine()).toHaveText(/^This device has its own garden: one plant, \d+ min studied\.$/);
    await expect(b.meet().getByRole('button', { name: 'Bring them together' })).toBeVisible();
    expect((await b.garden()).logIds).toEqual([own]);
  });

  test('changing the password signs the other device out', async ({ device, newUser }) => {
    test.setTimeout(60_000);
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    const b = await device();
    await signInThroughSheet(b, user);

    await a.openSheet();
    await a.sheet().getByRole('button', { name: 'Change password' }).click();
    await field(a, 'password', 'A new password').fill('a fresh lantern phrase');
    await a.sheet().getByRole('button', { name: 'Change password' }).click();
    await expect(a.sheet().locator('.acct-notice')).toHaveText('Your password is changed. Your other device was signed out.');
    await expect(a.sheet().locator('.acct-device')).toHaveCount(1);

    await b.page.evaluate(() => window.sprout!.account!.sync());
    expect(await b.settled()).toMatchObject({ state: 'paused', reason: 'device-removed' });
    await expect(b.statusLine()).toHaveText('This device was signed out. Sign in to keep it in step.');
    await expect(b.sheet().getByRole('button', { name: 'Sign in again' })).toBeVisible();
    await expect(b.sheet().locator('[data-part="claim"]')).toBeHidden();
    expect((await b.garden()).logIds).toHaveLength(1);
  });

  test('recovers with the garden key: a new password, a new key, the other devices out', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { key } = await namedWithGarden(a, user);
    const b = await device();
    await b.openSheet();
    await b.sheet().getByRole('button', { name: 'Sign in', exact: true }).click();
    await b.sheet().getByRole('button', { name: 'Use your garden key' }).click();
    await expect(b.sheet().getByRole('heading', { name: 'Forgot your password?' })).toBeFocused();
    await field(b, 'recover', 'Your sign-in name').fill(user.name);
    await field(b, 'recover', 'Your garden key').fill(key);
    await field(b, 'recover', 'A new password').fill('a recovered quiet phrase');
    await b.sheet().getByRole('button', { name: 'Open my garden' }).click();
    const words = b.sheet().locator('.acct-key-word');
    await expect(words).toHaveCount(6);
    const next = (await words.allTextContents()).join(' ');
    expect(next).not.toBe(key);
    await b.sheet().getByRole('button', { name: 'I’ve kept it' }).click();
    expect(await b.settled()).toMatchObject({ state: 'idle' });

    expect(await b.page.evaluate(({ n, k }) => window.sprout!.account!.signIn(n, { gardenKey: k }), { n: user.name, k: key })).toMatchObject({ code: 'bad_credentials' });
    await a.page.evaluate(() => window.sprout!.account!.sync());
    expect(await a.settled()).toMatchObject({ state: 'paused', reason: 'device-removed' });
  });

  test('signing out when in step: the garden leaves this device and stays safe for the others', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { logId } = await namedWithGarden(a, user);
    await a.openSheet();
    await a.sheet().getByRole('button', { name: 'Sign out on this device' }).click();
    await expect(a.sheet().getByRole('heading', { name: 'Sign out on this device' })).toBeFocused();
    await a.sheet().getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(a.statusLine()).toHaveText('Only on this device for now.');
    expect(await a.status()).toMatchObject({ signedIn: false, hasToken: false });
    // the status line turns with the account record; the garden is reset a step later
    await expect.poll(async () => (await a.garden()).logIds).toEqual([]);
    expect(await a.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('studysprout:backup:')))).toEqual([]);

    const b = await device();
    await signInThroughSheet(b, user);
    expect(await b.settled()).toMatchObject({ state: 'idle' });
    expect((await b.garden()).logIds).toEqual([logId]);
  });

  test('signing out with study time not yet sent asks first, and going anyway keeps a copy here', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    await a.page.route(`${apiUrl()}/**`, (route) => route.abort('internetdisconnected'));
    const unsent = await a.study();
    await a.openSheet();
    await a.sheet().getByRole('button', { name: 'Sign out on this device' }).click();
    await a.sheet().getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(a.sheet().getByText('Some study time hasn’t reached your other devices yet.')).toBeVisible();
    await expect(a.sheet().getByRole('button', { name: 'Wait' })).toBeFocused();
    expect(await a.status()).toMatchObject({ signedIn: true });

    await a.sheet().getByRole('button', { name: 'Wait' }).click();
    await expect(a.statusLine()).toHaveText('Waiting for a connection — your garden is safe on this device.');

    await a.sheet().getByRole('button', { name: 'Sign out on this device' }).click();
    await a.sheet().getByRole('button', { name: 'Sign out', exact: true }).click();
    await a.sheet().getByRole('button', { name: 'Sign out anyway' }).click();
    await expect(a.statusLine()).toHaveText('Only on this device for now.');
    expect(await a.status()).toMatchObject({ signedIn: false });
    const backups = await a.page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith('studysprout:backup:'))
        .map((k) => (JSON.parse(localStorage.getItem(k)!) as { state?: { log: Array<{ id: string }> }; log?: Array<{ id: string }> })),
    );
    expect(backups).toHaveLength(1);
    expect(JSON.stringify(backups[0])).toContain(unsent);
  });

  test('deletes the garden from the server with the password, and keeps it here unnamed', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { logId } = await namedWithGarden(a, user);
    await a.openSheet();
    await a.sheet().getByText('Delete my garden from the server').click();
    await expect(a.sheet().getByText(/erases, at once and for good/)).toBeVisible();
    await field(a, 'delete', 'Your password').fill('not it at all');
    await a.sheet().getByRole('button', { name: 'Delete my garden' }).click();
    await expect(a.sheet().locator('form[data-form="delete"] .acct-error')).toHaveText("That password doesn't match.");
    await field(a, 'delete', 'Your password').fill(user.password);
    await a.sheet().getByRole('button', { name: 'Delete my garden' }).click();
    await expect(a.sheet().getByRole('heading', { name: 'Keep this garden here, unnamed?' })).toBeFocused();
    await a.sheet().getByRole('button', { name: 'Keep it here' }).click();
    await expect(a.statusLine()).toHaveText('Only on this device, as you chose.');
    expect((await a.garden()).logIds).toEqual([logId]);
    expect(await a.status()).toMatchObject({ signedIn: false });

    const b = await device();
    expect(await b.signIn(user)).toMatchObject({ kind: 'error', code: 'bad_credentials' });
  });

  test('says plainly when the connection is gone or the garden’s home does not answer', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    await a.openSheet();
    // the studied session moved this device's dev clock 25 minutes on: the line says so, kindly
    await expect(a.statusLine()).toHaveText("Kept safe, but this device's clock is 25 minutes fast — set it right to keep times true on every device.");

    await a.page.route(`${apiUrl()}/**`, (route) => route.abort('internetdisconnected'));
    await a.page.evaluate(() => window.sprout!.account!.sync());
    expect(await a.settled()).toMatchObject({ state: 'offline', reason: 'network' });
    await expect(a.statusLine()).toHaveText('Waiting for a connection — your garden is safe on this device.');
    await expect(a.sheet().locator('.acct-status [role="status"]')).toHaveText('Waiting for a connection — your garden is safe on this device.');

    await a.page.unroute(`${apiUrl()}/**`);
    await a.page.route(`${apiUrl()}/**`, (route) => route.fulfill({ status: 503, body: 'down for a moment' }));
    await a.page.evaluate(() => window.sprout!.account!.sync());
    expect(await a.settled()).toMatchObject({ state: 'offline', reason: 'server' });
    await expect(a.statusLine()).toHaveText('Waiting for a connection — your garden is safe on this device.');
    // the timer never waits on it
    expect(await a.page.evaluate(() => window.sprout!.start(25))).toBeTruthy();

    await a.page.unroute(`${apiUrl()}/**`);
    await a.page.evaluate(() => window.sprout!.account!.sync());
    expect(await a.settled()).toMatchObject({ state: 'idle' });
    await expect(a.statusLine()).toHaveText(/^Kept safe, but this device's clock/);
  });

  test('the claim form works with the keyboard alone', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const entry = a.page.locator('.menu').getByRole('button', { name: 'Garden & sign-in' });
    await entry.focus();
    await a.page.keyboard.press('Enter');
    await expect(a.sheet().locator('.title')).toBeFocused();
    const nameInput = field(a, 'claim', 'A sign-in name (only you see it)');
    for (let i = 0; i < 4 && !(await nameInput.evaluate((el) => el === document.activeElement)); i++) await a.page.keyboard.press('Tab');
    await expect(nameInput).toBeFocused();
    await a.page.keyboard.type(user.name);
    await a.page.keyboard.press('Tab');
    await expect(field(a, 'claim', /^A password/)).toBeFocused();
    await a.page.keyboard.type(user.password);
    await a.page.keyboard.press('Enter');
    await expect(a.sheet().getByRole('heading', { name: 'Your garden key' })).toBeFocused();
    await a.page.keyboard.press('Tab');
    await expect(a.sheet().getByRole('button', { name: 'Copy' })).toBeFocused();
    await a.page.keyboard.press('Tab');
    await a.page.keyboard.press('Tab');
    await expect(a.sheet().getByRole('button', { name: 'I’ve kept it' })).toBeFocused();
    await a.page.keyboard.press('Enter');
    await expect(a.sheet().locator('.acct-who')).toHaveText(`Signed in as ${user.name}.`);
    await a.page.keyboard.press('Escape');
    await expect(a.sheet()).toBeHidden();
    await expect(entry).toBeFocused();
  });

  test('built with accounts but run without ?accounts, Garden data is as it was', async ({ device }) => {
    const a = await device();
    const plain = await a.context.newPage();
    await openDev(plain, 'fixtures');
    await expect(plain.locator('.menu').getByRole('button', { name: 'Garden data' })).toHaveCount(1);
    await plain.locator('.menu').getByRole('button', { name: 'Garden data' }).click();
    await expect(accountSheet(plain).locator('.title')).toHaveText('Garden data');
    await expect(accountSheet(plain).locator('.acct')).toHaveCount(0);
  });
});
