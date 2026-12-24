import { expect, test } from './fixtures';
import { act, MIN, openSessions, openUi, panel, plantSession, reloadUi, timer } from './ui-helpers';

/**
 * Parallel sessions and automatic focus watering (SPEC §2 › Parallel sessions, ADRs 0150–0157):
 * start two, switch in the Sessions panel, the waiting one's time stands still; three at most;
 * nothing resumes after a bloom; reload; the automatic watering plays in the garden; the widget, the
 * title and the timer block follow the active session. Time moves with the dev clock, never by sleeping.
 */

const sessions = (page: import('@playwright/test').Page) => page.evaluate(() => window.sprout!.sessions());

test.describe('parallel sessions', () => {
  test('start two, switch between them; the waiting one’s time does not advance', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Biology', minutes: 25, species: 'fx-violet' });
    await page.evaluate((ms) => window.sprout!.advance(ms), 5 * MIN);
    await plantSession(page, { task: 'Essay', minutes: 50, species: 'fx-violet', another: true });

    await expect(timer(page).locator('.timer-task')).toHaveText('Essay');
    await expect(act(page, 'sessions')).toHaveText('1 waiting');
    let s = await sessions(page);
    expect(s.map((x) => [x.taskName, x.active, x.running])).toEqual([
      ['Biology', false, false],
      ['Essay', true, true],
    ]);
    const biologyBefore = s[0]!.elapsedMs;

    // ten minutes on: only the active session's time moves
    await page.evaluate((ms) => window.sprout!.advance(ms), 10 * MIN);
    s = await sessions(page);
    expect(s[0]!.elapsedMs).toBe(biologyBefore);
    expect(s[1]!.elapsedMs).toBeGreaterThanOrEqual(10 * MIN);
    const list = await openSessions(page);
    const rows = list.locator('li[data-session-id]');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Biology');
    await expect(rows.first().locator('.list-line')).toHaveText('Waiting, 20 min left');
    await expect(rows.last().locator('.list-line')).toHaveText('Growing now, 40 min left');

    // switch back to Biology from its row: the panel has done its work
    await rows.first().getByRole('button', { name: 'Switch to Biology' }).click();
    await expect(list).toBeHidden();
    await expect(timer(page).locator('.timer-task')).toHaveText('Biology');
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    s = await sessions(page);
    expect(s.map((x) => [x.taskName, x.active, x.running])).toEqual([
      ['Biology', true, true],
      ['Essay', false, false],
    ]);
    const essayBefore = s[1]!.elapsedMs;
    await page.evaluate((ms) => window.sprout!.advance(ms), 3 * MIN);
    s = await sessions(page);
    expect(s[1]!.elapsedMs).toBe(essayBefore);
    expect(s[0]!.elapsedMs).toBeGreaterThanOrEqual(biologyBefore + 3 * MIN);
    // switching is not a pause the garden nags about
    await page.evaluate((ms) => window.sprout!.advance(ms), 40 * MIN);
    await expect(timer(page)).not.toHaveAttribute('data-state', 'still');
  });

  test('three can grow at once; for a fourth the panel says why not and offers to switch', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'One', minutes: 25, species: 'fx-violet' });
    await plantSession(page, { task: 'Two', minutes: 25, species: 'fx-violet', another: true });
    await plantSession(page, { task: 'Three', minutes: 25, species: 'fx-violet', another: true });
    await expect(act(page, 'sessions')).toHaveText('2 waiting');
    const list = await openSessions(page);
    await expect(list.locator('li[data-session-id]')).toHaveCount(3);
    await expect(list.locator('li[data-active="true"] .list-line')).toHaveText('Growing now, 25 min left');

    // no way into the start flow; the note stands in its place, next to what can be done instead
    await expect(list.locator('[data-act="another"]')).toBeHidden();
    await expect(list.locator('.session-limit')).toHaveText('Three plants can grow at once. Finish one to plant another.');
    await expect(list.getByRole('button', { name: 'Switch to One' })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Switch to Two' })).toBeVisible();
    await expect(panel(page, 'start')).toBeHidden();
    expect(await page.evaluate(() => window.sprout!.start(25, { taskName: 'Four' }))).toBeNull();
    expect(await sessions(page)).toHaveLength(3);

    // the spots of the three are taken: placement for a fourth would not offer them anyway
    const held = (await sessions(page)).map((x) => x.slotId);
    const options = await page.evaluate(() => window.sprout!.placementOptions('fx-violet').map((o) => o.id));
    for (const id of held) expect(options).not.toContain(id);
  });

  test('a bloom leaves the others paused; the timer offers Resume on the one left last', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.startSessions(3, 25, 60_000));
    const plant = await page.evaluate(() => window.sprout!.completeSession());
    expect(plant?.taskName).toBe('Task 3');
    await page.evaluate(() => window.sprout!.ui.refresh());

    const block = timer(page);
    await expect(block).toHaveAttribute('data-state', 'done');
    const s = await sessions(page);
    expect(s.every((x) => !x.running && !x.active)).toBe(true);
    // the main button goes to "Task 2", left when "Task 3" began
    await expect(act(page, 'resume')).toHaveText('Resume Task 2');
    // nothing resumes on its own
    await page.evaluate((ms) => window.sprout!.advance(ms), 30 * MIN);
    expect((await sessions(page)).every((x) => !x.running)).toBe(true);
    // Done closed, both wait and can be chosen
    await act(page, 'close').click();
    await expect(block).toHaveAttribute('data-state', 'waiting');
    await expect(block.locator('.timer-total')).toHaveText('2 sessions waiting');
    const list = await openSessions(page);
    await expect(list.locator('li[data-session-id]')).toHaveCount(2);
    await expect(list.getByRole('button', { name: 'Resume Task 1' })).toBeVisible();
    await list.getByRole('button', { name: 'Resume Task 2' }).click();
    await expect(block).toHaveAttribute('data-state', 'focus');
    await expect(block.locator('.timer-task')).toHaveText('Task 2');
    expect(await page.evaluate(() => window.sprout!.log().map((e) => [e.taskName, e.outcome]))).toEqual([['Task 3', 'completed']]);
  });

  test('a reload continues every session: the active one ran while away, the waiting ones did not', async ({ page }) => {
    await openUi(page);
    // no dev-clock jumps before the reload: the dev clock starts again from real time on boot
    await page.evaluate(() => window.sprout!.startSessions(2, 50));
    const before = await sessions(page);
    await page.evaluate(() => window.sprout!.flush());
    await reloadUi(page);
    await page.evaluate((ms) => window.sprout!.advance(ms), 5 * MIN);
    const after = await sessions(page);
    expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id));
    expect(after[0]).toMatchObject({ active: false, running: false, elapsedMs: before[0]!.elapsedMs });
    expect(after[1]!.active).toBe(true);
    expect(after[1]!.elapsedMs).toBeGreaterThanOrEqual(before[1]!.elapsedMs + 5 * MIN);
    await expect((await openSessions(page)).locator('li[data-session-id]')).toHaveCount(2);
  });
});

test.describe('automatic focus watering', () => {
  test('plays in the garden every few focused minutes, with nothing to tap', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Reading', minutes: 50, species: 'fx-violet' });
    const next = await page.evaluate(() => window.sprout!.nextFocusWatering());
    expect(next).toBeGreaterThanOrEqual(4 * MIN);
    expect(next).toBeLessThanOrEqual(10 * MIN);
    expect(await page.evaluate(() => window.sprout!.focusWater())).toBe(true);
    const id = (await sessions(page))[0]!.id;
    await expect.poll(() => page.evaluate(() => window.sprout!.plants.state().watering?.sessionId)).toBe(id);
    expect((await sessions(page))[0]!.focusWaterings).toBe(1);
    await expect(timer(page).getByRole('button', { name: /water/i })).toHaveCount(0);
  });

  test('never while paused or during a break', async ({ page }) => {
    await openUi(page);
    await plantSession(page, { task: 'Paused', minutes: 60, plan: 'pomodoro', species: 'fx-iris' });
    await page.evaluate(() => window.sprout!.pause());
    await page.evaluate((ms) => window.sprout!.advance(ms), 120 * MIN);
    expect(await page.evaluate(() => window.sprout!.focusWater())).toBe(false);
    expect((await sessions(page))[0]!.focusWaterings).toBe(0);
    await page.evaluate(() => window.sprout!.resume());
    await page.evaluate(() => window.sprout!.toBreak());
    expect(await page.evaluate(() => window.sprout!.focusWater())).toBe(false);
    await expect(timer(page)).toHaveAttribute('data-state', 'break');
    // the break has its own watering (ADR 0441), again with nothing to tap
    await expect.poll(async () => (await page.evaluate(() => window.sprout!.state().session!.waterings)).length).toBe(1);
    await expect(timer(page).getByRole('button', { name: /water/i })).toHaveCount(0);
  });
});

test.describe('surfaces follow the active session', () => {
  test('the floating card and the tab title follow the active session; the card can switch', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => {
      window.sprout!.start(25, { taskName: 'Short' });
      window.sprout!.start(50, { taskName: 'Long' });
    });
    await page.evaluate(() => window.sprout!.widget.mountHarness());
    const card = page.frameLocator('#sprout-widget-harness');
    await expect(card.locator('.ss-task')).toHaveText('Long');
    await expect.poll(() => page.evaluate(() => window.sprout!.widget.title())).toMatch(/^(50|49):\d\d · /);
    // its buttons come with the pointer
    await card.locator('.ss-time').hover();
    await expect(card.locator('button[data-action="switch"]')).toBeVisible();
    await card.locator('button[data-action="switch"]').click();
    await expect(card.locator('.ss-task')).toHaveText('Short');
    await expect.poll(() => page.evaluate(() => window.sprout!.widget.title())).toMatch(/^(25|24):\d\d · /);
    await expect(timer(page).locator('.timer-task')).toHaveText('Short');
    // an automatic watering plays in the card too
    const watering = await page.evaluate(() => {
      window.sprout!.focusWater();
      return window.sprout!.widget.harnessWatering();
    });
    expect(watering).toBe(0);
    await page.evaluate(() => window.sprout!.widget.closeHarness());
  });
});
