import { expect, openDev, test } from './fixtures';
import { act, panel, studiedBefore } from './ui-helpers';

/** Behaviour changed by the polish pass (docs/devlog/14-polish.md, ADRs 0120–0124). */
test.describe('polish', () => {
  test('the placeholder sprout is not a plant you can pick', async ({ page }) => {
    await openDev(page);
    await page.evaluate(() => {
      window.sprout!.reset();
      window.sprout!.setTime('noon');
    });
    await act(page, 'start').click();
    const sheet = panel(page, 'start');
    await expect(sheet.locator('[data-species-id]').first()).toBeVisible();
    await expect(sheet.locator('[data-species-id="placeholder-sprout"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.sprout!.selectableSpecies(180).map((s) => s.id))).not.toContain('placeholder-sprout');
  });

  test('one tip at a time: the garden’s first, then the start panel’s notes take turns', async ({ page }) => {
    await openDev(page, 'uitime=0.02');
    await page.evaluate(() => {
      window.sprout!.reset();
      window.sprout!.ui.refresh();
    });
    await studiedBefore(page);
    await expect(page.locator('.tip[data-tip-id="sound"]')).toBeVisible();
    await expect(page.locator('.tip')).toHaveCount(1);

    await act(page, 'start').click();
    const sheet = panel(page, 'start');
    await expect(page.locator('.tip[data-tip-id="task"]')).toBeVisible();
    await expect(page.locator('.tip.is-in')).toHaveCount(1);
    // naming the task retires its note; the time note takes its turn
    await sheet.getByLabel('What are you studying?').fill('Biology ch. 4');
    expect(await page.evaluate(() => window.sprout!.state().tips.task)).toBe('seen');
    await expect(page.locator('.tip[data-tip-id="duration"]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.sprout!.ui.state().tips)).toEqual(['duration']);
  });

  test('keyboard: focus lands on Pause after Begin, Escape leaves the end question', async ({ page }) => {
    await openDev(page, 'uitime=0.02');
    await page.evaluate(() => {
      window.sprout!.reset();
      window.sprout!.ui.refresh();
    });
    await act(page, 'start').focus();
    await page.keyboard.press('Enter');
    const sheet = panel(page, 'start');
    await sheet.locator('[data-species-id="violet"]').focus();
    await page.keyboard.press('Enter');
    await sheet.getByRole('button', { name: 'Choose a spot' }).focus();
    await page.keyboard.press('Enter');
    // a spot has the focus, and keeps it while the view glides in
    await page.evaluate(() => window.sprout!.camera.settle());
    await expect(page.locator('button.marker:focus')).toHaveCount(1);
    await page.locator('button.marker[data-occupied="false"]').first().focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-ui="placement"] .begin').focus();
    await page.keyboard.press('Enter');
    await expect(act(page, 'pause')).toBeFocused();
    await page.evaluate(() => window.sprout!.ui.setTimeScale(1)); // the question waits for its answer
    await act(page, 'end').focus();
    await page.keyboard.press('Enter');
    await expect(act(page, 'keep')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(act(page, 'end')).toBeFocused();
    expect(await page.evaluate(() => window.sprout!.status().phase)).toBe('focus');
  });

  test('keyboard: a spot and Begin in one task still land on Pause', async ({ page }) => {
    await openDev(page, 'uitime=0.02');
    await page.evaluate(() => {
      window.sprout!.reset();
      window.sprout!.ui.refresh();
    });
    await act(page, 'start').focus();
    await page.keyboard.press('Enter');
    await panel(page, 'start').locator('[data-species-id="violet"]').focus();
    await page.keyboard.press('Enter');
    // before a frame has passed: the timer block is hidden while a spot is chosen, and must be back
    // when Begin hands it the focus (devlog 41: focus fell to <body>)
    const focused = await page.evaluate(() => {
      const button = (scope: string, text: string) => [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find((b) => b.textContent?.includes(text))!;
      button('section[data-panel-id="start"]', 'Choose a spot').click();
      document.querySelector<HTMLButtonElement>('button.marker[data-occupied="false"]')!.click();
      button('[data-ui="placement"]', 'Begin').click();
      return document.activeElement?.matches('[data-ui="timer"] [data-act="pause"]') ?? false;
    });
    expect(focused).toBe(true);
    await expect(act(page, 'pause')).toBeFocused();
  });

  test('plantsReady resolves once the garden is painted', async ({ page }) => {
    await openDev(page);
    const painted = await page.evaluate(async () => {
      window.sprout!.reset();
      window.sprout!.addPlants(12);
      await window.sprout!.plantsReady();
      return window.sprout!.plants.state();
    });
    expect(JSON.stringify(painted)).toBeTruthy();
    expect(await page.evaluate(() => window.sprout!.frameStats().frames)).toBeGreaterThan(0);
  });

  test('no dark line along the canvas edge: the painting runs to its own edge as it is', async ({ page }) => {
    await openDev(page);
    await page.evaluate(async () => {
      window.sprout!.reset();
      window.sprout!.setTime('noon');
      await window.sprout!.freeze();
    });
    const rows = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('#garden')!;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, 64).data;
      // along the top, from side to side: the mount crops the sky, so one part of it may well be darker (ADR 0448)
      return Array.from({ length: 64 }, (_, y) => {
        let sum = 0;
        let n = 0;
        for (let x = Math.floor(c.width * 0.05); x < c.width * 0.95; x++, n++) {
          const i = (y * c.width + x) * 4;
          sum += (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
        }
        return sum / n;
      });
    });
    // no step from the very edge to the rows beside it, and no darker than the painting gets by itself
    expect(rows[0]!).toBeGreaterThan(rows[4]! * 0.98);
    expect(rows[0]!).toBeGreaterThan(Math.min(...rows.slice(8)) * 0.97);
  });
});

test.describe('polish · phones', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a tall phone sees a wider slice of the garden, with paper above it', async ({ page }) => {
    await openDev(page);
    const v = await page.evaluate(() => {
      const r = window.sprout!.fauna.view();
      return { w: r.w, y: r.y };
    });
    expect(v.w).toBeGreaterThanOrEqual(599);
    expect(v.y).toBeLessThan(0);
  });
});
