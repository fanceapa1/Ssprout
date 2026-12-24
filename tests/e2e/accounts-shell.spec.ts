import { mkdir } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, ok, test } from './accounts-helpers';

/**
 * The account button and its menu (ADR 0425, docs/research/accounts-ux.md §3): what the corner
 * offers a guest and a person, on a wide page and a phone, with the mouse and the keyboard.
 */
const account = (page: Page) => page.locator('[data-ui="account"]');
const nav = (page: Page) => page.locator('[data-ui="nav"]');
const menu = (page: Page) => page.locator('[data-ui="account-menu"]');
const phone = { width: 390, height: 844 };
const laptop = { width: 1470, height: 752 };

/** `A1_SHOTS=<dir>` keeps pictures to look at. */
const shots = process.env.A1_SHOTS ?? '';
async function shot(page: Page, name: string): Promise<void> {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await page.evaluate(async () => (await window.sprout!.ready(), document.fonts.ready.then(() => undefined)));
  await page.screenshot({ path: `${shots}/${name}.png` });
}

test.describe('the account button', () => {
  test.describe.configure({ timeout: 60_000 });

  test('a guest sees Log in and Sign up on a wide page and one person button on a phone', async ({ device }) => {
    const { page } = await device();
    await page.setViewportSize(laptop);
    await expect(account(page)).toHaveAttribute('data-state', 'guest');
    await expect(account(page).getByRole('button')).toHaveText(['Log in', 'Sign up']);
    const tools = (await nav(page).boundingBox())!;
    const cluster = (await account(page).boundingBox())!;
    expect(tools.x + tools.width).toBeLessThanOrEqual(cluster.x);
    await shot(page, 'guest-laptop');

    await page.setViewportSize(phone);
    const button = account(page).getByRole('button', { name: 'Account', exact: true });
    await expect(account(page).getByRole('button')).toHaveCount(1);
    // the top row: the garden's name, the speaker, the person, side by side and inside the window
    const speaker = (await page.locator('.shell-end [data-anchor="sound"]').boundingBox())!;
    const name = (await page.locator('[data-ui="garden-name"]').boundingBox())!;
    const at = (await button.boundingBox())!;
    expect(name.x).toBeGreaterThanOrEqual(0);
    expect(name.x + name.width).toBeLessThanOrEqual(speaker.x);
    expect(speaker.x + speaker.width).toBeLessThanOrEqual(at.x);
    expect(at.x + at.width).toBeLessThanOrEqual(phone.width);
    expect([at.width, at.height]).toEqual([44, 44]);
    await button.click();
    await expect(menu(page).getByRole('menuitem')).toHaveText(['Sign up', 'Log in']);
    await expect(menu(page)).toContainText("You're not signed up");
    await shot(page, 'guest-phone-menu');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('a person has an avatar and a menu that works by keyboard and closes on a click away', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { page } = a;
    await page.setViewportSize(laptop);
    ok(await a.create('Chrome on Mac'));
    ok(await a.claim(user));
    await a.sync();
    await expect(account(page)).toHaveAttribute('data-state', 'user');
    const button = page.getByRole('button', { name: `Account: ${user.name}` });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(menu(page).getByRole('menuitem')).toContainText(['Settings', 'Log out']);
    await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
    await expect(menu(page).locator('[data-ui="sync-status"]')).toHaveText('Saved · just now');
    const b = (await button.boundingBox())!;
    const m = (await menu(page).boundingBox())!;
    expect(Math.abs(m.x + m.width - (b.x + b.width))).toBeLessThanOrEqual(1);
    await shot(page, 'user-laptop-menu');
    await page.keyboard.press('End');
    await expect(menu(page).getByRole('menuitem', { name: 'Log out' })).toBeFocused();
    await page.mouse.click(300, 400);
    await expect(menu(page)).toBeHidden();
    await button.click();
    await expect(menu(page)).toBeVisible();
    await button.click();
    await expect(menu(page)).toBeHidden();

    await page.setViewportSize(phone);
    await button.click();
    await expect(menu(page)).toBeInViewport({ ratio: 1 });
    await shot(page, 'user-phone-menu');
  });

  test('the room is kept before the button loads, for a person as for a guest', async ({ device, newUser }) => {
    const a = await device();
    await a.page.setViewportSize(laptop);
    ok(await a.create('Chrome on Mac'));
    ok(await a.claim(newUser()));
    const settled = await nav(a.page).boundingBox();
    let release = (): void => undefined;
    const held = new Promise<void>((r) => (release = r));
    await a.page.route(/\/assets\/attach-[^/]*\.js$/, async (route) => (await held, route.continue()));
    await a.page.reload();
    await expect(nav(a.page)).toBeVisible();
    expect(await nav(a.page).boundingBox()).toEqual(settled);
    await expect(account(a.page)).toHaveCount(0);
    release();
    await expect(account(a.page)).toBeVisible();
    expect(await nav(a.page).boundingBox()).toEqual(settled);
  });
});
