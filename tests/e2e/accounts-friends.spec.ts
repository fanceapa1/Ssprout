import type { Locator } from '@playwright/test';
import { apiUrl, expect, ok, test, type Device, type User } from './accounts-helpers';
import { openDev } from './fixtures';

/** The Friends dialogs between two real accounts in two browser contexts (docs/research/accounts-ux.md §8). */

const account = (d: Device): Locator => d.page.locator('[data-ui="account"]');
const friends = (d: Device): Locator => d.page.locator('dialog[data-dialog="friends"]');
const invite = (d: Device): Locator => d.page.locator('dialog[data-dialog="friend-invite"]');
const tab = (d: Device, id: string): Locator => friends(d).locator(`[data-tab="${id}"]`);

/** An account with a username; its display name is chosen in the dialog, or here to save the steps. */
async function member(d: Device, user: User, displayName?: string): Promise<void> {
  ok(await d.create());
  ok(await d.claim(user));
  if (displayName) ok(await d.page.evaluate((n) => window.sprout!.account!.friends!.setName(n), displayName));
}

async function openFriends(d: Device): Promise<void> {
  await account(d).getByRole('button', { name: /^Account/ }).click();
  await d.page.locator('[data-ui="account-menu"] [data-item="friends"]').click();
  await expect(friends(d)).toBeVisible();
}
/** Close and open again: the dialog reads the lists from the server. */
async function reopen(d: Device): Promise<void> {
  await d.page.keyboard.press('Escape');
  await expect(friends(d)).toBeHidden();
  await openFriends(d);
}
async function codeOf(d: Device): Promise<string> {
  await tab(d, 'add').click();
  const code = friends(d).locator('[data-ui="friend-code"]');
  await expect(code).toHaveText(/^[a-z]+-[a-z]+-[a-z]+-\d\d$/);
  return (await code.textContent())!;
}
async function sendCode(d: Device, code: string): Promise<void> {
  await tab(d, 'add').click();
  await friends(d).getByLabel("Friend's code").fill(code);
  await friends(d).getByRole('button', { name: 'Send request' }).click();
}
async function befriend(a: Device, b: Device): Promise<void> {
  const link = ok(await a.page.evaluate(() => window.sprout!.account!.friends!.createInvite()));
  await openDev(b.page, `fixtures&uitime=0.02&accounts&friend=${link.token}`);
  await invite(b).getByRole('button', { name: 'Accept' }).click();
  await expect(invite(b)).toContainText('You and Mika are now friends.');
  await invite(b).getByRole('button', { name: 'Done' }).click();
}
async function choose(d: Device, name: string, item: 'remove' | 'block' | 'report'): Promise<void> {
  await friends(d).getByRole('button', { name: `More options for ${name}` }).click();
  await friends(d).locator(`.kit-menu:popover-open [data-item="${item}"]`).click();
}

test.describe('friends', () => {
  test.describe.configure({ timeout: 90_000 });

  test('a display name, a request by code, the badge, and accepting', async ({ device, newUser }) => {
    const a = await device({ label: 'A' });
    const b = await device({ label: 'B' });
    await member(a, newUser(), 'Mika');
    await member(b, newUser());

    await openFriends(b);
    await expect(friends(b).getByRole('heading', { name: 'Choose a display name' })).toBeVisible();
    await friends(b).getByRole('button', { name: 'Continue' }).click();
    await expect(friends(b).locator('.field-error:visible')).toHaveText('Enter a display name.');
    await friends(b).getByLabel('Display name').fill('Noor');
    await friends(b).getByRole('button', { name: 'Continue' }).click();
    const code = await codeOf(b);
    await expect(account(b).getByRole('button', { name: 'Account: Noor' })).toHaveCount(1);

    await openFriends(a);
    await sendCode(a, 'moss-moss-moss-00');
    await expect(friends(a).locator('.field-error:visible')).toHaveText('No one has that code. Check it and try again.');
    await sendCode(a, ` ${code.toUpperCase().replaceAll('-', ' ')} `);
    await expect(friends(a)).toContainText('Request sent.');
    await tab(a, 'requests').click();
    await expect(friends(a).locator('[data-request-id]')).toContainText(`${code} · today`);

    await reopen(b);
    await expect(tab(b, 'requests')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(b, 'requests')).toHaveAccessibleName('Requests, 1');
    await expect(account(b)).toHaveAttribute('data-mark', '1');
    await friends(b).getByRole('button', { name: 'Accept Mika' }).click();
    await expect(friends(b)).toContainText('You and Mika are now friends.');
    await expect(account(b)).toHaveAttribute('data-mark', 'none');

    await reopen(a);
    await expect(tab(a, 'friends')).toHaveAttribute('aria-selected', 'true');
    await expect(friends(a).locator('[data-friend-id]')).toContainText('Noor');

    await friends(b).getByRole('button', { name: 'Edit profile' }).click();
    const profile = b.page.locator('dialog[data-dialog="settings"]');
    await profile.getByLabel('Display name').fill('Noor B');
    await profile.getByRole('button', { name: 'Save' }).click();
    await expect(profile).toContainText('Saved.');
    await reopen(a);
    await expect(friends(a).locator('[data-friend-id]')).toContainText('Noor B');
  });

  test('a declined request goes away for one and looks the same to the other', async ({ device, newUser }) => {
    const a = await device({ label: 'A' });
    const b = await device({ label: 'B' });
    await member(a, newUser(), 'Mika');
    await member(b, newUser(), 'Noor');
    await openFriends(b);
    const code = await codeOf(b);
    await openFriends(a);
    await sendCode(a, code);
    await expect(friends(a)).toContainText('Request sent.');

    await reopen(b);
    await friends(b).getByRole('button', { name: 'Decline Mika' }).click();
    await expect(friends(b)).toContainText('No requests.');
    await expect(account(b)).toHaveAttribute('data-mark', 'none');

    await reopen(a);
    await tab(a, 'requests').click();
    await expect(friends(a).locator('[data-request-id]')).toContainText(code);
    await friends(a).getByRole('button', { name: /^Cancel the request/ }).click();
    await expect(friends(a)).toContainText('No requests.');
  });

  test('an invite link opened by someone without an account', async ({ device, newUser }) => {
    const a = await device({ label: 'A' });
    await member(a, newUser(), 'Mika');
    await openFriends(a);
    await friends(a).getByRole('button', { name: 'Create invite link' }).click();
    const link = friends(a).locator('[data-ui="invite-link"]');
    await expect(link).toHaveValue(/\?accounts&friend=[\w-]{22}$/);
    const url = await link.inputValue();

    const b = await device({ label: 'B' });
    await openDev(b.page, `fixtures&uitime=0.02&accounts&friend=${new URL(url).searchParams.get('friend')!}`);
    await expect(invite(b)).toContainText('A friend invited you. Sign up or log in to accept.');
    expect(b.page.url()).not.toContain('friend=');

    // signing up from the invite comes back to it by itself, with the display name first
    await invite(b).getByRole('button', { name: 'Sign up' }).click();
    const user = newUser();
    const signUp = b.dialog('sign-up');
    await signUp.getByLabel('Username').fill(user.name);
    await signUp.getByLabel('Password', { exact: true }).fill(user.password);
    await signUp.getByRole('button', { name: 'Sign up' }).click();
    await b.dialog('recovery-code').getByRole('checkbox').check();
    await b.dialog('recovery-code').getByRole('button', { name: 'Continue' }).click();
    await invite(b).getByLabel('Display name').fill('Noor');
    await invite(b).getByRole('button', { name: 'Continue' }).click();
    await invite(b).getByRole('button', { name: 'Accept' }).click();
    await expect(invite(b)).toContainText('You and Mika are now friends.');
    await invite(b).getByRole('button', { name: 'Done' }).click();
    await expect(account(b)).toHaveAttribute('data-mark', 'none');

    // used once: the maker's dialog drops the link, and nobody else can use it
    await reopen(a);
    await expect(friends(a).locator('[data-friend-id]')).toContainText('Noor');
    await tab(a, 'add').click();
    await expect(friends(a).locator('[data-ui="invite-link"]')).toBeHidden();
    const c = await device({ label: 'C' });
    await member(c, newUser(), 'Tom');
    await openDev(c.page, `fixtures&uitime=0.02&accounts&friend=${new URL(url).searchParams.get('friend')!}`);
    await invite(c).getByRole('button', { name: 'Accept' }).click();
    await expect(invite(c)).toContainText('This link has expired or was already used. Ask your friend for a new one.');
  });

  test('a guest who closed an invite has a way back to it until *Not now*', async ({ device }) => {
    const b = await device({ label: 'B' });
    await b.page.setViewportSize({ width: 1100, height: 752 });
    await openDev(b.page, 'fixtures&uitime=0.02&accounts&friend=some-invite-token');
    await expect(invite(b)).toBeVisible();
    const slip = account(b).getByRole('button', { name: 'Open friend invite, needs your attention' });

    await invite(b).getByRole('button', { name: 'Close' }).click();
    await expect(invite(b)).toBeHidden();
    await expect(slip).toBeFocused();
    await expect(slip).toContainText('Friend invite');
    // over the row and left of the garden's name, so the menu keeps its place
    const signUp = (await account(b).getByRole('button', { name: 'Sign up' }).boundingBox())!;
    const garden = (await b.page.locator('[data-ui="garden-name"]').boundingBox())!;
    const at = (await slip.boundingBox())!;
    expect(at.y + at.height).toBeLessThanOrEqual(signUp.y);
    expect(at.x + at.width).toBeLessThanOrEqual(garden.x);
    // and clear of all else on the page
    for (const part of ['.timer-block', '.timer-acts', '[data-ui="zoom"]', '[data-ui="nav"]', '#garden']) {
      const r = (await b.page.locator(part).first().boundingBox())!;
      expect(r.x >= at.x + at.width - 1 || r.x + r.width <= at.x + 1 || r.y >= at.y + at.height - 1 || r.y + r.height <= at.y + 1, part).toBe(true);
    }
    const menu = (await b.page.locator('[data-ui="nav"]').boundingBox())!;

    await b.page.keyboard.press('Enter');
    await expect(invite(b)).toBeVisible();
    await b.page.keyboard.press('Escape');
    await expect(slip).toBeFocused();

    await b.page.setViewportSize({ width: 390, height: 844 });
    await expect(slip).toBeHidden();
    await account(b).getByRole('button', { name: 'Account, needs your attention' }).click();
    await expect(b.page.locator('[data-ui="account-menu"] [data-item="invite"]')).toBeVisible();
    await b.page.keyboard.press('Escape');
    await b.page.setViewportSize({ width: 1100, height: 752 });

    // *Not now* belongs to someone signed in: here the store lets it go the same way
    await b.page.evaluate(() => window.sprout!.account!.friends!.dismissInvite());
    await expect(slip).toHaveCount(0);
    await expect(account(b).getByRole('button', { name: 'Sign up' })).toBeVisible();
    expect(await b.page.locator('[data-ui="nav"]').boundingBox()).toEqual(menu);
  });

  test('removing and blocking a friend, and unblocking', async ({ device, newUser }) => {
    const a = await device({ label: 'A' });
    const b = await device({ label: 'B' });
    await member(a, newUser(), 'Mika');
    await member(b, newUser(), 'Noor');
    await befriend(a, b);

    await openFriends(a);
    await choose(a, 'Noor', 'remove');
    await expect(friends(a).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await friends(a).getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(friends(a)).toContainText('Noor was removed.');
    await openFriends(b);
    await expect(tab(b, 'add')).toHaveAttribute('aria-selected', 'true');
    await b.page.keyboard.press('Escape');

    await befriend(a, b);
    await reopen(a);
    await choose(a, 'Noor', 'block');
    await friends(a).getByRole('button', { name: 'Block', exact: true }).click();
    await expect(friends(a)).toContainText('Noor was blocked.');
    const code = await codeOf(a);

    // the blocked person's request looks sent, and never arrives
    await openFriends(b);
    await sendCode(b, code);
    await expect(friends(b)).toContainText('Request sent.');
    await reopen(a);
    await expect(account(a)).toHaveAttribute('data-mark', 'none');
    await tab(a, 'friends').click();
    await friends(a).getByText('Blocked people (1)').click();
    await friends(a).getByRole('button', { name: 'Unblock Noor' }).click();
    await expect(friends(a)).toContainText('Noor was unblocked.');
  });

  test('no connection: the lists stay, an action says so, and trying again works', async ({ device, newUser }) => {
    const a = await device({ label: 'A' });
    await member(a, newUser(), 'Mika');
    await a.page.route(`${apiUrl()}/**`, (route) => route.abort('internetdisconnected'));
    await openFriends(a);
    await expect(friends(a)).toContainText("Can't update this list. Check your internet connection.");
    await sendCode(a, 'moss-moss-moss-00');
    await expect(friends(a).locator('.kit-form-error:visible')).toContainText("Can't connect. Check your internet connection and try again.");
    await a.page.unroute(`${apiUrl()}/**`);
    await friends(a).getByRole('button', { name: 'Try again' }).click();
    await expect(friends(a).locator('.friends-stale')).toBeHidden();
  });
});
