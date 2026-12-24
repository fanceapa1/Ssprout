/**
 * How far everything in the garden moves from one drawn frame to the next, in device px
 * (docs/systems/performance.md › Is half rate smooth enough). Build with names kept:
 *
 *   npx vite build --minify false --outDir <dir>
 *   npx tsx scripts/perf/motion.ts --dist <dir> --sceneries japanese-garden,coast --zooms 1,2.5
 *
 * The page's frames are pumped by hand at 60 a second. Every `drawImage` is matched with the nearest one of
 * the same picture in the frame drawn before it; the largest move of its corners is its step (a jump of
 * over 60 px is another mark, a "swap"). Per garden, hour and zoom
 * it prints the steps of what moved at half rate (the frame between was skipped, or drew only parts of
 * the stage without it), largest first.
 * Options: --hours 14:00,22:00 · --plants 40 · --seconds 20 · --creatures (each kind alone, the rest
 * muted) · --min 0.3 (px) · --shots <dir> (the frames round the largest step) · --profiles <dir> · --port.
 */
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const { values: opt } = parseArgs({
  options: {
    dist: { type: 'string', default: 'dist' },
    port: { type: 'string', default: '4422' },
    sceneries: { type: 'string', default: 'japanese-garden,coast' },
    hours: { type: 'string', default: '14:00,22:00' },
    zooms: { type: 'string', default: '1,2.5' },
    plants: { type: 'string', default: '40' },
    seconds: { type: 'string', default: '20' },
    creatures: { type: 'boolean', default: false },
    min: { type: 'string', default: '0.3' },
    shots: { type: 'string' },
    profiles: { type: 'string', default: tmpdir() },
  },
});

const base = `http://127.0.0.1:${opt.port}/Ssprout/`;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', base).pathname).replace(/^\/Ssprout\/?/, '') || 'index.html';
  readFile(join(resolve(opt.dist), path)).then(
    (body) => res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body),
    () => res.writeHead(404).end(),
  );
});

interface Row { name: string; n: number; over: number; max: number; p95: number; alpha: number; size: number; swaps: number; at: number; where: { x: number; y: number } }
interface Take { drawn: number; patches: number; pumped: number; half: number; rows: Row[] }
interface Motion { take(seconds: number): Promise<Take>; strip(frames: number): Promise<string[]>; release(): void }
declare const __motion: Motion;

function inject(): void {
  const real = globalThis.requestAnimationFrame.bind(globalThis);
  let manual = false;
  let ts = 0;
  let id = 1e6;
  const queue = new Map<number, FrameRequestCallback>();
  globalThis.requestAnimationFrame = (cb) => {
    const mine = ++id;
    if (manual) queue.set(mine, cb);
    else real((t) => (manual ? queue.set(mine, cb) : cb(t)));
    return mine;
  };
  globalThis.cancelAnimationFrame = (n) => void queue.delete(n);

  type Draw = { quad: number[]; alpha: number; w: number };
  let now: Map<string, Draw[]> | null = null;
  const ids = new WeakMap<object, number>();
  let nextId = 0;
  const owner = () =>
    (new Error().stack ?? '')
      .split('\n')
      .slice(3, 11)
      .map((l) => /at (?:Object\.|Array\.|new )?([\w$.]+) \(/.exec(l)?.[1] ?? '')
      .filter((n) => n && !/^(drawLayer|guard|composite|frame|loop|drawEntities|drawSprite|drawCrop|cx\.|Set\.|Array)/.test(n))
      .slice(0, 3)
      .join(' < ');
  for (const C of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    const draw = C.prototype.drawImage as (...a: unknown[]) => void;
    (C.prototype as unknown as { drawImage: unknown }).drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (now) {
        const img = a[0] as { width: number; height: number };
        const n = a.length;
        const [x, y, w, h] = (n >= 9 ? a.slice(5, 9) : n >= 5 ? a.slice(1, 5) : [a[1], a[2], img.width, img.height]) as number[];
        const m = this.getTransform();
        const quad = [[x!, y!], [x! + w!, y!], [x! + w!, y! + h!], [x!, y! + h!]].flatMap(([px, py]) => [m.a * px! + m.c * py! + m.e, m.b * px! + m.d * py! + m.f]);
        if (!ids.has(img)) ids.set(img, ++nextId);
        const name = owner();
        const k = `${name}|${ids.get(img)}`;
        const d = { quad, alpha: this.globalAlpha, w: Math.hypot(quad[2]! - quad[0]!, quad[3]! - quad[1]!) };
        const list = now.get(k);
        if (list) list.push(d);
        else now.set(k, [d]);
      }
      return draw.apply(this, a);
    };
  }
  /** the parts of the stage a frame drew on its own: the main canvas's clips in device px */
  let parts: number[][] = [];
  const rect = CanvasRenderingContext2D.prototype.rect;
  CanvasRenderingContext2D.prototype.rect = function (x, y, w, h) {
    const m = this.getTransform();
    if (now && this.canvas === document.querySelector('canvas') && m.a === 1 && m.e === 0 && m.f === 0) parts.push([x, y, x + w, y + h]);
    return rect.call(this, x, y, w, h);
  };
  const inPart = (d: Draw) => parts.some(([x0, y0, x1, y1]) => [0, 2, 4, 6].every((j) => d.quad[j]! >= x0! - 1 && d.quad[j]! <= x1! + 1 && d.quad[j + 1]! >= y0! - 1 && d.quad[j + 1]! <= y1! + 1));
  const pump = () => {
    ts += 1000 / 60;
    const due = [...queue.values()];
    queue.clear();
    for (const cb of due) cb(ts);
  };
  const seize = async () => {
    if (manual) return;
    manual = true;
    ts = performance.now() + 50;
    await new Promise((r) => real(() => real(r)));
  };
  const stepOf = (a: Draw, b: Draw) => {
    let s = 0;
    for (let j = 0; j < 8; j += 2) s = Math.max(s, Math.hypot(a.quad[j]! - b.quad[j]!, a.quad[j + 1]! - b.quad[j + 1]!));
    return s;
  };
  const steps = new Map<string, Row & { all: number[] }>();
  (globalThis as unknown as { __motion: Motion }).__motion = {
    async take(seconds) {
      await seize();
      steps.clear();
      let prev: Map<string, Draw[]> | null = null;
      let patched: { got: Map<string, Draw[]>; shown: Set<string> } | null = null;
      let patches = 0;
      let idle = 0;
      let drawn = 0;
      let half = 0;
      const total = Math.round(seconds * 60);
      const W = document.querySelector('canvas')!.width;
      const H = document.querySelector('canvas')!.height;
      for (let i = 0; i < total; i++) {
        now = new Map();
        parts = [];
        const before = window.sprout!.frameStats().patches ?? 0;
        pump();
        const got: Map<string, Draw[]> = now;
        now = null;
        if (got.size === 0) {
          idle++;
          continue;
        }
        drawn++;
        if ((window.sprout!.frameStats().patches ?? 0) > before) {
          // what a part held went on at the full rate; the rest still shows as the last whole frame had it
          patched = { got, shown: new Set([...got].filter(([k, list]) => /\.cell|cell </.test(k) || list.some(inPart)).map(([k]) => k)) };
          patches++;
          idle++;
          continue;
        }
        if (idle > 0 && prev) {
          half++;
          for (const [k, d] of [...got].flatMap(([key, list]) => list.map((x) => [key, x] as const))) {
            if (patched?.shown.has(k)) continue;
            const name = k.split('|')[0]!;
            const p = (prev.get(k) ?? []).map((q) => [stepOf(d, q), q] as const).filter(([n]) => n < 60).sort((a, b) => a[0] - b[0])[0];
            let r = steps.get(name);
            if (!r) steps.set(name, (r = { name, n: 0, over: 0, max: 0, p95: 0, alpha: 0, size: 0, swaps: 0, at: 0, where: { x: 0, y: 0 }, all: [] }));
            if (!p) {
              r.swaps++;
              continue;
            }
            const xs = [0, 2, 4, 6].map((j) => d.quad[j]!);
            const ys = [1, 3, 5, 7].map((j) => d.quad[j]!);
            if (d.alpha < 0.05 || Math.max(...xs) < 0 || Math.min(...xs) > W || Math.max(...ys) < 0 || Math.min(...ys) > H) continue;
            const s = p[0];
            r.all.push(s);
            r.alpha = Math.max(r.alpha, Math.abs(d.alpha - p[1].alpha));
            if (s > r.max) {
              r.max = s;
              r.at = i / 60;
              r.size = d.w;
              r.where = { x: (xs[0]! + xs[2]!) / 2, y: (ys[0]! + ys[2]!) / 2 };
            }
          }
        }
        prev = got;
        patched = null;
        idle = 0;
        if (i % 20 === 0) await new Promise((r) => setTimeout(r));
      }
      const rows = [...steps.values()].map(({ all, ...r }) => ({ ...r, n: all.length, over: all.filter((x) => x > 1.5).length, p95: all.sort((a, b) => a - b)[Math.floor(all.length * 0.95)] ?? 0 }));
      return { drawn, patches, pumped: total, half, rows: rows.sort((a, b) => b.max - a.max) };
    },
    async strip(frames) {
      await seize();
      const c = document.querySelector('canvas')!;
      const out: string[] = [];
      while (out.length < frames) {
        now = new Map();
        pump();
        const n = now.size;
        now = null;
        if (n) out.push(c.toDataURL('image/png'));
      }
      return out;
    },
    release() {
      manual = false;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) globalThis.requestAnimationFrame(cb);
    },
  };
}

function print(tag: string, t: Take): void {
  console.log(`== ${tag}: ${t.drawn} of ${t.pumped} frames drawn, ${t.patches} of them in part; ${t.half} whole ones after a skipped or partial one`);
  for (const r of t.rows.filter((x) => x.max >= Number(opt.min) || x.swaps > 0).slice(0, 24)) {
    console.log(`  ${r.max.toFixed(2).padStart(6)} px (p95 ${r.p95.toFixed(2)}, ${r.over} of ${r.n} over 1.5) alpha ±${r.alpha.toFixed(3)} swaps ${r.swaps} ${Math.round(r.size)} px wide at ${Math.round(r.where.x)},${Math.round(r.where.y)}  ${r.name}`);
  }
}

async function main(): Promise<void> {
  await new Promise<void>((r) => server.listen(Number(opt.port), '127.0.0.1', r));
  const dir = await mkdtemp(join(resolve(opt.profiles), 'chrome-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, viewport: { width: 1470, height: 752 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  try {
    await ctx.addInitScript('globalThis.__name ??= (f) => f;');
    await ctx.addInitScript(inject);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    for (const scenery of opt.sceneries.split(',')) {
      await page.goto(`${base}?dev&scenery=coast`);
      await page.waitForFunction(() => window.sprout !== undefined, undefined, { timeout: 60_000 });
      await page.evaluate(
        async ({ id, plants }) => {
          const s = window.sprout!;
          await s.ready();
          if (s.scenery().viewed !== id) await s.showScenery(id as never);
          s.camera.autoFocus(false);
          s.addPlants(Math.max(0, plants - s.state().plants.filter((p) => p.sceneryId === id).length));
          await s.plantsReady();
        },
        { id: scenery, plants: Number(opt.plants) },
      );
      for (const hour of opt.hours.split(',')) {
        for (const zoom of opt.zooms.split(',').map(Number)) {
          await page.evaluate(
            async ({ hour, zoom }) => {
              const s = window.sprout!;
              __motion.release();
              await s.advanceTo(hour);
              if (zoom > 1) s.camera.zoomTo(zoom, s.camera.toClient({ x: 1000, y: 700 }), { animate: false });
              else s.camera.overview({ animate: false });
              await s.camera.settle();
              await s.plantsReady();
              s.fauna.clear();
              s.fauna.step(20);
              s.fauna.settleArt();
              await new Promise((r) => setTimeout(r, 1500));
            },
            { hour, zoom },
          );
          const tag = `${scenery} ${hour} zoom ${zoom}`;
          if (!opt.creatures) {
            print(tag, await page.evaluate((s) => __motion.take(s), Number(opt.seconds)));
          } else {
            await page.evaluate(() => void window.sprout!.mute({ scene: '*', plants: '*', ambience: '*', paper: '*' }));
            for (const kind of await page.evaluate(() => window.sprout!.fauna.roster().kinds)) {
              await page.evaluate((k) => {
                const f = window.sprout!.fauna;
                f.clear();
                f.spawn(k);
                f.step(6);
                f.settleArt();
              }, kind);
              print(`${tag} ${kind}`, await page.evaluate((s) => __motion.take(s), Number(opt.seconds)));
            }
            await page.evaluate(() => void window.sprout!.mute({}));
          }
          if (opt.shots) {
            await mkdir(opt.shots, { recursive: true });
            const shots = await page.evaluate(() => __motion.strip(8));
            for (const [i, url] of shots.entries()) await writeFile(join(opt.shots, `${tag.replace(/[^\w.-]+/g, '_')}-${i}.png`), Buffer.from(url.split(',')[1]!, 'base64'));
          }
        }
      }
    }
  } finally {
    await ctx.close();
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

await main();
