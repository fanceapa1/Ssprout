import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { act, askToEnd, openNav, openUi, panel, plantSession, reloadUi, studiedBefore, timer } from './ui-helpers';

/** The edges of a session (ADR 0455): until when, what the end says, the lit screen and the note about notifications. */
const MINUTES = 60_000;

/** A screen lock that counts how many are held. */
async function countLocks(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const w = window as unknown as { __locks: number };
    w.__locks = 0;
    const request = async () => {
      let told = (): void => undefined;
      let live = true;
      w.__locks++;
      const release = async () => {
        if (!live) return;
        live = false;
        w.__locks--;
        told();
      };
      return { release, addEventListener: (_: string, fn: () => void) => void (told = fn) };
    };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  return () => page.evaluate(() => (window as unknown as { __locks: number }).__locks);
}
const advance = (page: Page, minutes: number) =>
  page.evaluate((ms) => {
    window.sprout!.advance(ms);
    window.sprout!.ui.refresh();
  }, minutes * MINUTES);
const until = (page: Page) => timer(page).locator('.timer-until');

test.describe('the edges of a session', () => {
  test('until when; the end question and Done say what is kept', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.advanceTo('10:00'));
    await plantSession(page, { task: 'Statistics', minutes: 25, species: 'fx-violet' });
    const clock = await until(page).textContent();
    expect(clock).toMatch(/^until \d?\d:\d\d/);
    await advance(page, 5);
    await expect(until(page)).toHaveText(clock!);
    await act(page, 'pause').click();
    await advance(page, 10);
    await expect(until(page)).not.toHaveText(clock!);
    await act(page, 'resume').click();

    await askToEnd(page);
    await expect(timer(page).locator('.timer-note')).toHaveText('Your 5 min still count. The wood violet won’t bloom this time.');
    await act(page, 'end-session').click();
    await expect(timer(page)).toContainText('5 min');

    await page.evaluate(() => {
      window.sprout!.start(25, { taskName: 'Reading', speciesId: 'fx-violet' });
      window.sprout!.completeSession();
      window.sprout!.ui.refresh();
    });
    await expect(timer(page).locator('.timer-note')).toContainText('30 min today.');
    await expect(timer(page).locator('.timer-note')).not.toContainText('Ended');
    // asleep past the end, into the next day
    await page.evaluate(() => void window.sprout!.start(25, { taskName: 'Reading', speciesId: 'fx-violet' }));
    await advance(page, 24 * 60);
    await expect(timer(page).locator('.timer-note')).toContainText(/bloomed\.\s+Ended yesterday at \d?\d:\d\d/);
  });

  test('the plant is there the moment Done is, and the full one with it', async ({ page }) => {
    await openUi(page);
    await page.evaluate(async () => {
      window.sprout!.start(25, { speciesId: 'fx-violet' });
      window.sprout!.advance(10 * 60_000);
      window.sprout!.ui.refresh();
      await window.sprout!.plantsReady();
    });
    const bare = await page.evaluate(async () => {
      const s = window.sprout!;
      const { id } = s.state().session!;
      s.completeSession();
      s.ui.refresh();
      let seen = 0;
      let blooming = true;
      for (let i = 0; i < 2000 && blooming; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const p = s.plants.state().finished.find((x) => x.id === id)!;
        blooming = p.blooming;
        if (i > 1 && !p.drawn) seen++;
      }
      return { seen, blooming };
    });
    await expect(timer(page)).toHaveAttribute('data-state', 'done');
    expect(bare).toEqual({ seen: 0, blooming: false });
  });

  test('the screen stays on in focus and breaks, not when paused, done or turned off', async ({ page }) => {
    const locks = await countLocks(page);
    await openUi(page);
    expect(await locks()).toBe(0);
    await page.evaluate(() => {
      window.sprout!.start(50, { planId: 'pomodoro' });
      window.sprout!.ui.refresh();
    });
    await expect.poll(locks).toBe(1);
    await page.evaluate(() => void window.sprout!.toBreak());
    await expect(timer(page)).toHaveAttribute('data-state', 'break');
    expect(await locks()).toBe(1);
    await act(page, 'pause').click();
    await expect.poll(locks).toBe(0);
    await act(page, 'resume').click();
    await expect.poll(locks).toBe(1);

    const row = (await openNav(page, 'more')).getByRole('switch', { name: /Keep the screen on/ });
    await expect(row).toHaveAttribute('aria-checked', 'true');
    await row.click();
    await expect(row).toHaveAttribute('aria-checked', 'false');
    await expect.poll(locks).toBe(0);
    await page.evaluate(() => window.sprout!.flush());
    await reloadUi(page);
    expect(await locks()).toBe(0);
    await expect((await openNav(page, 'more')).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  for (const [name, tip, copy] of [
    ['asks once a time is chosen, not before', 'notifications', /^We will ask once/],
    ['without notifications it promises none', 'keep-open', 'Keep this page open to see when it ends.'],
  ] as const) {
    test(`the note about notifications: ${name}`, async ({ page }) => {
      if (tip === 'keep-open') await page.addInitScript(() => delete (window as { Notification?: unknown }).Notification);
      await openUi(page);
      await studiedBefore(page);
      const note = page.locator(`.tip[data-tip-id="${tip}"]`);
      // the garden's own note stands, so notes have had their moment
      await expect(page.locator('.tip.is-in[data-tip-id="sound"]')).toHaveCount(1);
      await expect(note).toHaveCount(0);
      await act(page, 'start').click();
      await expect(page.locator('.tip[data-tip-id="task"]')).toBeVisible();
      await expect(note).toHaveCount(0);
      await panel(page, 'start').getByRole('button', { name: '25 minutes' }).click();
      await expect(note).toBeVisible();
      await expect(note.locator('.tip-copy')).toHaveText(copy);
    });
  }
});

test.describe('the edges of a session, on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test('the longest words stay whole, clear of the painting and the menu, and asking to end moves nothing', async ({ page }) => {
    await openUi(page);
    const place = (sel: string) => timer(page).locator(sel).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    await page.evaluate(() => {
      window.sprout!.start(50, { taskName: 'Statistics', speciesId: 'fx-violet' });
      window.sprout!.advance(20 * 60_000);
      window.sprout!.ui.refresh();
    });
    const digits = await place('.timer-digits');
    await askToEnd(page);
    expect(Math.abs((await place('.timer-digits')).y - digits.y)).toBeLessThan(8);

    await page.evaluate(() => {
      const s = window.sprout!;
      s.completeSession();
      s.schedule.add({ name: 'Statistics problem set, week 11' });
      s.schedule.jumpToDue();
      s.ui.refresh();
    });
    const seal = act(page, 'start-due');
    await expect(seal).toHaveText('Start Statistics problem set, week 11');
    expect(await seal.locator('.timer-act-text').evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 2)).toBe(true);
    const [close, nav, stage] = [(await act(page, 'close').boundingBox())!, (await page.locator('.shell-nav').boundingBox())!, (await page.locator('#stage').boundingBox())!];
    expect(close.y + close.height).toBeLessThanOrEqual(nav.y + 1);
    expect((await place('.timer-who')).y).toBeGreaterThanOrEqual(stage.y + stage.height - 1);
  });

  test('Another subject is a word, 44 px high and inside the window; More says where the garden lives', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => {
      window.sprout!.start(25, { taskName: 'Statistics ch. 5' });
      window.sprout!.ui.refresh();
    });
    const another = act(page, 'another');
    await expect(another).toHaveText('Another subject');
    const box = (await another.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await expect((await openNav(page, 'more')).locator('.more-lives')).toHaveText('This garden lives on this device.');
  });
});
