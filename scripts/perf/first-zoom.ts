/**
 * The first zoom of a repeat visit, measured in the installed Google Chrome (docs/systems/performance.md).
 *
 *   npx vite build --sourcemap && npx vite preview --port 4389 --strictPort
 *   npx tsx scripts/perf/first-zoom.ts --url http://127.0.0.1:4389/Ssprout/ --scenery coast --runs 4
 *
 * Each run: a fresh profile; a first visit that plants, paints and stores the paint cache; a reload
 * (the warm visit people make every day); the first zoom, the overview, the second zoom. It prints
 * per zoom the worst frame, frames over 33 ms, long tasks and the long-animation-frame scripts.
 * Options: --scenery, --runs, --at HH:MM (local time of the visit), --zoom, --x/--y (world), --cold
 * (no first visit), --headed, --channel shell (Playwright's headless shell, for comparison),
 * --profiles <dir> (temporary profiles, removed after each run), --dist <dir> (maps script
 * positions back to source with the build's .map files), --json <file>.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { SourceMapConsumer } from 'source-map-js';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:4389/Ssprout/' },
    scenery: { type: 'string', default: 'coast' },
    runs: { type: 'string', default: '1' },
    at: { type: 'string', default: '14:00' },
    zoom: { type: 'string', default: '2.5' },
    x: { type: 'string', default: '1100' },
    y: { type: 'string', default: '700' },
    plants: { type: 'string', default: '15' },
    record: { type: 'string', default: '5000' },
    cold: { type: 'boolean', default: false },
    headed: { type: 'boolean', default: false },
    channel: { type: 'string', default: 'chrome' },
    profiles: { type: 'string', default: tmpdir() },
    dist: { type: 'string' },
    json: { type: 'string' },
  },
});

interface Script {
  invoker: string;
  fn: string;
  url: string;
  pos: number;
  ms: number;
  at?: string;
}
interface Loaf {
  start: number;
  ms: number;
  render: number;
  layout: number;
  blocking: number;
  scripts: Script[];
}
interface Zoom {
  frames: number[];
  slow: number[][];
  call: number;
  /** ms from the zoom until the light's detail plate was ready (-1: not within the recording) */
  sharp: number;
  longTasks: number[];
  loafs: Loaf[];
}

/** Opens the page at `HH:MM` local time of today: the light's phase is the same in every run. */
function openAt(hhmm: string): void {
  const [h, m] = hhmm.split(':').map(Number);
  const RealDate = Date;
  const realNow = RealDate.now.bind(RealDate);
  const at = new RealDate(realNow());
  at.setHours(h!, m!, 0, 0);
  const offset = at.getTime() - realNow();
  class AtDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(realNow() + offset);
      else super(...(args as [number]));
    }
    static override now(): number {
      return realNow() + offset;
    }
  }
  globalThis.Date = AtDate as DateConstructor;
}

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`${values.url}?dev&${query}`);
  await page.waitForFunction(() => window.sprout !== undefined, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.sprout!.ready());
}

/** First visit: plants, every plate painted and stored. */
async function prime(page: Page): Promise<void> {
  await open(page, `scenery=${values.scenery}`);
  await page.evaluate(async (n) => {
    const s = window.sprout!;
    s.addPlants(n);
    await s.plantsReady();
    await s.camera.settle();
  }, Number(values.plants));
  // the landscape and the light plates are encoded in idle time after load (ADR 0227)
  const until = Date.now() + 60_000;
  let last = -1;
  let same = 0;
  while (Date.now() < until && same < 4) {
    const n = await page.evaluate(async () => {
      await window.sprout!.paintCache.settle();
      return new Promise<number>((done) => {
        const req = indexedDB.open('studysprout-paint');
        req.onsuccess = () => {
          const get = req.result.transaction('meta', 'readonly').objectStore('meta').count();
          get.onsuccess = () => {
            done(get.result);
            req.result.close();
          };
        };
        req.onerror = () => done(-1);
      });
    });
    same = n === last && n > 0 ? same + 1 : 0;
    last = n;
    await page.waitForTimeout(1000);
  }
}

/** Record frames, long tasks and long animation frames while `act` runs and for `ms` after. */
async function record(page: Page, act: string, ms: number): Promise<Zoom> {
  return page.evaluate(
    async ({ act, ms, zoom, x, y }) => {
      const s = window.sprout!;
      const frames: number[] = [];
      const slow: number[][] = [];
      const t0 = performance.now();
      let sharp = -1;
      const longTasks: number[] = [];
      const loafs: Loaf[] = [];
      const lt = new PerformanceObserver((l) => l.getEntries().forEach((e) => longTasks.push(Math.round(e.duration))));
      lt.observe({ type: 'longtask' });
      const lo = new PerformanceObserver((l) =>
        l.getEntries().forEach((e) => {
          const f = e as PerformanceEntry & { blockingDuration: number; renderStart: number; styleAndLayoutStart: number; scripts: Array<{ invoker: string; sourceFunctionName: string; sourceURL: string; sourceCharPosition: number; duration: number }> };
          if (f.duration < 40) return;
          loafs.push({
            start: Math.round(f.startTime - t0),
            ms: Math.round(f.duration),
            render: f.renderStart ? Math.round(f.startTime + f.duration - f.renderStart) : 0,
            layout: f.styleAndLayoutStart ? Math.round(f.startTime + f.duration - f.styleAndLayoutStart) : 0,
            blocking: Math.round(f.blockingDuration),
            scripts: f.scripts.filter((c) => c.duration >= 5).map((c) => ({ invoker: c.invoker, fn: c.sourceFunctionName, url: c.sourceURL, pos: c.sourceCharPosition, ms: Math.round(c.duration) })),
          });
        }),
      );
      lo.observe({ type: 'long-animation-frame' });
      // the interval is performance.now() in the callback, not its timestamp (devlog 239)
      let prev = performance.now();
      const end = prev + ms;
      const done = new Promise<void>((resolve) => {
        const tick = () => {
          const t = performance.now();
          frames.push(Math.round((t - prev) * 10) / 10);
          if (t - prev > 33.4) slow.push([Math.round(prev - t0), Math.round(t - prev)]);
          if (sharp < 0 && t - t0 > 50 && s.lightDetail()?.ready) sharp = Math.round(t - t0);
          prev = t;
          if (t < end) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      const c0 = performance.now();
      if (act === 'zoom') s.camera.zoomTo(zoom, s.camera.toClient({ x, y }), { animate: true });
      else s.camera.overview({ animate: true });
      const call = Math.round(performance.now() - c0);
      await done;
      lt.disconnect();
      lo.disconnect();
      return { frames, slow, call, sharp, longTasks, loafs };
    },
    { act, ms, zoom: Number(values.zoom), x: Number(values.x), y: Number(values.y) },
  );
}

/** Quiet first: the warm visit's own settling done, frames steady. */
async function quiet(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const s = window.sprout!;
    await s.plantsReady();
    await s.camera.settle();
    await s.paintCache.settle();
  });
  await page.waitForTimeout(3000);
}

const maps = new Map<string, { consumer: SourceMapConsumer; code: string } | null>();
async function where(sc: Script): Promise<string | undefined> {
  if (!values.dist || !sc.url || sc.pos < 0) return undefined;
  const file = basename(new URL(sc.url).pathname);
  if (!maps.has(file)) {
    try {
      const raw = JSON.parse(await readFile(join(values.dist, 'assets', `${file}.map`), 'utf8'));
      maps.set(file, { consumer: new SourceMapConsumer(raw), code: await readFile(join(values.dist, 'assets', file), 'utf8') });
    } catch {
      maps.set(file, null);
    }
  }
  const m = maps.get(file);
  if (!m) return undefined;
  const before = m.code.slice(0, sc.pos);
  const line = before.split('\n').length;
  const column = sc.pos - before.lastIndexOf('\n') - 1;
  const o = m.consumer.originalPositionFor({ line, column });
  return o.source ? `${o.source.replace(/^.*?src\//, 'src/')}:${o.line} ${o.name ?? ''}`.trim() : undefined;
}

function summary(z: Zoom) {
  const worst = Math.max(...z.frames);
  return { call: z.call, lightSharpMs: z.sharp, slow: z.slow, worst: Math.round(worst), over33: z.frames.filter((f) => f > 33.4).length, over50: z.frames.filter((f) => f > 50).length, longTasks: z.longTasks };
}

async function run(i: number): Promise<Record<string, unknown>> {
  const dir = await mkdtemp(join(resolve(values.profiles), 'chrome-'));
  let ctx: BrowserContext | null = null;
  try {
    ctx = await chromium.launchPersistentContext(dir, {
      channel: values.channel === 'shell' ? undefined : values.channel,
      headless: !values.headed,
      viewport: { width: 1470, height: 752 },
      deviceScaleFactor: 2,
      serviceWorkers: 'block',
    });
    // tsx names inner functions with esbuild's __name helper, which the page does not have
    await ctx.addInitScript('globalThis.__name ??= (f) => f;');
    await ctx.addInitScript(openAt, values.at);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    if (!values.cold) await prime(page);
    await open(page, `scenery=${values.scenery}`);
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'none';
    });
    const stats = await page.evaluate(() => ({ light: window.sprout!.lightPlates() }));
    await quiet(page);
    const first = await record(page, 'zoom', Number(values.record));
    await quiet(page);
    await record(page, 'overview', 2500);
    await quiet(page);
    const second = await record(page, 'zoom', Number(values.record));
    for (const z of [first, second]) for (const l of z.loafs) for (const sc of l.scripts) sc.at = await where(sc);
    return { run: i, gpu, stats, first: { ...summary(first), loafs: first.loafs }, second: { ...summary(second), loafs: second.loafs } };
  } finally {
    await ctx?.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const results: Record<string, unknown>[] = [];
for (let i = 0; i < Number(values.runs); i++) {
  const r = await run(i);
  results.push(r);
  console.log(JSON.stringify(r, null, 1));
}
if (values.json) await writeFile(values.json, JSON.stringify(results, null, 1));
