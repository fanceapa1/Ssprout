import type { Page } from '@playwright/test';
import type { SceneryId } from '../src/core/sceneries';

/**
 * Opens the app so that `gardenCard` can take its pictures: nothing moves, nothing is painted ahead.
 * The page's device pixel ratio sets their size: 320 × 200 at 1, 640 × 400 at 2.
 */
export async function openForCards(page: Page, url: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'connection', { get: () => ({ saveData: true }), configurable: true }));
  await page.goto(url);
  await page.waitForFunction(() => window.sprout !== undefined);
  await page.evaluate(async () => {
    const sprout = window.sprout!;
    await sprout.ready();
    sprout.setTime('noon');
    sprout.mute({ fauna: '*', ambience: '*' });
    await sprout.ui.gardenThumbsReady();
  });
}

/** The garden's own card as the app draws it, at noon, without plants or creatures. */
export async function gardenCard(page: Page, id: SceneryId): Promise<void> {
  await page.evaluate(async (scenery) => {
    const sprout = window.sprout!;
    sprout.unfreeze();
    await sprout.showScenery(scenery);
    await sprout.freeze();
    // a change of plants makes the card take its picture again, now that all is painted
    sprout.setState({ plants: [], session: null });
    await sprout.ui.gardenThumbsReady();
    const shown = sprout.ui.gardenThumbs().find((t) => t.id === scenery);
    if (shown?.source !== 'live') throw new Error(`${scenery}: the card shows no live picture (${shown?.source})`);
  }, id);
}

/** The card's canvas; it is in the page once the Gardens panel has been opened. */
export const cardCanvas = (id: SceneryId): string => `.garden-card[data-scenery="${id}"] .garden-thumb`;
