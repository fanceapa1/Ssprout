import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';
import { act, askToEnd, openUi, panel, timer } from './ui-helpers';

/** Phone screens under long names, large system text and night (devlog 318). */
const phone = { width: 390, height: 844 };
const LONG = 'Organic chemistry: reaction mechanisms 2';
const WORD = 'Donaudampfschifffahrtsgesellschaftsrecht';

/** what sticks out of the window, or of a box that cuts it, among the timer's and the bars' parts */
const cut = (page: Page, selector: string): Promise<string[]> =>
  page.locator(selector).evaluateAll((els) =>
    els
      .filter((el) => el.checkVisibility() && !el.closest('.visually-hidden, .zoom-all'))
      .flatMap((el) => {
        const r = el.getBoundingClientRect();
        const lines = el.scrollHeight - el.clientHeight > 4 && getComputedStyle(el).overflowY === 'hidden';
        return r.right > innerWidth + 0.5 || r.left < -0.5 || lines ? [`${el.className} "${el.textContent}"`] : [];
      }),
  );

/** the system's larger text */
const largeText = (page: Page) =>
  page.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'html { font-size: 200% !important }';
      document.head.append(style);
    }),
  );

test.describe('phone layout', () => {
  test('Done with one long word: the name wraps, the length stays on screen', async ({ page }) => {
    await page.setViewportSize(phone);
    await openUi(page);
    await page.evaluate((name) => {
      window.sprout!.start(50, { taskName: name });
      window.sprout!.completeSession();
      window.sprout!.ui.refresh();
    }, WORD);
    await expect(timer(page)).toHaveAttribute('data-state', 'done');
    await expect(timer(page).locator('.timer-detail')).toHaveText('50 min');
    expect(await cut(page, '.timer-who > *, .timer-acts > *')).toEqual([]);
  });

  test('renaming in Sessions keeps Save and Cancel side by side', async ({ page }) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 720 });
      await openUi(page);
      await page.evaluate(() => {
        window.sprout!.startSessions(2, 50);
        window.sprout!.ui.refresh();
      });
      await page.evaluate(() => window.sprout!.ui.openPanel('sessions'));
      await panel(page, 'sessions').getByRole('button', { name: /^More for/ }).first().click();
      await panel(page, 'sessions').locator('[data-act="rename"]').first().click();
      const save = (await panel(page, 'sessions').getByRole('button', { name: 'Save' }).boundingBox())!;
      const cancel = (await panel(page, 'sessions').getByRole('button', { name: 'Cancel' }).boundingBox())!;
      expect(Math.abs(save.y - cancel.y), `at ${width}`).toBeLessThan(2);
    }
  });

  test('text at 200 %: no line lies on the next, nothing leaves the window', async ({ page }) => {
    await page.setViewportSize(phone);
    await largeText(page);
    await openUi(page);
    const tight = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('#ui *')]
          .filter((el) => el.checkVisibility() && !el.closest('.visually-hidden') && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
          .filter((el) => parseFloat(getComputedStyle(el).lineHeight) < parseFloat(getComputedStyle(el).fontSize) * 0.99)
          .map((el) => el.className || el.tagName),
      );
    expect(await tight()).toEqual([]);
    expect(await cut(page, '.shell-nav button, .shell-name-text, .tip')).toEqual([]);
    await page.evaluate((name) => {
      window.sprout!.start(50, { taskName: name });
      window.sprout!.ui.refresh();
    }, LONG);
    // the digits, the name and the buttons between the painting and the menu, also on a small phone
    for (const size of [{ width: 360, height: 740 }, phone]) {
      await page.setViewportSize(size);
      const [digits, block, acts, garden, menu] = await page.evaluate(() =>
        ['.timer-digits', '.timer-block', '.timer-acts', '#garden', '[data-ui="nav"]'].map((q) => document.querySelector(q)!.getBoundingClientRect().toJSON() as DOMRect),
      );
      expect(digits!.right, `${size.width}`).toBeLessThanOrEqual(size.width);
      expect(block!.top, `${size.width}`).toBeGreaterThanOrEqual(garden!.bottom - 1);
      expect(acts!.bottom, `${size.width}`).toBeLessThanOrEqual(menu!.top + 1);
    }
    await askToEnd(page);
    // both answers can be read whole
    for (const id of ['keep', 'end-session']) {
      const text = act(page, id).locator('.timer-act-text');
      if (await text.count()) expect(await text.evaluate((el) => el.scrollWidth - el.clientWidth), id).toBeLessThanOrEqual(1);
    }
    for (const id of ['more', 'progress', 'calendar']) {
      await page.evaluate((x) => window.sprout!.ui.openPanel(x), id);
      expect(await tight(), id).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), id).toBeLessThanOrEqual(0);
    }
  });

  test('paused by night: the garden is veiled with mist, not with more dark', async ({ page }) => {
    await page.setViewportSize(phone);
    await openUi(page);
    await page.evaluate(() => {
      const s = window.sprout!;
      s.setTime('night');
      s.settleAmbience();
      s.start(50);
      s.pause();
      s.ui.refresh();
    });
    const veil = page.locator('.stage-veil');
    await expect(veil).toHaveAttribute('data-on', '');
    await expect.poll(() => veil.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.5);
    const [r, g, b] = await veil.evaluate((el) => getComputedStyle(el).backgroundColor.match(/\d+/g)!.map(Number));
    expect(Math.min(r!, g!, b!)).toBeGreaterThan(80);
  });

  test('a first visit: every garden card has a picture of the whole garden at once', async ({ page }) => {
    await page.setViewportSize(phone);
    await openDev(page);
    await page.evaluate(() => window.sprout!.ui.openPanel('gardens'));
    const cards = page.locator('.garden-card:not([data-viewed="true"]) .garden-thumb');
    await expect(cards).toHaveCount(3);
    for (const card of await cards.all()) {
      await expect(card).toHaveAttribute('data-still', 'painted', { timeout: 5_000 });
      // painted from side to side, not the strip a phone sees
      const sides = await card.evaluate((c: HTMLCanvasElement) => {
        const g = c.getContext('2d')!;
        const spread = (x: number) => {
          const d = g.getImageData(x, 0, Math.round(c.width * 0.12), c.height).data;
          let lo = 255;
          let hi = 0;
          for (let i = 1; i < d.length; i += 4) [lo, hi] = [Math.min(lo, d[i]!), Math.max(hi, d[i]!)];
          return hi - lo;
        };
        return [spread(Math.round(c.width * 0.05)), spread(Math.round(c.width * 0.83))];
      });
      for (const s of sides) expect(s).toBeGreaterThan(60);
    }
  });
});
