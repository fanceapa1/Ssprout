/**
 * Opening the app, cold and warm, measured in the installed Google Chrome (docs/systems/performance.md).
 *
 *   npx vite build && npx tsx scripts/perf/startup.ts --dist dist --runs 3
 *
 * It serves each `--dist` (a comma list alternates builds) and, per run and scenery, opens a fresh
 * temporary profile twice: cold (nothing stored) and warm (15 plants, paint cache filled). It reports
 * the first visible landscape (a screencast: half of the finished picture's contrast), usable (Start
 * studying is there and a click opens the panel), fully painted, the bytes loaded (text gzipped, as the
 * host sends it), and the long tasks with their scripts.
 * Options: --screen desktop,phone (390×844 at DPR 3, a 4× slower CPU), --scenery a,b (default all), --at HH:MM, --visits cold,warm, --plants, --port, --headed,
 * --background (the tab opens behind another one, with Chrome's timer throttling), --profiles <dir>,
 * --json <file>, --verbose (every long animation frame), --frames <dir> (the screencast's frames).
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { loadavg, tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { openAt, sourceMapper, viewScenery, type Script } from './chrome';

const { values } = parseArgs({
  options: {
    dist: { type: 'string', default: 'dist' },
    screen: { type: 'string', default: 'desktop' },
    scenery: { type: 'string', default: 'japanese-garden,waterfall,oasis,coast' },
    runs: { type: 'string', default: '1' },
    visits: { type: 'string', default: 'cold,warm' },
    at: { type: 'string', default: '14:00' },
    plants: { type: 'string', default: '15' },
    port: { type: 'string', default: '4412' },
    headed: { type: 'boolean', default: false },
    background: { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
    profiles: { type: 'string', default: tmpdir() },
    frames: { type: 'string' },
    json: { type: 'string' },
  },
});

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };

/** Bytes the visit has asked for, by file type; text at its gzipped size. */
let loaded: Record<string, number> = {};
const sizes = new Map<string, number>();

/** The built app under /Ssprout/, as GitHub Pages serves it (hashed assets revalidated after 10 minutes). */
function serve(dist: string, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).replace(/^\/Ssprout\//, '/');
    const file = join(dist, path === '/' ? 'index.html' : path.replace(/\.\./g, ''));
    void readFile(file).then(
      (body) => {
        const type = TYPES[extname(file)] ?? 'application/octet-stream';
        const kind = extname(file).slice(1);
        const size = /text|json|svg/.test(type) ? (sizes.get(file) ?? gzipSync(body).length) : body.length;
        sizes.set(file, size);
        loaded[kind] = (loaded[kind] ?? 0) + size;
        res.writeHead(200, { 'content-type': type, 'content-length': body.length, 'cache-control': 'max-age=600' }).end(body);
      },
      () => res.writeHead(404).end(),
    );
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}

interface Loaf {
  start: number;
  ms: number;
  blocking: number;
  scripts: Script[];
}
interface Probe {
  marks: Record<string, number>;
  usable: number;
  api: number;
  painted: number;
  tasks: Array<{ start: number; ms: number }>;
  loafs: Loaf[];
  origin: number;
  done: boolean;
}

/** Runs before the page's scripts: long tasks, long animation frames, the Start button, the end of painting. */
function probe(): void {
  const p: Probe = { marks: {}, usable: -1, api: -1, painted: -1, tasks: [], loafs: [], origin: performance.timeOrigin, done: false };
  (globalThis as unknown as { __probe: Probe }).__probe = p;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => p.tasks.push({ start: Math.round(e.startTime), ms: Math.round(e.duration) }))).observe({ type: 'longtask', buffered: true });
  type F = PerformanceEntry & { blockingDuration: number; scripts: Array<{ invoker: string; sourceFunctionName: string; sourceURL: string; sourceCharPosition: number; duration: number }> };
  new PerformanceObserver((l) =>
    (l.getEntries() as F[]).forEach((f) =>
      p.loafs.push({
        start: Math.round(f.startTime),
        ms: Math.round(f.duration),
        blocking: Math.round(f.blockingDuration),
        scripts: f.scripts.filter((c) => c.duration >= 5).map((c) => ({ invoker: c.invoker, fn: c.sourceFunctionName, url: c.sourceURL, pos: c.sourceCharPosition, ms: Math.round(c.duration) })),
      }),
    ),
  ).observe({ type: 'long-animation-frame', buffered: true });
  // a message port: not throttled in a background tab, unlike a timer
  const { port1, port2 } = new MessageChannel();
  let last = 0;
  port1.onmessage = () => {
    const t = performance.now();
    if (t - last > 8) {
      last = t;
      if (p.usable < 0 && document.querySelector('button[data-anchor="start"]')) p.usable = Math.round(t);
      const s = (globalThis as unknown as { sprout?: Window['sprout'] }).sprout;
      if (p.api < 0 && s) {
        p.api = Math.round(t);
        void (async () => {
          await s.ready();
          await s.plantsReady();
          await s.scenePainted();
          p.painted = Math.round(performance.now());
          for (const e of performance.getEntriesByType('mark')) if (e.name.startsWith('sprout:')) p.marks[e.name.replace(/^sprout:(boot:)?/, '')] = Math.round(e.startTime);
          p.done = true;
        })();
      }
    }
    if (p.usable < 0 || p.api < 0) setTimeout(() => port2.postMessage(0), document.hidden ? 0 : 4);
  };
  port2.postMessage(0);
}

/** Wait until the paint cache has stored what the visit painted. */
async function stored(page: Page): Promise<void> {
  let last = -1;
  let same = 0;
  for (const until = Date.now() + 60_000; Date.now() < until && same < 3; ) {
    const n = await page.evaluate(async () => {
      await window.sprout!.paintCache.settle();
      return (await window.sprout!.paintCache.stats()).entries;
    });
    same = n === last && n > 0 ? same + 1 : 0;
    last = n;
    await page.waitForTimeout(700);
  }
}

interface Shot {
  t: number;
  data: string;
}

/** The screencast's frames as distances: 0 = the first (blank) frame, 1 = the last (finished) one, over the garden stage. */
async function progress(ctx: BrowserContext, shots: Shot[]): Promise<number[]> {
  const page = await ctx.newPage();
  const out = await page.evaluate(async (list) => {
    const W = 96;
    const H = 32;
    const read = async (b64: string) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      // the upper 60 % of the window: the garden, not the dock
      g.drawImage(bmp, 0, 0, bmp.width, bmp.height * 0.6, 0, 0, W, H);
      return g.getImageData(0, 0, W, H).data;
    };
    const px = [];
    for (const s of list) px.push(await read(s));
    const dist = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let d = 0;
      for (let i = 0; i < a.length; i++) if (i % 4 !== 3) d += Math.abs(a[i]! - b[i]!);
      return d / (W * H * 3);
    };
    const end = px[px.length - 1]!;
    // paper is white or cream: the blank reference is the frame farthest from the finished one
    const blank = Math.max(...px.map((p) => dist(p, end)));
    return px.map((p) => 1 - dist(p, end) / blank);
  }, shots.map((s) => s.data));
  await page.close();
  return out;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? -1;

async function visit(ctx: BrowserContext, url: string, where: (s: Script) => Promise<string | undefined>, tag: string, phone: boolean) {
  const page = await ctx.newPage();
  await page.addInitScript(probe);
  const cdp = await ctx.newCDPSession(page);
  const shots: Shot[] = [];
  cdp.on('Page.screencastFrame', (f) => {
    shots.push({ t: (f.metadata.timestamp ?? 0) * 1000, data: f.data });
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  let cover: Page | null = null;
  if (values.background) {
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    cover = await ctx.newPage();
    await cover.bringToFront();
  } else await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 490, maxHeight: 260, everyNthFrame: 2 });
  if (phone) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  loaded = {};
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => (globalThis as unknown as { __probe: Probe }).__probe.done, undefined, { timeout: 120_000, polling: 250 });
  const hidden = await page.evaluate(() => document.visibilityState);
  await page.waitForTimeout(values.background ? 200 : 2500);
  const p = await page.evaluate(() => (globalThis as unknown as { __probe: Probe }).__probe);
  const first = await page.evaluate(() => Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1));
  const kb = Object.fromEntries(Object.entries(loaded).map(([k, n]) => [k, Math.round(n / 1000)]));
  if (phone) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  if (!values.background) await cdp.send('Page.stopScreencast');
  let visible = -1;
  let whole = -1;
  if (shots.length > 1) {
    const k = await progress(ctx, shots);
    const at = (min: number) => {
      const i = k.findIndex((v) => v >= min);
      return i < 0 ? -1 : Math.round(shots[i]!.t - p.origin);
    };
    visible = at(0.5);
    whole = at(0.95);
    if (values.frames) {
      await mkdir(values.frames, { recursive: true });
      for (const [i, s] of shots.entries()) await writeFile(join(values.frames, `${tag}-${String(Math.round(s.t - p.origin)).padStart(5, '0')}-${k[i]!.toFixed(2)}.jpg`), Buffer.from(s.data, 'base64'));
    }
  }
  await cover?.close();
  const until = Math.max(p.painted, whole);
  const tasks = p.tasks.filter((t) => t.start < until);
  const loafs = p.loafs.filter((l) => l.start < until && (l.ms >= 50 || l.blocking > 0));
  for (const l of loafs) for (const sc of l.scripts) sc.at = await where(sc);
  return { page, r: { hidden, first, kb, kbAll: Object.values(kb).reduce((n, x) => n + x, 0), visible, whole, usable: p.usable, api: p.api, painted: p.painted, marks: p.marks, longTasks: tasks, longest: Math.max(0, ...tasks.map((t) => t.ms)), blocking: tasks.reduce((n, t) => n + t.ms - 50, 0), loafs } };
}
type Result = Awaited<ReturnType<typeof visit>>['r'] & { build: string; screen: string; scenery: string; visit: string; run: number; load: number };

async function run(dist: string, port: number, screen: string, scenery: string, i: number): Promise<Result[]> {
  const dir = await mkdtemp(join(resolve(values.profiles), 'chrome-'));
  const phone = screen === 'phone';
  const out: Result[] = [];
  const where = sourceMapper(dist);
  const url = `http://127.0.0.1:${port}/Ssprout/?dev&scenery=${scenery}`;
  const visits = values.visits.split(',');
  const launch = () =>
    chromium.launchPersistentContext(dir, {
      channel: 'chrome',
      headless: !values.headed,
      viewport: phone ? { width: 390, height: 844 } : { width: 1470, height: 757 },
      deviceScaleFactor: phone ? 3 : 2,
      isMobile: phone,
      hasTouch: phone,
      serviceWorkers: 'block',
      ignoreDefaultArgs: values.background ? ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] : [],
    });
  const ready = async (ctx: BrowserContext) => {
    // tsx names inner functions with esbuild's __name helper, which the page does not have
    await ctx.addInitScript('globalThis.__name ??= (f) => f;');
    await ctx.addInitScript(openAt, values.at);
    await viewScenery(ctx, scenery);
    return ctx;
  };
  try {
    let ctx = await ready(await launch());
    const base = { build: dist.split('/').pop()!, screen, scenery, run: i };
    const cold = await visit(ctx, url, where, `${base.build}-${screen}-${scenery}-cold-${i}`, phone);
    out.push({ ...base, visit: 'cold', load: Math.round(loadavg()[0]! * 10) / 10, ...cold.r });
    if (visits.includes('warm')) {
      await cold.page.bringToFront();
      await cold.page.evaluate(async (n) => {
        const s = window.sprout!;
        s.addPlants(n);
        await s.plantsReady();
      }, Number(values.plants));
      await stored(cold.page);
      await cold.page.close();
      // a new browser on the same profile: nothing held in memory, as the next morning
      await ctx.close();
      ctx = await ready(await launch());
      const warm = await visit(ctx, url, where, `${base.build}-${screen}-${scenery}-warm-${i}`, phone);
      const t0 = Date.now();
      await warm.page.bringToFront();
      await warm.page.locator('button[data-anchor="start"]').first().click();
      await warm.page.locator('section[data-panel-id]:not([hidden])').first().waitFor();
      console.error(`  click to panel ${Date.now() - t0} ms`);
      out.push({ ...base, visit: 'warm', load: Math.round(loadavg()[0]! * 10) / 10, ...warm.r });
    }
    await ctx.close();
    return visits.includes('cold') ? out : out.filter((r) => r.visit !== 'cold');
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const dists = values.dist.split(',').map((d) => resolve(d));
const servers = await Promise.all(dists.map((d, i) => serve(d, Number(values.port) + i)));
const cases = values.screen.split(',').flatMap((s) => values.scenery.split(',').map((id) => [s, id]));
const all: Result[] = [];
try {
  for (let i = 0; i < Number(values.runs); i++)
    for (const [screen, scenery] of cases)
      for (const [k, d] of dists.entries()) {
        for (const r of await run(d, Number(values.port) + k, screen!, scenery!, i)) {
          all.push(r);
          const { loafs, longTasks, marks, ...line } = r;
          console.log(JSON.stringify(line), '\n  marks', JSON.stringify(marks), '\n  tasks', longTasks.map((t) => `${t.start}+${t.ms}`).join(' '));
          if (values.verbose) for (const l of loafs) console.log(`  frame ${l.start}+${l.ms} blocking ${l.blocking}:`, l.scripts.map((s) => `${s.ms} ${s.invoker} ${s.fn} ${s.at ?? s.pos}`).join(' | '));
        }
      }
} finally {
  for (const s of servers) s.close();
}
console.log('\nmedians (ms)\nbuild | screen | scenery | visit | KB | first paint | visible | whole | usable | api | painted | longest task | blocking | tasks');
for (const build of new Set(all.map((r) => r.build)))
  for (const [screen, scenery] of cases)
    for (const v of values.visits.split(',')) {
      const rs = all.filter((r) => r.build === build && r.screen === screen && r.scenery === scenery && r.visit === v);
      if (!rs.length) continue;
      const m = (f: (r: Result) => number) => median(rs.map(f));
      console.log([build, screen, scenery, v, m((r) => r.kbAll), m((r) => r.first), m((r) => r.visible), m((r) => r.whole), m((r) => r.usable), m((r) => r.api), m((r) => r.painted), m((r) => r.longest), m((r) => r.blocking), m((r) => r.longTasks.length)].join(' | '));
    }
if (values.json) await writeFile(values.json, JSON.stringify(all, null, 1));
