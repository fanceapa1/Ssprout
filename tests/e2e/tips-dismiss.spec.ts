import type { Page } from '@playwright/test';
import { expect, test, waitBrowserFrames } from './fixtures';
import { act, openNav, openUi, panel, reloadUi, studiedBefore } from './ui-helpers';

/**
 * Dismissing a tip with its small × (SPEC §7, ADR 0211): by mouse, by keyboard (Tab to the ×
 * and Enter, or Esc inside the note) and by touch. A dismissed tip retires for good (persisted, so
 * it stays gone after a reload), stays listed under More › Tips, and the next waiting tip takes its turn, still
 * one at a time (ADR 0124) and still waiting while the quiet line speaks.
 */

const shownTips = (page: Page) => page.evaluate(() => window.sprout!.ui.state().tips);
const retired = (page: Page, id: string) => page.evaluate((i) => window.sprout!.state().tips[i] ?? null, id);
const dismissX = (page: Page, id: string) => page.locator(`.tip[data-tip-id="${id}"] .tip-x`);

/** One session done, at a pinned hour: only the note about sound has something to speak about. */
async function openFresh(page: Page): Promise<void> {
  await openUi(page);
  await studiedBefore(page);
  await page.evaluate(() => window.sprout!.advanceTo('10:00'));
  await expect.poll(() => shownTips(page)).toEqual(['sound']);
}

/** In focus, the bell is known: the floating timer's note speaks, the one about sound waits for the break. The clock stands still. */
async function openRunning(page: Page): Promise<void> {
  await openUi(page, 'widget=fake&speed=0');
  await studiedBefore(page);
  await page.evaluate(() => {
    window.sprout!.advanceTo('10:00');
    window.sprout!.setState({ tips: { bell: 'seen' } });
    window.sprout!.start(60, { planId: 'pomodoro' });
    window.sprout!.ui.refresh();
  });
  await expect.poll(() => shownTips(page)).toEqual(['widget']);
}

const toBreak = (page: Page) => page.evaluate(() => window.sprout!.advance(31 * 60_000));

test.describe('tips · dismiss with the ×', () => {
  test('a click retires the tip for good: the next one speaks, More › Tips lists it, a reload keeps it gone', async ({ page }) => {
    await openRunning(page);
    const note = page.locator('.tip[data-tip-id="widget"]');
    const x = dismissX(page, 'widget');
    await expect(note).toBeVisible();
    // a real button named after its tip, 44 px to press
    await expect(x).toHaveAttribute('aria-label', /^Dismiss tip: Keep the timer on top/);
    expect(await x.evaluate((el) => el.tagName)).toBe('BUTTON');
    const box = (await x.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(32);
    expect(box.height).toBeGreaterThanOrEqual(32);
    // only the × takes the pointer: the slip and its layer never block clicks
    await expect(page.locator('.tips')).toHaveCSS('pointer-events', 'none');
    await expect(note).toHaveCSS('pointer-events', 'none');
    await expect(x).toHaveCSS('pointer-events', 'auto');
    // the × sits beside the words, not over them
    // (both read at once: the note moves with its button)
    const over = await note.evaluate((el) => el.querySelector('.tip-copy')!.getBoundingClientRect().right - el.querySelector('.tip-x')!.getBoundingClientRect().left);
    expect(over).toBeLessThanOrEqual(2);

    // the note says what the button's tooltip would: not both, one over the other
    const tooltip = () => act(page, 'widget').evaluate((b) => getComputedStyle(b, '::after').display);
    expect(await tooltip()).toBe('none');

    await x.click();
    await expect(note).toBeHidden();
    expect(await tooltip()).not.toBe('none');
    expect(await retired(page, 'widget')).toBe('seen');
    // none takes its place while the focus lasts (ADR 0457); in the break the next one speaks, alone (ADR 0124)
    await waitBrowserFrames(page, 3);
    expect(await shownTips(page)).toEqual([]);
    await toBreak(page);
    await expect.poll(() => shownTips(page)).toEqual(['sound']);
    await expect(page.locator('.tip[data-tip-id="sound"]')).toBeVisible();
    await expect(page.locator('.tip.is-in')).toHaveCount(1);

    // More › Tips still lists it, marked as learned
    const more = await openNav(page, 'more');
    await more.locator('[data-more="tips"]').click();
    const hint = more.locator('.hint[data-tip-id="widget"]');
    await expect(hint).toHaveAttribute('data-retired', 'true');
    await expect(hint).toContainText('learned');
    await page.evaluate(() => window.sprout!.ui.closePanel());

    // persisted: after a reload it does not come back
    await page.evaluate(() => (window.sprout!.cancel(), window.sprout!.flush()));
    await reloadUi(page);
    expect(await retired(page, 'widget')).toBe('seen');
    await expect.poll(() => shownTips(page)).toEqual(['sound']);
    await expect(page.locator('.tip[data-tip-id="widget"]')).toHaveCount(0);
  });

  test('keyboard: Tab reaches the ×, Enter dismisses it and focus goes back to the control', async ({ page }) => {
    await openRunning(page);
    const x = dismissX(page, 'widget');
    await expect(x).toBeVisible();
    const isX = () => x.evaluate((el) => el === document.activeElement);
    const focusedAnchor = () => page.evaluate(() => document.activeElement?.getAttribute('data-anchor') ?? null);
    let reached = false;
    let before: string | null = null;
    for (let i = 0; i < 60 && !reached; i++) {
      before = await focusedAnchor();
      await page.keyboard.press('Tab');
      reached = await isX();
    }
    expect(reached, 'Tab reaches the tip’s ×').toBe(true);
    // threaded into the order right after the control it is about (ADR 0211)
    expect(before).toBe('widget');
    await page.keyboard.press('Shift+Tab');
    expect(await focusedAnchor()).toBe('widget');
    await page.keyboard.press('Tab');
    expect(await isX()).toBe(true);
    // and from the ×, Tab carries on past the control (no loop back into it)
    await page.keyboard.press('Tab');
    expect(await isX()).toBe(false);
    expect(await focusedAnchor()).not.toBe('widget');
    // both ways: Shift+Tab from there stops at the × before the control
    await page.keyboard.press('Shift+Tab');
    expect(await isX()).toBe(true);
    await page.keyboard.press('Shift+Tab');
    expect(await focusedAnchor()).toBe('widget');
    await page.keyboard.press('Tab');
    expect(await isX()).toBe(true);
    // the shared focus ring
    await expect(x).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(page.locator('.tip[data-tip-id="widget"]')).toBeHidden();
    expect(await retired(page, 'widget')).toBe('seen');
    // focus returns to the tip's own control (the floating timer), not to the top of the page
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-anchor'))).toBe('widget');
    await expect.poll(() => shownTips(page)).toEqual([]);
  });

  test('Esc inside a note dismisses that tip, not the panel it speaks about', async ({ page }) => {
    await openFresh(page);
    await act(page, 'start').click();
    const sheet = panel(page, 'start');
    await expect(sheet).toBeVisible();
    await expect.poll(() => shownTips(page)).toEqual(['task']);
    await dismissX(page, 'task').focus();
    await page.keyboard.press('Escape');
    // the panel stays open; only the note went, and the panel's next tip speaks
    await expect(sheet).toBeVisible();
    await expect(page.locator('.tip[data-tip-id="task"]')).toBeHidden();
    expect(await retired(page, 'task')).toBe('seen');
    await expect.poll(() => shownTips(page)).toEqual(['duration']);
    // focus went back to the field the note was about
    await expect(sheet.getByLabel('What are you studying?')).toBeFocused();
    // a second Esc, now outside any note, closes the panel
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('the next tip still waits while the quiet line speaks', async ({ page }) => {
    await openRunning(page);
    await page.evaluate(() => window.sprout!.ui.setTimeScale(0.5));
    await dismissX(page, 'widget').click();
    // a creature arrives as the note fades: its line speaks first, and no note shares the moment
    await toBreak(page);
    await page.evaluate(() => window.sprout!.addPlants(3));
    const line = page.locator('.quiet-line');
    await expect(line).toHaveClass(/is-in/);
    expect(await shownTips(page)).toEqual([]);
    await expect(page.locator('.tip.is-in')).toHaveCount(0);
    // once the line has gone, the waiting tip takes its turn
    await expect(line).not.toHaveClass(/is-in/, { timeout: 15_000 });
    await expect.poll(() => shownTips(page)).toEqual(['sound']);
  });
});

test.describe('tips · dismiss on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a tap on the × dismisses the tip', async ({ page }) => {
    await openFresh(page);
    const x = dismissX(page, 'sound');
    await expect(x).toBeVisible();
    const box = (await x.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(32);
    await x.tap();
    await expect(page.locator('.tip[data-tip-id="sound"]')).toBeHidden();
    expect(await retired(page, 'sound')).toBe('seen');
    await expect.poll(() => shownTips(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('the bell’s note on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('one tap turns the bell on, also while the controls are faded, and the note goes', async ({ page }) => {
    await openUi(page);
    await page.evaluate(async () => {
      const s = window.sprout!;
      s.advanceTo('10:00');
      s.start(25);
      s.ui.refresh();
      await s.camera.settle();
      s.ui.quiet('faded');
    });
    await expect.poll(() => shownTips(page)).toEqual(['bell']);
    // the control it is about has come back with it
    await expect(page.locator('.sound-speaker')).toHaveCSS('opacity', '1');
    const button = page.locator('.tip[data-tip-id="bell"]').getByRole('button', { name: 'Turn it on' });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await button.tap();
    await expect(page.locator('.tip[data-tip-id="bell"]')).toBeHidden();
    expect(await page.evaluate(() => window.sprout!.state().settings.bell)).toBe(true);
    expect(await page.evaluate(() => window.sprout!.state().settings.muted)).toBe(true);
  });
});

test.describe('tips and messages during focus', () => {
  /** in focus with the controls faded, a tree growing: the tightest case */
  async function studying(page: Page, known: readonly string[] = []): Promise<void> {
    await openUi(page, 'widget=fake');
    await studiedBefore(page);
    await page.evaluate(async (ids) => {
      const s = window.sprout!;
      s.setState({ tips: Object.fromEntries(ids.map((id) => [id, 'seen' as const])) });
      const spot = s.placementOptions('weeping-cherry')[0]!.id;
      s.start(180, { speciesId: 'weeping-cherry', slotId: spot });
      s.advance(100 * 60_000);
      s.ui.refresh();
      await s.camera.settle();
      s.ui.quiet('faded');
    }, known);
  }
  /** whether an element is clear of the timer's words and of the growing plant */
  const clear = (page: Page, selector: string) =>
    page.evaluate((sel) => {
      const s = window.sprout!;
      const r = document.querySelector(sel)!.getBoundingClientRect();
      const b = s.plants.bounds(s.state().session!.id)!;
      const a = s.camera.toClient(b);
      const z = s.camera.toClient({ x: b.x + b.w, y: b.y + b.h });
      const t = (document.querySelector('.timer-block') ?? document.querySelector('[data-ui="timer"]')!).getBoundingClientRect();
      const off = (q: { left: number; top: number; right: number; bottom: number }) => r.right <= q.left || r.left >= q.right || r.bottom <= q.top || r.top >= q.bottom;
      return { plant: off({ left: a.x, top: a.y, right: z.x, bottom: z.y }), timer: off(t) };
    }, selector);

  test('a tip stays with its control, clear of the timer and the plant, and brings nothing else back', async ({ page }) => {
    // the floating timer's, beside the timer: its button stays, Pause does not
    await studying(page, ['bell']);
    await expect.poll(() => shownTips(page)).toEqual(['widget']);
    await expect(page.locator('.tip[data-tip-id="widget"]')).toBeVisible();
    expect(await clear(page, '.tip[data-tip-id="widget"]')).toEqual({ plant: true, timer: true });
    await expect(act(page, 'widget')).toHaveCSS('opacity', '1');
    await expect(act(page, 'pause')).toHaveCSS('opacity', '0');
  });

  test('so does one in the navigation', async ({ page }) => {
    await studying(page, ['bell', 'widget']);
    await expect.poll(() => shownTips(page)).toEqual(['sound']);
    const note = page.locator('.tip[data-tip-id="sound"]');
    await expect(note).toBeVisible();
    expect(await clear(page, '.tip[data-tip-id="sound"]')).toEqual({ plant: true, timer: true });
    await expect(page.locator('[data-ui="nav"] [data-panel="sound"]')).toHaveCSS('opacity', '1');
    await expect(page.locator('[data-ui="nav"] [data-panel="more"]')).toHaveCSS('opacity', '0');
    await expect(page.locator('[data-ui="garden-name"]')).toHaveCSS('opacity', '0');
    expect(await page.evaluate(() => window.sprout!.ui.state().resting)).toBe(true);
  });

  test('a tip leaves by itself after twenty seconds with its control, no other takes its place, and it is back in the break', async ({ page }) => {
    await openUi(page, 'widget=fake');
    await studiedBefore(page);
    await page.evaluate(async () => {
      const s = window.sprout!;
      s.start(60, { planId: 'pomodoro' });
      s.ui.refresh();
      await s.camera.settle();
      s.ui.quiet('faded');
    });
    const advance = (ms: number) => page.evaluate((t) => window.sprout!.advance(t), ms);
    const nav = page.locator('[data-ui="nav"]');
    const note = page.locator('.tip[data-tip-id="bell"]');
    await expect(note).toBeVisible();
    await expect(nav).toHaveCSS('opacity', '1');
    // pointed at, it waits
    const words = (await note.locator('.tip-copy').boundingBox())!;
    await page.mouse.move(words.x + 4, words.y + 4);
    await advance(60_000);
    await waitBrowserFrames(page, 3);
    await expect(note).toBeVisible();
    await page.mouse.move(2, 2);
    await page.evaluate(() => (window.sprout!.ui.refresh(), window.sprout!.ui.quiet('faded')));
    await waitBrowserFrames(page, 3);

    await advance(20_000);
    await expect.poll(() => shownTips(page)).toEqual([]);
    await expect(note).toHaveCount(0);
    await expect(nav).toHaveCSS('opacity', '0');
    expect(await retired(page, 'bell')).toBeNull();
    // paused it stands as before; back in the same block it has had its time
    await page.evaluate(() => (window.sprout!.pause(), window.sprout!.ui.refresh()));
    await expect.poll(() => shownTips(page)).toEqual(['bell']);
    await page.evaluate(() => (window.sprout!.resume(), window.sprout!.ui.refresh()));
    await expect.poll(() => shownTips(page)).toEqual([]);

    await advance(29 * 60_000);
    await expect(page.locator('[data-ui="timer"]')).toHaveAttribute('data-state', 'break');
    await expect.poll(() => shownTips(page)).toEqual(['bell']);
    await advance(60_000);
    await waitBrowserFrames(page, 3);
    await expect(note).toBeVisible();
  });

  test('a creature is announced, clear of the timer and the plant, with the controls still faded', async ({ page }) => {
    await studying(page);
    await page.evaluate(() => {
      window.sprout!.ui.setTimeScale(1);
      window.sprout!.addPlants(3);
    });
    const line = page.locator('.quiet-line');
    await expect(line).toHaveClass(/is-in/);
    expect(await clear(page, '.quiet-line')).toEqual({ plant: true, timer: true });
    expect(await page.evaluate(() => window.sprout!.ui.state().resting)).toBe(true);
    await expect(page.locator('[data-ui="garden-name"]')).toHaveCSS('opacity', '0');
  });
});