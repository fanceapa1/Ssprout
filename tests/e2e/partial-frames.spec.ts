import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';

/**
 * Between two whole frames of a calm garden only the parts round its fast creatures are redrawn
 * (ADR 0427): the stage must look as if it had been drawn whole, with no trace of where they were.
 */

/** The page's animation frames held back until `__tick()` runs them, a 60th of a second apart. */
function holdFrames(): void {
  const real = requestAnimationFrame.bind(globalThis);
  const queue = new Map<number, FrameRequestCallback>();
  let held = false;
  let id = 1e6;
  let ts = 0;
  globalThis.requestAnimationFrame = (cb) => {
    const mine = ++id;
    if (held) queue.set(mine, cb);
    else real((t) => (held ? queue.set(mine, cb) : cb(t)));
    return mine;
  };
  globalThis.cancelAnimationFrame = (n) => void queue.delete(n);
  Object.assign(globalThis, {
    __hold: () => {
      held = true;
      ts = performance.now() + 100;
      return new Promise((r) => real(() => real(r)));
    },
    __tick: () => {
      ts += 1000 / 60;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) cb(ts);
    },
  });
}
declare const __hold: () => Promise<void>;
declare const __tick: () => void;

/** Moments looked at, and the creature's flight: world units a second, straight on. */
const LOOKS = 12;
const FLIGHT = { from: { x: 500, y: 450 }, speed: { x: 300, y: -60 } };
/** The same plants every time, under that flight. */
const PLANTS = 3;

/** What the test reaches in the creatures' simulation, and in the one it steers. */
interface Steered {
  auto: boolean;
  world: { art: { stagger: boolean } };
  spawn(kind: string): Record<string, unknown>[];
}

/**
 * Fly one `kind` along `FLIGHT`, alone: the test moves it, so every run is the same. Of each frame drawn
 * in part: the pixels changed since the whole frame before (`moved`), those that differ from the same
 * moment drawn whole (`off`), and whether it was over a plant (`over`).
 */
async function fly(page: Page, kind: string): Promise<{ moved: number; off: number; over: boolean }[]> {
  return page.evaluate(async ({ kind, looks, from, speed }) => {
    const s = window.sprout!;
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    const g = c.getContext('2d')!;
    const pixels = () => g.getImageData(0, 0, c.width, c.height).data;
    const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let n = 0;
      for (let p = 0; p < a.length; p += 4) if (Math.abs(a[p]! - b[p]!) + Math.abs(a[p + 1]! - b[p + 1]!) + Math.abs(a[p + 2]! - b[p + 2]!) > 30) n++;
      return n;
    };
    const sim = (s.system('fauna') as unknown as { sim: Steered }).sim;
    // no residents, no visits: a slow one waits up to a frame for its part of a pixel (ADR 0427)
    sim.auto = false;
    sim.world.art.stagger = false;
    s.fauna.clear();
    const flyer = sim.spawn(kind)[0]!;
    let [at, beat] = [from, 0.003]; // off the moment a wing changes
    const place = (dt: number) => {
      at = { x: at.x + speed.x * dt, y: at.y + speed.y * dt };
      beat += dt;
      Object.assign(flyer, { ...at, pos: at, id: 1, body: 0, state: 'fly', flutter: beat * 31, flapT: beat, heading: Math.atan2(speed.y, speed.x) });
    };
    place(0);
    flyer.update = place;
    await s.freeze();
    s.fauna.settleArt();
    const plants = s.system('plants') as unknown as { plantBounds(id: string): { x: number; y: number; w: number; h: number } | null };
    const boxes = s.state().plants.flatMap((p) => plants.plantBounds(p.id) ?? []);
    const out: { moved: number; off: number; over: boolean }[] = [];
    for (let i = 0; i < looks; i++) {
      s.unfreeze();
      __tick(); // a whole frame
      const whole = pixels();
      const before = s.frameStats().patches;
      __tick(); // and one in part
      if (s.frameStats().patches === before) throw new Error(`look ${i}: drawn whole, ${JSON.stringify(s.frameStats().why)}`);
      const part = pixels();
      await s.freeze(); // the same moment, drawn whole
      const now = pixels();
      const over = boxes.some((b) => at.x > b.x && at.x < b.x + b.w && at.y > b.y && at.y < b.y + b.h);
      out.push({ moved: differ(whole, now), off: differ(part, now), over });
      s.fauna.step(0.1);
    }
    return out;
  }, { kind, looks: LOOKS, ...FLIGHT });
}

test.describe('a frame drawn in part (ADR 0427)', () => {
  // the owner's window: at a smaller scale a tick moves nothing past the spare pixels round a part
  test.use({ viewport: { width: 1470, height: 752 }, deviceScaleFactor: 2 });

  // the whole garden, and closer, as in focus: the parts are cut out in the view on screen
  for (const [zoom, kind] of [[1, 'swallow'], [1.6, 'dragonfly']] as const) {
    test(`looks like the whole stage while a ${kind} crosses the plants, at ${zoom}×`, async ({ page }) => {
      test.slow();
      // plants, water and air hold still: what differs is the creature
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(holdFrames);
      await openDev(page);
      await page.evaluate(async ({ zoom, seed }) => {
        const s = window.sprout!;
        s.seed(seed);
        s.addPlants(30);
        s.setTime('sunset'); // long shadows
        s.camera.autoFocus(false);
        if (zoom > 1) s.camera.glideTo({ zoom, x: 800, y: 500 }, { animate: false });
        else s.camera.overview({ animate: false });
        await s.camera.settle();
        await s.plantsReady();
        s.plants.settle();
        s.settleAmbience();
        await __hold();
      }, { zoom, seed: PLANTS });
      const r = await fly(page, kind);
      console.log(`${kind} at ${zoom}×, px off of px changed: ${r.map((f) => `${f.off}/${f.moved}`).join(' ')}`);
      expect(r).toHaveLength(LOOKS);
      expect(r.filter((f) => f.over).length, 'looks over a plant').toBeGreaterThan(LOOKS / 2);
      // each frame by itself: a part left out in one of them has as many off as changed
      for (const [i, f] of r.entries()) {
        expect(f.moved, `pixels changed, look ${i}`).toBeGreaterThan(40);
        expect(f.off, `pixels off, look ${i}`).toBeLessThan(f.moved * 0.05);
      }
    });
  }
});
