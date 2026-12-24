import { afterEach, describe, expect, it } from 'vitest';
import { castPlate } from '../ambience/cast';
import { PHASES } from '../ambience/daylight';
import { paintSceneSync } from '../scene/background';
import { PaintRecorder, RecordingCanvas } from '../scene/paint-record';
import { skyPlate, skyPlateSizes } from '../scene/sky-light';
import { sceneries } from '../scenery/registry';

/**
 * On an Android phone everything multiplied under a clip was missing (ADR 0426): what is painted that
 * way is painted on a canvas in main memory (`PAINTED_ON`).
 */
interface Tally {
  /** clipped multiplies on canvases in main memory, and on the others (by size) */
  memory: number;
  gpu: string[];
}

const plain = RecordingCanvas.prototype.getContext;
const restore: (() => void)[] = [];
afterEach(() => restore.splice(0).forEach((f) => f()));

function watch(): Tally {
  const tally: Tally = { memory: 0, gpu: [] };
  const made = new WeakMap<RecordingCanvas, object>();
  RecordingCanvas.prototype.getContext = function (this: RecordingCanvas, _type?: string, opts?: CanvasRenderingContext2DSettings) {
    const known = made.get(this);
    if (known) return known;
    const inner = plain.call(this) as Record<string, unknown>;
    let clipped = false;
    const saved: boolean[] = [];
    const ctx = new Proxy(inner, {
      get: (t, key) => {
        const v = t[key as string];
        if (typeof v !== 'function') return v;
        return (...args: unknown[]) => {
          if (key === 'save') saved.push(clipped);
          else if (key === 'restore') clipped = saved.pop() ?? false;
          else if (key === 'clip') clipped = true;
          else if (key === 'drawImage' && clipped && t.globalCompositeOperation === 'multiply') {
            if (opts?.willReadFrequently) tally.memory++;
            else tally.gpu.push(this.tag());
          }
          return (v as (...a: unknown[]) => unknown)(...args);
        };
      },
      set: (t, key, v) => ((t[key as string] = v), true),
    });
    made.set(this, ctx);
    return ctx;
  } as typeof plain;
  restore.push(() => (RecordingCanvas.prototype.getContext = plain), new PaintRecorder({ hash: false }).install());
  return tally;
}

describe('the big paintings are painted in main memory', () => {
  for (const s of sceneries(new URLSearchParams('oasis&coast'))) {
    it(`${s.id}: no clipped multiply on a GPU canvas (landscape, boulders, sky and light plates)`, async () => {
      await s.painters.load();
      const tally = watch();
      paintSceneSync(s.art, { rect: { x: 0, y: 0, w: 1600, h: 1000 }, scale: 0.25 }, { quality: 'draft' });
      for (const phase of PHASES) {
        skyPlate(s.sky, skyPlateSizes(s.sky, s.geometry.pond), s.art.seed, phase);
        castPlate(s.geometry, s.light, 'light', phase);
      }
      expect(tally.gpu).toEqual([]);
      expect(tally.memory).toBeGreaterThan(0);
    }, 60_000);
  }
});
