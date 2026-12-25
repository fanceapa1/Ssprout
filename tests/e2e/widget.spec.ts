import { APP_NAME } from '../../src/core/app-name';
import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';

/**
 * Timer surfaces: tab title countdown, favicon, notifications, floating widget (src/widget).
 * `createTimerSurfaces` + `installWidgetDebug` are wired in main.ts (docs/systems/widget.md).
 *
 * Page visibility / focus and the notification APIs are stubbed with an init script so the tests
 * can play "the tab is in the background" without real waiting.
 */

declare global {
  interface Window {
    __vis?: 'visible' | 'hidden';
    __focus?: boolean;
    __notes?: { via: string; title: string; body?: string; tag?: string }[];
    __perm?: NotificationPermission;
  }
}

/**
 * Stub visibility/focus and the Notification API. Headless Chromium reports
 * `Notification.permission === 'denied'` even after `context.grantPermissions`, so the stub owns
 * the permission (`perm`).
 */
async function stubPageAndNotifications(page: Page, perm: NotificationPermission = 'default'): Promise<void> {
  await page.addInitScript((p) => {
    window.__perm = p;
    window.__vis = 'visible';
    window.__focus = true;
    window.__notes = [];
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' });
    Document.prototype.hasFocus = () => window.__focus === true;
    if (typeof ServiceWorkerRegistration !== 'undefined') {
      ServiceWorkerRegistration.prototype.showNotification = async function (title: string, opts?: NotificationOptions) {
        window.__notes!.push({ via: 'sw', title, body: opts?.body, tag: opts?.tag });
      };
    }
    const Real = window.Notification;
    class FakeNotification {
      static get permission() {
        return window.__perm ?? Real.permission;
      }
      static requestPermission(cb?: (p: NotificationPermission) => void) {
        // a prompt nobody answers: the user dismisses it
        cb?.(window.__perm!);
        return Promise.resolve(window.__perm!);
      }
      onclick: (() => void) | null = null;
      constructor(title: string, opts?: NotificationOptions) {
        window.__notes!.push({ via: 'page', title, body: opts?.body, tag: opts?.tag });
      }
      close() {}
    }
    Object.defineProperty(window, 'Notification', { configurable: true, value: FakeNotification });
  }, perm);
}

// notifications go through the app's service worker registration (blocked elsewhere)
test.use({ serviceWorkers: 'allow' });

/** Open ?dev on a fresh, seeded garden (the widget surfaces are wired in main.ts). */
async function openWidgetDev(page: Page, query = ''): Promise<void> {
  await openDev(page, query);
  expect(await page.evaluate(() => !!window.sprout?.widget), 'window.sprout.widget is installed').toBe(true);
  await page.evaluate(() => {
    window.sprout!.reset();
    window.sprout!.seed(42);
  });
}

/** Start a session through the core debug API (default total, unbroken plan, first plant). */
const start = (page: Page) => page.evaluate(() => window.sprout!.start());
/** Start a 60-minute session whose plan has a break. */
const startWithBreak = (page: Page) =>
  page.evaluate(() => {
    const plan = window.sprout!.plans(60).find((p) => p.blocks.some((b) => b.kind === 'break'));
    if (!plan) throw new Error('no plan with a break for 60 min');
    return window.sprout!.start(60, { planId: plan.id, taskName: 'Biology ch. 4' });
  });
const away = (page: Page) =>
  page.evaluate(() => {
    window.__vis = 'hidden';
    window.__focus = false;
  });
const back = (page: Page) =>
  page.evaluate(() => {
    window.__vis = 'visible';
    window.__focus = true;
    window.dispatchEvent(new Event('focus'));
  });

test.describe('timer surfaces', () => {
  test('ticks come from a Web Worker', async ({ page }) => {
    await openWidgetDev(page);
    expect(await page.evaluate(() => window.sprout!.widget.tickerMode())).toBe('worker');
  });

  test('tab title counts down, the favicon fills, pause and completion show', async ({ page }) => {
    await stubPageAndNotifications(page);
    await openWidgetDev(page, 'speed=60');
    const icon = () => page.evaluate(() => document.querySelector<HTMLLinkElement>('link[rel~="icon"]')!.getAttribute('href'));
    const idle = await icon();
    expect(idle).toMatch(/^data:image\/png;base64,/);
    expect(await page.title()).toBe(APP_NAME);

    await start(page);
    await expect(page).toHaveTitle(new RegExp(`^\\d+:\\d\\d(:\\d\\d)? · ${APP_NAME}$`));
    const first = await page.title();
    await expect.poll(() => page.title()).not.toBe(first); // 1 s real = 1 min at speed 60
    const painted = await icon();
    expect(painted).toMatch(/^data:image\/png;base64,/);
    expect(painted).not.toBe(idle);
    await expect.poll(icon).not.toBe(painted); // the clock fills

    await page.evaluate(() => window.sprout!.pause());
    await expect(page).toHaveTitle(`Paused · ${APP_NAME}`);
    await page.evaluate(() => window.sprout!.resume());

    await away(page);
    await page.evaluate(() => window.sprout!.completeSession());
    await expect(page).toHaveTitle(`Done · ${APP_NAME}`);
    expect(await page.evaluate(() => window.sprout!.widget.bloomed())).toBe(true);
    await back(page);
    await expect(page).toHaveTitle(APP_NAME);
    expect(await icon()).toBe(idle);
  });

  test('a planned session whose time has come shows in the tab until its time has passed', async ({ page }) => {
    await openWidgetDev(page);
    const idle = await page.evaluate(() => window.sprout!.widget.favicon());
    const key = await page.evaluate(() => {
      const s = window.sprout!;
      s.advanceTo('10:00');
      const id = s.schedule.add({ name: 'Organic chemistry' })!.id;
      return s.schedule.jumpToDue(id)!.key;
    });
    await expect(page).toHaveTitle(`Time to study · ${APP_NAME}`);
    expect(await page.evaluate(() => window.sprout!.widget.favicon())).not.toBe(idle);
    // nobody starts it: its time passes without another event
    await page.evaluate((k) => window.sprout!.schedule.jumpPast(k), key);
    await expect(page).toHaveTitle(APP_NAME);
    expect(await page.evaluate(() => window.sprout!.widget.favicon())).toBe(idle);
  });

  test('breaks show in the title and favicon', async ({ page }) => {
    await stubPageAndNotifications(page);
    await openWidgetDev(page);
    await startWithBreak(page);
    await expect(page).toHaveTitle(new RegExp(`^\\d+:\\d\\d · ${APP_NAME}$`));
    const focusIcon = await page.evaluate(() => window.sprout!.widget.favicon());
    expect(await page.evaluate(() => window.sprout!.toBreak())).toBeGreaterThan(0);
    await expect(page).toHaveTitle(new RegExp(`^Break \\d+:\\d\\d · ${APP_NAME}$`));
    await expect.poll(() => page.evaluate(() => window.sprout!.widget.favicon())).not.toBe(focusIcon);
  });

  test('break and back-to-focus notify while the page is in the background', async ({ page }) => {
    await stubPageAndNotifications(page, 'granted');
    await openWidgetDev(page);
    await startWithBreak(page);
    await away(page);
    const i = await page.evaluate(() => window.sprout!.toBreak());
    await expect.poll(() => page.evaluate(() => window.__notes!.map((n) => n.title))).toEqual([
      'Your break has started.',
    ]);
    await page.evaluate((next) => window.sprout!.skipToBlock(next), i + 1);
    await expect.poll(() => page.evaluate(() => window.__notes!.length)).toBe(2);
    const notes = await page.evaluate(() => window.__notes!);
    expect(notes[0]!.body).toMatch(/^Focus resumes at \d?\d:\d\d(\s[AP]M)?\.$/);
    expect(notes[1]!.title).toBe('Back to focus.');
    expect(notes[1]!.body).toMatch(/^Biology ch\. 4, \d+ min\.$/);
    expect(new Set(notes.map((n) => n.tag))).toEqual(new Set(['study-sprout-session']));
  });

  test('completion notifies when the page is in the background', async ({ page, context }) => {
    await context.grantPermissions(['notifications']);
    await stubPageAndNotifications(page, 'granted');
    await openWidgetDev(page);
    await start(page);
    expect(await page.evaluate(() => window.sprout!.state().settings.notifications)).toBe('granted');
    await away(page);
    await page.evaluate(() => window.sprout!.completeSession());
    await expect.poll(() => page.evaluate(() => window.__notes!.length)).toBe(1);
    const [note] = await page.evaluate(() => window.__notes!);
    expect(note).toMatchObject({ tag: 'study-sprout-session' });
    expect(note!.title).toMatch(/ is done\.$/);
    expect(note!.body).toMatch(/^Your .+ has bloomed\.$/);
    // delivered through the service worker registered at the app's base path
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope ?? null);
    expect(scope).toMatch(/\/Ssprout\/$/);
    expect(note!.via).toBe('sw');
  });

  test('no notification while the page is visible and focused', async ({ page, context }) => {
    await context.grantPermissions(['notifications']);
    await stubPageAndNotifications(page, 'granted');
    await openWidgetDev(page);
    await start(page);
    await page.evaluate(() => window.sprout!.completeSession());
    expect(await page.evaluate(() => window.sprout!.widget.lastNotification())).toEqual({ kind: 'complete', decision: 'attended' });
    expect(await page.evaluate(() => window.__notes!.length)).toBe(0);
  });

  test('denied permission is respected', async ({ page }) => {
    await stubPageAndNotifications(page, 'denied');
    await openWidgetDev(page);
    await start(page);
    expect(await page.evaluate(() => window.sprout!.state().settings.notifications)).toBe('denied');
    await away(page);
    await page.evaluate(() => window.sprout!.completeSession());
    expect(await page.evaluate(() => window.sprout!.widget.lastNotification()?.decision)).not.toBe('notify');
    expect(await page.evaluate(() => window.__notes!.length)).toBe(0);
  });
});

test.describe('floating widget', () => {
  test('support follows Document Picture-in-Picture', async ({ page }) => {
    await openWidgetDev(page);
    const [supported, native] = await page.evaluate(() => [window.sprout!.widget.supported(), 'documentPictureInPicture' in window]);
    expect(supported).toBe(native);
  });

  test('opens in a (faked) PiP window, updates, pauses and closes', async ({ page }) => {
    await page.addInitScript(() => {
      const fake = {
        window: null as Window | null,
        async requestWindow(opts: { width: number; height: number }) {
          const frame = document.createElement('iframe');
          frame.id = 'fake-pip';
          frame.style.cssText = `position:fixed;right:0;top:0;width:${opts.width}px;height:${opts.height}px;border:0`;
          document.body.append(frame);
          fake.window = frame.contentWindow;
          return frame.contentWindow!;
        },
      };
      Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: fake });
    });
    await openWidgetDev(page);
    expect(await page.evaluate(() => window.sprout!.widget.supported())).toBe(true);
    await startWithBreak(page);
    await page.evaluate(() => window.sprout!.widget.open());
    await expect.poll(() => page.evaluate(() => window.sprout!.widget.isOpen())).toBe(true);
    const pip = page.frameLocator('#fake-pip');
    await expect(pip.locator('.ss-time')).toHaveText(/^\d+:\d\d(:\d\d)?$/);
    await expect(pip.locator('.ss-card')).toHaveAttribute('data-mode', 'focus');

    // the buttons lie over the plant and take the mouse only while it is over the window
    const actions = pip.locator('.ss-actions');
    await page.mouse.move(5, 400);
    await expect(actions).toHaveCSS('opacity', '0');
    await expect(actions).toHaveCSS('pointer-events', 'none');
    await pip.locator('.ss-time').hover();
    await expect(actions).toHaveCSS('opacity', '1');
    await expect(pip.locator('.ss-task')).toBeVisible();
    await expect(pip.locator('.ss-state')).toBeHidden();
    await pip.locator('button[data-action="pause"]').click();
    await expect(pip.locator('.ss-card')).toHaveAttribute('data-mode', 'paused');
    await expect(pip.locator('.ss-state')).toHaveText('Paused');
    expect(await page.evaluate(() => window.sprout!.state().session?.pausedAt)).not.toBeNull();
    await pip.locator('button[data-action="resume"]').click();
    await expect(pip.locator('.ss-card')).toHaveAttribute('data-mode', 'focus');

    // every size it can be made: nothing is cut, the plant goes first, then the plan line; the digits stay
    const fits = (width: number, height: number) =>
      page.evaluate(async ([w, h]) => {
        const frame = document.querySelector<HTMLIFrameElement>('#fake-pip')!;
        frame.style.width = `${w}px`;
        frame.style.height = `${h}px`;
        await new Promise((r) => frame.contentWindow!.requestAnimationFrame(() => r(null)));
        const doc = frame.contentDocument!;
        const problems: string[] = [];
        const shown = (sel: string) => (doc.querySelector(sel)?.getBoundingClientRect().height ?? 0) > 0;
        for (const el of doc.querySelectorAll<HTMLElement>('.ss-head, .ss-time, .ss-plan, .ss-actions button')) {
          const r = el.getBoundingClientRect();
          if (r.height === 0) continue;
          const name = `${el.className || 'button'} "${el.textContent}"`;
          if (r.left < 0 || r.top < 0 || r.right > w! || r.bottom > h!) problems.push(`${name} outside`);
          if (el.scrollWidth > el.clientWidth + 1) problems.push(`${name} cut`);
        }
        return { problems, plant: shown('.ss-art'), plan: shown('.ss-plan'), digits: shown('.ss-time') };
      }, [width, height]);
    const sizes = async () => {
      expect(await fits(280, 150)).toEqual({ problems: [], plant: true, plan: true, digits: true });
      expect(await fits(400, 300)).toEqual({ problems: [], plant: true, plan: true, digits: true });
      expect(await fits(240, 100)).toEqual({ problems: [], plant: false, plan: true, digits: true });
      expect(await fits(240, 80)).toEqual({ problems: [], plant: false, plan: false, digits: true });
    };
    await sizes();
    // a break: Skip break, Pause and Open garden
    await page.evaluate(() => window.sprout!.toBreak());
    await expect(pip.locator('.ss-card')).toHaveAttribute('data-mode', 'break');
    await expect(pip.locator('.ss-actions button')).toHaveText(['Skip break', 'Pause', 'Open garden']);
    await sizes();

    await page.evaluate(() => window.sprout!.widget.close());
    expect(await page.evaluate(() => window.sprout!.widget.isOpen())).toBe(false);
  });

  test('the card renders the plant and blooms on completion (iframe harness)', async ({ page }) => {
    await openWidgetDev(page);
    await page.evaluate(() => window.sprout!.widget.mountHarness());
    const card = page.frameLocator('#sprout-widget-harness');
    await expect(card.locator('.ss-note')).toHaveText('No session running');

    await start(page);
    await expect(card.locator('.ss-card')).toHaveAttribute('data-mode', 'focus');
    await expect(card.locator('.ss-time')).toHaveText(/^\d+:\d\d(:\d\d)?$/);
    // the plant is painted in the worker, then drawn
    const colours = () =>
      page.evaluate(() => {
        const frame = document.querySelector<HTMLIFrameElement>('#sprout-widget-harness')!;
        const c = frame.contentDocument!.querySelector<HTMLCanvasElement>('.ss-art')!;
        const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
        const seen = new Set<number>();
        for (let i = 0; i < data.length; i += 4 * 7) if (data[i + 3]) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
        return seen.size;
      });
    await expect.poll(colours).toBeGreaterThan(20);

    await page.evaluate(() => window.sprout!.completeSession());
    await expect(card.locator('.ss-card')).toHaveAttribute('data-mode', 'complete');
    await expect(card.locator('.ss-state')).toHaveText('Done');
    await expect(card.locator('.ss-note')).toHaveText(/^Your .+ has bloomed$/);
    await expect(card.locator('button[data-action="open"]')).toHaveText('Open garden');
    await page.evaluate(() => window.sprout!.widget.closeHarness());
    await expect(page.locator('#sprout-widget-harness')).toHaveCount(0);
  });
  test('in a break the card shows the plant watered by itself, and skips the break', async ({ page }) => {
    await openWidgetDev(page);
    await startWithBreak(page);
    await page.evaluate(() => window.sprout!.widget.mountHarness());
    const card = page.frameLocator('#sprout-widget-harness');
    // The watering animation is presentation-only and lasts 2.5 s of rAF time, so read it in the
    // same task as the jump to it: a separate round trip can land after it ended on a loaded machine.
    const [i, watering] = await page.evaluate(() => {
      const block = window.sprout!.toBreak();
      window.sprout!.water();
      return [block, window.sprout!.widget.harnessWatering()];
    });
    expect(watering).toBe(0);
    expect(await page.evaluate(() => window.sprout!.state().session?.waterings)).toEqual([i]);
    await expect(card.locator('.ss-card')).toHaveAttribute('data-mode', 'break');
    await expect(card.locator('.ss-state')).toHaveText('Break');
    await expect(card.locator('.ss-actions button')).toHaveText(['Skip break', 'Pause', 'Open garden']);
    await card.locator('.ss-time').hover(); // its buttons come with the pointer
    await card.locator('button[data-action="skip"]').click();
    await expect(card.locator('.ss-card')).toHaveAttribute('data-mode', 'focus');
  });
});
