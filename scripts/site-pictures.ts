/**
 * Makes the site's pictures into public/ (docs/systems/site.md › Pictures): the social preview from the
 * app's own painting, and the icons from public/favicon.svg.
 *
 *   npm run site:pictures                 all of them, from a dev server of its own
 *   npm run site:pictures -- --icons      only the icons (seconds; no garden is painted)
 *   npm run site:pictures -- --url <app>  from a running app
 *
 * Run it again when the name, the paper or the garden's look changes, and look at the result.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';
import { SOCIAL_PICTURE } from '../src/build/site-files.ts';
import { APP_NAME } from '../src/core/app-name.ts';
import { PAPER } from '../src/ui/theme-colour.ts';

const root = resolve(import.meta.dirname, '..');
const out = (file: string) => resolve(root, 'public', file);
const { values } = parseArgs({ options: { url: { type: 'string' }, icons: { type: 'boolean', default: false } } });

const server = values.url ? null : await createServer({ root, configFile: resolve(root, 'vite.config.ts'), logLevel: 'error', server: { port: 5198, strictPort: false, host: '127.0.0.1' } });
await server?.listen();
const url = values.url ?? server!.resolvedUrls!.local[0]!;
const browser = await chromium.launch();

/** An ICO that holds one PNG: what browsers without SVG icons ask for at /favicon.ico. */
function ico(png: Buffer, size: number): Buffer {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt8(size, 6);
  head.writeUInt8(size, 7);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

async function social(page: Page): Promise<void> {
  const { width, height } = SOCIAL_PICTURE;
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`${url}?dev&seed=7`);
  await page.waitForFunction(() => window.sprout !== undefined, null, { timeout: 120_000 });
  const painting = await page.evaluate(async () => {
    const s = window.sprout!;
    await s.ready();
    s.reset();
    s.seed(7);
    s.addPlants(26);
    s.setTime('noon');
    await s.camera.settle();
    await s.plants.settle();
    await s.freeze();
    return document.querySelector<HTMLCanvasElement>('#garden')!.toDataURL('image/png');
  });
  // the name on the paper beside the painting, in the app's own typeface
  await page.setViewportSize({ width, height });
  await page.goto(`${url}404.html`);
  await page.evaluate(
    async ({ painting, name, paper }) => {
      document.body.className = '';
      document.body.style.cssText = `margin:0;background:${paper};color:#26221c;font-family:'Zen Antique'`;
      document.body.innerHTML = `<div style="display:grid;gap:26px;padding:34px 38px;box-sizing:border-box;height:100vh;grid-template-rows:1fr auto">
        <div style="background:url(${painting}) 50% 62%/cover;border-radius:2px"></div>
        <div style="display:flex;align-items:baseline;justify-content:space-between"><span class="n" style="font-size:62px;line-height:1"></span><span style="font-size:29px;color:#5a5144">Study, and a garden grows</span></div></div>`;
      document.querySelector('.n')!.textContent = name;
      await document.fonts.load("62px 'Zen Antique'");
      await new Promise((r) => setTimeout(r, 200));
    },
    { painting, name: APP_NAME, paper: PAPER.day },
  );
  await page.screenshot({ path: out(SOCIAL_PICTURE.file), type: 'jpeg', quality: 86 });
}

/** The tab's stem is two pixels of a 16 px icon; a large one gets a finer stem that leans a little. */
const FINE_STEM = 'M15 13.2h2C17 19 17.2 24 18.2 29.2h-2.6C14.8 24 15 19 15 13.2Z';

async function icons(page: Page): Promise<void> {
  await mkdir(out('icons'), { recursive: true });
  const sprout = await readFile(out('favicon.svg'), 'utf8');
  const large = sprout.replace(/ stroke="#fff"[^/]*/, '').replace('M14 12.2h4v17h-4Z', FINE_STEM);
  if (!large.includes(FINE_STEM)) throw new Error('favicon.svg has another stem than this script knows');
  /** `part`: how much of the square the sprout fills; phones cut corners off a maskable one. */
  const icon = async (size: number, part: number, paper: string | null): Promise<Buffer> => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:${paper ?? 'transparent'}}svg{position:absolute;inset:0;margin:auto;width:${part * 100}%;height:${part * 100}%}</style>${paper ? large : sprout}`);
    return page.screenshot({ omitBackground: paper === null });
  };
  await writeFile(out('icons/icon-192.png'), await icon(192, 0.74, PAPER.day));
  await writeFile(out('icons/icon-512.png'), await icon(512, 0.74, PAPER.day));
  await writeFile(out('icons/icon-maskable-512.png'), await icon(512, 0.56, PAPER.day));
  await writeFile(out('icons/apple-touch-icon.png'), await icon(180, 0.68, PAPER.day));
  await writeFile(out('favicon.ico'), ico(await icon(48, 1, null), 48));
}

try {
  const page = await browser.newPage();
  if (!values.icons) await social(page);
  await icons(page);
} finally {
  await browser.close();
  await server?.close();
}
