import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';
import { askToEnd, openUi, timer } from './ui-helpers';

/** Tablets, narrow and low windows: the timer, the menu and the painting keep out of each other's way (devlog 332). */
const SIZES = [
  { width: 724, height: 1000 },
  { width: 768, height: 1024 },
  { width: 960, height: 540 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
];
const LONG = 'Organic chemistry: reaction mechanisms 2';

/** Which of the foot's words are cut, leave the window, lie on the painting or on each other. */
const faults = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const garden = document.querySelector('#garden')!.getBoundingClientRect();
    const parts = [...document.querySelectorAll<HTMLElement>('.timer-label, .timer-task, .timer-detail, .timer-until, .timer-digits, .timer-total, .timer-note > span, .timer-acts > *, .shell-nav button, .shell-name-text, .zoom button')]
      .filter((el) => el.checkVisibility() && el.textContent!.trim())
      .map((el) => ({ el, name: `${el.className} "${el.textContent}"`, r: el.getBoundingClientRect() }));
    const out: string[] = [];
    for (const { el, name, r } of parts) {
      if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`outside: ${name}`);
      if (r.top < garden.bottom - 1) out.push(`on the painting: ${name}`);
      if (!el.matches('.zoom *') && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') out.push(`cut: ${name}`);
    }
    parts.forEach((a, i) =>
      parts.slice(i + 1).forEach((b) => {
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        // the digits' line box is taller than their ink
        const digits = a.el.matches('.timer-digits, .timer-total') || b.el.matches('.timer-digits, .timer-total');
        if (w > 2 && h > (digits ? 17 : 3)) out.push(`${a.name} on ${b.name}`);
      }),
    );
    return out;
  });

test.describe('desk layout', () => {
  test('from a small tablet to a laptop, no word of the timer or the menu is cut or covered', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(SIZES[0]!);
    await openUi(page);
    const every = async (state: string) => {
      await expect(timer(page)).toHaveAttribute('data-state', state);
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await expect.poll(() => faults(page), { message: `${state} at ${size.width} × ${size.height}` }).toEqual([]);
      }
    };
    await every('first');
    await page.evaluate((name) => {
      window.sprout!.start(50, { taskName: name, planId: 'pomodoro' });
      window.sprout!.ui.refresh();
    }, LONG);
    await every('focus');
    await askToEnd(page);
    await every('ending');
    await page.evaluate(() => {
      window.sprout!.completeSession();
      window.sprout!.ui.refresh();
    });
    await every('done');
  });

  test('beside the start panel the timer is whole or not there', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.ui.openPanel('start'));
    for (const size of SIZES) {
      await page.setViewportSize(size);
      const covered = () =>
        page.evaluate(() => {
          const left = document.querySelector('section[data-panel-id="start"]')!.getBoundingClientRect().left;
          return [...document.querySelectorAll('.timer-total, .timer-note > span, .timer-acts > *, .shell-nav button, .shell-name')]
            .filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().right > left)
            .map((el) => el.textContent);
        });
      await expect.poll(covered, { message: `${size.width} × ${size.height}` }).toEqual([]);
    }
  });

  test('a page over a garden still fading in: its card is painted whole, not stones on white', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDev(page);
    await page.evaluate(() => window.sprout!.ui.openPanel('gardens'));
    const card = page.locator('.garden-card[data-viewed="true"] .garden-thumb');
    await expect(card).toHaveAttribute('data-still', 'live', { timeout: 20_000 });
    // the sky at the top of the picture is blue, not bare paper
    const sky = await card.evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(Math.round(c.width * 0.4), Math.round(c.height * 0.12), Math.round(c.width * 0.2), 4).data;
      let red = 0;
      let blue = 0;
      for (let i = 0; i < d.length; i += 4) [red, blue] = [red + d[i]!, blue + d[i + 2]!];
      return blue - red;
    });
    expect(sky).toBeGreaterThan(0);
  });
});
