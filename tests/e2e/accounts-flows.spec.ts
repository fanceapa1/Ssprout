import { mkdir, readFile } from 'node:fs/promises';
import type { GardenState } from '../../src/core/state';
import { accountSheet, apiUrl, expect, ok, summarise, test, type Device, type User } from './accounts-helpers';

/**
 * The first-run flows (U11, ADRs 0400, 0411, 0414) against the real API: the silent account, the
 * naming tip, two gardens meeting, an import while signed in, a device the server forgot. Every
 * device's sync engine and lifecycle run; tests wait on `settled()`, never on time.
 * docs/TESTING.md › Account specs.
 */

const field = (d: Device, form: string, label: string | RegExp) => d.sheet().locator(`form[data-form="${form}"]`).getByLabel(label);

/** A device named through the debug hook with `n` sessions studied, its garden on the server. */
async function namedWithGarden(d: Device, user: User, n = 1): Promise<string[]> {
  ok(await d.create('Chrome on Mac'));
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push(await d.study());
  ok(await d.claim(user));
  await d.sync();
  expect(await d.settled()).toMatchObject({ state: 'idle', unsynced: false });
  return ids;
}

async function signInThroughSheet(d: Device, user: User): Promise<void> {
  await d.openSheet();
  await d.sheet().getByRole('button', { name: 'Sign in', exact: true }).click();
  await field(d, 'signIn', 'Your sign-in name').fill(user.name);
  await field(d, 'signIn', 'Your password').fill(user.password);
  await d.sheet().getByRole('button', { name: 'Open my garden' }).click();
  await expect(d.sheet().locator('[data-part="devices"]')).toBeVisible();
}

/** The meeting's table as rows of cells, once the numbers are in. */
async function numbers(d: Device): Promise<string[][]> {
  const table = d.meet().locator('table');
  await expect(table).toBeVisible();
  return table.locator('tr').evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.textContent ?? '')));
}

const shots = process.env.U11_SHOTS ?? '';

/** With `U11_SHOTS=<dir>`: the state at 1470×752 and 390×844 (`ready` brings it into view after each resize). */
async function shoot(d: Device, state: string, ready: () => Promise<void>): Promise<void> {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  for (const [view, width, height] of [['desktop', 1470, 752], ['phone', 390, 844]] as const) {
    await d.page.setViewportSize({ width, height });
    await ready();
    await d.page.screenshot({ path: `${shots}/u11-${state}-${view}.png` });
  }
  await d.page.setViewportSize({ width: 1280, height: 720 });
}

test.describe('first-run flows', () => {
  test.describe.configure({ timeout: 40_000 });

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
    await a.openSheet();
    await expect(a.statusLine()).toHaveText(/^Kept safe/); // (or the clock note: the dev clock moved on while studying)
    expect((await a.syncStatus())?.lastSyncedAt).not.toBeNull();
  });

  test('the naming tip comes once, after the third session, and leads to naming the garden', async ({ device, newUser }) => {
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
    await expect(tip).toHaveText(/^Your garden is growing\. Give it a name to keep it on every device\./);
    await shoot(a, 'tip', async () => {
      await expect(a.page.locator('.quiet-line.is-in')).toHaveCount(0);
      await expect(a.page.locator('p.tip.is-in[data-tip-id="name-garden"]')).toBeVisible();
    });
    // it points at Garden & sign-in, which opens on the naming form
    await a.openSheet();
    await expect(a.sheet().locator('[data-part="claim"]')).toBeVisible();
    expect(await a.page.evaluate(() => window.sprout!.state().tips['name-garden'])).toBe('seen');
    const user = newUser();
    await field(a, 'claim', 'A sign-in name (only you see it)').fill(user.name);
    await field(a, 'claim', /^A password/).fill(user.password);
    await field(a, 'claim', /^A password/).press('Enter');
    await a.sheet().getByRole('button', { name: 'I’ve kept it' }).click();
    await a.page.keyboard.press('Escape');
    await expect(accountSheet(a.page)).toBeHidden();
    await a.study();
    await expect(a.page.locator('.tips p.tip[data-tip-id]').first()).toBeVisible();
    await expect(tip).toHaveCount(0); // never twice
  });

  test('device B with its own garden signs in, sees the numbers, combines; both devices end with everything', async ({ device, newUser }) => {
    test.setTimeout(60_000);
    const user = newUser();
    const a = await device();
    const fromA = await namedWithGarden(a, user, 1);
    const b = await device();
    const fromB = [await b.study(), await b.study()];
    await b.backedUp();
    const ownToken = await b.token();
    await signInThroughSheet(b, user);
    await expect(b.meet().getByRole('heading', { name: 'This device has its own garden' })).toBeFocused();
    const rows = await numbers(b);
    expect(rows[0]).toEqual(['', 'Here', user.name, 'Together']);
    expect(rows.find((r) => r[0] === 'Sessions')).toEqual(['Sessions', '2', '1', '3']);
    expect(rows.find((r) => r[0] === 'Time studied')).toEqual(['Time studied', '50 min', '25 min', '1 h 15 min']);
    await shoot(b, 'meet', () => b.meet().getByRole('heading').first().evaluate((el) => el.scrollIntoView({ block: 'start' })));
    await b.meet().getByRole('button', { name: 'Bring them together' }).click();
    const result = b.meet().locator('.acct-meet-result');
    await expect(result).toHaveText(/^Your gardens are together: .*, 1\sh\s15\smin studied\.$/);
    await expect(result).toBeFocused();
    await shoot(b, 'combined', () => b.meet().evaluate((el) => el.scrollIntoView({ block: 'start' })));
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
    const fromA = await namedWithGarden(a, user, 1);
    const b = await device();
    const own = await b.study();
    await b.backedUp();
    await signInThroughSheet(b, user);
    await numbers(b);
    await b.meet().getByRole('button', { name: `Use only ${user.name}` }).click();
    const confirm = b.meet().locator('[data-confirm="remote"]');
    await expect(confirm).toContainText('This device’s one plant and 25 min studied go into a copy');
    await expect(confirm.getByRole('button', { name: `Use only ${user.name}` })).toBeFocused();
    await confirm.getByRole('button', { name: `Use only ${user.name}` }).click();
    await expect(b.meet().locator('.acct-meet-result')).toHaveText(`This device now has your garden named ${user.name}.`);
    expect((await b.garden()).logIds).toEqual(fromA);
    const [download] = await Promise.all([b.page.waitForEvent('download'), b.meet().getByRole('button', { name: 'Save the copy as a file' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^study-sprout-garden-\d{4}-\d{2}-\d{2}\.json$/);
    const text = await readFile((await download.path())!, 'utf8');
    expect(text).toContain(own);
    // the file brings it back like any export
    expect(await b.page.evaluate((t) => window.sprout!.importState(t).ok, text)).toBe(true);
    expect((await b.garden()).logIds).toEqual([own]);
  });

  test('an import while signed in: the person makes it the garden on every device, with the old one kept', async ({ device, newUser }) => {
    test.setTimeout(60_000);
    const user = newUser();
    const a = await device();
    await namedWithGarden(a, user, 1);
    const c = await device();
    ok(await c.signIn(user));
    await c.page.evaluate(() => window.sprout!.account!.link('remote')); // an empty device takes the garden (the sheet's way)
    expect(await c.settled()).toMatchObject({ state: 'idle' });
    const x = await device();
    const fileId = await x.study();
    const file = await x.page.evaluate(() => JSON.stringify(window.sprout!.state()));

    await a.openSheet();
    await a.sheet().locator('input.import-file').setInputFiles({ name: 'garden.json', mimeType: 'application/json', buffer: Buffer.from(file) });
    await a.sheet().getByRole('button', { name: 'Replace' }).click();
    await a.sync();
    await expect(a.meet().getByRole('heading', { name: 'Two versions of your garden' })).toBeVisible();
    await expect(a.statusLine()).toHaveText('This garden is not the one kept for you — nothing is replaced until you choose.');
    const rows = await numbers(a);
    expect(rows.find((r) => r[0] === 'Sessions')).toEqual(['Sessions', '1', '1', '2']);
    await a.meet().getByRole('button', { name: 'Keep this one, on every device' }).click();
    await a.meet().locator('[data-confirm="local"]').getByRole('button', { name: 'Keep this one, on every device' }).click();
    await expect(a.meet().locator('.acct-meet-result')).toHaveText('Every device now takes this garden.');
    await expect(a.meet().getByRole('button', { name: 'Save the copy as a file' })).toBeVisible();
    const pulled = ok(await a.pull());
    expect(pulled.changed && summarise(pulled.doc as GardenState).logIds).toEqual([fileId]);
    await c.sync();
    expect(await c.settled()).toMatchObject({ state: 'idle' });
    expect((await c.garden()).logIds).toEqual([fileId]);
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
