/**
 * What the open garden costs to run, in the installed Google Chrome (docs/systems/performance.md).
 *
 *   npx vite build --sourcemap --outDir <dir>
 *   npx tsx scripts/perf/running.ts --dist <dir> --port 4413 --sceneries coast,oasis --plants 0,15,40
 *
 * Serves the build itself. One fresh profile per run: each garden is planted, painted and stored
 * first, then opened again (a warm visit) for every plant count, and each scenario is recorded:
 * idle, one butterfly in the air, zoom in, pan, zoom out, creatures arriving, a session's plant growing, a day phase blend, a
 * scenery switch, and memory after 3 simulated minutes. Prints one line per scenario.
 * With --screen phone (390×844, DPR 3, touch, a 4× slower CPU) or desktop, --only idle,focus,break,drag,pinch records
 * the page as a person uses it: at rest, a session, its break, and a finger (a mouse, a wheel) on the painting.
 * Options: --only idle,zoom,... · --at HH:MM · --profile (top functions of the main thread) ·
 * --memory (the 3-minute growth, at the last plant count) · --json <file> · --profiles <dir> · --headed · --query <extra>.
 */
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { loadavg, tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';
import { chromium, type CDPSession, type Page } from '@playwright/test';
import { SourceMapConsumer } from 'source-map-js';

const { values: opt } = parseArgs({
  options: {
    dist: { type: 'string', default: 'dist' },
    port: { type: 'string', default: '4413' },
    sceneries: { type: 'string', default: 'japanese-garden,waterfall,oasis,coast' },
    screen: { type: 'string', default: 'desktop' },
    plants: { type: 'string', default: '0,15,40' },
    only: { type: 'string', default: 'idle,fly,zoom,pan,out,arrive,grow,phase,switch' },
    at: { type: 'string', default: '14:00' },
    profile: { type: 'boolean', default: false },
    memory: { type: 'boolean', default: false },
    json: { type: 'string' },
    profiles: { type: 'string', default: tmpdir() },
    headed: { type: 'boolean', default: false },
    query: { type: 'string', default: '' },
  },
});

const run = promisify(execFile);
const base = `http://127.0.0.1:${opt.port}/Ssprout/`;
const only = new Set(opt.only.split(','));
const phone = opt.screen === 'phone';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', base).pathname).replace(/^\/Ssprout\/?/, '') || 'index.html';
  readFile(join(resolve(opt.dist), path)).then(
    (body) => res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body),
    () => res.writeHead(404).end(),
  );
});

/** In the page: the clock opened at HH:MM, every canvas made counted, and a frame recorder. */
function inject(hhmm: string): void {
  const [h, m] = hhmm.split(':').map(Number);
  const RealDate = Date;
  const at = new RealDate();
  at.setHours(h!, m!, 0, 0);
  const offset = at.getTime() - RealDate.now();
  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...(args as [number]));
    }
    static override now(): number {
      return RealDate.now() + offset;
    }
  } as DateConstructor;

  type Sized = { width: number; height: number };
  const refs: { ref: WeakRef<Sized>; at: string }[] = [];
  /** where a canvas was made: the first few frames of the app's own code */
  const maker = () => (new Error().stack ?? '').split('\n').slice(3, 7).map((l) => /([\w.-]+\.js):(\d+):(\d+)/.exec(l)?.slice(1).join(':') ?? '').filter(Boolean).join(' ');
  const make = document.createElement.bind(document);
  document.createElement = ((tag: string, o?: ElementCreationOptions) => {
    const el = make(tag, o);
    if (tag.toLowerCase() === 'canvas') refs.push({ ref: new WeakRef(el as unknown as Sized), at: maker() });
    return el;
  }) as typeof document.createElement;
  const Off = globalThis.OffscreenCanvas;
  if (Off)
    globalThis.OffscreenCanvas = class extends Off {
      constructor(w: number, hh: number) {
        super(w, hh);
        refs.push({ ref: new WeakRef(this as Sized), at: maker() });
      }
    };

  let frames: number[] = [];
  let tasks: number[] = [];
  let loafs: unknown[] = [];
  let on = false;
  let prev = 0;
  new PerformanceObserver((l) => on && l.getEntries().forEach((e) => tasks.push(Math.round(e.duration)))).observe({ type: 'longtask' });
  try {
    new PerformanceObserver((l) => {
      if (!on) return;
      for (const e of l.getEntries() as unknown as Array<{ duration: number; scripts: Array<{ invoker: string; sourceFunctionName: string; sourceURL: string; sourceCharPosition: number; duration: number }> }>) {
        loafs.push({ ms: Math.round(e.duration), scripts: e.scripts.filter((c) => c.duration >= 5).map((c) => ({ invoker: c.invoker, fn: c.sourceFunctionName, url: c.sourceURL, pos: c.sourceCharPosition, ms: Math.round(c.duration) })) });
      }
    }).observe({ type: 'long-animation-frame' });
  } catch {
    /* no long animation frames here */
  }
  let take = 0;
  const tick = (mine: number) => {
    if (!on || mine !== take) return;
    const t = performance.now();
    frames.push(t - prev);
    prev = t;
    requestAnimationFrame(() => tick(mine));
  };
  (globalThis as unknown as { __perf: unknown }).__perf = {
    start() {
      frames = [];
      tasks = [];
      loafs = [];
      on = true;
      prev = performance.now();
      const mine = ++take;
      requestAnimationFrame(() => tick(mine));
    },
    stop() {
      on = false;
      return { frames, tasks, loafs };
    },
    canvases() {
      const live = refs.map((r) => ({ c: r.ref.deref()!, at: r.at })).filter((r) => r.c && r.c.width * r.c.height > 0);
      const px = live.reduce((n, r) => n + r.c.width * r.c.height, 0);
      const by = new Map<string, { n: number; px: number; size: string; at: string }>();
      for (const { c, at } of live) {
        const k = `${c.width}x${c.height} ${at}`;
        const e = by.get(k) ?? { n: 0, px: 0, size: `${c.width}x${c.height}`, at };
        e.n++;
        e.px += c.width * c.height;
        by.set(k, e);
      }
      const big = [...by.values()].sort((a, b) => b.px - a.px).slice(0, 12);
      return { count: live.length, mb: Math.round((px * 4) / 1e5) / 10, big };
    },
  };
}

interface Script { invoker: string; fn: string; url: string; pos: number; ms: number }
interface Recorded { frames: number[]; tasks: number[]; loafs: Array<{ ms: number; scripts: Script[] }> }
interface Perf { start(): void; stop(): Recorded; canvases(): { count: number; mb: number; big: Array<{ n: number; px: number; size: string; at: string }> } }
declare const __perf: Perf;

const maps = new Map<string, { c: SourceMapConsumer; lines: number[] } | null>();
async function where(url: string, line: number, column: number): Promise<string> {
  const file = basename(url || 'native');
  if (!maps.has(file)) {
    const at = join(resolve(opt.dist), 'assets', file);
    const code = await readFile(at, 'utf8').catch(() => '');
    const raw = await readFile(`${at}.map`, 'utf8').catch(() => '');
    const lines = [0];
    for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) lines.push(i + 1);
    maps.set(file, raw ? { c: new SourceMapConsumer(JSON.parse(raw)), lines } : null);
  }
  const m = maps.get(file);
  if (!m) return file;
  if (line < 0) {
    line = m.lines.filter((s) => s <= column).length - 1;
    column -= m.lines[line]!;
  }
  const o = m.c.originalPositionFor({ line: line + 1, column });
  return o.source ? `${o.source.replace(/^.*?src\//, '')}:${o.line} ${o.name ?? ''}`.trim() : file;
}

/** The GPU's busy share right now (macOS; the whole machine's), or -1. */
async function gpuBusy(): Promise<number> {
  const { stdout } = await run('ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator']).catch(() => ({ stdout: '' }));
  const m = /"Device Utilization %"=(\d+)/.exec(stdout);
  return m ? Number(m[1]) : -1;
}

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;
const r1 = (x: number) => Math.round(x * 10) / 10;

async function main(): Promise<void> {
  await new Promise<void>((r) => server.listen(Number(opt.port), '127.0.0.1', r));
  const dir = await mkdtemp(join(resolve(opt.profiles), 'chrome-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: !opt.headed, viewport: phone ? { width: 390, height: 844 } : { width: 1470, height: 752 }, deviceScaleFactor: phone ? 3 : 2, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  const rows: Record<string, unknown>[] = [];
  try {
    await ctx.addInitScript('globalThis.__name ??= (f) => f;');
    await ctx.addInitScript(inject, opt.at);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    const system = await ctx.browser()?.newBrowserCDPSession().catch(() => null);
    const cpuOf = async () => {
      const info = system ? await system.send('SystemInfo.getProcessInfo').catch(() => null) : null;
      const sum = (type: string) => (info?.processInfo ?? []).filter((p) => p.type === type).reduce((n, p) => n + p.cpuTime, 0);
      return { renderer: sum('renderer'), gpu: sum('GPU') };
    };

    const open = async (scenery: string) => {
      await page.goto(`${base}?dev&scenery=coast${opt.query}`);
      await page.waitForFunction(() => window.sprout !== undefined, undefined, { timeout: 60_000 });
      await page.evaluate(async (id) => {
        const s = window.sprout!;
        await s.ready();
        // the flag only offers a garden: the first visit puts it on view, and the state keeps it
        if (s.scenery().viewed !== id) await s.showScenery(id as never);
        s.flush();
        s.camera.autoFocus(false);
        await s.plantsReady();
        await s.camera.settle();
        await s.paintCache.settle();
      }, scenery);
    };

    /** The middle of the painting in the window, for real input. */
    const middle = () =>
      page.evaluate(() => {
        const r = document.querySelector('#garden')!.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
      });
    const drag = async () => {
      const at = await middle();
      for (const [dx, dy] of [[-110, -40], [110, 40], [90, 30], [-90, -30]]) {
        if (phone) await cdp.send('Input.synthesizeScrollGesture', { x: at.x - dx! / 2, y: at.y - dy! / 2, xDistance: dx!, yDistance: dy!, speed: 500, preventFling: true, gestureSourceType: 'touch' });
        else {
          await page.mouse.move(at.x, at.y);
          await page.mouse.down();
          await page.mouse.move(at.x + dx! * 2, at.y + dy! * 2, { steps: 24 });
          await page.mouse.up();
        }
      }
    };
    const pinch = async () => {
      const at = await middle();
      for (const scaleFactor of [2, 0.5]) {
        if (phone) await cdp.send('Input.synthesizePinchGesture', { ...at, scaleFactor, relativeSpeed: 400, gestureSourceType: 'touch' });
        else {
          await page.mouse.move(at.x, at.y);
          for (let i = 0; i < 20; i++) {
            await page.mouse.wheel(0, scaleFactor > 1 ? -30 : 30);
            await page.waitForTimeout(16);
          }
        }
      }
    };

    /** Record `act` and the `ms` after it. */
    const scenario = async (name: string, tags: Record<string, unknown>, ms: number, act: (p: Page) => Promise<unknown>) => {
      if (!only.has(name)) return;
      const load = r1(loadavg()[0]!);
      if (opt.profile) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
        await cdp.send('Profiler.start');
      }
      const before = await metrics(cdp);
      const cpu0 = await cpuOf();
      await page.evaluate(() => {
        window.sprout!.resetFrameStats();
        __perf.start();
      });
      await act(page);
      const gpu: number[] = [];
      for (const end = Date.now() + ms; Date.now() < end; ) {
        await page.waitForTimeout(Math.min(500, Math.max(1, end - Date.now())));
        gpu.push(await gpuBusy());
      }
      const { rec, drawn, patches, why } = await page.evaluate(() => {
        const s = window.sprout!.frameStats();
        return { rec: __perf.stop(), drawn: s.frames, patches: s.patches, why: Object.entries(s.why ?? {}).map(([k, n]) => `${k}:${n}`).join('+') || 'calm' };
      });
      const cpu1 = await cpuOf();
      const after = await metrics(cdp);
      const wall = after.Timestamp! - before.Timestamp!;
      const f = rec.frames.slice(1);
      const slow = [];
      for (const l of rec.loafs.filter((x) => x.ms > 33).sort((a, b) => b.ms - a.ms).slice(0, 4)) {
        const by = [];
        for (const s of l.scripts) by.push(`${s.invoker} ${s.ms}ms @${await where(s.url, -1, s.pos)}`);
        slow.push({ ms: l.ms, by });
      }
      const row = {
        ...tags, name, load, frames: f.length, drawn, patches, why,
        p50: r1(pct(f, 0.5)), p95: r1(pct(f, 0.95)), worst: r1(Math.max(...f)),
        over20: f.filter((x) => x > 20).length, over33: f.filter((x) => x > 33.4).length,
        busy: r1(((after.TaskDuration! - before.TaskDuration!) / wall) * 100),
        rendererCpu: r1(((cpu1.renderer - cpu0.renderer) / wall) * 100), gpuCpu: r1(((cpu1.gpu - cpu0.gpu) / wall) * 100), gpu: Math.round(pct(gpu, 0.5)),
        tasks: rec.tasks, slow,
        ...(opt.profile ? { top: await topFunctions(cdp) } : {}),
      };
      rows.push(row);
      const { slow: sl, top, tasks, ...flat } = row as typeof row & { top?: string[] };
      console.log(Object.entries(flat).map(([k, v]) => `${k}=${v}`).join(' ') + (tasks.length ? ` tasks=${tasks.join(',')}` : ''));
      for (const x of sl) console.log(`    ${x.ms} ms: ${x.by.join(' | ') || 'no script'}`);
      for (const x of top ?? []) console.log(`    ${x}`);
    };

    const quiet = async (ms = 1200) => {
      await page.evaluate(async () => {
        await window.sprout!.plantsReady();
        await window.sprout!.camera.settle();
      });
      await page.waitForTimeout(ms);
    };

    if (phone) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const list = opt.sceneries.split(',');
    const counts = opt.plants.split(',').map(Number);
    if (only.has('switch') && list.length === 1) list.push(list[0] === 'japanese-garden' ? 'oasis' : 'japanese-garden');
    for (const id of list) {
      await open(id);
      await page.waitForTimeout(2500);
      await page.evaluate(() => window.sprout!.paintCache.settle());
    }
    for (const scenery of opt.sceneries.split(',')) {
      let planted = 0;
      for (const plants of counts) {
        // twice: the first puts it on view, the second is the warm visit
        await open(scenery);
        await open(scenery);
        await page.evaluate((n) => window.sprout!.addPlants(n), plants - planted);
        planted = plants;
        await page.evaluate(() => {
          window.sprout!.fauna.step(120);
          window.sprout!.flush();
        });
        // a plant out of the view never ends its first fade, and the garden is then never calm (devlog 336)
        await page.evaluate(() => window.sprout!.plants.settle());
        await quiet(2500);
        const tags = { scenery, plants };
        await scenario('idle', tags, 4000, async () => {});
        if (only.has('fly')) {
          await page.evaluate(() => {
            const f = window.sprout!.fauna;
            f.clear();
            f.step(1);
            f.spawn('butterfly', 1);
          });
          await quiet(1000);
          await scenario('fly', tags, 4000, async () => {});
        }
        await scenario('zoom', tags, 4500, (p) => p.evaluate(() => window.sprout!.camera.zoomTo(2.5, window.sprout!.camera.toClient({ x: 1000, y: 700 }), { animate: true })));
        if (only.has('zoom')) console.log(`    creature pieces over 8 ms so far: ${(await page.evaluate(() => window.sprout!.fauna.art().slow.slice(0, 8).map((x) => `${x.piece} ${Math.round(x.ms)}`))).join(', ') || 'none'}`);
        if (only.has('pan') || only.has('out')) {
          if (!only.has('zoom')) await page.evaluate(() => window.sprout!.camera.zoomTo(2.5, window.sprout!.camera.toClient({ x: 1000, y: 700 }), { animate: false }));
          await quiet(500);
        }
        await scenario('pan', tags, 3000, (p) =>
          p.evaluate(() => {
            const { pose } = window.sprout!.camera.state();
            window.sprout!.camera.glideTo({ ...pose, x: pose.x - 300, y: pose.y - 60 }, { animate: true });
          }));
        await scenario('out', tags, 2500, (p) => p.evaluate(() => window.sprout!.camera.overview({ animate: true })));
        await page.evaluate(() => window.sprout!.camera.overview({ animate: false }));
        await quiet(500);
        await scenario('arrive', tags, 1500, (p) =>
          p.evaluate(async () => {
            const f = window.sprout!.fauna;
            for (const kind of f.roster().kinds) {
              f.spawn(kind);
              await new Promise((r) => setTimeout(r, 400));
            }
          }));
        if (only.has('drag') || only.has('pinch')) {
          await page.evaluate(() => window.sprout!.camera.zoomTo(1.6, undefined, { animate: false }));
          await quiet(800);
          await scenario('drag', tags, 500, drag);
          await page.evaluate(() => window.sprout!.camera.overview({ animate: false }));
          await quiet(800);
          await scenario('pinch', tags, 500, pinch);
          await page.evaluate(() => window.sprout!.camera.overview({ animate: false }));
        }
        if (only.has('focus') || only.has('break')) {
          await page.evaluate(() => {
            window.sprout!.camera.autoFocus(true);
            window.sprout!.start(50);
          });
          // the glide to the seedling, and the controls faded out
          await quiet(7000);
          await scenario('focus', tags, 5000, async () => {});
          if (only.has('break')) {
            await page.evaluate(() => void window.sprout!.toBreak());
            await quiet(9000);
            await scenario('break', tags, 5000, async () => {});
          }
          await page.evaluate(() => {
            window.sprout!.cancel();
            window.sprout!.camera.autoFocus(false);
            window.sprout!.camera.overview({ animate: false });
          });
          await quiet(1500);
        }
        if (only.has('grow')) {
          await page.evaluate(() => window.sprout!.start(25));
          await quiet(1000);
          await scenario('grow', tags, 4000, async (p) => p.evaluate(() => window.sprout!.setSpeed(20)));
          await page.evaluate(() => {
            window.sprout!.setSpeed(1);
            window.sprout!.cancel();
          });
          await quiet(1500);
        }
        if (only.has('phase')) {
          // from just before the evening blend, a minute a second, through the sunset into the night
          await page.evaluate(() => void window.sprout!.advanceTo('16:00'));
          await quiet(1500);
          await scenario('phase', tags, 6000, async (p) => p.evaluate(() => window.sprout!.setSpeed(1200)));
          await page.evaluate(() => window.sprout!.setSpeed(1));
          await quiet(500);
        }
        if (opt.memory && plants === counts[counts.length - 1]) {
          const mem = async () => {
            for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
            const m = await metrics(cdp);
            return { heapMb: r1(m.JSHeapUsedSize! / 1e6), ...(await page.evaluate(() => __perf.canvases())) };
          };
          const at0 = await mem();
          for (let i = 0; i < 3; i++) {
            await page.evaluate(async () => {
              const s = window.sprout!;
              s.fauna.step(60);
              s.setSpeed(60);
              await new Promise((r) => setTimeout(r, 2500));
              s.setSpeed(1);
              s.camera.zoomTo(2.5, s.camera.toClient({ x: 1000, y: 700 }), { animate: false });
              await s.camera.settle();
              s.camera.overview({ animate: false });
              await s.camera.settle();
              await s.paintCache.settle();
            });
          }
          const at3 = await mem();
          rows.push({ ...tags, name: 'memory', at0, at3 });
          console.log(`scenery=${scenery} plants=${plants} name=memory canvases ${at0.count} → ${at3.count}, ${at0.mb} → ${at3.mb} MB, heap ${at0.heapMb} → ${at3.heapMb} MB`);
          for (const c of at3.big) {
            const at = [];
            for (const f of c.at.split(' ')) {
              const [file, line, col] = f.split(':');
              at.push(await where(file!, Number(line) - 1, Number(col) - 1));
            }
            console.log(`    ${r1((c.px * 4) / 1e6)} MB ${c.size} x${c.n} ${at.join(' < ')}`);
          }
        }
        const other = list.find((s) => s !== scenery)!;
        await scenario('switch', tags, 2500, (p) => p.evaluate((id) => window.sprout!.showScenery(id as never), other));
        await page.evaluate((id) => window.sprout!.showScenery(id as never), scenery);
        await page.evaluate(() => window.sprout!.flush());
      }
    }
  } finally {
    await ctx.close();
    server.close();
    await rm(dir, { recursive: true, force: true });
    if (opt.json) await writeFile(opt.json, JSON.stringify(rows, null, 1));
  }
}

async function metrics(cdp: CDPSession): Promise<Record<string, number>> {
  const { metrics: m } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(m.map((x) => [x.name, x.value]));
}

/** The main thread's largest self times in the profile just recorded, as a share of the wall time. */
async function topFunctions(cdp: CDPSession): Promise<string[]> {
  const { profile } = await cdp.send('Profiler.stop');
  const node = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map<string, number>();
  const total = profile.endTime - profile.startTime;
  for (let i = 0; i < (profile.samples ?? []).length; i++) {
    const f = node.get(profile.samples![i]!)!.callFrame;
    const key = `${f.functionName || '(anon)'}|${f.url}|${f.lineNumber}|${f.columnNumber}`;
    self.set(key, (self.get(key) ?? 0) + (profile.timeDeltas?.[i] ?? 0));
  }
  const out: string[] = [];
  for (const [key, us] of [...self].filter(([k]) => !/^\((idle|program)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 14)) {
    const [fn, url, line, col] = key.split('|');
    out.push(`${((us / total) * 100).toFixed(2)}% ${fn} ${url ? await where(url, Number(line), Number(col)) : ''}`);
  }
  return out;
}

await main();
