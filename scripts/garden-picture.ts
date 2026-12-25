import type { Page } from '@playwright/test';
import type { SceneryId } from '../src/core/sceneries';

/** The window the pictures are painted in: marks differ with the scale, so script and spec share it. */
export const PICTURE_WINDOW = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

/**
 * Opens a fresh garden for its card's picture: at noon, nothing moving, no creatures (and no plants
 * yet). Then `showGarden`, and `sprout.drawGarden(canvas)` in the page draws it.
 */
export async function openForPictures(page: Page, url: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url);
  await page.waitForFunction(() => window.sprout !== undefined);
  await page.evaluate(async () => {
    await window.sprout!.ready();
    window.sprout!.setTime('noon');
    window.sprout!.mute({ fauna: '*', ambience: '*' });
  });
}

/** Puts a garden on view and waits until all of it is painted. */
export async function showGarden(page: Page, id: SceneryId): Promise<void> {
  await page.evaluate(async (scenery) => {
    window.sprout!.unfreeze();
    await window.sprout!.showScenery(scenery);
    await window.sprout!.freeze();
  }, id);
  await page.waitForFunction(() => window.sprout!.drawGarden(document.createElement('canvas')));
}
