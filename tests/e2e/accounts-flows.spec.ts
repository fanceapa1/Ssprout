import { readFile } from 'node:fs/promises';
import type { GardenState } from '../../src/core/state';
import { apiUrl, expect, look, namedWithGarden, ok, summarise, test, type Device } from './accounts-helpers';

/**
 * The first-run flows (U11, ADRs 0400, 0411, 0414, 0425) against the real API: the silent backup,
 * the sign-up tip, two gardens meeting, an import, a device the server forgot. Every device's sync
 * engine and lifecycle run; tests wait on `settled()`, never on time. docs/TESTING.md › Account specs.
 */

/** The two gardens' table as rows of cells, once the numbers are in. */
async function numbers(d: Device): Promise<string[][]> {
  const table = d.dialog('choose-garden').locator('table');
  await expect(table).toBeVisible();
  return table.locator('tr').evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => (c.textContent ?? '').replace(/\u00a0/g, ' '))));
}

test.describe('first-run flows', () => {
  test.describe.configure({ timeout: 90_000 });

  test('a brand-new visitor finishes a session and is kept safe, with nothing shown', async ({ device }) => {
    const a = await device();
    expect(await a.status()).toMatchObject({ signedIn: false });
    const id = await a.study();
    expect(await a.backedUp()).toMatchObject({ state: 'idle', unsynced: false });
    expect(await a.status()).toMatchObject({ signedIn: true, claimed: false });
    expect(await a.lifecycle()).toMatchObject({ wanted: false, created: 1 });
    const pulled = ok(await a.pull());
    expect(pulled.changed && summarise(pulled.doc as GardenState).logIds).toEqual([id]);
    // nothing asked, nothing open, no note about it
    await expect(a.page.locator('dialog[open]')).toHaveCount(0);
    await expect(a.page.locator('p.tip[data-tip-id="name-garden"]')).toHaveCount(0);
    await expect(a.account()).toHaveAttribute('data-state', 'guest'); // never called an account
    await a.page.setViewportSize({ width: 390, height: 844 });
    await expect(await a.syncLine()).toHaveText('Backed up · only in this browser');
    await look(a, 'guest-menu');
    expect((await a.syncStatus())?.lastSyncedAt).not.toBeNull();
  });

  test('the sign-up tip comes once, after the third session, by the button it is about', async ({ device, newUser }) => {
    const a = await device();
    const tip = a.page.locator('p.tip[data-tip-id="name-garden"]');
    await a.study();
    await a.study();
    await a.backedUp();
    expect(await a.page.evaluate(() => window.sprout!.account!.lifecycle!.namingOffered())).toBe(true);
    await expect(a.page.locator('.tips p.tip[data-tip-id]').first()).toBeVisible(); // another note has the stage
    await expect(tip).toHaveCount(0);
    await a.study(); // 75 minutes, three sessions
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(/^Sign up to save your garden and open it on any device\./);
    await expect(a.page.locator('.quiet-line.is-in')).toHaveCount(0);
    await expect(a.page.locator('p.tip.is-in[data-tip-id="name-garden"]')).toBeVisible();
    const button = (await a.account().getByRole('button', { name: 'Sign up' }).boundingBox())!;
    const note = (await tip.boundingBox())!;
    expect(note.y - (button.y + button.height)).toBeLessThan(80);
    await look(a, 'tip');
    const user = newUser();
    await a.account().getByRole('button', { name: 'Sign up' }).click();
    expect(await a.page.evaluate(() => window.sprout!.state().tips['name-garden'])).toBe('seen');
    await a.dialog('sign-up').getByLabel('Username').fill(user.name);
    await a.dialog('sign-up').getByLabel('Password', { exact: true }).fill(user.password);
    await a.dialog('sign-up').getByLabel('Password', { exact: true }).press('Enter');
    await a.dialog('recovery-code').getByRole('checkbox').check();
    await a.dialog('recovery-code').getByRole('button', { name: 'Continue' }).click();
    await a.study();
    // the message about the new account speaks first; once it has gone the next tip does
    await a.toast().getByRole('button', { name: 'Dismiss' }).click();
    await expect(a.page.locator('.tips p.tip[data-tip-id]').first()).toBeVisible();
    await expect(tip).toHaveCount(0); // never twice
  });

  test('device B with its own garden signs in, sees the numbers, combines; both devices end with everything', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { logIds: fromA } = await namedWithGarden(a, user);
    const b = await device();
    const fromB = [await b.study(), await b.study()];
    await b.backedUp();
    const ownToken = await b.token();
    await b.logIn(user);
    const choice = b.dialog('choose-garden');
    await expect(choice.getByRole('heading', { name: 'You have two gardens' })).toBeFocused();
    const rows = await numbers(b);
    expect(rows[0]).toEqual(['', 'This browser', 'Your account', 'Combined']);
    expect(rows.find((r) => r[0] === 'Time studied')).toEqual(['Time studied', '50 min', '25 min', '1 h 15 min']);
    await expect(choice.getByRole('radio', { name: 'Combine both' })).toBeChecked();
    await look(b, 'choose-garden');
    // closed without a choice: nothing changes, and it waits behind the mark
    await b.page.keyboard.press('Escape');
    await expect(b.account()).toHaveAttribute('data-mark', 'attention');
    expect([...(await b.garden()).logIds].sort()).toEqual([...fromB].sort());
    await expect(await b.syncLine()).toHaveText('Sync is paused until you choose a garden.');
    await look(b, 'choose-garden-waiting');
    await b.choose('choose-garden');
    await choice.getByRole('button', { name: 'Continue' }).click();
    await expect(b.toast()).toContainText(/Gardens combined: \d+ plants?\./);
    await look(b, 'combined');
    expect(await b.settled()).toMatchObject({ state: 'idle' });
    await a.sync();
    const all = [...fromA, ...fromB].sort();
    for (const d of [a, b]) {
      const g = await d.garden();
      expect([...g.logIds].sort()).toEqual(all);
      expect(g.focusedMinutes).toBe(75);
    }
    // the device's own unnamed copy is gone from the server: the garden exists once
    const gone = await b.page.request.get(`${apiUrl()}/v1/me`, { headers: { authorization: `Bearer ${ownToken}` } });
    expect(gone.status()).toBe(401);
  });

  test('keeping only the account’s garden: this device’s own is kept as a copy and offered as a file', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    const { logIds: fromA } = await namedWithGarden(a, user);
    const b = await device();
    const own = await b.study();
    await b.backedUp();
    await b.logIn(user);
    await numbers(b);
    await b.dialog('choose-garden').getByRole('radio', { name: "Use my account's garden" }).check();
    await b.dialog('choose-garden').getByRole('button', { name: 'Continue' }).click();
    await expect(b.toast()).toContainText("You're now using your account's garden.");
    expect((await b.garden()).logIds).toEqual(fromA);
    const [download] = await Promise.all([b.page.waitForEvent('download'), b.toast().getByRole('button', { name: 'Download backup' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^study-sprout-garden-\d{4}-\d{2}-\d{2}\.json$/);
    const text = await readFile((await download.path())!, 'utf8');
    expect(text).toContain(own);
    // the file brings it back like any export
    expect(await b.page.evaluate((t) => window.sprout!.importState(t).ok, text)).toBe(true);
    expect((await b.garden()).logIds).toEqual([own]);
  });

  test('an import while signed in: the person makes it the garden on every device, with the old one kept', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user);
    const c = await device();
    await c.logIn(user);
    expect(await c.settled()).toMatchObject({ state: 'idle' });
    const x = await device();
    const fileId = await x.study();
    const file = await x.page.evaluate(() => JSON.stringify(window.sprout!.state()));

    await a.choose('settings');
    await a.dialog('settings').getByRole('tab', { name: 'Data' }).click();
    await a.dialog('settings').locator('input.import-file').setInputFiles({ name: 'garden.json', mimeType: 'application/json', buffer: Buffer.from(file) });
    await a.dialog('settings').getByRole('button', { name: 'Replace' }).click();
    const choice = a.dialog('choose-garden');
    await expect(choice.getByRole('heading', { name: 'Your garden was replaced' })).toBeFocused();
    const rows = await numbers(a);
    expect(rows.find((r) => r[0] === 'Plants')).toEqual(['Plants', '1', '1', expect.any(String)]);
    await look(a, 'replaced');
    await choice.getByRole('radio', { name: 'Use this garden on all my devices' }).check();
    await choice.getByRole('button', { name: 'Continue' }).click();
    await expect(a.toast()).toContainText('All your devices will use this garden.');
    await expect(a.toast().getByRole('button', { name: 'Download backup' })).toBeVisible();
    const pulled = ok(await a.pull());
    expect(pulled.changed && summarise(pulled.doc as GardenState).logIds).toEqual([fileId]);
    await c.sync();
    expect(await c.settled()).toMatchObject({ state: 'idle' });
    expect((await c.garden()).logIds).toEqual([fileId]);
  });

  test('a guest’s import asks nothing more, and the backup follows it', async ({ device }) => {
    const a = await device();
    await a.study();
    await a.backedUp();
    const x = await device();
    const fileId = await x.study();
    const file = await x.page.evaluate(() => JSON.stringify(window.sprout!.state()));
    const data = await a.openData();
    await data.locator('input.import-file').setInputFiles({ name: 'garden.json', mimeType: 'application/json', buffer: Buffer.from(file) });
    await data.getByRole('button', { name: 'Replace' }).click();
    await expect.poll(async () => (await a.settled())?.state).toBe('idle');
    const pulled = ok(await a.pull());
    expect(pulled.changed && summarise(pulled.doc as GardenState).logIds).toEqual([fileId]);
    await expect(a.dialog('choose-garden')).toBeHidden();
    expect(await a.page.evaluate(() => window.sprout!.account!.lifecycle!.backups())).toHaveLength(1);
  });

  test('an unnamed garden the server forgot is kept again in silence, losing nothing', async ({ device, request }) => {
    const a = await device();
    const first = await a.study();
    await a.backedUp();
    const before = await a.status();
    const token = await a.token();
    const removed = await request.delete(`${apiUrl()}/v1/me`, { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, data: {} });
    expect(removed.status()).toBe(204);
    const second = await a.study();
    await a.sync(); // 401 unknown_device: the record goes, and a new one comes
    expect(await a.backedUp()).toMatchObject({ state: 'idle' });
    await a.sync();
    const after = await a.status();
    expect(after).toMatchObject({ signedIn: true, claimed: false });
    expect(after.accountId).not.toBe(before.accountId);
    expect(await a.lifecycle()).toMatchObject({ created: 2 });
    const pulled = ok(await a.pull());
    expect(pulled.changed && summarise(pulled.doc as GardenState).logIds).toEqual([first, second]);
    await expect(a.page.locator('dialog[open]')).toHaveCount(0);
  });
});
