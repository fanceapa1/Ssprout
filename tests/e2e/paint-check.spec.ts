import type { Page } from '@playwright/test';
import { expect, openAt, openDev, test } from './fixtures';
import { storedOf } from './paint-store';

/** A picture is checked before it is shown or stored (ADR 0426); the faults are put in here. */

const KINDS = ['scene', 'scene-sprites', 'sky-plate', 'light-plate'];

/** Runs in a page or a worker: every `multiply` under a clip is dropped, whatever the canvas. */
function dropClippedWashes(): void {
  const P = OffscreenCanvasRenderingContext2D.prototype;
  const cut = new WeakMap<object, boolean[]>();
  const of = (c: object) => cut.get(c) ?? (cut.set(c, [false]), cut.get(c)!);
  const { save, restore, clip, drawImage } = P;
  P.save = function () {
    of(this).push(of(this).at(-1)!);
    save.call(this);
  };
  P.restore = function () {
    if (of(this).length > 1) of(this).pop();
    restore.call(this);
  };
  P.clip = function (this: OffscreenCanvasRenderingContext2D, ...a: unknown[]) {
    of(this)[of(this).length - 1] = true;
    (clip as (...b: unknown[]) => void).apply(this, a);
  } as typeof clip;
  P.drawImage = function (this: OffscreenCanvasRenderingContext2D, ...a: unknown[]) {
    if (of(this).at(-1) && this.globalCompositeOperation === 'multiply') return;
    (drawImage as (...b: unknown[]) => void).apply(this, a);
  } as typeof drawImage;
}

/** The waterfall at noon, still, as a hash; with what went wrong on the way. */
async function waterfall(page: Page, query = '') {
  await openDev(page, `e2eat=14:00${query}`);
  return page.evaluate(async () => {
    const s = window.sprout!;
    await s.showScenery('waterfall');
    await s.scenePainted();
    s.setTime('noon');
    s.mute({ scene: ['waterSurface'], ambience: ['ambience', 'waterSurface'], plants: '*', fauna: '*' });
    for (let i = 0; i < 2; i++) {
      s.settleAmbience();
      await s.freeze();
      await s.scenePainted();
    }
    s.settleAmbience();
    await s.freeze();
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    let hash = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data[i]!, 0x01000193);
    return { hash: hash >>> 0, faults: [...s.paintFaults()], scale: s.sceneStats().lastView!.scale, tall: s.sceneStats().lastView!.rect.h, failed: s.paintWorkers()?.failed ?? null };
  });
}

test.beforeEach(async ({ page }) => page.addInitScript(openAt));

/** Phones from 360 to 430 wide at the densities they come in, one on its side, a tablet, and a desktop window. */
const WINDOWS = [
  ...[[360, 640], [390, 844], [412, 736], [430, 932]].flatMap(([w, h]) => [2, 2.6, 3, 3.5].map((dpr) => [w!, h!, dpr] as const)),
  [844, 390, 3],
  [768, 1024, 2],
  [1470, 757, 1],
  [1470, 757, 2],
] as const;

for (const scenery of ['japanese-garden', 'waterfall', 'oasis', 'coast'] as const) {
  test(`finds nothing wrong with a sound garden, in any window, at any hour, near or far (${scenery})`, async ({ page }) => {
    test.setTimeout(240_000);
    await openDev(page, 'nopaintcache&nopaintworkers');
    const wrong = await page.evaluate(
      async ({ id, windows }) => {
        const s = window.sprout!;
        await s.showScenery(id);
        for (const phase of ['sunrise', 'noon', 'sunset', 'night'] as const) {
          s.setTime(phase);
          await s.freeze();
          await s.scenePainted();
          await s.freeze();
        }
        s.unfreeze();
        s.camera.autoFocus(false);
        for (const [x, y] of [[300, 300], [1200, 700]] as const) {
          s.camera.glideTo({ x, y, zoom: 2.4 }, { animate: false });
          await s.camera.settle();
          await s.scenePainted();
        }
        const out = [...s.paintFaults()];
        for (const [w, h, dpr] of windows) {
          const why = await s.paintCheck(w, h, dpr);
          if (why) out.push(`${w}x${h}@${dpr}: ${why}`);
        }
        return out;
      },
      { id: scenery, windows: WINDOWS },
    );
    expect(wrong).toEqual([]);
  });
}

/** Where a view is a little closer than the garden: much of what is painted for it lies outside (ADR 0426). */
for (const [w, h, deviceScaleFactor] of [[390, 844, 3], [844, 390, 3], [360, 640, 2], [1470, 752, 2]] as const) {
  test(`accuses no closer view of a sound garden (${w}x${h} at ${deviceScaleFactor})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.addInitScript(openAt);
    await openDev(page, 'nopaintcache&nopaintworkers');
    // a desktop's close views are four times as many pixels: there the two gardens that were once accused
    const gardens = w > 1000 ? (['oasis', 'waterfall'] as const) : (['oasis', 'waterfall', 'coast', 'japanese-garden'] as const);
    const wrong = await page.evaluate(async (ids) => {
      const s = window.sprout!;
      s.camera.autoFocus(false);
      const out: string[] = [];
      for (const id of ids) {
        await s.showScenery(id);
        await s.scenePainted();
        for (const zoom of [1.3, 1.7]) {
          s.camera.glideTo({ x: 1100, y: 650, zoom }, { animate: false });
          await s.camera.settle();
          await s.scenePainted();
          const { view, paints } = s.sceneDetail();
          out.push(...s.paintFaults().map((f) => `${id} at ${zoom}: ${f}`));
          if (!view || !paints) out.push(`${id} at ${zoom}: no close view was painted`);
        }
        s.camera.overview({ animate: false });
      }
      return out;
    }, gardens);
    expect(wrong).toEqual([]);
    await context.close();
  });
}

test('a canvas that drops clipped washes: the garden shows at its full size, and nothing of it is stored', async ({ page }) => {
  test.slow();
  const full = await waterfall(page, '&nopaintcache&nopaintworkers');
  expect(full.faults).toEqual([]);
  await page.addInitScript(dropClippedWashes);
  const seen = await waterfall(page, '&nopaintworkers');
  for (const what of [/^waterfall: clip/, /^sky midday: clip/, /^light midday: clip/]) expect(seen.faults.some((f) => what.test(f))).toBe(true);
  expect(seen.scale).toBe(full.scale);
  const stored = await storedOf(page, ...KINDS);
  expect(stored.filter((e) => e.key.startsWith('waterfall'))).toEqual([]);
});

test('a lost canvas is painted again at a safe size, and not stored', async ({ page }) => {
  test.slow();
  const full = await waterfall(page, '&nopaintcache&nopaintworkers');
  await page.addInitScript((most) => {
    // every canvas nearly as tall as the landscape is lost, as in a phone short of memory
    OffscreenCanvasRenderingContext2D.prototype.isContextLost = function (this: OffscreenCanvasRenderingContext2D) {
      return !!(this as unknown as CanvasRenderingContext2D).getContextAttributes().willReadFrequently && this.canvas.height > most;
    };
  }, 0.9 * full.tall * full.scale);
  const seen = await waterfall(page, '&nopaintworkers');
  expect(seen.faults.join('\n')).toMatch(/waterfall: lost/);
  expect(seen.scale).toBeCloseTo(full.scale / 2, 5);
  expect((await storedOf(page, 'scene')).filter((e) => e.key.startsWith('waterfall'))).toEqual([]);
});

test('what a paint worker gets wrong is painted by the page, and that is what is stored', async ({ page }) => {
  test.slow();
  const sound = await waterfall(page, '&nopaintcache&nopaintworkers');
  await page.route(/paint-worker-[^/]*\.js$/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: `(${dropClippedWashes.toString()})();\n${await res.text()}` });
  });
  const seen = await waterfall(page);
  expect(seen.failed).toBeGreaterThan(0);
  expect(seen.faults.join('\n')).toMatch(/waterfall in a worker: .*clip/);
  expect(seen.hash).toBe(sound.hash);
  expect((await storedOf(page, 'scene')).some((e) => e.key.startsWith('waterfall'))).toBe(true);
  // the next visit takes the stored picture, with the workers still broken
  const next = await waterfall(page);
  expect(next.hash).toBe(sound.hash);
});

test('?dev&paintinfo reads out what a phone does with its canvases', async ({ page }) => {
  await openDev(page, 'paintinfo');
  const box = page.getByTestId('paint-info');
  await expect(box).toContainText('clipped wash, memory 1024: ok', { timeout: 30_000 });
  await expect(box).toContainText('bad pictures: none');
  await expect(box).toContainText(/painting: \d+x\d+ at/);
});
