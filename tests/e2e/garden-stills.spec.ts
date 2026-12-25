import { readFile } from 'node:fs/promises';
import { SCENERY_IDS } from '../../src/core/sceneries';
import { PICTURE_WINDOW, openForPictures, showGarden } from '../../scripts/garden-picture';
import { expect, test } from './fixtures';

/**
 * The pictures the garden cards ship (ADR 0446) still look like the gardens. Both are averaged over
 * 32 × 20 squares; the furthest square counts, so a small part repainted is seen too.
 */
const COLUMNS = 32;
const ROWS = 20;
/** levels of 255 (devlog 317 has what was measured) */
const TOLERANCE = 5;

test.describe('gardens · the shipped card pictures (ADR 0446)', () => {
  test.use(PICTURE_WINDOW);

  for (const id of SCENERY_IDS) {
    test(`${id}: the shipped picture looks like the garden`, async ({ page }) => {
      // painted at twice the pixels, as the stills are: slow without a GPU
      test.setTimeout(150_000);
      await openForPictures(page, `./?dev&scenery=${id}`);
      await showGarden(page, id);
      const shipped = (await readFile(new URL(`../../src/scenery/${id}/thumb.webp`, import.meta.url))).toString('base64');
      const furthest = await page.evaluate(
        async ({ shipped, columns, rows }) => {
          const still = await createImageBitmap(await (await fetch(`data:image/webp;base64,${shipped}`)).blob());
          const card = document.createElement('canvas');
          card.width = still.width;
          card.height = still.height;
          if (!window.sprout!.drawGarden(card)) throw new Error('the garden cannot be drawn');
          const [a, b] = [card, still].map((picture) => {
            const c = document.createElement('canvas');
            c.width = columns * 10;
            c.height = rows * 10;
            const g = c.getContext('2d', { willReadFrequently: true })!;
            g.imageSmoothingQuality = 'high';
            g.drawImage(picture, 0, 0, c.width, c.height);
            const sums = new Float64Array(columns * rows * 3);
            const { data } = g.getImageData(0, 0, c.width, c.height);
            for (let i = 0; i < data.length; i += 4) {
              const p = i / 4;
              const square = Math.floor(Math.floor(p / c.width) / 10) * columns + Math.floor((p % c.width) / 10);
              for (let k = 0; k < 3; k++) sums[square * 3 + k]! += data[i + k]! / 100;
            }
            return sums;
          });
          let worst = { off: 0, column: 0, row: 0 };
          a!.forEach((v, i) => {
            const off = Math.round(Math.abs(v - b![i]!) * 10) / 10;
            const square = Math.floor(i / 3);
            if (off > worst.off) worst = { off, column: square % columns, row: Math.floor(square / columns) };
          });
          return worst;
        },
        { shipped, columns: COLUMNS, rows: ROWS },
      );
      expect(
        furthest.off,
        `src/scenery/${id}/thumb.webp no longer looks like the garden (most at column ${furthest.column} of ${COLUMNS}, row ${furthest.row} of ${ROWS}). If the garden was meant to change: npm run stills -- ${id}, look at the picture, commit it.`,
      ).toBeLessThan(TOLERANCE);
    });
  }
});
