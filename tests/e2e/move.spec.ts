import type { BrowserContext, Page } from '@playwright/test';
import { STORAGE_KEY } from '../../src/core/persistence';
import { createRng } from '../../src/core/rng';
import { createDefaultState, type GardenState } from '../../src/core/state';
import { makePlant, makeSession, MIN } from '../../src/core/testing';
import { APP_NAME } from '../../src/core/app-name';
import { buildHistory } from '../../src/dev/fill-history';
import { expect, test } from './fixtures';
import { moveSites } from './move-sites';

/**
 * A garden goes from the old address to the new one (ADR 0421, docs/systems/move.md), between two real
 * origins with the built pages: npm run e2e:move. One at a time: the tests share what the old address shows.
 */
test.describe.configure({ mode: 'serial' });
test.use({ serviceWorkers: 'allow' });

const { oldUrl, newUrl } = moveSites;
const show = async (what: 'app' | 'move') => void (await fetch(moveSites.control(what)));
const stored = (page: Page): Promise<GardenState | null> => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null') as GardenState | null, STORAGE_KEY);
const keysOf = (page: Page) => page.evaluate(() => Object.keys(localStorage).sort());
const appOpen = async (page: Page): Promise<void> => {
  await expect(page.locator('[data-ui="timer"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#move')).toHaveCount(0);
};

/** A year of study, five plants and a session that has run for ten minutes. */
function yearOfStudy(): GardenState {
  const now = Date.now();
  const log = buildHistory(createRng(5), [{ id: 'violet', tier: 1 }], { now, days: 365 });
  const done = log.filter((e) => e.outcome === 'completed');
  return {
    ...createDefaultState(now - 366 * 24 * 60 * MIN),
    log,
    plants: done.slice(-5).map((e, i) => makePlant({ id: e.id, slotId: `meadow-${i + 2}`, plantedAt: e.startedAt, completedAt: e.endedAt })),
    session: makeSession({ id: 'session-run', startedAt: now - 10 * MIN, taskName: 'Organic chemistry, 漢字' }),
    stats: { totalMinutes: done.reduce((n, e) => n + e.focusedMinutes, 0), completed: done.length, cancelled: log.length - done.length },
  };
}

/** Puts a garden into an address's storage without starting its app. */
async function plant(context: BrowserContext, url: string, garden: GardenState, more: Record<string, string> = {}): Promise<void> {
  const page = await context.newPage();
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: 'empty' }));
  await page.goto(url);
  await page.evaluate((all) => Object.entries(all).forEach(([k, v]) => localStorage.setItem(k, v)), { [STORAGE_KEY]: JSON.stringify(garden), ...more });
  await page.close();
}

/** Presses the button of the move page; the tab with the new address. */
async function take(page: Page): Promise<Page> {
  const [tab] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Take my garden along' }).click()]);
  return tab;
}

test('the app at the old address becomes the move page, and hands over a garden with its running session', async ({ page }) => {
  test.setTimeout(150_000); // three starts of the whole app
  await show('app');
  await page.goto(`${oldUrl}?dev`);
  await page.waitForFunction(() => window.sprout !== undefined);
  await page.evaluate(async () => {
    const s = window.sprout!;
    await s.ready();
    s.reset();
    s.addPlants(3);
    s.start(50, { taskName: 'Biology ch. 4' });
    s.flush();
    // the worker of the old app is in charge of the address
    await s.sw.ready();
    await navigator.serviceWorker.ready;
  });
  const before = (await stored(page))!;
  expect(before.session!.taskName).toBe('Biology ch. 4');

  // the browser may keep the old page for ten minutes: then the new worker loads it again by itself, in Chromium after half a minute
  await show('move');
  await page.goto(oldUrl);
  await expect(page.getByRole('heading', { name: `${APP_NAME} has a new address` })).toBeVisible({ timeout: 90_000 });
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null), 'a worker is in charge').toBe(true);
  await expect(page.locator('main')).toContainText('3 plants');
  await expect(page.locator('main')).toContainText(/A session is running, with (49|50) min left/);

  const tab = await take(page);
  await appOpen(tab);
  expect(tab.url()).toBe(newUrl);
  const after = (await stored(tab))!;
  expect(after.session).toEqual(before.session);
  expect(after.plants).toEqual(before.plants);
  await expect(tab.locator('[data-ui="timer"]')).toHaveAttribute('data-state', 'focus');

  // the old address keeps its copy, and from now on leads straight on
  await expect(page.getByRole('heading', { name: 'Your garden has moved' })).toBeVisible();
  expect(await stored(page)).toEqual(before);
  await tab.close();
  await page.goto(oldUrl);
  await page.waitForURL(newUrl);
  await appOpen(page);
});

test('in one tab: a year of study comes along and never reaches a server', async ({ page, context }) => {
  await show('move');
  const garden = yearOfStudy();
  await plant(context, oldUrl, garden, { 'studysprout:calendar-view': 'month', 'studysprout:account': 'a-secret' });
  await page.addInitScript(() => (window.open = () => null)); // a browser that opens no window
  await page.goto(oldUrl);
  await page.getByRole('button', { name: 'Take my garden along' }).click();
  await page.waitForURL(newUrl);
  await appOpen(page);
  const after = (await stored(page))!;
  expect(JSON.stringify(garden).length).toBeGreaterThan(100_000);
  expect(after.log).toEqual(garden.log);
  expect(after.session).toMatchObject({ id: 'session-run', startedAt: garden.session!.startedAt, taskName: 'Organic chemistry, 漢字' });
  expect(await keysOf(page)).toContain('studysprout:calendar-view');
  expect(await keysOf(page), 'a sign-in is never part of an address').not.toContain('studysprout:account');
  const seen = (await (await fetch(moveSites.seen)).json()) as string[];
  expect(seen.filter((u) => u.length > 300 || /garden|move|send/.test(u.replace(/\/assets\/.*/, '')))).toEqual([]);
});

test('a garden that is there already is asked about; both together lose nothing; a second time asks nothing', async ({ page, context }) => {
  await show('move');
  const theirs = yearOfStudy();
  const mine = { ...createDefaultState(Date.now()), plants: [makePlant({ id: 'mine', slotId: 'meadow-1', completedAt: Date.now() })] };
  await plant(context, oldUrl, theirs, { 'studysprout:account': 'a-secret' });
  await plant(context, newUrl, mine);
  await page.goto(oldUrl);

  let tab = await take(page);
  await expect(tab.getByRole('heading', { name: 'There are two gardens' })).toBeVisible();
  await expect(tab.locator('.page-gardens')).toContainText('1 plant');
  await expect(tab.locator('.page-gardens')).toContainText('5 plants');
  expect(await stored(tab), 'nothing is written before the answer').toEqual(mine);
  await tab.getByRole('button', { name: 'Keep the garden here' }).click();
  await appOpen(tab);
  expect((await stored(tab))!.plants.map((p) => p.id)).toEqual(['mine']);
  await expect(page.getByRole('heading', { name: 'Nothing was moved' })).toBeVisible();
  await tab.close();

  await page.goto(oldUrl);
  tab = await take(page);
  await tab.getByRole('button', { name: 'Put them together' }).click();
  await appOpen(tab);
  const both = (await stored(tab))!;
  expect(both.plants.map((p) => p.id).sort()).toEqual(['mine', ...theirs.plants.map((p) => p.id)].sort());
  expect(both.log).toHaveLength(theirs.log.length);
  expect(both.session!.startedAt).toBe(theirs.session!.startedAt);
  const keys = await keysOf(tab);
  expect(keys.filter((k) => k.startsWith('studysprout:backup:'))).toHaveLength(1);
  expect(keys, 'between two windows the sign-in comes along').toContain('studysprout:account');
  await tab.close();

  await page.goto(`${oldUrl}#again`);
  tab = await take(page);
  await appOpen(tab);
  expect((await stored(tab))!.plants).toHaveLength(6);
  await expect(page.getByRole('heading', { name: 'Your garden has moved' })).toBeVisible();
});

test('no other page can put a garden in', async ({ page, context, errors }) => {
  await show('move');
  // another origin opens the new address and answers its question
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<button>go</button>' }));
  const stranger = `http://localhost:${moveSites.oldPort}/`;
  await page.goto(stranger);
  const fake = JSON.stringify(yearOfStudy());
  await page.evaluate(
    ([url, garden]) => {
      document.querySelector('button')!.onclick = () => {
        const w = window.open(`${url}#move`)!;
        setInterval(() => w.postMessage({ sprout: 'garden', parcel: { v: 1, garden, keys: {} } }, '*'), 50);
      };
    },
    [newUrl, fake] as const,
  );
  const [tab] = await Promise.all([page.waitForEvent('popup'), page.click('button')]);
  // it finds no answer it trusts, asks the old address itself, which has no garden, and opens the app
  await tab.waitForURL(newUrl);
  await appOpen(tab);
  expect((await stored(tab))?.log ?? []).toEqual([]);
  // WebKit writes the refused question into the stranger's console
  expect(errors.filter((e) => !e.includes(`Unable to post message to ${new URL(oldUrl).origin}`))).toEqual([]);
  errors.length = 0;

  // a made-up address
  const made = await context.newPage();
  await made.goto(`${newUrl}#garden=${'0'.repeat(32)}.pe30`);
  await expect(made.getByRole('heading', { name: "The garden didn't arrive" })).toBeVisible();
  expect(made.url()).toBe(newUrl);
  await made.getByRole('button', { name: `Open ${APP_NAME} without it` }).click();
  await appOpen(made);
});

test('a home-screen app gets its garden as a file, which the new address reads', async ({ page, context }, info) => {
  await show('move');
  const garden = yearOfStudy();
  await plant(context, oldUrl, garden);
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
  await page.goto(oldUrl);
  await expect(page.getByRole('listitem')).toHaveCount(3);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save my garden' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^study-sprout-garden-.*\.json$/);
  const file = info.outputPath('garden.json');
  await download.saveAs(file);

  await page.goto(newUrl);
  await appOpen(page);
  await page.locator('[data-ui="nav"] [data-panel="more"]').click();
  await page.locator('[data-more="data"]').click();
  await expect(page.locator('[data-part="old-address"] a')).toHaveAttribute('href', `${oldUrl}#again`);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Bring one back' }).click()]);
  await chooser.setFiles(file);
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect.poll(async () => (await stored(page))?.session?.id).toBe('session-run');
  expect((await stored(page))!.session!.startedAt).toBe(garden.session!.startedAt);
});

test('the site around the app: manifest, robots, sitemap, privacy, terms and a 404, under the real headers', async ({ page, request }) => {
  const get = (path: string) => request.get(newUrl + path);
  const manifest = (await (await get('manifest.webmanifest')).json()) as { start_url: string; icons: { src: string }[] };
  expect(manifest.start_url).toBe('/');
  for (const { src } of manifest.icons) expect((await get(src.slice(1))).status(), src).toBe(200);
  expect(await (await get('robots.txt')).text()).toContain(`${newUrl}sitemap.xml`);
  for (const [, loc] of (await (await get('sitemap.xml')).text()).matchAll(/<loc>([^<]+)/g)) expect((await request.get(loc!)).status(), loc).toBe(200);
  expect((await get('social.jpg')).headers()['content-type']).toBe('image/jpeg');
  expect((await get('')).headers()['content-security-policy']).toContain("frame-ancestors 'none'");

  const missing = await get('no/such/page');
  expect([missing.status(), await missing.text()]).toEqual([404, expect.stringContaining('Nothing grows here')]);
  await page.goto(`${newUrl}privacy.html`);
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  await page.getByRole('link', { name: 'Terms' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Terms' })).toBeVisible();
  await page.getByRole('link', { name: `← ${APP_NAME}` }).click();
  await appOpen(page);
  // the paint workers, the fonts and the timer's own worker run under the policy: a refusal is a console error
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', newUrl);
});
