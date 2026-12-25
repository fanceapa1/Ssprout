import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openUi, pickSpot, plantSession, reloadUi, setMinutes } from './ui-helpers';

/**
 * Starting a session (SPEC §2 "Planting a session", docs/research/ui-revamp.md §6.2): the start
 * panel, its always visible footer, and choosing a spot on the garden, in every layout. Flows run
 * on the dev fixture species (`?fixtures`, ADR 0055) next to the real ones.
 */
const timer = (page: Page): Locator => page.locator('[data-ui="timer"]');
const panel = (page: Page): Locator => page.locator('section[data-panel-id="start"]');
const plant = (page: Page, id: string): Locator => panel(page).locator(`[data-species-id="${id}"]`);
const spots = (page: Page): Locator => page.locator('button.marker[data-slot-id]');
const bar = (page: Page): Locator => page.locator('[data-ui="placement"]');

async function openStart(page: Page): Promise<void> {
  await timer(page).locator('[data-act="start"]').click();
  await expect(panel(page)).toBeVisible();
}

async function insideWindow(page: Page, el: Locator): Promise<void> {
  const box = (await el.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

test.describe('ui · start flow details', () => {
  test('an empty task name plants a “Study session”; the field suggests a task', async ({ page }) => {
    await openUi(page);
    await openStart(page);
    const task = panel(page).getByLabel('What are you studying?');
    await expect(task).toHaveValue('');
    await expect(task).toBeFocused();
    await expect(task).toHaveAttribute('placeholder', 'Biology ch. 4');
    await expect(task).toHaveAttribute('maxlength', '40');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();

    await plantSession(page, { task: '   ', minutes: 25, species: 'fx-violet' });
    expect(await page.evaluate(() => window.sprout!.state().session?.taskName)).toBe('Study session');
  });

  test('total time: a 10–180 slider in 5-minute steps with quick picks 25/50/90', async ({ page }) => {
    await openUi(page);
    await openStart(page);
    const slider = panel(page).locator('input.duration');
    await expect(slider).toHaveAttribute('min', '10');
    await expect(slider).toHaveAttribute('max', '180');
    await expect(slider).toHaveAttribute('step', '5');
    const picks = await panel(page).locator('button[data-minutes]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.minutes));
    expect(picks).toEqual(['25', '50', '90']);
    await panel(page).getByRole('button', { name: '50 minutes' }).click();
    await expect(slider).toHaveValue('50');
    await expect(panel(page).getByRole('button', { name: '50 minutes' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the last total is remembered for the next session, also after a reload', async ({ page }) => {
    await openUi(page);
    const slider = panel(page).locator('input.duration');
    await plantSession(page, { minutes: 65, species: 'fx-violet' });
    expect(await page.evaluate(() => window.sprout!.state().settings.lastGoalMinutes)).toBe(65);
    await page.evaluate(() => {
      window.sprout!.cancel();
      window.sprout!.ui.refresh();
    });
    await openStart(page);
    await expect(slider).toHaveValue('65');
    await page.keyboard.press('Escape');

    await page.evaluate(() => window.sprout!.flush());
    await reloadUi(page);
    await openStart(page);
    await expect(slider).toHaveValue('65');
  });

  test('plants: a painted preview, name and native name; the footer says the rest; one that needs longer offers the time', async ({ page }) => {
    await openUi(page);
    await openStart(page);
    await setMinutes(page, 25);
    const iris = plant(page, 'fx-iris');
    await expect(iris).toContainText('Japanese Iris');
    await expect(iris).toContainText('Hanashōbu');
    await expect(iris).toHaveAccessibleDescription(/^Violet sails unfurled where the water meets the bank\. Grows /);
    // the panel opens at once and its previews fill in as they land (ADR 0222)
    await page.evaluate(() => window.sprout!.ui.previewsReady());
    await expect(iris.locator('[data-preview]')).not.toHaveAttribute('data-preview', 'pending');
    const inked = await iris.locator('canvas').evaluate((c) => {
      const canvas = c as HTMLCanvasElement;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) n++;
      return n / (data.length / 4);
    });
    expect(inked, 'the preview is painted').toBeGreaterThan(0.02);

    const main = panel(page).locator('.shell-foot .btn-main');
    await expect(panel(page).locator('.shell-foot')).toContainText('Choose a plant to go on');
    await expect(main).toHaveAttribute('aria-disabled', 'true');
    await iris.click();
    await expect(panel(page).locator('.shell-foot')).toContainText('Violet sails unfurled');
    await expect(main).toHaveText('Choose a spot');

    const peony = plant(page, 'fx-peony');
    await expect(peony).toHaveAttribute('data-locked', 'true');
    await peony.click({ force: true }); // pressable, though Playwright waits for `aria-disabled` to go
    await expect(panel(page).locator('.shell-foot')).toContainText('Tree Peony needs 50 min or more.');
    await main.click();
    await expect(panel(page).locator('input.duration')).toHaveValue('50');
    await expect(peony).toHaveAttribute('aria-pressed', 'true');
  });
});

for (const [name, width, height] of [
  ['desk', 1440, 900],
  ['a small laptop', 1280, 720],
  ['a phone on its side', 844, 390],
  ['a phone', 390, 844],
] as const) {
  test.describe(`ui · start flow on ${name}`, () => {
    test.use({ viewport: { width, height } });

    test('the next button is always in the window, and nothing has to be scrolled', async ({ page }) => {
      await openUi(page);
      await openStart(page);
      const main = panel(page).locator('.shell-foot .btn-main');
      await insideWindow(page, main);
      if (width < 720) {
        await main.click();
        await insideWindow(page, main);
      }
      // the first plant of the first group, the best this session can grow, is there to press
      const first = panel(page).locator('[data-species-id]').first();
      const [card, foot] = [(await first.boundingBox())!, (await panel(page).locator('.shell-foot').boundingBox())!];
      expect(card.y + card.height).toBeLessThanOrEqual(foot.y + 1);
      await first.click();
      await insideWindow(page, main);
      await main.click();
      await expect(panel(page)).toBeHidden();
      await expect(spots(page).first()).toBeAttached();
      await insideWindow(page, bar(page).locator('.begin'));
    });
  });
}

test('one seal at a time: the timer’s is gone while the start panel is open, and has the focus after it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openUi(page);
  await openStart(page);
  const start = timer(page).locator('[data-act="start"]');
  await expect(start).toBeHidden();
  await expect(timer(page).locator('.timer-block')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(start).toBeVisible();
  await expect(start).toBeFocused();
});

test('five presses begin a session, and Begin answers at once', async ({ page }) => {
  await openUi(page);
  let presses = 0;
  const press = async (el: Locator): Promise<void> => {
    presses++;
    await el.click();
  };
  await press(timer(page).locator('[data-act="start"]'));
  await press(panel(page).locator('[data-species-id]').first());
  await press(panel(page).getByRole('button', { name: 'Choose a spot' }));
  await press(spots(page).first());
  await page.evaluate(() => {
    const w = window as unknown as { beginMs?: number };
    let t = 0;
    window.addEventListener('click', () => (t = performance.now()), { capture: true, once: true });
    window.addEventListener('click', () => (w.beginMs = performance.now() - t), { once: true });
  });
  await press(bar(page).locator('.begin'));
  await expect(timer(page)).toHaveAttribute('data-state', 'focus');
  expect(presses).toBe(5);
  expect(await page.evaluate(() => (window as unknown as { beginMs: number }).beginMs)).toBeLessThan(100);
});

test('Back and Esc go one step back and keep every choice', async ({ page }) => {
  await openUi(page);
  await openStart(page);
  await panel(page).getByLabel('What are you studying?').fill('Essay draft');
  await plant(page, 'fx-violet').click();
  await panel(page).getByRole('button', { name: 'Choose a spot' }).click();
  await spots(page).first().click();
  await bar(page).getByRole('button', { name: 'Back' }).click();
  await expect(panel(page).getByLabel('What are you studying?')).toHaveValue('Essay draft');
  await expect(plant(page, 'fx-violet')).toHaveAttribute('aria-pressed', 'true');
  await panel(page).getByRole('button', { name: 'Choose a spot' }).click();
  await expect(spots(page).and(page.locator('[aria-pressed="true"]'))).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(timer(page)).toHaveAttribute('data-state', /first|idle/);
});

test.describe('ui · choosing a spot on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the circles stand apart, and every free spot is found through the circles and marks', async ({ page }) => {
    test.slow(); // some twenty spots, each with the view it takes
    await openUi(page);
    await openStart(page);
    await panel(page).getByRole('button', { name: 'Choose a plant' }).click();
    await plant(page, 'fx-violet').click();
    await panel(page).getByRole('button', { name: 'Choose a spot' }).click();
    await page.evaluate(() => window.sprout!.camera.settle());
    const at = await page.locator('button.marker:not([data-away])').filter({ visible: true }).evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }),
    );
    expect(at.length).toBeGreaterThan(2);
    for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(35.8);
    const ids = await page.locator('button.marker[data-occupied="false"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.slotId!));
    expect(ids.length).toBeGreaterThan(5);
    for (const id of ids) await pickSpot(page, id);
    await expect(bar(page)).toContainText('Pick another circle to move it.');
    expect((await bar(page).locator('.begin').boundingBox())!.y).toBeGreaterThan(844 / 2);
  });
});

/** `pickSpot` presses at a place, whatever lies there. Here nothing may lie over a spot and take the press. */
for (const [device, use] of [
  ['a finger on a phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
  ['a mouse on a desk', { viewport: { width: 1440, height: 900 } }],
] as const) {
  test.describe(`ui · nothing lies over a spot: ${device}`, () => {
    test.use(use);

    test('every spot in view gets the press at its middle, and one is chosen by it', async ({ page }) => {
      await openUi(page);
      await openStart(page);
      const next = panel(page).getByRole('button', { name: 'Choose a plant' });
      if (await next.isVisible()) await next.click();
      await plant(page, 'fx-violet').click();
      await panel(page).getByRole('button', { name: 'Choose a spot' }).click();
      const settle = () => page.evaluate(() => window.sprout!.camera.settle());
      const press = (l: Locator) => ('hasTouch' in use ? l.tap() : l.click());
      await settle();
      const free = page.locator('button.marker[data-occupied="false"]:not([data-away])').filter({ visible: true });
      // on a phone they may all share circles at first: a press opens one
      for (let i = 0; i < 3 && (await free.count()) === 0; i++) {
        await press(page.locator('button.marker-group:not([data-away])').first());
        await settle();
      }
      const covered = await page.locator('button.marker:not([data-away])').filter({ visible: true }).evaluateAll((els) =>
        els.flatMap((el) => {
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return top?.closest('.marker') ? [] : [`${(el as HTMLElement).dataset.slotId ?? (el as HTMLElement).dataset.spots}: ${top?.className}`];
        }),
      );
      expect(covered).toEqual([]);
      const id = (await free.first().getAttribute('data-slot-id'))!;
      await press(page.locator(`button.marker[data-slot-id="${id}"]`));
      await expect(page.locator(`button.marker[data-slot-id="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    });
  });
}
