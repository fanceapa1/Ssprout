import type { Page } from '@playwright/test';
import { expect, openDev, test, waitBrowserFrames, waitFrames } from './fixtures';
import { openUi, plantSession, stillUi, studiedBefore } from './ui-helpers';

/**
 * The full window (ADR 0440, docs/systems/ui.md › The shell): the garden fills it and nothing
 * scrolls, panels and fades never touch the canvas, and everything is a press or two away.
 */

const SIZES = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 }, rail: { width: 844, height: 390 } } as const;
type Mode = keyof typeof SIZES;
const MODES = Object.keys(SIZES) as Mode[];

const panels = (page: Page) => page.evaluate(() => window.sprout!.ui.panels());
const open = async (page: Page) => (await panels(page)).open;
const nav = (page: Page, id: string) => page.locator(`[data-ui="nav"] [data-panel="${id}"]`);
const timer = (page: Page) => page.locator('[data-ui="timer"]');
const quiet = (page: Page, to: 'shown' | 'faded' | 'auto') => page.evaluate((s) => window.sprout!.ui.quiet(s), to);
/** the canvas's own pixels and box, and how often the landscape was painted for a size */
const canvas = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    const r = c.getBoundingClientRect();
    const s = window.sprout!.sceneStats();
    return { px: [c.width, c.height], box: [r.left, r.top, r.width, r.height], paints: s.paints, rescales: s.rescales };
  });

for (const mode of MODES) {
  test.describe(`shell · ${mode}`, () => {
    test.use({ viewport: SIZES[mode] });

    test('the painting hangs inside the window, nothing of the page lies on it, and nothing scrolls', async ({ page }) => {
      await openUi(page);
      const { width, height } = SIZES[mode];
      expect(await page.evaluate(() => window.sprout!.ui.layout())).toBe(mode);
      await expect(page.locator('#ui')).toHaveAttribute('data-layout', mode);
      const [x, y, w, h] = (await canvas(page)).box as [number, number, number, number];
      expect(x).toBeGreaterThanOrEqual(7.9);
      expect(y).toBeGreaterThanOrEqual(11.9);
      expect(x + w).toBeLessThanOrEqual(width - 7.9);
      expect(y + h).toBeLessThan(height);
      // generous: a good part of the window
      expect((w * h) / (width * height)).toBeGreaterThan(0.4);
      for (const part of ['.timer-block', '.timer-acts', '[data-ui="garden-name"]', '[data-ui="nav"]']) {
        const r = (await page.locator(part).filter({ visible: true }).first().boundingBox())!;
        expect(r.x >= x + w - 1 || r.x + r.width <= x + 1 || r.y >= y + h - 1 || r.y + r.height <= y + 1, part).toBe(true);
      }
      await page.mouse.move(width / 2, height / 3);
      await page.mouse.wheel(0, 600);
      await page.keyboard.press('End');
      const s = await page.evaluate(() => {
        const e = document.documentElement;
        window.scrollTo(0, 500);
        return [e.scrollTop, document.body.scrollTop, window.scrollY, e.scrollWidth - e.clientWidth];
      });
      expect(s).toEqual([0, 0, 0, 0]);
    });

    test('panels and the fade leave the canvas alone', async ({ page }) => {
      await openUi(page);
      await page.evaluate(async () => {
        const s = window.sprout!;
        s.camera.autoFocus(false);
        s.startSessions(2, 25);
        s.ui.refresh();
        await s.scenePainted();
      });
      const before = await canvas(page);
      for (const { id } of (await panels(page)).list) {
        await page.evaluate((i) => window.sprout!.ui.openPanel(i), id);
        expect(await open(page), id).toMatchObject({ id });
        expect(await canvas(page), id).toEqual(before);
      }
      await page.evaluate(() => window.sprout!.ui.closePanel());
      await quiet(page, 'faded');
      await expect(page.locator('#ui')).toHaveAttribute('data-quiet', 'faded');
      await waitFrames(page, 3);
      expect(await canvas(page)).toEqual(before);
    });

    test('every button of the shell stands inside the window, big enough to press', async ({ page }) => {
      await openUi(page);
      const { width, height } = SIZES[mode];
      const buttons = page.locator('[data-ui="nav"] button, [data-ui="garden-name"], .shell-end button, [data-ui="timer"] [data-act="start"]').filter({ visible: true });
      expect(await buttons.count()).toBeGreaterThanOrEqual(5);
      for (const b of await buttons.all()) {
        const r = (await b.boundingBox())!;
        expect(r.width).toBeGreaterThanOrEqual(44);
        expect(r.height).toBeGreaterThanOrEqual(43.9);
        expect(r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height).toBe(true);
      }
    });

    test('the start flow works from the timer to a running session', async ({ page }) => {
      await openUi(page);
      await plantSession(page, { task: 'Biology', minutes: 25, species: 'fx-violet' });
      await expect(timer(page).locator('[data-act="pause"]')).toBeVisible();
      expect(await page.evaluate(() => window.sprout!.state().session!.taskName)).toBe('Biology');
      expect(await open(page)).toBeNull();
    });
  });
}

test.describe('shell · panels', () => {
  test('one at a time from the bar; Esc closes and the focus goes back to its button', async ({ page }) => {
    await openUi(page);
    for (const id of ['progress', 'calendar', 'sound', 'more']) {
      await nav(page, id).click();
      expect(await open(page)).toEqual({ id, views: [] });
      await expect(page.locator('section[data-panel-id]:visible')).toHaveCount(1);
      await expect(nav(page, id)).toHaveAttribute('aria-current', 'true');
    }
    await page.keyboard.press('Escape');
    expect(await open(page)).toBeNull();
    await expect(nav(page, 'more')).toBeFocused();
    await page.locator('[data-ui="garden-name"]').click();
    expect(await open(page)).toMatchObject({ id: 'gardens' });
  });

  test('what More holds opens as a view inside it, and Back returns', async ({ page }) => {
    await openUi(page, 'widget=fake');
    const more = page.locator('section[data-panel-id="more"]');
    await nav(page, 'more').click();
    for (const [name, view] of [['Pressed flowers', 'pressed'], ['Garden data', 'data'], ['Tips', 'tips']] as const) {
      await more.getByRole('button', { name }).click();
      expect(await open(page)).toEqual({ id: 'more', views: [view] });
      await more.getByRole('button', { name: 'Back', exact: true }).click();
      expect(await open(page)).toEqual({ id: 'more', views: [] });
      await expect(more.getByRole('button', { name })).toBeFocused();
    }
    await more.getByRole('button', { name: 'Floating timer' }).click();
    expect(await page.evaluate(() => window.sprout!.ui.widget!.opened)).toBe(1);
  });

  test('planning a session is a view of the calendar', async ({ page }) => {
    await openUi(page);
    await nav(page, 'calendar').click();
    await page.getByRole('button', { name: 'Plan a session' }).click();
    expect(await open(page)).toEqual({ id: 'calendar', views: ['plan'] });
    await page.getByLabel('What will you study?').fill('Kanji');
    await page.locator('section[data-panel-id="calendar"]').getByRole('button', { name: 'Save plan' }).click();
    expect(await open(page)).toEqual({ id: 'calendar', views: [] });
    expect(await page.evaluate(() => window.sprout!.state().schedules.map((s) => s.name))).toEqual(['Kanji']);
  });

  test('at three sessions the way to another leads to them, and says why; switching closes the panel', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => {
      window.sprout!.startSessions(3, 25);
      window.sprout!.ui.refresh();
    });
    await timer(page).locator('[data-act="sessions"]').click();
    const list = page.locator('section[data-panel-id="sessions"]');
    await expect(list.locator('[data-act="another"]')).toBeHidden();
    await expect(list.locator('.session-limit')).toBeVisible();
    expect(await page.evaluate(() => window.sprout!.ui.state().sessions.limit)).toBe(true);
    await list.getByRole('button', { name: /^Switch to/ }).first().click();
    await expect.poll(() => open(page)).toBeNull();
  });

  test('Begin stays short: its click does no drawing of its own', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => {
      const w = window as unknown as { __clicks: number[] };
      w.__clicks = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as PerformanceEventTiming[]) if (e.name === 'click') w.__clicks.push(e.processingEnd - e.processingStart);
      }).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit);
    });
    await plantSession(page, { minutes: 60, plan: 'pomodoro', species: 'fx-iris', begin: false });
    await page.evaluate(() => ((window as unknown as { __clicks: number[] }).__clicks = []));
    await page.locator('.placement-bar').getByRole('button', { name: 'Begin' }).click();
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    // Event Timing reports a click after the frame that follows it; one under 16 ms is not reported
    await waitBrowserFrames(page, 3);
    for (const ms of await page.evaluate(() => (window as unknown as { __clicks: number[] }).__clicks)) expect(ms).toBeLessThan(100);
  });
});

test.describe('shell · a phone page over the garden', () => {
  test.use({ viewport: SIZES.phone, hasTouch: true });

  test('covers it: nothing is drawn, nothing behind it can be reached, and the session keeps counting', async ({ page }) => {
    await openUi(page, 'speed=60');
    await page.evaluate(() => {
      window.sprout!.start(50);
      window.sprout!.ui.refresh();
    });
    expect(await page.evaluate(() => window.sprout!.stageVisible())).toBe(true);
    await nav(page, 'progress').tap();
    await page.evaluate(() => window.sprout!.ui.panelReady());
    expect(await page.evaluate(() => window.sprout!.stageVisible())).toBe(false);
    for (const part of ['#stage', '[data-ui="timer"]', '[data-ui="garden-name"]']) await expect(page.locator(part)).toHaveAttribute('inert', '');
    // the garden's own card takes its picture soon after the opening: one still frame, also under a page
    await page.waitForFunction(() => window.sprout!.ui.gardenThumbs().find((t) => t.id === 'japanese-garden')?.source === 'live');
    await page.evaluate(() => window.sprout!.resetFrameStats());
    const title = await page.title();
    await expect.poll(() => page.title()).not.toBe(title);
    await waitBrowserFrames(page, 10);
    expect(await page.evaluate(() => window.sprout!.frameStats().frames)).toBe(0);

    await nav(page, 'garden').tap();
    expect(await page.evaluate(() => window.sprout!.stageVisible())).toBe(true);
    await waitFrames(page, 3);
    await expect(page.locator('#stage')).not.toHaveAttribute('inert', '');
  });

  for (const id of ['progress', 'calendar', 'more']) {
    test(`${id} pressed as soon as the page has its buttons is there at once, before the garden is painted`, async ({ page }) => {
      await page.addInitScript((panel) => {
        const seen = new MutationObserver(() => {
          const button = document.querySelector<HTMLElement>(`[data-ui="nav"] [data-panel="${panel}"]`);
          if (!button) return;
          seen.disconnect();
          button.click();
          const body = document.querySelector(`section[data-panel-id="${panel}"] .shell-body`)!;
          (window as unknown as { __early: unknown }).__early = {
            filled: body.textContent!.trim().length > 0,
            gardenDone: performance.getEntriesByName('sprout:boot:done').length > 0,
          };
        });
        seen.observe(document, { childList: true, subtree: true });
      }, id);
      await openDev(page, 'fixtures');
      expect(await page.evaluate(() => (window as unknown as { __early: unknown }).__early)).toEqual({ filled: true, gardenDone: false });
      expect(await open(page)).toEqual({ id, views: [] });
    });
  }

  test('the gardens and the sound are under More; the speaker is one tap', async ({ page }) => {
    await openUi(page);
    const speaker = page.locator('.shell-end .sound-speaker');
    await expect(speaker).toHaveAccessibleName('Turn sound on');
    await speaker.tap();
    await expect(speaker).toHaveAccessibleName('Turn sound off');
    expect(await page.evaluate(() => window.sprout!.state().settings.muted)).toBe(false);
    const more = page.locator('section[data-panel-id="more"]');
    await nav(page, 'more').tap();
    await more.getByRole('button', { name: 'Sound' }).tap();
    expect(await open(page)).toEqual({ id: 'more', views: ['sound'] });
    await more.getByRole('button', { name: 'Back', exact: true }).tap();
    await more.getByRole('button', { name: 'Gardens' }).tap();
    expect(await open(page)).toEqual({ id: 'more', views: ['gardens'] });
  });
});

test.describe('shell · a tip and a panel on a phone on its side', () => {
  test.use({ viewport: SIZES.rail });

  // without `openUi`: the panel has to slide in as it does for a person
  test('the tip by Sound and the Gardens panel never lie on each other', async ({ page }) => {
    await openDev(page, 'fixtures');
    const tips = () => page.evaluate(() => window.sprout!.ui.state().tips);
    await page.evaluate(() => {
      window.sprout!.reset();
      window.sprout!.advanceTo('10:00');
      // answered already: its tip would take the turn while the one by Sound waits
      window.sprout!.setState({ settings: { ...window.sprout!.state().settings, notifications: 'denied' } });
      window.sprout!.ui.quiet('shown');
      window.sprout!.ui.refresh();
    });
    await studiedBefore(page);
    await expect.poll(tips).toEqual(['sound']);
    await page.locator('[data-ui="garden-name"]').click();
    await page.evaluate(() => window.sprout!.ui.panelReady());
    await waitBrowserFrames(page, 3);
    expect(await open(page)).toEqual({ id: 'gardens', views: [] });
    // the menu has its own column beside the painting and the panel (ADR 0448): the tip may stay there, or waits
    const [over, lies] = await page.evaluate(() => {
      const p = document.querySelector('section[data-panel-id="gardens"]')!.getBoundingClientRect();
      const notes = [...document.querySelectorAll('.tip.is-in')].map((n) => n.getBoundingClientRect());
      return [notes.filter((n) => n.left < p.right && n.right > p.left && n.top < p.bottom && n.bottom > p.top).length, p.width];
    });
    expect(lies).toBeGreaterThan(0);
    expect(over).toBe(0);
    await page.keyboard.press('Escape');
    await expect.poll(tips).toEqual(['sound']);
  });
});

test.describe('shell · the fade while studying', () => {
  async function studying(page: Page): Promise<void> {
    await openUi(page);
    await page.evaluate(async () => {
      window.sprout!.start(50);
      window.sprout!.ui.refresh();
      await window.sprout!.camera.settle();
      // what is woken stays long enough to be read
      window.sprout!.ui.setTimeScale(20);
    });
    await quiet(page, 'faded');
    await expect(page.locator('#ui')).toHaveAttribute('data-quiet', 'faded');
  }

  test('the bars and the buttons go, the timer stays, and all of it stays in the tab order', async ({ page }) => {
    await studying(page);
    // a tip about Sound would keep that word on the page (tips-dismiss.spec.ts)
    await page.evaluate(() => {
      window.sprout!.setState({ tips: { ...window.sprout!.state().tips, bell: 'seen', sound: 'seen' } });
      window.sprout!.ui.refresh();
      window.sprout!.ui.quiet('faded');
    });
    await expect(page.locator('[data-ui="nav"]')).toHaveCSS('opacity', '0');
    await expect(page.locator('[data-ui="garden-name"]')).toHaveCSS('opacity', '0');
    await expect(timer(page)).toHaveCSS('opacity', '1');
    await expect(nav(page, 'progress')).toHaveRole('button');
    await page.keyboard.press('Tab');
    await expect(page.locator('#ui')).toHaveAttribute('data-quiet', 'shown');
  });

  test('paused washes the picture out, and a tip stays while the controls are gone', async ({ page }) => {
    await studying(page);
    await expect(page.locator('.tip').first()).toBeVisible();
    await expect(page.locator('.tips').first()).toHaveCSS('opacity', '1');
    // by day; by night it is a lighter mist (phone-layout.spec.ts)
    await page.evaluate(() => {
      window.sprout!.setTime('noon');
      window.sprout!.settleAmbience();
      window.sprout!.pause();
      window.sprout!.ui.refresh();
    });
    await expect(page.locator('.stage-veil')).toHaveCSS('opacity', '0.48');
  });
});

test.describe('shell · the garden under it', () => {
  test('the wheel zooms about the pointer, and a hovered plant shows its label', async ({ page }) => {
    await openUi(page);
    const slotId = await page.evaluate(async () => {
      const s = window.sprout!;
      s.camera.autoFocus(false);
      s.start(25, { speciesId: 'fx-violet', slotId: 'meadow-6', taskName: 'Hovered' });
      const id = s.completeSession()!.slotId;
      await s.plants.settle();
      return id;
    });
    await page.mouse.move(700, 300);
    await page.mouse.wheel(0, -200);
    await page.evaluate(() => window.sprout!.camera.settle());
    expect(await page.evaluate(() => window.sprout!.camera.state().pose.zoom)).toBeGreaterThan(1);
    await page.evaluate(() => window.sprout!.camera.overview({ animate: false }));
    const p = (await page.evaluate((id) => window.sprout!.ui.slotScreen(id), slotId))!;
    await page.mouse.move(p.x, p.y - 8);
    await expect(page.locator('.plant-label')).toContainText('Hovered · 25 min');
  });

  test('the timer’s words read on the paper in four lights, measured from the pixels', async ({ page }) => {
    await page.setViewportSize(SIZES.desk);
    await openUi(page);
    await page.evaluate(async () => {
      const s = window.sprout!;
      s.addPlants(12);
      s.start(50, { taskName: 'Biology' });
      s.ui.refresh();
      await s.plantsReady();
      await s.camera.settle();
    });
    for (const light of ['dawn', 'noon', 'sunset', 'night'] as const) {
      await page.evaluate(async (t) => {
        const s = window.sprout!;
        s.setTime(t);
        s.settleAmbience();
        await s.freeze();
      }, light);
      await stillUi(page);
      const low = await contrastOf(page, '[data-ui="timer"]');
      expect(low, light).toEqual([]);
      await page.evaluate(() => window.sprout!.unfreeze());
    }
  });
});

/** Text lines under 4.5 : 1 (3 : 1 from 24 px) against the mean of the pixels behind them. */
async function contrastOf(page: Page, root: string): Promise<string[]> {
  const lines = await page.evaluate((sel) => {
    const out: { text: string; color: string; size: number; x: number; y: number; w: number; h: number }[] = [];
    for (const top of document.querySelectorAll(sel)) {
      const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const el = walk.currentNode.parentElement!;
        if (!walk.currentNode.textContent!.trim() || el.closest('.visually-hidden, [hidden], button, form')) continue;
        const range = document.createRange();
        range.selectNodeContents(walk.currentNode);
        const s = getComputedStyle(el);
        for (const r of range.getClientRects()) if (r.width > 2) out.push({ text: walk.currentNode.textContent!, color: s.color, size: parseFloat(s.fontSize), x: r.x, y: r.y, w: r.width, h: r.height });
      }
    }
    const hide = document.createElement('style');
    hide.dataset.test = 'no-text';
    hide.textContent = `${sel} * { color: transparent !important; }`;
    document.head.append(hide);
    return out;
  }, root);
  expect(lines.length).toBeGreaterThan(1);
  await waitBrowserFrames(page, 2);
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(
    async ({ png, lines }) => {
      document.querySelector('style[data-test="no-text"]')!.remove();
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const k = img.width / innerWidth;
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
      c.drawImage(img, 0, 0);
      const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      return lines.flatMap((l) => {
        const { data } = c.getImageData(Math.max(0, l.x * k), l.y * k, Math.max(1, l.w * k), Math.max(1, l.h * k));
        const sum = [0, 0, 0];
        for (let i = 0; i < data.length; i += 4) for (let j = 0; j < 3; j++) sum[j]! += data[i + j]!;
        const n = data.length / 4;
        const [r, g, b] = /rgba?\(([^)]+)\)/.exec(l.color)![1]!.split(/[\s,/]+/).map(Number) as [number, number, number];
        const pair = [lum(r, g, b), lum(sum[0]! / n, sum[1]! / n, sum[2]! / n)].sort((p, q) => q - p) as [number, number];
        const ratio = (pair[0] + 0.05) / (pair[1] + 0.05);
        return ratio < (l.size >= 24 ? 3 : 4.5) ? [`${ratio.toFixed(2)} "${l.text}"`] : [];
      });
    },
    { png, lines },
  );
}
