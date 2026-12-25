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

/**
 * Fly `kind` over the garden. Over the frames drawn in part: the pixels that changed since the whole frame
 * before (`moved`), and those that differ from the same moment drawn whole (`off`).
 */
async function fly(page: Page, kind: string): Promise<{ parts: number; moved: number; off: number }> {
  return page.evaluate(async (kind) => {
    const s = window.sprout!;
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    const g = c.getContext('2d')!;
    const pixels = () => g.getImageData(0, 0, c.width, c.height).data;
    const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let n = 0;
      for (let p = 0; p < a.length; p += 4) if (Math.abs(a[p]! - b[p]!) + Math.abs(a[p + 1]! - b[p + 1]!) + Math.abs(a[p + 2]! - b[p + 2]!) > 30) n++;
      return n;
    };
    s.fauna.clear();
    let [parts, moved, off] = [0, 0, 0];
    for (let i = 0; i < 300 && parts < 10; i++) {
      const v = s.camera.state().view.visible;
      const here = s.fauna.list().filter((f) => f.kind === kind);
      if (!here.length) s.fauna.spawn(kind);
      if (!here.some((f) => f.x > v.x + 60 && f.x < v.x + v.w - 60 && f.y > v.y + 30 && f.y < v.y + v.h - 30)) {
        s.fauna.step(0.2);
        s.fauna.settleArt();
        continue;
      }
      __tick();
      __tick();
      const whole = pixels();
      const before = s.frameStats().patches;
      __tick();
      if (s.frameStats().patches === before) {
        // it sits on a flower: on to its next flight
        s.fauna.step(0.5);
        continue;
      }
      const part = pixels();
      await s.freeze(); // the same moment, drawn whole
      const now = pixels();
      s.unfreeze();
      parts++;
      moved += differ(whole, now);
      off += differ(part, now);
      s.fauna.step(0.1);
    }
    return { parts, moved, off };
  }, kind);
}

test.describe('a frame drawn in part (ADR 0427)', () => {
  // the owner's window: at a smaller scale a tick moves nothing past the spare pixels round a part
  test.use({ viewport: { width: 1470, height: 752 }, deviceScaleFactor: 2 });

  // the whole garden, and closer, as in focus: the parts are cut out in the view on screen
  // (a swallow flies above the closer one; a dragonfly is thin and hovers, so it changes fewer pixels)
  for (const [zoom, kind, least] of [[1, 'swallow', 500], [1.6, 'dragonfly', 200]] as const) {
    test(`looks like the whole stage while a ${kind} crosses the plants, at ${zoom}×`, async ({ page }) => {
      test.slow();
      // plants, water and air hold still: what differs is the creature
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(holdFrames);
      await openDev(page);
      await page.evaluate(async (zoom) => {
        const s = window.sprout!;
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
      }, zoom);
      const r = await fly(page, kind);
      expect(r.parts, 'frames drawn in part').toBeGreaterThan(4);
      expect(r.moved, 'pixels it changed').toBeGreaterThan(least);
      // residents moving less than a pixel wait for the next whole frame: 60 px at most, where a part left out is 200 and more
      expect(r.off, 'pixels off').toBeLessThan(Math.max(r.moved * 0.05, 60));
      console.log(`parts at ${zoom}×: ${r.parts} frames, ${r.off} px off of ${r.moved}`);
    });
  }
});
