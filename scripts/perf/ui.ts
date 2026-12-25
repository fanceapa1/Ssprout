/**
 * How fast the page around the garden answers, in the installed Google Chrome (docs/systems/performance.md).
 *
 *   npx vite build --sourcemap && npx vite preview --port 4414 --strictPort
 *   npx tsx scripts/perf/ui.ts --url http://127.0.0.1:4414/Ssprout/ --dist dist
 *
 * A fresh profile, a first visit that fills the garden, the calendar and the paint cache and tries every
 * interaction once (the GPU compiles its shaders then), a restart of the browser, then the warm visit
 * people make every day, driven by real mouse, wheel, touch and keyboard input. Per interaction: the slowest event to
 * its next paint, the frames, long tasks, layouts, style passes and script time.
 * Options: --profile desktop,phone (1470×752 · 390×844 at a 4× slower CPU), --only <regex> (steps),
 * --cold (no rehearsal: the shaders compile while it measures), --scenery, --plants, --at HH:MM, --trace (forced layouts with their callers, paint and raster time),
 * --dist <dir> (source positions from the build's maps), --shots <dir>, --profiles <dir>, --json <file>.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import { SourceMapConsumer } from 'source-map-js';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:4414/Ssprout/' },
    profile: { type: 'string', default: 'desktop,phone' },
    only: { type: 'string' },
    scenery: { type: 'string', default: 'japanese-garden' },
    plants: { type: 'string', default: '15' },
    at: { type: 'string', default: '14:00' },
    trace: { type: 'boolean', default: false },
    cold: { type: 'boolean', default: false },
    profiles: { type: 'string', default: tmpdir() },
    dist: { type: 'string' },
    shots: { type: 'string' },
    json: { type: 'string' },
  },
});

interface Script {
  invoker: string;
  fn: string;
  url: string;
  pos: number;
  ms: number;
  forced: number;
  at?: string;
}
interface Reading {
  step: string;
  /** slowest input event of the step to its next paint, ms (under 16: reported as 16) */
  inp: number;
  event: string;
  worst: number;
  p95: number;
  over33: number;
  frames: number;
  longTasks: number[];
  layouts: number;
  styles: number;
  layoutMs: number;
  styleMs: number;
  scriptMs: number;
  taskMs: number;
  /** scripts of the long animation frames, longest first */
  scripts: Script[];
  trace?: Trace;
}
interface Trace {
  forced: Array<{ what: string; ms: number; n: number; at: string }>;
  paintMs: number;
  rasterMs: number;
  /** the longest single pieces of work on any thread (the GPU process, the compositor, workers), over 20 ms */
  longest: Array<{ what: string; ms: number; at: number }>;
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

async function open(page: Page): Promise<void> {
  await page.goto(`${values.url}?dev&scenery=${values.scenery}`, { timeout: 60_000 });
  await page.waitForFunction(() => window.sprout !== undefined, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.sprout!.ready());
}

/** First visit: a lived-in garden and calendar, every plate and thumbnail painted and stored. */
async function prime(page: Page): Promise<void> {
  await open(page);
  await page.evaluate(async (n) => {
    const s = window.sprout!;
    s.seed(7);
    s.addPlants(n);
    const day = new Date().toISOString().slice(0, 10);
    s.schedule.fillHistory(35, 7);
    s.schedule.add({ name: 'Kanji review', date: day, time: '18:30', lengthMinutes: 50, repeat: 'daily' });
    s.schedule.add({ name: 'Biology, chapter 4', date: day, time: '20:00', lengthMinutes: null, repeat: 'weekly' });
    await s.plantsReady();
    await s.ui.panelReady();
    await Promise.race([s.ui.gardenThumbsReady(), new Promise((r) => setTimeout(r, 40_000))]);
    await s.paintCache.settle();
    s.flush();
  }, Number(values.plants));
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.sprout!.paintCache.settle());
}

const maps = new Map<string, { consumer: SourceMapConsumer; code: string } | null>();
async function where(url: string, pos: { offset: number } | { line: number; column: number }): Promise<string> {
  const file = url ? basename(new URL(url).pathname) : '';
  if (!values.dist || !file) return file;
  if (!maps.has(file)) {
    try {
      const raw = JSON.parse(await readFile(join(values.dist, 'assets', `${file}.map`), 'utf8'));
      maps.set(file, { consumer: new SourceMapConsumer(raw), code: await readFile(join(values.dist, 'assets', file), 'utf8') });
    } catch {
      maps.set(file, null);
    }
  }
  const m = maps.get(file);
  if (!m) return file;
  let at = pos as { line: number; column: number };
  if ('offset' in pos) {
    if (pos.offset < 0) return file;
    const before = m.code.slice(0, pos.offset);
    at = { line: before.split('\n').length, column: pos.offset - before.lastIndexOf('\n') - 1 };
  }
  const o = m.consumer.originalPositionFor(at);
  return o.source ? `${o.source.replace(/^.*?src\//, 'src/')}:${o.line}` : file;
}

interface PageRecord {
  frames: number[];
  events: Array<{ type: string; ms: number }>;
  long: number[];
  scripts: Script[];
}

/** Installed in the page once: `start()` clears and records, `stop()` hands the readings back. */
function recorder(): void {
  type Loaf = PerformanceEntry & { scripts: Array<{ invoker: string; sourceFunctionName: string; sourceURL: string; sourceCharPosition: number; duration: number; forcedStyleAndLayoutDuration: number }> };
  let rec: PageRecord | null = null;
  const on = (type: string, fn: (e: PerformanceEntry) => void, extra = {}) => {
    const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => rec && fn(e)));
    po.observe({ type, ...extra } as PerformanceObserverInit);
    return () => po.takeRecords().forEach((e) => rec && fn(e));
  };
  let t0 = 0;
  const flush = [
    on('event', (e) => e.startTime >= t0 && rec!.events.push({ type: e.name, ms: Math.round(e.duration) }), { durationThreshold: 16 }),
    on('longtask', (e) => e.startTime >= t0 && rec!.long.push(Math.round(e.duration))),
    on('long-animation-frame', (e) => {
      if (e.startTime < t0) return;
      for (const s of (e as Loaf).scripts)
        if (s.duration >= 5) rec!.scripts.push({ invoker: s.invoker, fn: s.sourceFunctionName, url: s.sourceURL, pos: s.sourceCharPosition, ms: Math.round(s.duration), forced: Math.round(s.forcedStyleAndLayoutDuration) });
    }),
  ];
  Object.assign(globalThis, {
    __rec: {
      start(frames: boolean) {
        rec = { frames: [], events: [], long: [], scripts: [] };
        t0 = performance.now();
        const mine = rec;
        let prev = t0;
        const tick = () => {
          if (rec !== mine) return;
          const t = performance.now();
          mine.frames.push(t - prev);
          prev = t;
          requestAnimationFrame(tick);
        };
        if (frames) requestAnimationFrame(tick);
      },
      stop() {
        for (const f of flush) f();
        const out = rec;
        rec = null;
        return out;
      },
    },
  });
}

interface TraceEvent {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  tid: number;
  pid: number;
  args?: { beginData?: { stackTrace?: Frame[] }; data?: { stackTrace?: Frame[] }; name?: string };
}
interface Frame {
  functionName: string;
  url: string;
  lineNumber: number;
  columnNumber: number;
}

async function readTrace(events: TraceEvent[]): Promise<Trace> {
  const sum = (name: string) => events.filter((e) => e.name === name).reduce((s, e) => s + (e.dur ?? 0), 0) / 1000;
  const threads = new Map(events.filter((e) => e.name === 'thread_name').map((e) => [`${e.pid}:${e.tid}`, e.args?.name ?? '']));
  const t0 = events.reduce((min, e) => (e.ph === 'X' && e.ts < min ? e.ts : min), Infinity);
  const forced = new Map<string, { what: string; ms: number; n: number; at: string }>();
  for (const e of events) {
    if (e.name !== 'Layout' && e.name !== 'UpdateLayoutTree') continue;
    // a stack means a script asked for it: a forced pass
    const stack = e.args?.beginData?.stackTrace ?? e.args?.data?.stackTrace;
    if (!stack?.length || !e.dur) continue;
    const top = await Promise.all(stack.slice(0, 3).map((f) => where(f.url, { line: f.lineNumber, column: Math.max(0, f.columnNumber - 1) })));
    const key = `${e.name} ${top.join(' < ')}`;
    const f = forced.get(key) ?? { what: e.name === 'Layout' ? 'layout' : 'style', ms: 0, n: 0, at: top.join(' < ') };
    f.ms += e.dur / 1000;
    f.n++;
    forced.set(key, f);
  }
  return {
    forced: [...forced.values()].sort((a, b) => b.ms - a.ms).slice(0, 6).map((f) => ({ ...f, ms: round(f.ms) })),
    paintMs: round(sum('Paint') + sum('PrePaint') + sum('Layerize') + sum('Commit')),
    rasterMs: round(sum('RasterTask')),
    longest: events
      .filter((e) => e.ph === 'X' && (e.dur ?? 0) > 20_000 && !/RunTask|FunctionCall|HandlePostMessage/.test(e.name))
      .sort((a, b) => b.dur! - a.dur!)
      .slice(0, 8)
      .map((e) => ({ what: `${threads.get(`${e.pid}:${e.tid}`) ?? e.tid} ${e.name}`, ms: round(e.dur! / 1000), at: round((e.ts - t0) / 1000) })),
  };
}

const round = (v: number) => Math.round(v * 10) / 10;
const HOVER = /^(pointer|mouse)(over|enter|out|leave)$/;

type Metrics = Record<string, number>;
const metrics = async (cdp: CDPSession): Promise<Metrics> => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

class Bench {
  readonly out: Reading[] = [];
  constructor(
    readonly page: Page,
    readonly cdp: CDPSession,
    readonly phone: boolean,
    readonly name: string,
    /** the first try of everything: nothing is recorded and nothing waits long */
    readonly rehearsal = false,
  ) {}

  wants(step: string): boolean {
    return !values.only || new RegExp(values.only).test(step);
  }

  /** Do `act` with real input, record it and what follows for `after` ms. */
  async step(name: string, act: () => Promise<unknown>, after = 700, o: { frames?: boolean; shot?: boolean } = {}): Promise<void> {
    const failed = (err: Error) => console.error(`${this.name}${this.rehearsal ? ' (rehearsal)' : ''}: ${name}: ${err.message.split('\n')[0]}`);
    if (this.rehearsal || !this.wants(name)) {
      await act().catch(failed);
      await this.page.waitForTimeout(this.rehearsal ? Math.min(after, 500) : Math.min(after, 1200));
      return;
    }
    const events: TraceEvent[] = [];
    const collect = (e: { value: unknown[] }) => events.push(...(e.value as TraceEvent[]));
    if (values.trace) {
      this.cdp.on('Tracing.dataCollected', collect);
      await this.cdp.send('Tracing.start', {
        transferMode: 'ReportEvents',
        traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.stack', 'cc', 'viz', 'gpu', 'skia.gpu', 'gpu.dawn', 'gpu.graphite', 'disabled-by-default-skia.gpu', 'disabled-by-default-gpu.service', 'disabled-by-default-gpu.graphite.dawn'] },
      });
    }
    await this.page.evaluate((frames) => (globalThis as unknown as { __rec: { start(f: boolean): void } }).__rec.start(frames), o.frames ?? true);
    const a = await metrics(this.cdp);
    // one step that cannot be done does not end the run
    await act().catch(failed);
    await this.page.waitForTimeout(after);
    const b = await metrics(this.cdp);
    const rec = await this.page.evaluate(() => (globalThis as unknown as { __rec: { stop(): PageRecord } }).__rec.stop());
    let trace: Trace | undefined;
    if (values.trace) {
      const done = new Promise<void>((r) => this.cdp.once('Tracing.tracingComplete', () => r()));
      await this.cdp.send('Tracing.end');
      await done;
      this.cdp.off('Tracing.dataCollected', collect);
      trace = await readTrace(events);
    }
    const hover = name.startsWith('hover');
    const slow = rec.events.filter((e) => hover || !HOVER.test(e.type)).sort((x, y) => y.ms - x.ms)[0];
    const f = [...rec.frames.slice(1)].sort((x, y) => x - y);
    const d = (k: string) => (b[k] ?? 0) - (a[k] ?? 0);
    const scripts = rec.scripts.sort((x, y) => y.ms - x.ms).slice(0, 5);
    for (const s of scripts) s.at = await where(s.url, { offset: s.pos });
    this.out.push({
      step: name,
      inp: slow?.ms ?? 16,
      event: slow?.type ?? '',
      worst: Math.round(f.at(-1) ?? 0),
      p95: round(f[Math.floor(f.length * 0.95)] ?? 0),
      over33: f.filter((x) => x > 33.4).length,
      frames: f.length,
      longTasks: rec.long,
      layouts: d('LayoutCount'),
      styles: d('RecalcStyleCount'),
      layoutMs: round(d('LayoutDuration') * 1000),
      styleMs: round(d('RecalcStyleDuration') * 1000),
      scriptMs: round(d('ScriptDuration') * 1000),
      taskMs: round(d('TaskDuration') * 1000),
      scripts,
      trace,
    });
    if (o.shot) await this.shot(name);
  }

  async shot(name: string): Promise<void> {
    if (!values.shots || this.rehearsal) return;
    await mkdir(values.shots, { recursive: true });
    const path = join(values.shots, `${this.name}-${name.replace(/\W+/g, '-')}.png`);
    await this.page.screenshot({ path, timeout: 30_000 }).catch((err: Error) => console.error(`${this.name}: no picture of ${name}: ${err.message.split('\n')[0]}`));
  }

  async center(selector: string): Promise<{ x: number; y: number }> {
    const el = this.page.locator(selector).filter({ visible: true }).first();
    await el.scrollIntoViewIfNeeded();
    const b = (await el.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }

  async press(selector: string): Promise<void> {
    const c = await this.center(selector);
    if (this.phone) await this.page.touchscreen.tap(c.x, c.y);
    else {
      await this.page.mouse.move(c.x, c.y, { steps: 4 });
      await this.page.mouse.down();
      await this.page.mouse.up();
    }
  }

  /** The pointer passes over each match in turn, like an eye down a list. */
  async sweep(selector: string, max = 6): Promise<void> {
    const boxes = (await Promise.all((await this.page.locator(selector).filter({ visible: true }).all()).slice(0, max).map((l) => l.boundingBox()))).filter((b) => b !== null);
    for (const b of boxes) {
      await this.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
      await this.page.waitForTimeout(120);
    }
  }

  /** Scroll by `dy` px: wheel notches on a desktop, a finger on a phone. */
  async scroll(dy: number, at?: { x: number; y: number }): Promise<void> {
    const v = this.page.viewportSize()!;
    const p = at ?? { x: Math.round(v.width / 2), y: Math.round(v.height / 2) };
    if (this.phone) {
      await this.cdp.send('Input.synthesizeScrollGesture', { ...p, yDistance: -dy, speed: 1600, gestureSourceType: 'touch' });
      return;
    }
    await this.page.mouse.move(p.x, p.y);
    for (let left = Math.abs(dy); left > 0; left -= 60) {
      await this.page.mouse.wheel(0, Math.sign(dy) * Math.min(60, left));
      await this.page.waitForTimeout(12);
    }
  }
}

const PANEL = 'section[data-panel-id]:not([hidden])';
const CLOSE = `${PANEL} .shell-close`;
const PLANT = '.start-plant[data-locked="false"][data-full="false"]';

async function scenario(b: Bench): Promise<void> {
  const { page, phone } = b;
  const nav = (id: string) => `[data-ui="nav"] [data-panel="${id}"]`;
  /** a phone page has no close button: the garden's own tab leads back */
  const close = () => (phone ? b.press(nav('garden')) : b.press(CLOSE));
  const idle = async (name: string, ms = 3000) => {
    // the garden held still: what is left is the page's own
    if (b.rehearsal) return;
    await page.evaluate(() => window.sprout!.freeze());
    await page.waitForTimeout(1500);
    await b.step(name, async () => {}, ms, { frames: false });
    await page.evaluate(() => window.sprout!.unfreeze());
  };

  await b.shot('top');
  await idle('idle');
  await b.step('garden alone', async () => {}, 2000);
  if (!phone) {
    await b.step('zoom with the wheel', () => b.scroll(-300), 900);
    await b.step('zoom out with the wheel', () => b.scroll(900), 900);
    await b.step('hover the bar', () => b.sweep('[data-ui="nav"] button'));
    await b.step('hover garden plants', async () => {
      const v = page.viewportSize()!;
      for (let i = 0; i < 40; i++) {
        await page.mouse.move(v.width * (0.2 + i * 0.015), v.height * (0.55 + 0.2 * Math.sin(i / 3)));
        await page.waitForTimeout(16);
      }
    });
  }

  // ── the start panel ──
  await b.step('open planting', () => b.press('[data-ui="timer"] [data-act="start"]'), 1400, { shot: true });
  await b.press(`${PANEL} .task-input`);
  await page.waitForTimeout(500);
  await b.step('type task', () => page.keyboard.type('Biology notes', { delay: 70 }));
  if (!phone) await b.step('hover plan cards', () => b.sweep(`${PANEL} .start-plan`));
  await b.step('choose time', () => b.press(`${PANEL} button[data-minutes="50"]`));
  await b.step('choose plan', () => b.press(`${PANEL} .start-plan:nth-child(2)`));
  await b.step('change time (keys)', async () => {
    await page.locator(`${PANEL} input.duration`).focus();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(110);
    }
  });
  // on a phone the plants are the next page
  if (phone) await b.step('to the plants', () => b.press(`${PANEL} .shell-foot .btn-main`));
  await b.step('scroll sheet', () => b.scroll(1400), 700, { shot: true });
  if (!phone) await b.step('hover plant cards', () => b.sweep(`${PANEL} ${PLANT}`, 5));
  await b.step('choose plant', () => b.press(`${PANEL} ${PLANT}`));
  await b.step('close planting', () => (phone ? b.press(CLOSE) : page.keyboard.press('Escape')), 1100);

  // ── the other panels ──
  await b.step('open more', () => b.press(nav('more')), 1200, { shot: true });
  if (!phone) await b.step('hover rows', () => b.sweep('.more-list .list-row'), 700);
  for (const tool of ['tips', 'pressed', 'data']) {
    await b.step(`open ${tool}`, () => b.press(`${PANEL} [data-more="${tool}"]`), 1200, { shot: tool !== 'data' });
    await b.step(`close ${tool}`, () => b.press(`${PANEL} [data-act="back"]`), 800);
  }
  if (phone) {
    await b.step('open soundscape', () => b.press(`${PANEL} [data-more="sound"]`), 1200, { shot: true });
    await b.press(`${PANEL} [data-act="back"]`);
  } else {
    await b.step('close more', close, 800);
    await b.step('open soundscape', () => b.press(nav('sound')), 1200, { shot: true });
    await b.step('open progress', () => b.press(nav('progress')), 1200, { shot: true });
    await b.step('open gardens', () => b.press('[data-ui="garden-name"]'), 1200);
    await b.step('hover garden cards', () => b.sweep('.garden-card'), 700, { shot: true });
  }

  // ── the calendar ──
  await b.step('open calendar', () => b.press(nav('calendar')), 1200);
  await b.shot('calendar day');
  await b.step('calendar week', () => b.press('.cal-tab[data-view="week"]'), 900, { shot: true });
  if (!phone) await b.step('hover calendar blocks', () => b.sweep('.cal-block'));
  await b.step('calendar next week', () => b.press('.cal-nav [data-act="next"]'));
  await b.step('calendar month', () => b.press('.cal-tab[data-view="month"]'), 900, { shot: true });
  await b.step('calendar day', () => b.press('.cal-tab[data-view="day"]'), 900);
  await b.step('open schedule', () => b.press('.cal-add'), 1200, { shot: true });
  await b.step('close schedule', () => b.press(`${PANEL} [data-act="back"]`), 800);
  await close();

  // ── a plant's card, on the garden ──
  await page.waitForTimeout(500);
  const plant = await page.evaluate(() => {
    const s = window.sprout!;
    const card = document.querySelector('#garden')!.getBoundingClientRect();
    for (const p of s.state().plants) {
      const r = s.plants.bounds(p.id);
      if (!r) continue;
      for (const fy of [0.5, 0.7, 0.85]) {
        const w = { x: r.x + r.w / 2, y: r.y + r.h * fy };
        const c = s.camera.toClient(w);
        if (c.x < 20 || c.x > card.right - 20 || c.y < 90 || c.y > card.bottom - 120) continue;
        if (s.plants.hitTest(w)?.id === p.id) return c;
      }
    }
    return null;
  });
  if (plant) {
    await b.step('open plant card', () => (phone ? page.touchscreen.tap(plant.x, plant.y) : page.mouse.click(plant.x, plant.y)), 1800, { shot: true });
    await b.step('close plant card', () => (phone ? b.press('[data-ui="plant-card"] .btn-icon') : page.keyboard.press('Escape')), 1200);
    await page.evaluate(() => window.sprout!.camera.overview({ animate: false }));
    await page.waitForTimeout(800);
  }

  // ── a session: placement, Begin, the tick ──
  await b.press('[data-ui="timer"] [data-act="start"]');
  await page.waitForTimeout(1200);
  if (phone) await b.press(`${PANEL} .shell-foot .btn-main`);
  await b.press(`${PANEL} ${PLANT}`);
  await b.step('choose a spot', () => b.press(`${PANEL} .shell-foot .btn-main`), 900);
  await b.step('pick a marker', () => b.press('button.marker[data-occupied="false"]'));
  await b.step('begin', () => b.press('[data-ui="placement"] .begin'), 2500);
  await idle('session tick', 5000);
  await b.step('session tick, garden live', async () => {}, 4000);
  await b.shot('session');
  // the controls have faded: a finger's first tap only brings them back
  if (phone) await b.step('wake the controls', () => b.press('[data-ui="timer"]'));
  await b.step('pause', () => b.press('[data-ui="timer"] [data-act="pause"]'));
  await b.step('resume', () => b.press('[data-ui="timer"] [data-act="resume"]'));

  // ── the window ──
  if (!phone) {
    await b.step('resize', async () => {
      for (const w of [1440, 1400, 1350, 1300, 1250, 1300, 1380, 1470]) {
        await page.setViewportSize({ width: w, height: 752 });
        await page.waitForTimeout(60);
      }
    }, 1500);
  }
}

async function run(profile: string): Promise<Reading[]> {
  const phone = profile === 'phone';
  const dir = await mkdtemp(join(resolve(values.profiles), 'chrome-'));
  let ctx: BrowserContext | null = null;
  const launch = async (saved?: string): Promise<Page> => {
    ctx = await chromium.launchPersistentContext(dir, {
      channel: 'chrome',
      headless: true,
      viewport: phone ? { width: 390, height: 844 } : { width: 1470, height: 752 },
      deviceScaleFactor: phone ? 3 : 2,
      isMobile: phone,
      hasTouch: phone,
      serviceWorkers: 'block',
    });
    // tsx names inner functions with esbuild's __name helper, which the page does not have
    await ctx.addInitScript('globalThis.__name ??= (f) => f;');
    await ctx.addInitScript(openAt, values.at);
    await ctx.addInitScript(recorder);
    // the garden as the first visit left it, not as the rehearsal did
    if (saved) await ctx.addInitScript((s) => Object.entries(JSON.parse(s) as Record<string, string>).forEach(([k, v]) => localStorage.setItem(k, v)), saved);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    page.setDefaultTimeout(8000);
    return page;
  };
  const visit = async (page: Page, rehearsal: boolean): Promise<Reading[]> => {
    await open(page);
    const cdp = await ctx!.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (phone && !rehearsal) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(async () => {
      const s = window.sprout!;
      await s.plantsReady();
      await s.camera.settle();
      await s.ui.panelReady();
      await s.paintCache.settle();
    });
    await page.waitForTimeout(rehearsal ? 1500 : 4000);
    const bench = new Bench(page, cdp, phone, profile, rehearsal);
    try {
      await scenario(bench);
    } catch (err) {
      console.error(`${profile}: stopped early`, err);
      await bench.shot('stopped');
    }
    return bench.out;
  };
  try {
    let page = await launch();
    await prime(page);
    const saved = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    if (!values.cold) {
      await visit(page, true);
      await ctx!.close();
      page = await launch(saved);
    }
    return await visit(page, false);
  } finally {
    await (ctx as BrowserContext | null)?.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const results: Record<string, Reading[]> = {};
for (const p of values.profile!.split(',')) {
  const rows = (results[p] = await run(p));
  console.log(`\n${p}`);
  console.log(`${'step'.padEnd(28)}  inp  worst  p95  >33  layouts     styles      script   task  long tasks`);
  for (const r of rows) {
    console.log(
      `${r.step.padEnd(28)} ${String(r.inp).padStart(4)} ${String(r.worst).padStart(6)} ${String(r.p95).padStart(5)} ${String(r.over33).padStart(3)}  ${`${r.layouts}/${r.layoutMs}ms`.padEnd(11)} ${`${r.styles}/${r.styleMs}ms`.padEnd(11)} ${String(r.scriptMs).padStart(6)} ${String(r.taskMs).padStart(6)}  ${r.longTasks.join(' ')}`,
    );
    for (const s of r.scripts.filter((x) => x.ms >= 12)) console.log(`      ${s.ms} ms (forced ${s.forced}) ${s.invoker} ${s.fn} ${s.at ?? ''}`);
    if (r.trace) {
      console.log(`      paint ${r.trace.paintMs} ms, raster ${r.trace.rasterMs} ms`);
      for (const w of r.trace.longest) console.log(`      ${w.what} ${w.ms} ms at ${w.at}`);
      for (const f of r.trace.forced) console.log(`      forced ${f.what} ×${f.n} ${f.ms} ms  ${f.at}`);
    }
  }
}
if (values.json) await writeFile(values.json, JSON.stringify(results, null, 1));
