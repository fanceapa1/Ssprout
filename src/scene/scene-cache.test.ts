/**
 * The landscape from the persistent paint cache (ADR 0228): the keys (everything the pixels
 * depend on), the sprite atlas, and the scene system's lookup (hit, miss, a slow store, a hit that
 * arrives while painting). The system paints on recording canvases (jsdom has no canvas).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnyCanvas } from '../paint';
import { createNullPaintCache, type PaintCache } from '../paint/persist';
import { checkPictures, paintFaults } from '../paint/sound';
import { createManualClock } from '../core/clock';
import { createViewport, type Viewport } from '../render/viewport';
import { makeCanvas } from '../paint';
import type { SystemContext } from '../render/types';
import { GARDEN_ART, SCENE_CACHE, paintingKey, spriteAtlasLayout, spritesKey, type PaintView } from './background';
import { gardenScene } from './geometry';
import { PaintRecorder, RecordingCanvas } from './paint-record';
import { rockBox, tuftBox } from './sprites';
import { createSceneSystem, paintViewFor } from './system';
import { getScenery } from '../scenery/registry';

const VIEW: PaintView = { rect: { x: 0, y: 0, w: 1600, h: 1000 }, scale: 1.5 };

describe('scene cache keys (ADR 0228)', () => {
  it('names the scenery, seed, quality, world rect, exact scale and bitmap size (ADR 0242)', () => {
    expect(paintingKey(GARDEN_ART, VIEW, 'normal')).toBe('japanese-garden|s7|normal|0,0,1600,1000@1.5|2400x1500');
    expect(paintingKey(GARDEN_ART, { rect: { x: 412, y: 0, w: 777, h: 1000 }, scale: 1.4123456789 }, 'draft')).toBe(
      'japanese-garden|s7|draft|412,0,777,1000@1.4123456789|1098x1413',
    );
  });

  it('changes with everything the pixels depend on', () => {
    const base = paintingKey(GARDEN_ART, VIEW, 'normal');
    const variants = [
      paintingKey({ ...GARDEN_ART, scenery: 'waterfall' }, VIEW, 'normal'),
      paintingKey({ ...GARDEN_ART, seed: 8 }, VIEW, 'normal'),
      paintingKey(GARDEN_ART, VIEW, 'high'),
      paintingKey(GARDEN_ART, { ...VIEW, rect: { ...VIEW.rect, x: 1 } }, 'normal'),
      paintingKey(GARDEN_ART, { ...VIEW, rect: { ...VIEW.rect, y: 1 } }, 'normal'),
      paintingKey(GARDEN_ART, { ...VIEW, rect: { ...VIEW.rect, w: 1599 } }, 'normal'),
      paintingKey(GARDEN_ART, { ...VIEW, rect: { ...VIEW.rect, h: 999 } }, 'normal'),
      // a scale a rounding would merge with 1.5 still paints other pixels
      paintingKey(GARDEN_ART, { ...VIEW, scale: 1.5000000001 }, 'normal'),
    ];
    expect(new Set([base, ...variants]).size).toBe(variants.length + 1);
  });

  it('is the same for the same view (a repeat visit at the same size and device pixel ratio)', () => {
    const a = paintViewFor(createViewport(1440, 900, 2), 1.5, 60);
    const b = paintViewFor(createViewport(1440, 900, 2), 1.5, 60);
    expect(paintingKey(GARDEN_ART, a, 'normal')).toBe(paintingKey(GARDEN_ART, b, 'normal'));
    // another device pixel ratio is another scale, so another painting
    const c = paintViewFor(createViewport(1440, 900, 1), 1.5, 60);
    expect(paintingKey(GARDEN_ART, c, 'normal')).not.toBe(paintingKey(GARDEN_ART, a, 'normal'));
  });

  it('keys the sprites by scenery, scale, seed and quality only, not by the painted rect', () => {
    expect(spritesKey(GARDEN_ART, 1.5, 'normal')).toBe('japanese-garden|s7|normal@1.5');
    const keys = [
      spritesKey(GARDEN_ART, 1.5, 'normal'),
      spritesKey(GARDEN_ART, 2.8, 'normal'),
      spritesKey({ ...GARDEN_ART, seed: 8 }, 1.5, 'normal'),
      spritesKey(GARDEN_ART, 1.5, 'high'),
      spritesKey({ ...GARDEN_ART, scenery: 'waterfall' }, 1.5, 'normal'),
    ];
    expect(new Set(keys).size).toBe(5);
  });
});

describe('scene sprite atlas', () => {
  it('stacks every boulder and foreground tuft at its canvas size, in paint order', () => {
    const scale = 1.5;
    const layout = spriteAtlasLayout(GARDEN_ART, scale);
    const boxes = [...gardenScene.rocks.map(rockBox), ...GARDEN_ART.foregroundTufts.map(tuftBox)];
    expect(layout.slots.map((s) => s.id)).toEqual([...gardenScene.rocks.map((r) => r.id), ...GARDEN_ART.foregroundTufts.map((_, i) => `tuft-${i}`)]);
    let y = 0;
    for (const [i, s] of layout.slots.entries()) {
      expect(s.box).toEqual(boxes[i]);
      expect([s.w, s.h]).toEqual([Math.ceil(boxes[i]!.w * scale), Math.ceil(boxes[i]!.h * scale)]);
      expect(s.y).toBe(y);
      y += s.h;
    }
    expect(layout.height).toBe(y);
    expect(layout.width).toBe(Math.max(...layout.slots.map((s) => s.w)));
  });
});

// ---------------------------------------------------------------------------------------------
// The scene system's lookup

/** A paint cache in memory, whose `get` can be held back. */
function memoryCache() {
  const stored = new Map<string, AnyCanvas>();
  const puts: string[] = [];
  let hold: Promise<void> | null = null;
  const cache: PaintCache = {
    ...createNullPaintCache('dev'),
    has: async (kind, key) => stored.has(`${kind}:${key}`),
    stats: async () => ({ ...(await createNullPaintCache('dev').stats()), enabled: true, off: null }),
    async get(kind, key) {
      if (hold) await hold;
      const c = stored.get(`${kind}:${key}`);
      // a recording canvas stands in for the decoded bitmap
      return c ? (Object.assign(c, { close() {} }) as unknown as ImageBitmap) : null;
    },
    async put(kind, key, canvas) {
      puts.push(`${kind}:${key}`);
      // a copy, like the real store's encoded image: the scene frees what it handed over once stored
      const copy = makeCanvas(canvas.width, canvas.height);
      copy.getContext('2d')!.drawImage(canvas as CanvasImageSource, 0, 0);
      stored.set(`${kind}:${key}`, copy);
      return true;
    },
  };
  return {
    cache,
    stored,
    puts,
    holdGets(until: Promise<void>) {
      hold = until;
    },
  };
}

function context(): SystemContext {
  return {
    // 160×100 px: the whole world at 0.1 px per unit, cheap to paint
    viewport: createViewport(160, 100, 1),
    clock: createManualClock(Date.UTC(2026, 5, 1, 12)),
    scene: gardenScene,
    reducedMotion: true,
  } as unknown as SystemContext;
}

describe('scene system and the paint cache (ADR 0228)', () => {
  let uninstall: () => void = () => {};
  beforeEach(() => {
    uninstall = new PaintRecorder({ hash: false }).install();
  });
  afterEach(() => uninstall());

  const view = paintViewFor(createViewport(160, 100, 1), 1.5, 60);
  const opts = { yieldTo: async () => {}, extendDelayMs: -1 };

  it('paints on a miss and stores the painting and the sprites', async () => {
    const mem = memoryCache();
    const scene = createSceneSystem({ ...opts, cache: mem.cache });
    await scene.init!(context());
    expect(scene.stats()).toMatchObject({ paints: 1, cacheHits: 0, cacheMisses: 1 });
    expect(mem.puts.sort()).toEqual([`${SCENE_CACHE.overview}:${paintingKey(GARDEN_ART, view, 'normal')}`, `${SCENE_CACHE.sprites}:${spritesKey(GARDEN_ART, view.scale, 'normal')}`].sort());
  });

  it('shows a painting from a canvas that drops clipped washes at its full size, but never stores it (ADR 0426)', async () => {
    // a recording canvas reads back a pattern, not the wash that was tried on it
    checkPictures();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mem = memoryCache();
      const scene = createSceneSystem({ ...opts, cache: mem.cache });
      await scene.init!(context());
      expect(paintFaults().some((f) => f.startsWith('japanese-garden: clip'))).toBe(true);
      expect(scene.stats()).toMatchObject({ paints: 1, lastView: view });
      expect(mem.puts).toEqual([]);
    } finally {
      checkPictures(false);
      warn.mockRestore();
    }
  });

  it('paints at half the scale when the full size cannot be had (ADR 0426)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const real = RecordingCanvas.prototype.getContext;
    const short = vi.spyOn(RecordingCanvas.prototype, 'getContext').mockImplementation(function (this: RecordingCanvas) {
      // a phone short of memory gives no context for the landscape's canvas
      return this.width / this.height === 1.6 && this.width >= 160 ? (null as unknown as object) : real.call(this);
    });
    try {
      const mem = memoryCache();
      const scene = createSceneSystem({ ...opts, cache: mem.cache });
      await scene.init!(context());
      expect(paintFaults().at(-1)).toMatch(/^japanese-garden: lost, .*context unavailable/);
      expect(scene.stats()).toMatchObject({ paints: 1, lastView: { rect: view.rect, scale: view.scale / 2 } });
      expect(mem.puts).toEqual([]);
      // a bigger window: it knows by now, and does not try in vain again
      const tried = paintFaults().length;
      await scene.init!({ ...context(), viewport: createViewport(240, 150, 1) });
      await scene.whenPainted();
      expect(scene.stats()).toMatchObject({ paints: 2, lastView: { scale: 0.075 } });
      expect(paintFaults()).toHaveLength(tried);
    } finally {
      short.mockRestore();
      warn.mockRestore();
    }
  });

  it('takes a stored painting without painting a step', async () => {
    const mem = memoryCache();
    await createSceneSystem({ ...opts, cache: mem.cache }).init!(context());
    const again = createSceneSystem({ ...opts, cache: mem.cache });
    await again.init!(context());
    expect(again.stats()).toMatchObject({ paints: 0, cacheHits: 1, cacheMisses: 0, timings: [], lastView: view });
    // nothing new was stored
    expect(mem.puts).toHaveLength(2);
  });

  it('paints anyway when the store does not answer in time', async () => {
    const mem = memoryCache();
    mem.holdGets(new Promise(() => {}));
    const scene = createSceneSystem({ ...opts, cache: mem.cache, cacheWaitMs: 5 });
    await scene.init!(context());
    expect(scene.stats()).toMatchObject({ paints: 1, cacheHits: 0, cacheMisses: 1 });
    expect(scene.stats().lastLookupMs).toBeGreaterThanOrEqual(4);
  });

  it('waits past cacheWaitMs for a painting the index lists, and never starts painting (devlog 155)', async () => {
    const mem = memoryCache();
    await createSceneSystem({ ...opts, cache: mem.cache }).init!(context());
    mem.holdGets(new Promise<void>((done) => setTimeout(done, 40)));
    let yields = 0;
    const scene = createSceneSystem({ ...opts, cache: mem.cache, cacheWaitMs: 1, yieldTo: async () => void yields++ });
    await scene.init!(context());
    expect(yields).toBe(0);
    expect(scene.stats()).toMatchObject({ paints: 0, cacheHits: 1, cacheMisses: 0 });
  });

  it('paints once a listed painting is later than cacheHitWaitMs', async () => {
    const mem = memoryCache();
    await createSceneSystem({ ...opts, cache: mem.cache }).init!(context());
    mem.holdGets(new Promise(() => {}));
    const scene = createSceneSystem({ ...opts, cache: mem.cache, cacheWaitMs: 1, cacheHitWaitMs: 20 });
    await scene.init!(context());
    expect(scene.stats()).toMatchObject({ paints: 1, cacheHits: 0, cacheMisses: 1 });
    expect(scene.stats().lastLookupMs).toBeGreaterThanOrEqual(19);
  });

  it('takes a hit that arrives while it paints, and stops painting', async () => {
    const mem = memoryCache();
    await createSceneSystem({ ...opts, cache: mem.cache }).init!(context());
    let release = () => {};
    mem.holdGets(new Promise<void>((done) => (release = done)));
    let yields = 0;
    let t = 0;
    const scene = createSceneSystem({
      ...opts,
      cache: mem.cache,
      cacheWaitMs: 1,
      cacheHitWaitMs: 1,
      // every part of a step seems to take 50 ms, so the job yields after each
      now: () => (t += 50),
      // the store answers once the paint job is under way
      yieldTo: async () => {
        if (++yields === 2) release();
        await new Promise((r) => setTimeout(r, 0));
      },
    });
    await scene.init!(context());
    expect(yields).toBeGreaterThanOrEqual(2);
    expect(scene.stats()).toMatchObject({ paints: 0, cacheHits: 1, cacheMisses: 0 });
  });
}, 60_000);

describe('pre-painting a garden not on view (ADR 0339)', () => {
  let uninstall: () => void = () => {};
  beforeEach(() => {
    uninstall = new PaintRecorder({ hash: false }).install();
  });
  afterEach(() => uninstall());

  const view = paintViewFor(createViewport(160, 100, 1), 1.5, 60);
  const opts = { yieldTo: async () => {}, extendDelayMs: -1 };
  const waterfall = getScenery('waterfall');
  const idle = { yieldTo: async () => {} };

  it('paints the overview a switch would look up, and the switch then paints nothing', async () => {
    const mem = memoryCache();
    const scene = createSceneSystem({ ...opts, cache: mem.cache });
    await scene.init!(context());
    const before = mem.puts.length;
    const r = await scene.prepaint(waterfall, idle);
    expect(r.status).toBe('painted');
    expect(mem.puts.slice(before).sort()).toEqual([`${SCENE_CACHE.overview}:${paintingKey(waterfall.art, view, 'normal')}`, `${SCENE_CACHE.sprites}:${spritesKey(waterfall.art, view.scale, 'normal')}`].sort());
    expect(scene.prepaintStats()).toMatchObject({ painted: 1, cached: 0, painting: null });
    await scene.init!({ ...context(), scenery: waterfall } as SystemContext);
    expect(scene.stats()).toMatchObject({ paints: 1, cacheHits: 1 });
  });

  it('paints nothing when the garden is stored already, unless asked for the painting', async () => {
    const mem = memoryCache();
    const scene = createSceneSystem({ ...opts, cache: mem.cache });
    await scene.init!(context());
    await scene.prepaint(waterfall, idle);
    const puts = mem.puts.length;
    expect(await scene.prepaint(waterfall, idle)).toEqual({ status: 'cached', painting: null });
    const again = await scene.prepaint(waterfall, { ...idle, painting: true });
    expect(again.status).toBe('cached');
    expect(again.painting?.view).toEqual(view);
    expect(mem.puts.length).toBe(puts);
    expect(scene.prepaintStats()).toMatchObject({ painted: 1, cached: 2 });
  });

  it('skips the garden on view, and everything without a paint cache', async () => {
    const mem = memoryCache();
    const scene = createSceneSystem({ ...opts, cache: mem.cache });
    expect((await scene.prepaint(waterfall, idle)).status).toBe('off');
    await scene.init!(context());
    expect((await scene.prepaint(getScenery('japanese-garden'), idle)).status).toBe('shown');
    const plain = createSceneSystem({ ...opts, cache: createNullPaintCache('dev') });
    await plain.init!(context());
    expect((await plain.prepaint(waterfall, idle)).status).toBe('off');
  });

  it('stops when cancelled and stores nothing', async () => {
    const mem = memoryCache();
    const scene = createSceneSystem({ ...opts, cache: mem.cache });
    await scene.init!(context());
    const puts = mem.puts.length;
    let n = 0;
    const r = await scene.prepaint(waterfall, { yieldTo: async () => {}, cancelled: () => ++n > 3, sliceMs: -1 });
    expect(r.status).toBe('cancelled');
    expect(mem.puts.length).toBe(puts);
    expect(scene.prepaintStats()).toMatchObject({ painted: 0, cancelled: 1 });
  });
}, 60_000);

describe('close-view buffers (devlog 158)', () => {
  let uninstall: () => void = () => {};
  beforeEach(() => {
    uninstall = new PaintRecorder({ hash: false }).install();
  });
  afterEach(() => uninstall());

  /** a camera that rests at the overview or at a close view the overview painting does not resolve */
  function restingCamera(overview: Viewport) {
    const close = { visible: { x: 300, y: 300, w: 160, h: 100 }, pixelScale: 1 } as unknown as Viewport;
    let zoomed = false;
    const cam = {
      detailVersion: 0,
      view: () => (zoomed ? close : overview),
      detailView: () => (zoomed ? close : overview),
      moving: () => false,
      isOverview: () => !zoomed,
    };
    return {
      cam,
      rest(z: boolean) {
        zoomed = z;
        cam.detailVersion++;
      },
    };
  }

  it('frees the detail painting at the overview once it is stored, and takes it from the cache on the next rest', async () => {
    const mem = memoryCache();
    let stored = () => {};
    const held = new Promise<void>((done) => (stored = done));
    // a store that copies at once and finishes later, like the real one encoding in idle time
    const cache: PaintCache = {
      ...mem.cache,
      put(kind, key, canvas) {
        const copy = makeCanvas(canvas.width, canvas.height);
        copy.getContext('2d')!.drawImage(canvas as CanvasImageSource, 0, 0);
        return held.then(() => mem.cache.put(kind, key, copy));
      },
    };
    const vp = createViewport(160, 100, 1);
    const { cam, rest } = restingCamera(vp);
    const scene = createSceneSystem({ yieldTo: async () => {}, extendDelayMs: -1, cache });
    await scene.init!({ ...context(), viewport: vp, camera: cam } as unknown as SystemContext);
    const frame = { t: 0, dt: 0, now: Date.UTC(2026, 5, 1, 12), view: vp };
    const step = async () => {
      scene.update!(frame);
      await scene.whenPainted();
    };

    rest(true);
    await step();
    const first = scene.detailStats();
    expect(first).toMatchObject({ paints: 1, cacheMisses: 1, freed: 0 });
    expect(first.pixels).toBeGreaterThan(160 * 100);

    rest(false);
    await step();
    // dropped at once, but its buffers wait for the store
    expect(scene.detailStats()).toMatchObject({ view: null, freed: 0, pixels: first.pixels });
    stored();
    await held;
    await new Promise((r) => setTimeout(r, 0));
    expect(scene.detailStats()).toMatchObject({ view: null, freed: 1, pixels: 0 });

    rest(true);
    await step();
    expect(scene.detailStats()).toMatchObject({ paints: 1, cacheHits: 1, view: first.view, pixels: first.pixels });

    // a cached detail is a copy: back at the overview it is freed at once
    rest(false);
    await step();
    await new Promise((r) => setTimeout(r, 0));
    expect(scene.detailStats()).toMatchObject({ freed: 2, pixels: 0 });
    scene.dispose!();
  });

  it('frees the painting a cancelled detail job finished, and the detail on a switch', async () => {
    const vp = createViewport(160, 100, 1);
    const { cam, rest } = restingCamera(vp);
    const scene = createSceneSystem({ yieldTo: async () => {}, extendDelayMs: -1, cache: createNullPaintCache('dev') });
    await scene.init!({ ...context(), viewport: vp, camera: cam } as unknown as SystemContext);
    rest(true);
    scene.update!({ t: 0, dt: 0, now: 0, view: vp });
    await scene.whenPainted();
    expect(scene.detailStats().pixels).toBeGreaterThan(0);
    scene.dispose!();
    await new Promise((r) => setTimeout(r, 0));
    expect(scene.detailStats()).toMatchObject({ freed: 1, pixels: 0 });
  });
});

describe('idle sky preparation after dispose', () => {
  let uninstall: () => void = () => {};
  beforeEach(() => {
    vi.useFakeTimers();
    uninstall = new PaintRecorder({ hash: false }).install();
  });
  afterEach(() => {
    uninstall();
    vi.useRealTimers();
  });

  it('paints no sky plate once the system is disposed', async () => {
    const vp = createViewport(160, 100, 1);
    const scene = createSceneSystem({ yieldTo: async () => {}, extendDelayMs: -1, cache: createNullPaintCache('dev') });
    await scene.init!(context());
    scene.update!({ t: 0, dt: 0, now: Date.UTC(2026, 5, 1, 12), view: vp });
    scene.dispose!();
    const g = globalThis as { OffscreenCanvas: new (...a: never[]) => object };
    const Base = g.OffscreenCanvas;
    let made = 0;
    g.OffscreenCanvas = class extends Base {
      constructor(...a: never[]) {
        super(...a);
        made++;
      }
    };
    vi.advanceTimersByTime(30_000);
    g.OffscreenCanvas = Base;
    expect(made).toBe(0);
  });
});
