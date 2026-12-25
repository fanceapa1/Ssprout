import { APP_NAME } from '../../src/core/app-name';
import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';
import { openNav, openSessions, openUi, panel, timer } from './ui-helpers';

/**
 * No "recording" dots (ADR 0194): what grows now is told by the sprout and in words, and a chosen
 * thing by the brush or the seal (square, ADR 0447). Nowhere on the page, in the calendar or a panel, is there a small round red dot.
 * Nor in the favicon of a session that finished while the tab was away.
 */

/** Small, round, vermilion-filled boxes (elements and their ::before / ::after) in view of the DOM. */
function roundRedDots(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const red = (c: string) => {
      const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c);
      if (!m) return false;
      const [r, g, b, a] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
      return a > 0.3 && r > 140 && r - g > 60 && r - b > 60;
    };
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      for (const pseudo of [null, '::before', '::after'] as const) {
        const cs = getComputedStyle(el, pseudo);
        if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const w = parseFloat(cs.width);
        const h = parseFloat(cs.height);
        if (!(w > 0 && w <= 16 && h > 0 && h <= 16)) continue;
        if (!red(cs.backgroundColor)) continue;
        if (cs.borderRadius === '0px') continue;
        found.push(`${el.tagName.toLowerCase()}.${el.className}${pseudo ?? ''}`);
      }
    }
    return found;
  });
}

test.describe('marks, not dots', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a sprout and words say what grows now; no round red dot anywhere', async ({ page }) => {
    await openUi(page);
    await expect(timer(page)).toHaveAttribute('data-state', 'first');
    expect(await roundRedDots(page)).toEqual([]);

    // a plan due and two sessions: the timer block, the calendar's blocks, the Sessions panel
    await page.evaluate(async () => {
      const s = window.sprout!;
      s.schedule.demo();
      s.startSessions(2);
      s.calendar.setView('day');
      s.calendar.go(s.now());
      await s.ui.openPanel('calendar');
    });
    await expect(timer(page).locator('.timer-icon')).toHaveAttribute('data-icon', 'sprout');
    await expect(timer(page).locator('.timer-label')).toHaveText('Focus');
    const growing = panel(page, 'calendar').locator('.cal-block[data-status="growing"]');
    await expect(growing.first()).toContainText('Growing now');
    expect(await roundRedDots(page)).toEqual([]);
    const sessions = await openSessions(page);
    await expect(sessions.locator('.list-line', { hasText: 'Growing now' })).toHaveCount(1);
    expect(await roundRedDots(page)).toEqual([]);

    // the plan editor: what is chosen has a brushed line under it, not a dot
    await (await openNav(page, 'calendar')).locator('.cal-add').click();
    const repeats = panel(page, 'calendar').locator('[data-repeat]');
    await expect(repeats.first()).toBeVisible();
    const lines = await repeats.evaluateAll((els) => els.map((el) => [el.getAttribute('aria-checked'), getComputedStyle(el).backgroundSize]));
    const chosen = lines.filter(([on]) => on === 'true').map(([, size]) => size);
    expect(chosen).toHaveLength(1);
    expect(lines.filter(([on]) => on !== 'true').map(([, size]) => size)).not.toContain(chosen[0]);
    expect(await roundRedDots(page)).toEqual([]);
  });
});

test.describe('marks, not dots: the favicon', () => {
  test('a session finished while away shows a sprout in the tab, with no red dot at any tab size', async ({ page }) => {
    // play "the tab is in the background" without real waiting
    await page.addInitScript(() => {
      const w = window as Window & { __away?: boolean };
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (w.__away ? 'hidden' : 'visible') });
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => w.__away === true });
      Document.prototype.hasFocus = () => w.__away !== true;
    });
    await openDev(page);
    await page.evaluate(() => {
      window.sprout!.reset();
      window.sprout!.seed(42);
      window.sprout!.start();
      (window as Window & { __away?: boolean }).__away = true;
      window.sprout!.completeSession();
    });
    await expect(page).toHaveTitle(`Done · ${APP_NAME}`);
    const href = await page.locator('link[rel~="icon"]').getAttribute('href');
    expect(href).toMatch(/^data:image\/png;base64,/);
    expect(await page.evaluate(() => window.sprout!.widget.favicon())).toBe(href);

    // decode the PNG the tab got and draw it the way a tab does: 16 / 32 / 64 device px, light and dark strips
    const read = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src!;
      await img.decode();
      const out: { size: number; strip: string; red: number; leaf: number; contrast: number }[] = [];
      for (const size of [16, 32, 64]) {
        for (const [strip, bg] of [
          ['light', '#dee1e6'],
          ['dark', '#35363a'],
        ] as const) {
          const c = document.createElement('canvas');
          c.width = c.height = size;
          const ctx = c.getContext('2d')!;
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, size, size);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, size, size);
          const { data } = ctx.getImageData(0, 0, size, size);
          let red = 0;
          let leaf = 0;
          let lo = 255;
          let hi = 0;
          for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
              const i = (y * size + x) * 4;
              const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
              if (r > 140 && r - g > 60 && r - b > 60) red++;
              // the middle, where the dot used to be
              if (Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) > size * 0.2) continue;
              if (g - b > 25 && g >= r) leaf++;
              const l = 0.299 * r + 0.587 * g + 0.114 * b;
              lo = Math.min(lo, l);
              hi = Math.max(hi, l);
            }
          }
          out.push({ size, strip, red, leaf, contrast: hi - lo });
        }
      }
      return { width: img.naturalWidth, out };
    }, href);
    expect(read.width).toBe(64);
    for (const r of read.out) {
      const at = `${r.size} px, ${r.strip} strip`;
      expect(r.red, `${at}: red pixels`).toBe(0);
      expect(r.leaf, `${at}: green disc`).toBeGreaterThan(0);
      expect(r.contrast, `${at}: sprout against the disc`).toBeGreaterThan(r.size <= 16 ? 40 : 70);
    }
  });
});
