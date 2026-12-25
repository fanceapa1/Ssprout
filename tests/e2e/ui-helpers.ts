import type { Locator, Page } from '@playwright/test';
import { expect, openDev } from './fixtures';

export const MIN = 60_000;

/**
 * Turn off the UI's CSS animations and shorten its transitions to 1 ms, exactly as the app's own
 * `prefers-reduced-motion` stylesheet does for the UI (src/ui/ui.css), without switching the
 * garden into reduced motion. `?uitime` scales the UI's JS delays, but CSS keeps its real
 * durations: a panel slides in and Playwright waits for a clicked element to stop
 * moving, which stretches to seconds on a loaded machine. Nothing in the UI listens for
 * transition/animation events, so this changes timing only. Installed as an init script, so it
 * survives reloads and also applies inside the widget iframes.
 */
export async function calmUiMotion(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const css = `.ui-root *, .ui-root *::before, dialog.sheet, dialog.sheet *, dialog.sheet::backdrop {
      animation: none !important; transition-duration: 1ms !important; }`;
    const add = () => {
      const style = document.createElement('style');
      style.dataset.test = 'calm-ui-motion';
      style.textContent = css;
      document.head.append(style);
    };
    if (document.head) add();
    else document.addEventListener('DOMContentLoaded', add, { once: true });
  });
}

/** One session was done here before: from then on the note about sound may speak. */
export async function studiedBefore(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.sprout!.setState({ stats: { totalMinutes: 25, completed: 1, cancelled: 0 } });
    window.sprout!.ui.refresh();
  });
}

/**
 * Open the garden with fixture species and fast UI delays, on a fresh seeded garden. The controls are
 * held on screen: with these delays they would fade while a test reads them. A test of the fade
 * gives it back with `sprout.ui.quiet('auto')`, or fades them at once with `'faded'`.
 */
export async function openUi(page: Page, query = ''): Promise<void> {
  await calmUiMotion(page);
  await openDev(page, `fixtures&uitime=0.02${query ? `&${query}` : ''}`);
  await page.evaluate(() => {
    window.sprout!.reset();
    window.sprout!.seed(7);
    window.sprout!.ui.quiet('shown');
    window.sprout!.ui.refresh();
  });
}

export async function reloadUi(page: Page): Promise<void> {
  await page.reload();
  await page.waitForFunction(() => window.sprout !== undefined);
  await page.evaluate(async () => {
    await window.sprout!.ready();
    window.sprout!.ui.quiet('shown');
  });
}

/** Set the start panel's total time (the range input) to `minutes`. */
export async function setMinutes(page: Page, minutes: number): Promise<void> {
  await page.locator('section[data-panel-id="start"] input.duration').evaluate((el, m) => {
    const input = el as HTMLInputElement;
    input.value = String(m);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, minutes);
}

export const timer = (page: Page): Locator => page.locator('[data-ui="timer"]');
/** one of the timer's buttons by what it does: `pause`, `end`, `start`, … */
export const act = (page: Page, id: string): Locator => timer(page).locator(`[data-act="${id}"]`);
export const panel = (page: Page, id: string): Locator => page.locator(`section[data-panel-id="${id}"]`);

/** Open a panel by its button in the navigation. */
export async function openNav(page: Page, id: string): Promise<Locator> {
  await page.locator(`[data-ui="nav"] [data-panel="${id}"]`).click();
  await expect(panel(page, id)).toBeVisible();
  return panel(page, id);
}

/** Open the Sessions panel from the timer (`2 waiting`, *Choose one*). */
export async function openSessions(page: Page): Promise<Locator> {
  await act(page, 'sessions').click();
  await expect(panel(page, 'sessions')).toBeVisible();
  return panel(page, 'sessions');
}

/**
 * Wait until no colour is on its way: with `calmUiMotion` a new tone still passes from an element to the
 * ones inside it a frame at a time.
 */
export async function stillUi(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    for (let calm = 0; calm < 3; ) {
      await frame();
      calm = document.getAnimations().some((a) => a instanceof CSSTransition && /color|opacity/.test(a.transitionProperty)) ? 0 : calm + 1;
    }
  });
}

/** Press End. The question is left by itself after 15 s, 0.3 s with `uitime=0.02`: here it stays to be read. */
export async function askToEnd(page: Page): Promise<void> {
  await page.evaluate(() => window.sprout!.ui.setTimeScale(1));
  await act(page, 'end').click();
  await expect(timer(page)).toHaveAttribute('data-state', 'ending');
}

/** Choose a spot as a person does: on a phone a circle of several is opened first, one beyond the edge brought in. */
export async function pickSpot(page: Page, slotId: string): Promise<void> {
  const marker = page.locator(`button.marker[data-slot-id="${slotId}"]`);
  for (let i = 0; i < 5 && (await marker.getAttribute('aria-pressed')) !== 'true'; i++) {
    // no debug API on a released page: the click itself waits for the marker to stand still
    await page.evaluate(() => window.sprout?.camera.settle());
    const group = page.locator(`button.marker-group[data-spots~="${slotId}"]`);
    // on a desk a spot out of view is reached with Tab, which brings it in
    if ((await marker.getAttribute('data-unseen')) !== null) await marker.focus();
    else {
      const target = (await group.count()) > 0 ? group : marker;
      // a finger's press means the nearest mark, whichever button lies on top there; one under another at the
      // edge is not seen: the press brings the other one in, and after two of them the keyboard brings this one
      const under = (await target.getAttribute('data-under')) !== null;
      if (under && i > 1) await target.focus();
      else await target.click({ force: under || (await page.evaluate(() => 'sprout' in window)) });
    }
  }
  await expect(marker).toHaveAttribute('aria-pressed', 'true');
}

export interface PlantOptions {
  task?: string;
  minutes?: number;
  /** plan id, or its index among the recommended plans */
  plan?: string | number;
  species: string;
  /** slot id, or 'free' / 'occupied' for the first marker of that kind */
  slot?: string | 'free' | 'occupied';
  begin?: boolean;
  /** a session is already running: from the timer's *Another subject*, or the one in Sessions */
  another?: boolean;
}

/** Drive the whole start flow through the UI: start panel → plan → plant → spot → Begin. */
export async function plantSession(page: Page, o: PlantOptions): Promise<void> {
  if (!o.another) await act(page, 'start').click();
  else if (await act(page, 'another').isVisible()) await act(page, 'another').click();
  else await (await openSessions(page)).locator('[data-act="another"]').click();
  const sheet = panel(page, 'start');
  await expect(sheet).toBeVisible();
  if (o.task !== undefined) await sheet.getByLabel('What are you studying?').fill(o.task);
  if (o.minutes !== undefined) await setMinutes(page, o.minutes);
  if (o.plan !== undefined) {
    const card = typeof o.plan === 'number' ? sheet.locator('[data-plan-id]').nth(o.plan) : sheet.locator(`[data-plan-id="${o.plan}"]`);
    await card.click();
  }
  // on a phone the plants are the panel's second page
  const next = sheet.getByRole('button', { name: 'Choose a plant' });
  if (await next.isVisible()) await next.click();
  await sheet.locator(`[data-species-id="${o.species}"]`).click();
  await sheet.getByRole('button', { name: 'Choose a spot' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('button.marker').filter({ visible: true }).first()).toBeVisible();
  const slot = o.slot ?? 'free';
  const marker =
    slot === 'free'
      ? page.locator('button.marker[data-occupied="false"]').first()
      : slot === 'occupied'
        ? page.locator('button.marker[data-occupied="true"]').first()
        : page.locator(`button.marker[data-slot-id="${slot}"]`);
  await pickSpot(page, (await marker.getAttribute('data-slot-id'))!);
  if (o.begin !== false) {
    await page.locator('[data-ui="placement"] .begin').click();
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
  }
}
