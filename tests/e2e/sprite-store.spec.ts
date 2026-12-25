import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';

/** Painted plants kept between visits (ADR 0433): the second visit reads them instead of painting. */
const PLANTS = 8;
const cache = (page: Page) => page.evaluate(() => window.sprout!.plants.state().cache);
const allKept = (page: Page) => expect.poll(async () => { const c = await cache(page); return c.rendered - c.stored; }, { timeout: 60_000 }).toBe(0);
const painters = (page: Page): string[] => {
  const urls: string[] = [];
  page.on('request', (r) => void (/sprite-painting-[\w-]+\.js$/.test(r.url()) && urls.push(r.url())));
  return urls;
};

/** Note where each sprite the workers answer with came from: `true`, the store. */
function noteAnswers(): void {
  const answers: { seed: number; kept: boolean }[] = ((window as unknown as { __answers: unknown }).__answers = []);
  const Plain = window.Worker;
  window.Worker = class extends Plain {
    private readonly seeds = new Map<number, number>();
    constructor(url: string | URL, opts?: WorkerOptions) {
      super(url, opts);
      this.addEventListener('message', (e: MessageEvent<{ type?: string; id?: number; kept?: boolean }>) => {
        const seed = this.seeds.get(e.data?.id ?? -1);
        if (e.data?.type === 'done' && seed !== undefined) answers.push({ seed, kept: e.data.kept === true });
      });
    }
    override postMessage(msg: unknown, ...rest: unknown[]): void {
      const m = msg as { type?: string; id?: number; seed?: number };
      if (m?.type === 'render') this.seeds.set(m.id!, m.seed!);
      super.postMessage(msg, ...(rest as []));
    }
  };
}

test('a second visit takes every plant from the store, pixel for pixel, and loads no painter', async ({ page }) => {
  test.slow();
  await page.addInitScript(noteAnswers);
  await openDev(page);
  await page.evaluate(async (n) => {
    window.sprout!.addPlants(n);
    await window.sprout!.plantsReady();
    window.sprout!.flush();
  }, PLANTS);
  const first = await cache(page);
  expect(first.fromStore).toBe(0);
  expect(first.rendered).toBeGreaterThanOrEqual(PLANTS);
  await allKept(page);

  const asked = painters(page);
  await openDev(page);
  await page.evaluate(() => window.sprout!.plantsReady());
  const again = await cache(page);
  expect(again.rendered).toBeGreaterThanOrEqual(PLANTS);
  expect(again.fromStore).toBe(again.rendered);
  expect(asked).toEqual([]);

  // the same view painted on the page and through a worker, which paints it the first time only
  const view = { speciesId: 'violet', seed: 4711, growth: 1, width: 240, height: 240 };
  const parity = () =>
    page.evaluate(async (v) => {
      const { ink, maxDiff, meanDiff } = await window.sprout!.plants.view.parity(v);
      const all = (window as unknown as { __answers: { seed: number; kept: boolean }[] }).__answers;
      return { ink, diff: [maxDiff, meanDiff], kept: all.splice(0).filter((x) => x.seed === v.seed).map((x) => x.kept) };
    }, view);
  const painted = await parity();
  expect(painted.kept).toEqual([false, false]);
  await expect.poll(() => page.evaluate(() => { const c = window.sprout!.plants.view.stats(); return c.rendered - c.fromStore - c.stored; })).toBe(0);
  const read = await parity();
  expect(read.kept).toEqual([true, true]);
  expect(read.ink).toBeGreaterThan(2000);
  expect(read.diff).toEqual(painted.diff);
});

test('?nopaintcache paints every plant again', async ({ page }) => {
  await openDev(page, 'nopaintcache');
  await page.evaluate(async () => {
    window.sprout!.addPlants(2);
    await window.sprout!.plantsReady();
  });
  expect(await cache(page)).toMatchObject({ fromStore: 0, stored: 0 });
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain('studysprout-sprites');
});
