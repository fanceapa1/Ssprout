import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openUi } from './ui-helpers';

/**
 * The plant card on phones: on the paper under the painting (ADR 0448), in which the whole card can be
 * read. A taller one keeps its name and scrolls the rest, and the scrolling part is then a
 * keyboard-focusable region (ADR 0190). Checked with the longest species note (the lotus) and the
 * longest growing card (a spider lily that takes a plant's place).
 */

const card = (page: Page) => page.locator('[data-ui="plant-card"]');

/** A finished lotus (the longest note) placed straight into the state on a water slot. */
async function lotus(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const s = window.sprout!;
    s.camera.autoFocus(false);
    const slot = s.placementOptions('water-lily')[0]!.id;
    const now = s.now();
    s.setState({
      plants: [{ id: 'lotus-1', speciesId: 'lotus', slotId: slot, seed: 7, plantedAt: now - 3_600_000, sessionMinutes: 50, taskName: 'Thermodynamics, problem set 6', completedAt: now - 600_000 }],
    });
    await s.plants.settle();
    return 'lotus-1';
  });
}

/** A spider lily growing where another plant stood (it steps aside): the longest growing card. */
async function growingSpiderLily(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const s = window.sprout!;
    s.camera.autoFocus(false);
    const slot = s.placementOptions('spider-lily')[0]!.id;
    const now = s.now();
    s.setState({
      plants: [{ id: 'old-1', speciesId: 'white-clover', slotId: slot, seed: 3, plantedAt: now - 86_400_000, sessionMinutes: 25, taskName: 'Kanji', completedAt: now - 86_000_000 }],
    });
    const session = s.start(25, { speciesId: 'spider-lily', slotId: slot, taskName: 'Organic chemistry revision' })!;
    s.advance(6 * 60_000);
    await s.plants.settle();
    return session.id;
  });
}

async function readsWhole(page: Page, id: string): Promise<void> {
  expect(await page.evaluate((pid) => window.sprout!.camera.openCard(pid), id)).toBe(true);
  await page.evaluate(() => window.sprout!.camera.settle());
  const c = card(page);
  await expect(c).toHaveAttribute('data-placement', 'docked');
  const body = c.locator('.plant-story-body');

  // the card stands on the paper under the painting, never over it, and ends with the window
  const geo = await c.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const painting = document.querySelector('#garden')!.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, high: r.height / innerHeight, paintingBottom: painting.bottom, window: innerHeight };
  });
  expect(geo.high).toBeLessThanOrEqual(0.601);
  expect(geo.top).toBeGreaterThanOrEqual(geo.paintingBottom);
  expect(geo.bottom).toBeCloseTo(geo.window, 0);
  // in the place of the timer and the navigation
  await expect(page.locator('[data-ui="timer"]')).toBeHidden();
  await expect(page.locator('[data-ui="nav"]')).toBeHidden();

  const overflow = await body.evaluate((el) => el.scrollHeight - el.clientHeight);
  if (overflow > 1) {
    // there is more: the scrolling part takes keyboard focus as a region
    await expect(body).toHaveAttribute('tabindex', '0');
    await expect(body).toHaveAttribute('role', 'region');
    await body.focus();
    await page.keyboard.press('End');
    await expect.poll(() => body.evaluate((el) => Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 1)).toBe(true);
  } else {
    await expect(body).not.toHaveAttribute('tabindex', /.*/);
  }

  // at the end its last line, and scrolled to each every other one, is wholly inside the card's visible part (none half cut)
  const cut = await body.evaluate((el) => {
    const lines = [...el.querySelectorAll<HTMLElement>('p:not([hidden]), button:not([hidden])')].filter((n) => n.getBoundingClientRect().height > 0);
    const isCut = (n: HTMLElement) => {
      const [box, r] = [el.getBoundingClientRect(), n.getBoundingClientRect()];
      return r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5;
    };
    const out = lines.slice(-1).filter(isCut);
    for (const n of lines) {
      n.scrollIntoView({ block: 'nearest' });
      if (isCut(n)) out.push(n);
    }
    return out.map((n) => n.textContent ?? '');
  });
  expect(cut).toEqual([]);
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]) {
  test.describe(`plant card on a ${viewport.width}×${viewport.height} phone`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('the longest note (lotus) can be read whole', async ({ page }) => {
      await openUi(page);
      await readsWhole(page, await lotus(page));
    });

    test('a growing spider lily that replaced a plant can be read whole, its last fact included', async ({ page }) => {
      await openUi(page);
      const id = await growingSpiderLily(page);
      await readsWhole(page, id);
      await expect(card(page).locator('.plant-story-replaced')).toContainText('comes back if you end this session');
      await expect(card(page).locator('.plant-story-rows')).toContainText('% grown');
    });
  });
}
