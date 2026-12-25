import { describe, expect, it, vi } from 'vitest';
import { createManualClock } from '../core/clock';
import { createEventBus } from '../core/events';
import { createDefaultState, createStore, reducer } from '../core/state';
import { gardenScene } from '../scene/geometry';
import { getScenery } from '../scenery/registry';
import type { Camera } from './camera';
import { CALM_FRAME_MS, CALM_SCALE, createRenderer, EASED_SCALE, PATCH_MAX, patchBoxes, SCENERY_FADE_S, type RendererOptions } from './renderer';
import type { LayerId, System } from './types';
import type { Rect } from './viewport';

interface FakeCanvas {
  name: string;
  width: number;
  height: number;
  log: string[];
  getContext(): CanvasRenderingContext2D;
}

function fakeCanvas(name: string): FakeCanvas {
  const log: string[] = [];
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    setTransform: () => {},
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    rect: (...r: number[]) => log.push(`rect:${r.join(',')}`),
    clip: () => log.push('clip'),
    clearRect: () => log.push('clear'),
    fillRect: () => log.push('fill'),
    drawImage(src: FakeCanvas, ...args: number[]) {
      log.push(`drawImage:${src.name}:${(this as { globalCompositeOperation: string }).globalCompositeOperation}${args.length > 2 ? ':sub' : ''}`);
    },
  };
  const c: FakeCanvas = {
    name,
    width: 0,
    height: 0,
    log,
    getContext: () => ctx as unknown as CanvasRenderingContext2D,
  };
  return c;
}

function setup(over: Partial<RendererOptions> = {}) {
  const main = fakeCanvas('main');
  const offscreen: FakeCanvas[] = [];
  const frames = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const clock = createManualClock(1_000);
  const renderer = createRenderer({
    canvas: main as unknown as HTMLCanvasElement,
    store: createStore(createDefaultState(0), reducer),
    bus: createEventBus(),
    clock,
    scene: gardenScene,
    measure: () => ({ w: 800, h: 500, dpr: 2 }),
    createCanvas: () => {
      const c = fakeCanvas(`cache${offscreen.length}`);
      offscreen.push(c);
      return c as unknown as HTMLCanvasElement;
    },
    requestFrame: (cb) => {
      frames.set(nextId, cb);
      return nextId++;
    },
    cancelFrame: (id) => void frames.delete(id),
    ...over,
  });
  const tick = (ts: number) => {
    const [entry] = frames;
    if (!entry) return;
    frames.delete(entry[0]);
    entry[1](ts);
  };
  return { renderer, main, offscreen, frames, tick, clock };
}

/** The stage as an event target, which `watchGpu` needs. */
function listening() {
  const events = new EventTarget();
  const c = fakeCanvas('main');
  return { events, canvas: Object.assign(c, { addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) }) };
}

function recorder(id: string, out: string[]): System {
  return {
    id,
    draw: (layer: LayerId) => out.push(`${id}:${layer}`),
  };
}

describe('renderer', () => {
  it('sizes the canvas from the viewport (dpr applied)', async () => {
    const { renderer, main } = setup();
    await renderer.resize();
    expect(main.width).toBe(1600);
    expect(main.height).toBe(1000);
    expect(renderer.viewport.scale).toBe(0.5);
  });

  it('draws layers back to front; caches background and paper', async () => {
    const out: string[] = [];
    const { renderer, main } = setup();
    await renderer.add(recorder('a', out));
    await renderer.resize(); // resize paints one frame when the loop isn't running
    expect(out).toEqual([
      'a:background',
      'a:paper',
      'a:underwater',
      'a:waterSurface',
      'a:entities',
      'a:air',
      'a:ambience',
      'a:lighting',
      'a:lights',
    ]);
    // cached layers are composited: background normally, paper with multiply, paper last
    expect(main.log).toEqual(['clear', 'drawImage:cache0:source-over', 'drawImage:cache1:multiply']);

    out.length = 0;
    renderer.renderOnce();
    expect(out).not.toContain('a:background');
    expect(out).not.toContain('a:paper');

    renderer.invalidate('background');
    out.length = 0;
    renderer.renderOnce();
    expect(out).toContain('a:background');
    expect(out).not.toContain('a:paper');
  });

  it('calls systems in registration order within a layer', async () => {
    const out: string[] = [];
    const { renderer } = setup();
    await renderer.add(recorder('first', out));
    await renderer.add(recorder('second', out));
    await renderer.resize();
    out.length = 0;
    renderer.renderOnce();
    expect(out.filter((s) => s.endsWith(':air'))).toEqual(['first:air', 'second:air']);
  });

  it('depth-sorts entities across systems (stable for ties)', async () => {
    const out: string[] = [];
    const mk = (id: string, depths: number[]): System => ({
      id,
      entities: () => depths.map((depth, i) => ({ depth, draw: () => out.push(`${id}${i}@${depth}`) })),
    });
    const { renderer } = setup();
    await renderer.add(mk('p', [700, 300, 500]));
    await renderer.add(mk('f', [500, 100]));
    await renderer.resize();
    out.length = 0;
    renderer.renderOnce();
    expect(out).toEqual(['f1@100', 'p1@300', 'p2@500', 'f0@500', 'p0@700']);
  });

  it('does not draw a system before its async init has resolved', async () => {
    const out: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: System = { ...recorder('slow', out), init: () => gate };
    const { renderer } = setup();
    void renderer.add(slow);
    void renderer.resize();
    renderer.renderOnce();
    expect(out).toEqual([]);
    release();
    await renderer.whenReady();
    out.length = 0;
    renderer.renderOnce();
    expect(out).toContain('slow:air');
  });

  it('re-initialises systems on resize with the new viewport', async () => {
    const scales: number[] = [];
    let size = { w: 800, h: 500, dpr: 1 };
    const { renderer } = setup({ measure: () => size });
    await renderer.add({ id: 's', init: (c) => void scales.push(c.viewport.scale) });
    await renderer.resize();
    size = { w: 1600, h: 1000, dpr: 1 };
    await renderer.resize();
    expect(scales).toEqual([0.5, 1]);
  });

  it('runs a frame loop with clamped dt; freeze stops time, unfreeze resumes', async () => {
    const seen: Array<{ t: number; dt: number; now: number }> = [];
    const { renderer, tick, clock, frames } = setup({ maxDt: 0.1 });
    await renderer.add({ id: 'u', update: (f) => void seen.push({ ...f }) });
    renderer.start();
    await renderer.whenReady();
    seen.length = 0;
    tick(1000); // first frame: dt 0
    tick(1016);
    clock.advance(5_000);
    tick(3000); // huge gap → clamped
    expect(seen.map((f) => f.dt)).toEqual([0, 0.016, 0.1]);
    expect(seen[2]?.t).toBeCloseTo(0.116);
    expect(seen[2]?.now).toBe(6_000);

    renderer.freeze();
    expect(renderer.frozen).toBe(true);
    const frozenT = seen.at(-1)?.t;
    expect(seen.at(-1)?.dt).toBe(0); // freeze renders one stable frame
    expect(frames.size).toBe(0);
    renderer.renderOnce();
    expect(seen.at(-1)?.t).toBe(frozenT);

    renderer.unfreeze();
    expect(frames.size).toBe(1);
    tick(9000);
    tick(9010);
    expect(seen.at(-1)?.t).toBeCloseTo((frozenT ?? 0) + 0.01);
    renderer.dispose();
  });

  describe('off-screen stage (ADR 0224)', () => {
    async function running() {
      const seen: Array<{ t: number; dt: number }> = [];
      const out: string[] = [];
      const env = setup({ maxDt: 0.1 });
      await env.renderer.add({ id: 'u', update: (f) => void seen.push({ t: f.t, dt: f.dt }), draw: (layer) => void out.push(layer) });
      env.renderer.start();
      await env.renderer.whenReady();
      env.tick(1000);
      env.tick(1016);
      seen.length = 0;
      out.length = 0;
      return { ...env, seen, out };
    }

    it('hidden: no frame is requested, updated or drawn', async () => {
      const { renderer, frames, tick, seen, out } = await running();
      expect(frames.size).toBe(1);
      renderer.setVisible(false);
      expect(renderer.visible).toBe(false);
      expect(frames.size).toBe(0);
      tick(1032); // nothing pending: no-op
      expect(seen).toEqual([]);
      expect(out).toEqual([]);
      // unfreezing or starting again while hidden does not restart the loop
      renderer.freeze();
      seen.length = 0;
      renderer.unfreeze();
      renderer.start();
      expect(frames.size).toBe(0);
      expect(renderer.frameStats().frames).toBeGreaterThan(0);
      renderer.resetFrameStats();
      expect(renderer.frameStats().frames).toBe(0);
      renderer.dispose();
    });

    it('visible again: the loop resumes from the last frame with a clamped dt (no jump)', async () => {
      const { renderer, frames, tick, seen, clock } = await running();
      renderer.setVisible(false);
      clock.advance(60_000);
      renderer.setVisible(true);
      expect(frames.size).toBe(1);
      tick(61_016); // a minute later: clamped to maxDt, not 0 (fades keep easing) and not 60 s
      tick(61_032);
      expect(seen.map((f) => f.dt)).toEqual([0.1, 0.016]);
      expect(seen[0]!.t).toBeCloseTo(0.016 + 0.1);
      renderer.setVisible(true); // already visible: no second loop
      expect(frames.size).toBe(1);
      renderer.dispose();
    });

    it('explicit frames still draw while hidden: renderOnce and freeze', async () => {
      const { renderer, frames, seen, out } = await running();
      renderer.setVisible(false);
      renderer.renderOnce();
      expect(seen.map((f) => f.dt)).toEqual([0]);
      expect(out).toContain('air');
      renderer.freeze();
      expect(seen).toHaveLength(2);
      expect(frames.size).toBe(0);
      // becoming visible while frozen keeps the still frame
      renderer.setVisible(true);
      expect(frames.size).toBe(0);
      renderer.unfreeze();
      expect(frames.size).toBe(1);
      renderer.dispose();
    });

    it('a resize while hidden draws nothing then; the first frame back repaints the caches', async () => {
      const { renderer, frames, tick, out, main } = await running();
      renderer.setVisible(false);
      await renderer.resize();
      expect(out).toEqual([]);
      renderer.setVisible(true);
      main.log.length = 0;
      tick(2000);
      expect(out).toContain('background');
      expect(out).toContain('paper');
      expect(main.log[0]).toBe('clear');
      expect(frames.size).toBe(1);
      renderer.dispose();
    });

    it('pauseWhenOffscreen follows an IntersectionObserver on the stage', async () => {
      const observers: Array<{ cb: IntersectionObserverCallback; target?: Element; margin?: string; off: boolean }> = [];
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          rec: (typeof observers)[number];
          constructor(cb: IntersectionObserverCallback, o?: IntersectionObserverInit) {
            this.rec = { cb, margin: o?.rootMargin, off: false };
            observers.push(this.rec);
          }
          observe(t: Element) {
            this.rec.target = t;
          }
          disconnect() {
            this.rec.off = true;
          }
        },
      );
      try {
        const { renderer, frames } = await running();
        const stage = {} as Element;
        const stopWatching = renderer.pauseWhenOffscreen(stage);
        const io = observers[0]!;
        expect(io.target).toBe(stage);
        expect(io.margin).toBe('160px 0px');
        const fire = (isIntersecting: boolean) => io.cb([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
        fire(false);
        expect(renderer.visible).toBe(false);
        expect(frames.size).toBe(0);
        fire(true);
        expect(renderer.visible).toBe(true);
        expect(frames.size).toBe(1);
        fire(false);
        stopWatching(); // no longer watched: drawn again
        expect(io.off).toBe(true);
        expect(renderer.visible).toBe(true);
        renderer.dispose();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  it('isolates a failing system and reports it', async () => {
    const out: string[] = [];
    const onSystemError = vi.fn();
    const { renderer } = setup({ onSystemError });
    await renderer.add({
      id: 'bad',
      draw: () => {
        throw new Error('nope');
      },
    });
    await renderer.add(recorder('good', out));
    await renderer.resize();
    renderer.renderOnce();
    expect(out).toContain('good:air');
    expect(onSystemError).toHaveBeenCalledWith('bad', expect.stringMatching(/^draw:/), expect.any(Error));
  });

  it('rejects duplicate ids and disposes removed systems', async () => {
    const dispose = vi.fn();
    const { renderer } = setup();
    await renderer.add({ id: 'x', dispose });
    await expect(renderer.add({ id: 'x' })).rejects.toThrow(/already registered/);
    renderer.remove('x');
    expect(dispose).toHaveBeenCalled();
    expect(renderer.systems()).toHaveLength(0);
  });

  describe('camera', () => {
    function viewRecorder(out: Array<{ layer: LayerId; scale: number | undefined }>): System {
      return { id: 'v', draw: (layer, _ctx, f) => out.push({ layer, scale: f.view?.scale }) };
    }

    it('starts at the overview: the viewport is the base viewport', async () => {
      const { renderer } = setup();
      await renderer.resize();
      expect(renderer.viewport).toBe(renderer.baseViewport);
      expect(renderer.camera.isOverview()).toBe(true);
    });

    it('draws world layers through the camera view and gives systems the camera in their context', async () => {
      const out: Array<{ layer: LayerId; scale: number | undefined }> = [];
      let seen: unknown = null;
      const { renderer } = setup();
      await renderer.add({ ...viewRecorder(out), init: (c) => void (seen = c.camera) });
      await renderer.resize();
      expect(seen).toBe(renderer.camera);
      renderer.camera.zoomTo(2, undefined, { animate: false });
      out.length = 0;
      renderer.renderOnce();
      expect(renderer.viewport.scale).toBeCloseTo(1);
      expect(out.find((o) => o.layer === 'entities')?.scale).toBeCloseTo(1);
      // the init viewport stays the overview
      expect(renderer.baseViewport.scale).toBeCloseTo(0.5);
    });

    it('while the camera moves the background is the overview cache scaled up; at rest a cache at the view', async () => {
      const out: Array<{ layer: LayerId; scale: number | undefined }> = [];
      const { renderer, main, tick } = setup();
      await renderer.add(viewRecorder(out));
      await renderer.resize();
      renderer.start();
      tick(0);
      renderer.camera.zoomTo(2.5);
      main.log.length = 0;
      out.length = 0;
      tick(16);
      tick(32);
      // moving: no background repaint, a sub-rect blit of the overview cache
      expect(out.filter((o) => o.layer === 'background')).toEqual([]);
      expect(main.log).toContain('drawImage:cache0:source-over:sub');
      renderer.camera.settle();
      out.length = 0;
      main.log.length = 0;
      tick(48);
      const bg = out.filter((o) => o.layer === 'background');
      expect(bg).toHaveLength(1);
      expect(bg[0]!.scale).toBeCloseTo(1.25);
      expect(main.log.some((l) => l.endsWith(':sub'))).toBe(false);
      // a still frame reuses it
      out.length = 0;
      tick(64);
      expect(out.filter((o) => o.layer === 'background')).toEqual([]);
      // back at the overview: the overview cache again, no repaint needed
      renderer.camera.overview({ animate: false });
      out.length = 0;
      main.log.length = 0;
      tick(80);
      expect(out.filter((o) => o.layer === 'background')).toEqual([]);
      expect(main.log[1]).toBe('drawImage:cache0:source-over');
      renderer.stop();
    });

    it('frees the resting close view\'s background cache back at the overview, and builds it again on the next rest (devlog 158)', async () => {
      const out: Array<{ layer: LayerId; scale: number | undefined }> = [];
      const { renderer, offscreen } = setup();
      await renderer.add(viewRecorder(out));
      await renderer.resize();
      renderer.renderOnce();
      const overview = renderer.frameStats().cachePixels;
      renderer.camera.zoomTo(2.5, undefined, { animate: false });
      renderer.camera.settle();
      renderer.renderOnce();
      const view = offscreen.at(-1)!;
      expect(renderer.frameStats().cachePixels).toBe(overview + 1600 * 1000);
      renderer.camera.overview({ animate: false });
      renderer.renderOnce();
      expect([view.width, view.height]).toEqual([0, 0]);
      expect(renderer.frameStats().cachePixels).toBe(overview);
      renderer.camera.zoomTo(2.5, undefined, { animate: false });
      renderer.camera.settle();
      out.length = 0;
      renderer.renderOnce();
      expect(out.filter((o) => o.layer === 'background')).toHaveLength(1);
      expect(renderer.frameStats().cachePixels).toBe(overview + 1600 * 1000);
    });

    it('the paper layer stays screen-fixed (drawn once at the overview)', async () => {
      const out: Array<{ layer: LayerId; scale: number | undefined }> = [];
      const { renderer } = setup();
      await renderer.add(viewRecorder(out));
      await renderer.resize();
      renderer.camera.zoomTo(3, undefined, { animate: false });
      renderer.camera.settle();
      out.length = 0;
      renderer.renderOnce();
      expect(out.some((o) => o.layer === 'paper')).toBe(false);
    });
  });
});

describe('renderer › switching the scenery (ADR 0243)', () => {
  const garden = getScenery('japanese-garden');
  const falls = getScenery('waterfall');
  const snapshotDraws = (log: string[]) => log.filter((l) => /^drawImage:cache\d+:source-over:sub$/.test(l));

  it('re-initialises every system with the new scenery, its geometry and focus, at the overview', async () => {
    const seen: string[] = [];
    const { renderer } = setup({ scenery: garden });
    await renderer.add({ id: 'a', init: (c) => void seen.push(`a:${c.scenery?.id}:${c.scene === c.scenery?.geometry}`) });
    await renderer.add({ id: 'b', init: (c) => void seen.push(`b:${c.scenery?.id}`) });
    await renderer.resize();
    renderer.camera.zoomTo(2, undefined, { animate: false });
    seen.length = 0;
    await renderer.setScenery(falls);
    expect(seen).toEqual(['a:waterfall:true', 'b:waterfall']);
    expect(renderer.scenery?.id).toBe('waterfall');
    expect(renderer.baseViewport.focus).toEqual(falls.view.focus);
    expect(renderer.camera.isOverview()).toBe(true);
    // the same scenery again changes nothing
    seen.length = 0;
    await renderer.setScenery(falls);
    expect(seen).toEqual([]);
  });

  it('re-initialises for another person’s garden in the same scenery, under the same cross-fade (ADR 0418)', async () => {
    const seen: Array<number | undefined> = [];
    const { renderer, tick } = setup({ scenery: garden });
    await renderer.add({ id: 'a', init: (c) => void seen.push(c.visit) });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    seen.length = 0;
    const ready = renderer.setScenery(garden, 1);
    expect(renderer.sceneryFade()).toBe(1);
    await ready;
    await renderer.setScenery(garden, 1);
    await renderer.setScenery(garden, 2);
    await renderer.setScenery(garden);
    expect(seen).toEqual([1, 2, 0]);
  });

  it('keeps the last frame over the new garden until it is ready, then fades it out', async () => {
    let release!: () => void;
    let gated = false;
    const { renderer, tick, main } = setup({ scenery: garden });
    await renderer.add({ id: 'slow', init: () => (gated ? new Promise<void>((r) => (release = r)) : undefined) });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    gated = true;
    const ready = renderer.setScenery(falls);
    expect(renderer.sceneryFade()).toBe(1);
    main.log.length = 0;
    tick(1016);
    tick(1032);
    expect(snapshotDraws(main.log)).toHaveLength(2);
    expect(renderer.sceneryFade()).toBe(1); // not ready yet: no fade
    release();
    await ready;
    await Promise.resolve();
    tick(1100);
    const mid = renderer.sceneryFade();
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    for (let ts = 1200; ts <= 1100 + SCENERY_FADE_S * 1000 + 200; ts += 50) tick(ts);
    expect(renderer.sceneryFade()).toBe(0);
    main.log.length = 0;
    tick(3000);
    expect(snapshotDraws(main.log)).toHaveLength(0);
  });

  it('freezing ends a cross-fade under way', async () => {
    const { renderer, tick } = setup({ scenery: garden });
    await renderer.add({ id: 's', init: () => undefined });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    await renderer.setScenery(falls);
    await Promise.resolve();
    tick(1100);
    expect(renderer.sceneryFade()).toBeGreaterThan(0);
    renderer.freeze();
    expect(renderer.sceneryFade()).toBe(0);
  });

  it('keeps the old frame over a garden whose required system failed to init (ADR 0429)', async () => {
    let fail = false;
    const { renderer, tick } = setup({ scenery: garden });
    await renderer.add({ id: 'land', required: true, init: () => (fail ? Promise.reject(new Error('no chunk')) : undefined) });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    fail = true;
    await renderer.setScenery(falls);
    tick(1100);
    expect(renderer.sceneryFailed()).toBe(true);
    expect(renderer.sceneryFade()).toBe(1);
    fail = false;
    await renderer.setScenery(garden);
    expect(renderer.sceneryFailed()).toBe(false);
  });

  it('uncover shows the garden on view though a required system failed there (ADR 0429)', async () => {
    let fail = false;
    const { renderer, tick } = setup({ scenery: garden });
    await renderer.add({ id: 'land', required: true, init: () => (fail ? Promise.reject(new Error('no chunk')) : undefined) });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    fail = true;
    await renderer.setScenery(falls);
    await renderer.setScenery(garden);
    tick(1100);
    expect(renderer.sceneryFade()).toBe(1);
    renderer.uncover();
    for (let ts = 1200; ts < 2600; ts += 100) tick(ts);
    expect(renderer.sceneryFade()).toBe(0);
    expect(renderer.drawOverview(fakeCanvas('thumb') as unknown as HTMLCanvasElement)).toBe(false);
  });

  it('tells the systems a switch is over once the new garden is there, not when it failed', async () => {
    let fail = true;
    const arrived = vi.fn();
    const { renderer } = setup({ scenery: garden });
    await renderer.add({ id: 'land', required: true, init: (c) => (fail && c.scenery === falls ? Promise.reject(new Error('no chunk')) : undefined), arrived });
    renderer.start();
    await renderer.whenReady();
    await renderer.setScenery(falls);
    expect(arrived).not.toHaveBeenCalled();
    await renderer.setScenery(garden);
    expect(arrived).toHaveBeenCalledTimes(1);
    fail = false;
    await renderer.setScenery(falls);
    expect(arrived).toHaveBeenCalledTimes(2);
  });

  it('back online, tries again what failed to init, and only that', async () => {
    const win = Object.assign(new EventTarget(), { devicePixelRatio: 1 });
    vi.stubGlobal('window', win);
    try {
      let fail = true;
      const land = vi.fn(() => (fail ? Promise.reject(new Error('no chunk')) : undefined));
      const plants = vi.fn();
      const { renderer } = setup({ scenery: garden });
      await renderer.add({ id: 'land', required: true, init: land });
      await renderer.add({ id: 'plants', init: plants });
      renderer.start();
      await renderer.whenReady();
      expect(renderer.sceneryFailed()).toBe(true);
      fail = false;
      win.dispatchEvent(new Event('online'));
      await renderer.whenReady();
      expect(renderer.sceneryFailed()).toBe(false);
      expect(land).toHaveBeenCalledTimes(2);
      expect(plants).toHaveBeenCalledTimes(1);
      renderer.stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('waits for the init a resize started during a switch before it fades', async () => {
    const releases: Array<() => void> = [];
    let gated = false;
    const { renderer, tick } = setup({ scenery: garden });
    await renderer.add({ id: 'slow', init: () => (gated ? new Promise<void>((r) => releases.push(r)) : undefined) });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    gated = true;
    let done = false;
    void renderer.setScenery(falls).then(() => (done = true));
    void renderer.resize();
    releases[0]!();
    await new Promise((r) => setTimeout(r));
    expect(done).toBe(false);
    releases[1]!();
    await new Promise((r) => setTimeout(r));
    expect(done).toBe(true);
    tick(1100);
    expect(renderer.sceneryFade()).toBeLessThan(1);
  });

  it('cuts under reduced motion', async () => {
    const { renderer, tick } = setup({ scenery: garden, reducedMotion: true });
    await renderer.add({ id: 's', init: () => undefined });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    await renderer.setScenery(falls);
    await Promise.resolve();
    expect(renderer.sceneryFade()).toBe(0);
  });
});

describe('renderer · drawOverview, the Gardens thumbnail (ADR 0285)', () => {
  const garden = getScenery('japanese-garden');
  const falls = getScenery('waterfall');

  it('draws the painting, water and entities at the whole world fitted to the target, then the paper; not the camera, air or light', async () => {
    const out: string[] = [];
    const views: Array<{ w: number; vis: { x: number; y: number; w: number; h: number } }> = [];
    const { renderer, tick } = setup({ scenery: garden });
    await renderer.add({
      id: 's',
      draw: (layer, _ctx, f) => {
        out.push(layer);
        if (layer === 'background' && f.view) views.push({ w: f.view.pixelW, vis: f.view.visible });
      },
      entities: () => [{ depth: 1, draw: () => void out.push('entity') }],
    });
    await renderer.add(createPaperStandIn());
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    renderer.camera.zoomTo(2.5, undefined, { animate: false });
    out.length = 0;
    views.length = 0;
    const target = fakeCanvas('thumb');
    target.width = 448;
    target.height = 280;
    expect(renderer.drawOverview(target as unknown as HTMLCanvasElement)).toBe(true);
    expect(out).toEqual(['background', 'underwater', 'waterSurface', 'entities', 'entity']);
    expect(views).toHaveLength(1);
    expect(views[0]!.w).toBe(448);
    expect(views[0]!.vis.x).toBeCloseTo(0);
    expect(views[0]!.vis.w).toBeCloseTo(1600);
    expect(views[0]!.vis.h).toBeCloseTo(1000);
    expect(target.log).toContain('fill');
    expect(target.log.some((l) => /^drawImage:cache\d+:multiply:sub$/.test(l))).toBe(true);
  });

  it('refuses before the renderer is sized and while a switch covers the stage', async () => {
    let release!: () => void;
    let gated = false;
    const target = fakeCanvas('thumb');
    target.width = 448;
    target.height = 280;
    const { renderer, tick } = setup({ scenery: garden });
    expect(renderer.drawOverview(target as unknown as HTMLCanvasElement)).toBe(false);
    await renderer.add({ id: 'slow', init: () => (gated ? new Promise<void>((r) => (release = r)) : undefined) });
    renderer.start();
    await renderer.whenReady();
    tick(1000);
    gated = true;
    const ready = renderer.setScenery(falls);
    expect(renderer.drawOverview(target as unknown as HTMLCanvasElement)).toBe(false);
    release();
    await ready;
    renderer.freeze();
    expect(renderer.drawOverview(target as unknown as HTMLCanvasElement)).toBe(true);
  });
});

/** a system drawing into the paper layer, so the renderer keeps a paper cache */
function createPaperStandIn(): System {
  return { id: 'paper', draw: () => {} };
}

describe('calm frames (ADR 0427)', () => {
  /** frames drawn over `n` display frames, `ms` apart */
  async function drawn(systems: Partial<System>[], n = 20, ms = 1000 / 60, before: (r: ReturnType<typeof setup>['renderer']) => void = () => {}, opts: Parameters<typeof setup>[0] = {}) {
    const { renderer, tick } = setup(opts);
    let frames = 0;
    const dts: number[] = [];
    await renderer.add({ id: 'counter', calm: () => true, update: (f) => (frames++, dts.push(f.dt)) });
    for (const [i, s] of systems.entries()) await renderer.add({ id: `s${i}`, ...s });
    renderer.start();
    await renderer.whenReady();
    tick(0);
    before(renderer);
    frames = 0;
    dts.length = 0;
    for (let i = 1; i <= n; i++) tick(i * ms);
    return { frames, total: dts.reduce((a, b) => a + b, 0) };
  }

  it('draws every other frame while every system is calm, and time still adds up', async () => {
    const r = await drawn([{ calm: () => true }]);
    expect(r.frames).toBe(10);
    expect(r.total).toBeCloseTo(20 / 60, 5);
  });

  it('draws every frame while one system is not calm, or says nothing', async () => {
    expect((await drawn([{ calm: () => false }])).frames).toBe(20);
    expect((await drawn([{}])).frames).toBe(20);
  });

  it('draws every frame while the camera glides', async () => {
    const r = await drawn([], 10, 1000 / 60, (renderer) => renderer.camera.zoomTo(2, { x: 400, y: 250 }, { animate: true }));
    expect(r.frames).toBe(10);
  });

  it('shows a repainted background at the next display frame', async () => {
    const r = await drawn([], 1, 1000 / 60, (renderer) => renderer.invalidate('background'));
    expect(r.frames).toBe(1);
  });

  describe('a small fast thing on a calm stage', () => {
    /** `n` display frames with one system that is never calm and says `patch`; what each system saw */
    async function run(patch: () => Rect[] | null, n = 4, between: (r: ReturnType<typeof setup>['renderer'], i: number) => void = () => {}) {
      const { renderer, tick, main } = setup();
      const slow: string[] = [];
      const fast: string[] = [];
      const ms = (x: number) => Math.round(x * 1000);
      await renderer.add({ id: 'slow', calm: () => true, update: (f) => slow.push(`update +${ms(f.dt)}`), draw: (layer, _c, f) => layer === 'air' && slow.push(`draw ${ms(f.t)}${f.area ? ` in ${[f.area.x, f.area.y, f.area.w, f.area.h].join()}` : ''}`) });
      await renderer.add({ id: 'fast', calm: () => false, patch, update: (f) => fast.push(`update +${ms(f.dt)}`), draw: (layer, _c, f) => layer === 'air' && fast.push(`draw ${ms(f.t)}`) });
      renderer.start();
      await renderer.whenReady();
      tick(0);
      for (const log of [slow, fast, main.log]) log.length = 0;
      renderer.resetFrameStats();
      for (let i = 1; i <= n; i++) {
        between(renderer, i);
        tick(i * 16);
      }
      return { slow, fast, clips: main.log.filter((l) => l.startsWith('rect')), stats: renderer.frameStats() };
    }

    it('redraws only its part between two whole frames, the rest as the last whole frame had it', async () => {
      const r = await run(() => [{ x: 100, y: 200, w: 40, h: 20 }]);
      expect(r.stats).toMatchObject({ frames: 4, patches: 2 });
      // 1 device px a world unit here, two px to spare all round
      expect(r.clips).toEqual(['rect:98,198,44,24', 'rect:98,198,44,24']);
      expect(r.fast).toEqual(['update +16', 'draw 16', 'update +16', 'draw 32', 'update +16', 'draw 48', 'update +16', 'draw 64']);
      expect(r.slow).toEqual(['draw 0 in 98,198,44,24', 'update +32', 'draw 32', 'draw 32 in 98,198,44,24', 'update +32', 'draw 64']);
    });

    it('draws the whole stage when the part is not known or too large, and nobody loses time', async () => {
      for (const patch of [() => null, () => [{ x: 0, y: 0, w: 1600, h: 900 }]]) {
        const r = await run(patch);
        expect(r.stats).toMatchObject({ frames: 4, patches: 0 });
        expect(r.clips).toEqual([]);
        expect(r.slow.filter((l) => l.startsWith('update'))).toEqual(Array(4).fill('update +16'));
      }
    });

    it('draws the whole stage after a cut to another view, a resize or a new painting', async () => {
      const spot = () => [{ x: 100, y: 200, w: 40, h: 20 }];
      const cut = await run(spot, 1, (r) => void r.camera.zoomTo(2, { x: 400, y: 250 }, { animate: false }));
      const resized = await run(spot, 1, (r) => void r.resize());
      const painted = await run(spot, 1, (r) => r.invalidate('background'));
      for (const r of [cut, resized, painted]) expect(r.clips).toEqual([]);
    });
  });

  it('joins parts that lie close together, and gives up when they are many or large', () => {
    const at = (x: number, w = 40) => ({ x, y: 0, w, h: 40 });
    const stage = 1600 * 1000;
    expect(patchBoxes([at(0), at(60)], stage)).toEqual([at(0, 100)]);
    expect(patchBoxes([at(0), at(1500)], stage)).toHaveLength(2);
    expect(patchBoxes([at(0, 0), at(1500)], stage)).toEqual([at(1500)]);
    expect(patchBoxes([], stage)).toEqual([]);
    expect(patchBoxes([{ x: 0, y: 0, w: 1000, h: 500 }], stage)).toBeNull();
    const far = Array.from({ length: PATCH_MAX + 1 }, (_, i) => ({ x: (i % 3) * 700, y: Math.floor(i / 3) * 800, w: 100, h: 200 }));
    expect(patchBoxes(far, stage)).toBeNull();
    expect(patchBoxes(far.slice(1), stage)).toHaveLength(PATCH_MAX);
  });

  describe('a close view, as in focus', () => {
    const large = { measure: () => ({ w: 1600, h: 1000, dpr: 2 }) }; // 1 CSS px a world unit
    const closer = (zoom: number) => (r: ReturnType<typeof setup>['renderer']) => void r.camera.zoomTo(zoom, { x: 800, y: 500 }, { animate: false });

    it('rests at half rate up to CALM_SCALE and gets every frame past it', async () => {
      // the first frame paints the background for the new view
      expect((await drawn([], 21, 1000 / 60, closer(CALM_SCALE - 0.1), large)).frames).toBe(11);
      expect((await drawn([], 21, 1000 / 60, closer(CALM_SCALE + 0.1), large)).frames).toBe(21);
      expect((await drawn([{ calm: () => false }], 21, 1000 / 60, closer(2), large)).frames).toBe(21);
    });

    it('is drawn in part round a fast thing, and not at all between whole frames for one out of the view', async () => {
      const run = async (x: number) => {
        const { renderer, tick, main } = setup(large);
        await renderer.add({ id: 'fast', calm: () => false, patch: () => [{ x, y: 500, w: 40, h: 20 }] });
        renderer.start();
        await renderer.whenReady();
        tick(0);
        closer(2)(renderer);
        tick(16);
        renderer.resetFrameStats();
        main.log.length = 0;
        for (let i = 2; i <= 7; i++) tick(i * 16);
        return { ...renderer.frameStats(), clip: main.log.find((l) => l.startsWith('rect')) };
      };
      const near = await run(700);
      expect(near).toMatchObject({ frames: 6, patches: 3, why: { fast: 3 } });
      // 700 is 100 left of the middle, at 4 device px a unit: 1600 − 400, two to spare
      expect(near.clip).toMatch(/1198/);
      expect(await run(100)).toMatchObject({ frames: 3, patches: 0, why: { fast: 3 } });
    });

    it('draws every third frame once the page has stepped back, and every other one again after', async () => {
      const eased = (zoom: number) => (r: ReturnType<typeof setup>['renderer']) => {
        closer(zoom)(r);
        r.ease(true);
      };
      const r = await drawn([], 31, 1000 / 60, eased(EASED_SCALE - 0.1), large);
      expect(r.frames).toBe(11);
      expect(r.total).toBeCloseTo(31 / 60, 5);
      expect((await drawn([], 21, 1000 / 60, eased(EASED_SCALE + 0.1), large)).frames).toBe(11);
      expect((await drawn([{ calm: () => false }], 21, 1000 / 60, eased(1.5), large)).frames).toBe(21);
      const back = (r: ReturnType<typeof setup>['renderer']) => (r.ease(true), r.ease(false));
      expect((await drawn([], 20, 1000 / 60, back)).frames).toBe(10);
    });
  });

  it('draws every frame of a view past the overview while something may be restless there', async () => {
    const phone = { measure: () => ({ w: 390, h: 844, dpr: 2 }), restless: () => true };
    const aside = (r: ReturnType<typeof setup>['renderer']) => r.camera.glideTo({ ...r.camera.pose(), x: r.camera.pose().x - 50 }, { animate: false });
    expect((await drawn([], 20, 1000 / 60, aside, phone)).frames).toBe(20);
    expect((await drawn([], 20, 1000 / 60, () => {}, phone)).frames).toBe(10);
  });

  describe('a phone moved off its resting view', () => {
    const phone = { measure: () => ({ w: 390, h: 844, dpr: 2 }) };
    const moves = {
      'dragged a little': (c: Camera) => c.glideTo({ ...c.pose(), x: c.pose().x - 50 }, { animate: false }),
      'pinched out': (c: Camera) => c.glideTo({ ...c.pose(), zoom: 0.1 }, { animate: false }),
    };
    for (const [name, move] of Object.entries(moves)) {
      it(`${name}: every other frame while everything is calm`, async () => {
        const r = await drawn([], 21, 1000 / 60, (renderer) => move(renderer.camera), phone);
        // the first one paints the background for the new view
        expect(r.frames).toBe(11);
        expect((await drawn([{ calm: () => false }], 20, 1000 / 60, (renderer) => move(renderer.camera), phone)).frames).toBe(20);
      });
    }

    it('a repainted background shows at the next display frame, and half rate goes on after it', async () => {
      const { renderer, tick } = setup(phone);
      let frames = 0;
      await renderer.add({ id: 'counter', calm: () => true, update: () => void frames++ });
      renderer.start();
      await renderer.whenReady();
      tick(0);
      moves['dragged a little'](renderer.camera);
      for (let i = 1; i <= 6; i++) tick(i * 16);
      renderer.invalidate('background');
      frames = 0;
      tick(7 * 16);
      expect(frames).toBe(1);
      for (let i = 8; i <= 17; i++) tick(i * 16);
      expect(frames).toBe(6);
    });

    it('redraws only the parts round a fast thing, as at rest', async () => {
      const { renderer, tick } = setup(phone);
      await renderer.add({ id: 'fast', calm: () => false, patch: () => [{ x: 700, y: 500, w: 40, h: 20 }] });
      renderer.start();
      await renderer.whenReady();
      tick(0);
      moves['dragged a little'](renderer.camera);
      renderer.resetFrameStats();
      for (let i = 1; i <= 6; i++) tick(i * 16);
      expect(renderer.frameStats()).toMatchObject({ frames: 6, patches: 3 });
    });
  });

  it('keeps every frame of a slow display', async () => {
    expect((await drawn([], 10, CALM_FRAME_MS + 1)).frames).toBe(10);
  });
});

describe('a lost GPU (ADR 0431)', () => {
  const lose = (events: EventTarget) => events.dispatchEvent(new Event('contextrestored'));

  it('a running stage makes its caches again, on new canvases, in the next whole frame, once', async () => {
    const out: string[] = [];
    const { events, canvas } = listening();
    const { renderer, offscreen, tick } = setup({ canvas: canvas as unknown as HTMLCanvasElement });
    await renderer.add(recorder('a', out));
    renderer.start();
    await renderer.whenReady();
    tick(0);
    tick(16);
    const made = offscreen.length;
    out.length = 0;
    lose(events);
    expect(out).toEqual([]);
    tick(32);
    expect(out.filter((l) => l === 'a:background' || l === 'a:paper')).toEqual(['a:background', 'a:paper']);
    expect(offscreen.length).toBe(made + 2);
    out.length = 0;
    tick(48);
    expect(out).not.toContain('a:background');
    expect(offscreen.length).toBe(made + 2);
    renderer.dispose();
  });

  it('a frozen stage is drawn at once; a disposed one is let go', async () => {
    const out: string[] = [];
    const { events, canvas } = listening();
    const { renderer } = setup({ canvas: canvas as unknown as HTMLCanvasElement });
    await renderer.add(recorder('a', out));
    await renderer.resize();
    renderer.freeze();
    out.length = 0;
    lose(events);
    expect(out).toContain('a:background');
    renderer.dispose();
    out.length = 0;
    lose(events);
    expect(out).toEqual([]);
  });
});
