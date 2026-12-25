/** The opening with paint workers (ADR 0426): a draft first, the painting after it, the main thread only as a fallback. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { only, pinnedState } from '../ambience/daylight';
import { createCastLight } from '../ambience/cast';
import { createManualClock } from '../core/clock';
import { makeCanvas } from '../paint';
import { createNullPaintCache, type PaintCache } from '../paint/persist';
import type { SystemContext } from '../render/types';
import { createViewport } from '../render/viewport';
import { getScenery } from '../scenery/registry';
import { SCENE_CACHE, paintingKey, spritesKey } from './background';
import type { PaintJob } from './paint-jobs';
import { PaintRecorder } from './paint-record';
import type { PaintWorkers, RemotePictures } from './paint-workers';
import { createSkyLight } from './sky-light';
import { createSceneSystem, paintViewFor } from './system';

const garden = getScenery('japanese-garden');
const settle = () => new Promise((r) => setTimeout(r, 0));

const picture = (w: number, h: number) => Object.assign(makeCanvas(w, h), { close: vi.fn() }) as unknown as ImageBitmap;

/** Workers that answer when the test says so. */
function heldWorkers() {
  const jobs: Array<{ job: PaintJob; urgency: number; cancelled: boolean; land(blobs?: Array<Blob | null>): Promise<void>; fail(): Promise<void> }> = [];
  const workers: PaintWorkers = {
    knows: () => true,
    paint(job, { urgency }) {
      let resolve!: (r: RemotePictures) => void;
      let reject!: (e: Error) => void;
      const done = new Promise<RemotePictures>((a, b) => ((resolve = a), (reject = b)));
      const entry = {
        job,
        urgency,
        cancelled: false,
        async land(blobs: Array<Blob | null> = []) {
          const scene = job.kind === 'scene' ? { view: job.view, sprites: [], timings: [], longest: { name: '', ms: 0 }, totalMs: 1, cpuMs: 1 } : undefined;
          resolve({ images: [picture(8, 8), picture(8, 8)], scene, stored: Promise.resolve(blobs) });
          await settle();
        },
        async fail() {
          reject(new Error('no'));
          await settle();
        },
      };
      jobs.push(entry);
      return { done, cancel: () => void (entry.cancelled = true) };
    },
    stats: () => ({ workers: 1, queued: 0, running: 0, painted: 0, failed: 0 }),
  };
  return { jobs, workers, scenes: () => jobs.filter((j) => j.job.kind === 'scene'), of: (kind: PaintJob['kind']) => jobs.filter((j) => j.job.kind === kind) };
}

function cacheOf(stored: string[] = []) {
  const puts: string[] = [];
  const cache: PaintCache = {
    ...createNullPaintCache('dev'),
    has: async (kind, key) => stored.includes(`${kind}:${key}`),
    putBlob: async (kind, key) => (puts.push(`${kind}:${key}`), true),
  };
  return { cache, puts };
}

function context(drawable = () => {}): SystemContext {
  return { viewport: createViewport(160, 100, 1), clock: createManualClock(Date.UTC(2026, 5, 1, 12)), scene: garden.geometry, scenery: garden, reducedMotion: true, drawable } as unknown as SystemContext;
}

let uninstall: () => void = () => {};
beforeEach(() => void (uninstall = new PaintRecorder({ hash: false }).install()));
afterEach(() => uninstall());

describe('a first visit with paint workers', () => {
  const view = paintViewFor(createViewport(160, 100, 1), 1.5, 60);

  it('shows the draft with its sky, then the painting, and stores the painting only', async () => {
    const w = heldWorkers();
    const { cache, puts } = cacheOf();
    const drawable = vi.fn();
    const scene = createSceneSystem({ art: garden.art, cache, workers: w.workers, extendDelayMs: -1 });
    let ready = false;
    const init = Promise.resolve(scene.init!(context(drawable))).then(() => (ready = true));
    await vi.waitFor(() => expect(w.scenes()).toHaveLength(2));
    const draft = w.scenes().find((j) => j.job.kind === 'scene' && j.job.quality === 'draft')!;
    const full = w.scenes().find((j) => j !== draft)!;
    expect(full.job).toMatchObject({ view, quality: 'normal', soften: true });
    await draft.land();
    expect(drawable).not.toHaveBeenCalled();
    for (const s of w.of('sky')) await s.land();
    await scene.whenShown();
    expect(drawable).toHaveBeenCalled();
    expect(ready).toBe(false);
    expect(scene.stats().painting).toBe(true);
    await full.land([new Blob(['a']), new Blob(['b'])]);
    await init;
    expect(scene.stats()).toMatchObject({ paints: 1, cacheMisses: 1, lastView: view, painting: false });
    expect(puts.filter((p) => p.startsWith('scene')).sort()).toEqual([`${SCENE_CACHE.overview}:${paintingKey(garden.art, view, 'normal')}`, `${SCENE_CACHE.sprites}:${spritesKey(garden.art, view.scale, 'normal')}`].sort());
  });

  it('keeps the painting when it lands before the draft', async () => {
    const w = heldWorkers();
    const scene = createSceneSystem({ art: garden.art, cache: cacheOf().cache, workers: w.workers, extendDelayMs: -1 });
    const init = scene.init!(context());
    await vi.waitFor(() => expect(w.scenes()).toHaveLength(2));
    await w.scenes().find((j) => j.job.kind === 'scene' && j.job.quality === 'normal')!.land();
    await init;
    for (const j of w.jobs) await j.land();
    expect(scene.stats().lastView).toEqual(view);
  });

  it('paints on the main thread when the workers fail', async () => {
    const w = heldWorkers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const scene = createSceneSystem({ art: garden.art, cache: cacheOf().cache, workers: w.workers, yieldTo: async () => {}, extendDelayMs: -1 });
    const init = scene.init!(context());
    await vi.waitFor(() => expect(w.scenes()).toHaveLength(2));
    for (const j of w.jobs) await j.fail();
    await init;
    expect(scene.stats()).toMatchObject({ paints: 1, cacheMisses: 1 });
    expect(scene.stats().timings.length).toBeGreaterThan(5);
  });
});

describe('going back to the garden before (ADR 0429)', () => {
  const coast = getScenery('coast');
  const offline = () => Promise.reject(new Error('offline'));

  async function onView() {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = heldWorkers();
    const scene = createSceneSystem({ art: garden.art, cache: cacheOf().cache, workers: w.workers, draft: false, yieldTo: async () => {}, extendDelayMs: -1 });
    const init = scene.init!(context());
    await vi.waitFor(() => expect(w.scenes()).toHaveLength(1));
    for (const j of w.jobs) await j.land();
    await init;
    // from here on nothing can be downloaded
    for (const s of [garden, coast]) {
      vi.spyOn(s.art.painters, 'get').mockReturnValue(null);
      vi.spyOn(s.art.painters, 'load').mockImplementation(offline);
    }
    const open = async (s: typeof garden) => {
      const before = w.scenes().length;
      const done = Promise.resolve(scene.init!({ ...context(), scene: s.geometry, scenery: s } as SystemContext)).then(() => 'ok', () => 'failed');
      return { done, job: () => vi.waitFor(() => (expect(w.scenes().length).toBeGreaterThan(before), w.scenes().at(-1)!)) };
    };
    return { w, scene, open };
  }
  afterEach(() => void vi.restoreAllMocks());

  it('takes the painting it left from memory: no cache, no worker, no download', async () => {
    const { w, scene, open } = await onView();
    const away = await open(coast);
    await (await away.job()).fail();
    expect(await away.done).toBe('failed');
    const asked = w.scenes().length;
    expect(await (await open(garden)).done).toBe('ok');
    expect(w.scenes()).toHaveLength(asked);
    scene.update!({ t: 0, dt: 0, now: 0 });
    expect(scene.calm!()).toBe(true);
  });

  it('through a second choice too, and lets it go once a garden has arrived', async () => {
    const { w, scene, open } = await onView();
    void open(getScenery('oasis'));
    const away = await open(coast);
    await (await away.job()).land();
    expect(await away.done).toBe('ok');
    expect(await (await open(garden)).done).toBe('ok');
    const again = await open(coast);
    await (await again.job()).land();
    await again.done;
    scene.arrived!();
    const back = await open(garden);
    await (await back.job()).fail();
    expect(await back.done).toBe('failed');
    expect(w.scenes().at(-1)!.job).toMatchObject({ scenery: 'japanese-garden' });
  });

  it('does not take the workers for broken when nobody could fetch the painters', async () => {
    const { open } = await onView();
    const away = await open(coast);
    await (await away.job()).fail();
    await away.done;
    const again = await open(getScenery('waterfall'));
    await (await again.job()).land();
    expect(await again.done).toBe('ok');
  });
});

describe('daylight plates with paint workers', () => {
  const noon = pinnedState(only('midday'));

  it('the sky: nothing painted here, recomposed when the plate lands', async () => {
    const w = heldWorkers();
    const redo = vi.fn();
    const sky = createSkyLight({ pond: garden.geometry.pond, seed: 7, sky: garden.sky, scenery: 'japanese-garden', cache: null, workers: w.workers, onPainters: redo });
    sky.update(noon, true);
    sky.drawSky(makeCanvas(4, 4).getContext('2d') as CanvasRenderingContext2D);
    expect(sky.stats()).toMatchObject({ plates: 0, painted: 0 });
    expect(w.of('sky')).toHaveLength(1);
    let settled = false;
    void sky.settled().then(() => (settled = true));
    await settle();
    expect(settled).toBe(false);
    await w.of('sky')[0]!.land();
    expect(settled).toBe(true);
    expect(redo).toHaveBeenCalled();
    expect(sky.has('midday')).toBe(true);
  });

  it('the light: composed without the plate, then with it, its grade wash kept', async () => {
    const w = heldWorkers();
    const light = createCastLight(garden.geometry, garden.light, 'x', { cache: null, scenery: 'japanese-garden', workers: w.workers });
    light.update(noon, true);
    void light.canvas;
    const before = light.version();
    await w.of('light')[0]!.land();
    expect(light.has('midday')).toBe(true);
    expect(light.version()).toBeGreaterThan(before);
    expect(light.update(noon)).toBe(true);
    expect(w.of('light')).toHaveLength(1);
  });
});
