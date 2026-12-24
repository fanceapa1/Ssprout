import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { act, openNav, openSessions, openUi, panel } from './ui-helpers';

/**
 * Panels over the garden (ADR 0440): the page never scrolls, the wheel and the keys over a panel move
 * the panel's own content and never the garden behind it, and a control that has the keyboard focus is
 * never under a panel's fixed head or foot.
 */

const pose = (page: Page) => page.evaluate(() => window.sprout!.camera.state().pose);
const pageY = (page: Page) => page.evaluate(() => [window.scrollY, document.documentElement.scrollTop, document.body.scrollTop]);

/** The wheel over the open panel and the keys that scroll a page leave the page and the garden alone. */
async function movesNothingBehind(page: Page, id: string): Promise<void> {
  const before = await pose(page);
  const box = (await panel(page, id).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 500);
  for (const key of ['PageDown', 'End', 'PageUp']) await page.keyboard.press(key);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await pose(page), `${id}: the garden stays`).toEqual(before);
  expect(await pageY(page), `${id}: the page stays`).toEqual([0, 0, 0]);
}

test.describe('panels over the garden', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the start panel: the wheel scrolls its plants, never the garden or the page', async ({ page }) => {
    await openUi(page);
    await act(page, 'start').click();
    const plants = panel(page, 'start').locator('.start-plants');
    await expect(plants.locator('[data-species-id]').first()).toBeVisible();
    // it must really scroll, or this proves nothing
    expect(await plants.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
    const before = await pose(page);
    const box = (await plants.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 300);
    await expect.poll(() => plants.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await pose(page)).toEqual(before);
    await movesNothingBehind(page, 'start');
    await page.keyboard.press('Escape');
    await expect(panel(page, 'start')).toBeHidden();
    // off the panel the wheel is the garden's again
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await pose(page)).zoom).toBeGreaterThan(before.zoom);
  });

  test('every other panel and view too: the plan editor, pressed flowers, garden data, tips, sessions', async ({ page }) => {
    await openUi(page);
    await (await openNav(page, 'calendar')).locator('.cal-add').click();
    await expect(panel(page, 'calendar').locator('#sched-name')).toBeVisible();
    await movesNothingBehind(page, 'calendar');
    for (const view of ['pressed', 'data', 'tips']) {
      await page.evaluate(() => window.sprout!.ui.openPanel('more'));
      await panel(page, 'more').locator(`[data-more="${view}"]`).click();
      expect((await page.evaluate(() => window.sprout!.ui.panels())).open?.views).toEqual([view]);
      await movesNothingBehind(page, 'more');
    }
    await page.evaluate(async () => {
      const s = window.sprout!;
      await s.ui.closePanel();
      s.startSessions(2, 25);
      s.ui.refresh();
      await s.camera.settle();
    });
    await openSessions(page);
    await movesNothingBehind(page, 'sessions');
  });
});

/**
 * Keyboard focus in a panel (Q14): Tab never leaves a focused control under the panel's fixed foot or
 * cut off by the edge of the part that scrolls.
 */
interface FocusBox {
  top: number;
  bottom: number;
  limitTop: number;
  limitBottom: number;
  label: string;
  plant: boolean;
  last: boolean;
}

/** Where the focused control sits against the part of its panel that shows it. */
function focusBox(page: Page): Promise<FocusBox | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const shell = el?.closest<HTMLElement>('.shell-panel:not([hidden])');
    if (!el || !shell || el.closest('.shell-head, .shell-foot')) return null;
    const r = el.getBoundingClientRect();
    let limitTop = shell.getBoundingClientRect().top;
    let limitBottom = shell.getBoundingClientRect().bottom;
    for (let n = el.parentElement; n && n !== shell; n = n.parentElement) {
      if (getComputedStyle(n).overflowY === 'visible') continue;
      limitTop = Math.max(limitTop, n.getBoundingClientRect().top);
      limitBottom = Math.min(limitBottom, n.getBoundingClientRect().bottom);
    }
    const foot = shell.querySelector<HTMLElement>('.shell-foot:not([hidden])');
    if (foot) limitBottom = Math.min(limitBottom, foot.getBoundingClientRect().top);
    const plants = shell.querySelectorAll('[data-species-id]');
    return {
      top: r.top,
      bottom: r.bottom,
      limitTop,
      limitBottom,
      label: `${el.tagName.toLowerCase()}.${el.className} “${(el.textContent ?? '').trim().slice(0, 24)}”`,
      plant: el.matches('[data-species-id]'),
      last: el === plants[plants.length - 1],
    };
  });
}

function expectClear(b: FocusBox): void {
  expect(b.top, `${b.label} cut off at the top`).toBeGreaterThanOrEqual(b.limitTop);
  expect(b.bottom, `${b.label} under the foot`).toBeLessThanOrEqual(b.limitBottom);
}

test.describe('keyboard focus clears a panel’s fixed parts', () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    test(`the start panel: tabbing to the last plant at ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openUi(page);
      await act(page, 'start').click();
      const sheet = panel(page, 'start');
      const plants = sheet.locator('[data-species-id]');
      await expect(sheet.locator('input.duration')).toBeVisible();
      await sheet.getByRole('heading', { name: 'New session' }).focus();
      let seen = 0;
      let last = false;
      const tab = async (): Promise<void> => {
        await page.keyboard.press('Tab');
        const b = await focusBox(page);
        if (!b) return;
        expectClear(b);
        if (b.plant) seen++;
        last = b.last;
      };
      if (viewport.width < 720) {
        // the first page: the task, the time, the breaks; the plants are the next one
        for (let i = 0; i < 12; i++) await tab();
        await sheet.getByRole('button', { name: 'Choose a plant' }).click();
      }
      const count = await plants.count();
      expect(count).toBeGreaterThan(5);
      for (let i = 0; i < 80 && !last; i++) await tab();
      expect(last).toBe(true);
      expect(seen).toBe(count);
      // the plants must really have scrolled, or the checks above prove nothing
      const scrolled = await plants.last().evaluate((el) => {
        for (let n = el.parentElement; n; n = n.parentElement) if (n.scrollTop > 0) return true;
        return false;
      });
      expect(scrolled).toBe(true);
    });
  }

  test('the plan editor on a phone with the keyboard up: every focused control stays in view', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 480 });
    await openUi(page);
    await (await openNav(page, 'calendar')).locator('.cal-add').click();
    const editor = panel(page, 'calendar');
    await expect(editor.locator('#sched-name')).toBeVisible();
    // a length brings the breaks too: the longest form
    await editor.locator('[data-length="50"]').click();
    await editor.getByRole('heading').first().focus();
    let checked = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const b = await focusBox(page);
      if (!b) continue;
      expectClear(b);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });
});
