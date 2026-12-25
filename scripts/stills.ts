/**
 * Paint the pictures the garden cards ship, src/scenery/<garden>/thumb.webp (ADR 0446).
 * Run it after a garden's overview has changed, look at the files, and commit them.
 *
 *   npm run stills                                  all gardens
 *   npm run stills -- coast                         only some
 *   npm run stills -- --out artifacts/stills        somewhere else, to compare
 *   npm run stills -- --url http://localhost:4173/Ssprout/   use a running server
 *
 * Each is the garden's own card at noon, without plants or creatures, at a device pixel ratio of 2,
 * in the size of the file it replaces.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { SCENERY_IDS, isSceneryId } from '../src/core/sceneries';
import { root, startDevServer } from './dev-server';
import { cardCanvas, gardenCard, openForCards } from './garden-card';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { url: { type: 'string' }, out: { type: 'string' } } });
const wrong = positionals.filter((id) => !isSceneryId(id));
if (wrong.length) throw new Error(`no such garden: ${wrong.join(', ')} (there are ${SCENERY_IDS.join(', ')})`);
const ids = SCENERY_IDS.filter((id) => positionals.length === 0 || positionals.includes(id));

const server = values.url ? null : await startDevServer();
const browser = await chromium.launch();
const taken = new Map<string, Buffer>();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  // a cold dev server on a busy machine is slow to serve the first page
  page.setDefaultTimeout(180_000);
  await openForCards(page, `${values.url ?? server!.url}?dev`);
  await page.evaluate(() => window.sprout!.ui.openPanel('gardens'));
  for (const id of ids) {
    const shipped = resolve(root, 'src/scenery', id, 'thumb.webp');
    const old = (await readFile(shipped)).toString('base64');
    await gardenCard(page, id);
    const webp = await page.locator(cardCanvas(id)).evaluate(
      async (card: HTMLCanvasElement, old) => {
        // a picture smaller than its card is drawn larger there: keep it sharper
        const size = await createImageBitmap(await (await fetch(`data:image/webp;base64,${old}`)).blob());
        const out = document.createElement('canvas');
        out.width = size.width;
        out.height = size.height;
        const g = out.getContext('2d')!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(card, 0, 0, out.width, out.height);
        return out.toDataURL('image/webp', out.width < 640 ? 0.92 : 0.8).split(',')[1]!;
      },
      old,
    );
    const file = values.out ? resolve(root, values.out, `${id}.webp`) : shipped;
    taken.set(file, Buffer.from(webp, 'base64'));
  }
} finally {
  await browser.close();
  await server?.close();
}
// written last: a dev server reloads the page when a file of the app changes
for (const [file, bytes] of taken) {
  await mkdir(resolve(file, '..'), { recursive: true });
  await writeFile(file, bytes);
  console.log(`saved ${file} (${Math.round(bytes.length / 1024)} kB)`);
}
