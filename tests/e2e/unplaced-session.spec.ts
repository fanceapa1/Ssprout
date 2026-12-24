import { expect, test } from './fixtures';
import { openUi, timer } from './ui-helpers';

/**
 * An unplaced session (ADR 0402, docs/systems/sync.md): a merge left it without a spot. It counts
 * like any session but draws no seedling, never moves the camera, offers no plant card, and its
 * plant goes straight to the herbarium when it ends.
 */
test.describe('unplaced session', () => {
  test('is not drawn, not followed, shown by the timer when active, and presses its plant on completion', async ({ page }) => {
    test.setTimeout(60_000);
    await openUi(page);
    const ids = await page.evaluate(async () => {
      const s = window.sprout!;
      s.camera.autoFocus(false);
      const slotId = s.placementOptions('fx-violet')[0]!.id;
      const placed = s.start(25, { speciesId: 'fx-violet', slotId, taskName: 'Placed seedling' })!;
      const unplaced = { ...placed, id: 'unplaced-1', unplaced: true as const, taskName: 'Lost spot', seed: placed.seed + 1, pausedAt: s.now() };
      s.setState({ waiting: [unplaced] });
      await s.plantsReady();
      await s.camera.settle();
      return { placed: placed.id, slotId };
    });

    const seedlings = await page.evaluate(() => window.sprout!.plants.state().seedlings);
    expect(seedlings.map((x) => [x.id, x.slotId, x.drawn])).toEqual([[ids.placed, ids.slotId, true]]);
    expect(await page.evaluate(() => window.sprout!.camera.openCard('unplaced-1'))).toBe(false);

    await page.evaluate(() => {
      window.sprout!.camera.clearGlides();
      window.sprout!.camera.autoFocus(true);
      window.sprout!.switchTo('unplaced-1');
    });
    await page.evaluate(() => window.sprout!.camera.settle());
    expect(await page.evaluate(() => window.sprout!.camera.glides())).toEqual([]);
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await expect(timer(page).locator('.timer-task')).toHaveText('Lost spot');
    const during = await page.evaluate(() => window.sprout!.plants.state().seedlings.map((x) => x.id));
    expect(during).toEqual([ids.placed]);

    const before = await page.evaluate(() => {
      const st = window.sprout!.state();
      return { plants: st.plants, pressed: st.pressed.length, log: st.log.length, completed: st.stats.completed };
    });
    expect(await page.evaluate(() => window.sprout!.completeSession())).toBeNull();
    // told as it is: kept, not in bloom
    await expect(timer(page)).toHaveAttribute('data-state', 'done');
    await expect(timer(page).locator('.timer-note')).toHaveText(/ was pressed and kept\.$/);
    await page.evaluate(() => window.sprout!.plants.settle());
    const after = await page.evaluate(() => {
      const st = window.sprout!;
      return { state: st.state(), seedlings: st.plants.state().seedlings.map((x) => x.id) };
    });
    expect(after.state.plants).toEqual(before.plants);
    expect(after.state.pressed).toHaveLength(before.pressed + 1);
    expect(after.state.pressed.at(-1)).toMatchObject({ id: 'unplaced-1', speciesId: 'fx-violet', taskName: 'Lost spot' });
    expect(after.state.log).toHaveLength(before.log + 1);
    expect(after.state.log.at(-1)).toMatchObject({ id: 'unplaced-1', outcome: 'completed' });
    expect(after.state.stats.completed).toBe(before.completed + 1);
    expect(after.state.session).toBeNull();
    expect(after.state.waiting.map((x) => x.id)).toEqual([ids.placed]);
    expect(after.seedlings).toEqual([ids.placed]);
  });
});
