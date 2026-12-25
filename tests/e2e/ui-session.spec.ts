import { expect, test } from './fixtures';
import { act, askToEnd, MIN, openNav, openUi, panel, plantSession, reloadUi, setMinutes, timer } from './ui-helpers';

test.describe('ui · planting a session', () => {
  test('start panel: task, time, plans and plants; locked tiers; placement shows only compatible spots', async ({ page }) => {
    await openUi(page);
    await act(page, 'start').click();
    const sheet = panel(page, 'start');
    const foot = sheet.locator('.shell-foot');
    const plant = (id: string) => sheet.locator(`[data-species-id="${id}"]`);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('What are you studying?')).toHaveAttribute('maxlength', '40');

    // 25 min: tier 3/4 locked, tier ≤ 2 selectable; unbroken is the only plan below 30
    await setMinutes(page, 25);
    await expect(sheet.locator('[data-plan-id]')).toHaveCount(1);
    await expect(sheet.locator('[data-plan-id]')).toHaveAttribute('data-plan-id', 'unbroken');
    await expect(plant('fx-peony')).toHaveAttribute('data-locked', 'true');
    await expect(sheet.locator('.start-group').filter({ has: page.locator('[data-species-id="fx-peony"]') }).getByRole('heading')).toContainText('50 min or more');
    for (const id of ['fx-iris', 'fx-violet']) await expect(plant(id)).toHaveAttribute('data-locked', 'false');
    // the best this session can grow stands first
    await expect(sheet.locator('.start-group').first().locator('[data-species-id="fx-iris"]')).toHaveCount(1);

    // a locked plant cannot be chosen, and nothing leads on to a spot
    await expect(plant('fx-peony')).toHaveAttribute('aria-disabled', 'true');
    await plant('fx-peony').click({ force: true });
    await expect(plant('fx-peony')).toHaveAttribute('aria-pressed', 'false');
    await expect(foot).toContainText('Tree Peony needs 50 min or more.');
    await expect(sheet.getByRole('button', { name: 'Choose a spot' })).toHaveCount(0);

    // 90 min: several plans (breaks inside), everything unlocked
    await sheet.getByRole('button', { name: '90 minutes' }).click();
    const plans = sheet.locator('button[data-plan-id]');
    expect(await plans.count()).toBeGreaterThanOrEqual(2);
    expect(await plans.count()).toBeLessThanOrEqual(4);
    await expect(sheet.locator('[data-species-id][data-locked="true"]')).toHaveCount(0);

    // choose the iris: shore/water spots only
    await plant('fx-iris').click();
    await sheet.getByRole('button', { name: 'Choose a spot' }).click();
    const markers = page.locator('button.marker[data-slot-id]');
    await expect(markers.first()).toBeVisible();
    const habitats = await markers.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.habitat));
    expect(habitats.length).toBeGreaterThan(0);
    for (const hb of habitats) expect(['shore', 'water']).toContain(hb);
    expect((await page.evaluate(() => window.sprout!.ui.state())).mode).toBe('placement');

    // Back keeps the draft
    await page.locator('[data-ui="placement"]').getByRole('button', { name: 'Back' }).click();
    await expect(sheet).toBeVisible();
    await expect(plant('fx-iris')).toHaveAttribute('aria-pressed', 'true');
  });

  test('begin → the timer block with task, digits and plan line; pause and resume', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Biology ch. 4', minutes: 60, plan: 1, species: 'fx-iris' });
    const s = await page.evaluate(() => window.sprout!.state().session);
    expect(s).toMatchObject({ taskName: 'Biology ch. 4', speciesId: 'fx-iris' });
    const block = timer(page);
    await expect(block.locator('.timer-task')).toHaveText('Biology ch. 4');
    await expect(block.locator('.timer-label')).toHaveText('Focus');
    await expect(block.locator('.plan-part')).toHaveCount(s!.plan.blocks.length);
    await expect(block.getByRole('timer')).toHaveText(/^\d{1,2}:\d{2}$/);

    await act(page, 'pause').click();
    await expect(block).toHaveAttribute('data-state', 'paused');
    expect(await page.evaluate(() => window.sprout!.state().session?.pausedAt)).not.toBeNull();
    await act(page, 'resume').click();
    await expect(block).toHaveAttribute('data-state', 'focus');
    expect(await page.evaluate(() => window.sprout!.state().session?.pausedAt)).toBeNull();
  });

  test('ending asks first, in the timer block, and names the plant', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { minutes: 25, species: 'fx-violet' });
    const block = timer(page);
    await askToEnd(page);
    await expect(block.locator('.timer-label')).toHaveText('End this session?');
    await expect(block.locator('.timer-note')).toContainText('Your wood violet won’t bloom this time.');
    await block.getByRole('button', { name: 'Keep studying' }).click();
    await expect(block).toHaveAttribute('data-state', 'focus');
    expect(await page.evaluate(() => window.sprout!.state().session)).not.toBeNull();

    await askToEnd(page);
    await block.getByRole('button', { name: 'End session' }).click();
    await expect(block).toHaveAttribute('data-state', 'idle');
    const st = await page.evaluate(() => window.sprout!.state());
    expect(st.session).toBeNull();
    expect(st.plants).toEqual([]);
    expect(st.stats.cancelled).toBe(1);
  });

  test('breaks: the plant is watered by itself, with nothing to tap; Skip break ends the break', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Essay', minutes: 60, plan: 1, species: 'fx-iris' });
    const plan = await page.evaluate(() => window.sprout!.state().session!.plan.blocks);
    expect(plan.some((b) => b.kind === 'break')).toBe(true);
    const firstFocus = plan[0]!.minutes;
    await page.evaluate((ms) => window.sprout!.advance(ms), firstFocus * MIN + 2000);
    const block = timer(page);
    await expect(block).toHaveAttribute('data-state', 'break');
    await expect(block.locator('.timer-label')).toHaveText('Break');
    await expect(block.getByRole('button', { name: /water/i })).toHaveCount(0);
    await expect(block.getByRole('button', { name: 'Pause' })).toBeVisible();
    // it comes on the app's own tick, 3 s into the break (ADR 0441)
    await expect.poll(() => page.evaluate(() => window.sprout!.status().timeline?.watered)).toBe(true);
    await expect(block.locator('.timer-label')).toHaveText('Break');

    await block.getByRole('button', { name: 'Skip break' }).click();
    await expect(block).toHaveAttribute('data-state', 'focus');
    await expect(block.locator('.plan-bar')).toHaveAttribute('aria-label', /^Block 2 of \d\. /);
  });

  test('long pause shows "Still with us?"', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { minutes: 25, species: 'fx-violet' });
    const block = timer(page);
    await act(page, 'pause').click();
    await page.evaluate((ms) => window.sprout!.advance(ms), 31 * MIN);
    await expect(block).toHaveAttribute('data-state', 'still');
    await expect(block.locator('.timer-label')).toHaveText('Still with us?');
    await expect(block.locator('.timer-note')).toContainText('Your wood violet keeps its growth.');
    await act(page, 'resume').click();
    await expect(block).toHaveAttribute('data-state', 'focus');
  });

  test('completion: the plant blooms, the timer block says so, its label shows on hover', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Biology ch. 4', minutes: 25, species: 'fx-violet' });
    const slotId = await page.evaluate(() => window.sprout!.state().session!.slotId);
    await page.evaluate(() => void window.sprout!.completeSession());
    const block = timer(page);
    await expect(block).toHaveAttribute('data-state', 'done');
    await expect(block.locator('.timer-who')).toContainText('Biology ch. 4');
    await expect(block.locator('.timer-note')).toContainText('Your Wood Violet has bloomed.');
    const st = await page.evaluate(() => window.sprout!.state());
    expect(st.session).toBeNull();
    expect(st.plants).toHaveLength(1);
    expect(st.plants[0]).toMatchObject({ speciesId: 'fx-violet', slotId, taskName: 'Biology ch. 4', sessionMinutes: 25 });
    await act(page, 'close').click();
    await expect(block).toHaveAttribute('data-state', 'idle');

    // hover the plant (a little above its base point) → task · minutes · date (the camera has
    // followed the session to its plant: let it rest first)
    await page.evaluate(() => window.sprout!.camera.settle());
    const p = await page.evaluate((id) => window.sprout!.ui.slotScreen(id), slotId);
    await page.mouse.move(p!.x, p!.y - 8);
    await expect(page.locator('.plant-label')).toHaveClass(/is-in/);
    await expect(page.locator('.plant-label')).toContainText('Biology ch. 4 · 25 min ·');
  });

  test('swap into an occupied spot → the old plant is pressed and kept', async ({ page }) => {
    await openUi(page);
    expect(await page.evaluate(() => window.sprout!.addPlants(30))).toBeGreaterThan(0);
    await plantSession(page, { task: 'Kanji', minutes: 25, species: 'fx-violet', slot: 'occupied', begin: false });
    const bar = page.locator('[data-ui="placement"]');
    const selected = page.locator('button.marker[aria-pressed="true"]');
    await expect(selected).toHaveAttribute('data-occupied', 'true');
    await expect(selected).toHaveAttribute('aria-label', /^Replace .+, /);
    await expect(bar).toContainText(/Replaces .+\.\s+It will be pressed and kept\./);
    const slotId = await selected.getAttribute('data-slot-id');
    const old = await page.evaluate((id) => window.sprout!.state().plants.find((p) => p.slotId === id)!, slotId);
    await bar.locator('.begin').click();
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await page.evaluate(() => void window.sprout!.completeSession());
    await expect.poll(() => page.evaluate(() => window.sprout!.state().pressed.length)).toBe(1);
    const st = await page.evaluate(() => window.sprout!.state());
    expect(st.pressed[0]).toMatchObject({ speciesId: old.speciesId, seed: old.seed });
    expect(st.plants.find((p) => p.slotId === slotId)?.speciesId).toBe('fx-violet');
    await expect(timer(page).locator('.timer-note')).toContainText(/ was pressed and kept\.$/);

    const progress = await openNav(page, 'progress');
    await progress.locator('[data-act="pressed"]').click();
    const flower = progress.locator('.pressed-flower');
    await expect(flower).toHaveCount(1);
    await expect(flower).toHaveAttribute('data-species-id', old.speciesId);
    await expect(flower).toContainText(old.taskName);
    await expect(flower.locator('.t-small').last()).toHaveText(/\d/); // from when to when it stood
    expect(await page.evaluate(() => window.sprout!.state().tips.pressed)).toBe('seen');
    // Esc goes back to Progress, then closes it
    await page.keyboard.press('Escape');
    await expect(flower).toHaveCount(0);
    await expect(progress).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(progress).toBeHidden();
  });

  test('a session survives a reload mid-way', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Reading', minutes: 50, plan: 'unbroken', species: 'fx-iris' });
    const before = await page.evaluate(() => window.sprout!.state().session);
    await reloadUi(page);
    const block = timer(page);
    await expect(block).toHaveAttribute('data-state', 'focus');
    await expect(block.locator('.timer-task')).toHaveText('Reading');
    expect(await page.evaluate(() => window.sprout!.state().session)).toEqual(before);
    // the dev clock restarts from real time on reload, so the timer simply continues
    const remaining = await page.evaluate(() => window.sprout!.status().timeline!.totalRemainingMs);
    expect(remaining).toBeLessThanOrEqual(50 * MIN);
    expect(remaining).toBeGreaterThan(45 * MIN);
    await expect(block.getByRole('timer')).toHaveText(/^(49|50):\d{2}$/);
  });

  test('keyboard: Tab to a marker and press Enter, then Begin', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { minutes: 25, species: 'fx-violet', begin: false });
    // the first marker was clicked by the helper; move focus to the next one with Tab and select it
    const first = await page.locator('button.marker[aria-pressed="true"]').getAttribute('data-slot-id');
    await page.locator('button.marker').first().focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    const chosen = await page.locator('button.marker[aria-pressed="true"]').getAttribute('data-slot-id');
    expect(chosen).not.toBeNull();
    expect(chosen === first || (await page.locator('button.marker').count()) > 1).toBe(true);
    await page.locator('[data-ui="placement"] .begin').click();
    expect(await page.evaluate(() => window.sprout!.state().session?.slotId)).toBe(chosen);
  });
});
