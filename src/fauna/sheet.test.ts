/** The koi compose on the frame's sheet, and only those a close view can show (ADR 0427). */
import { describe, expect, it, vi } from 'vitest';
import { PaintRecorder } from '../scene/paint-record';
import { gardenScene } from '../scene/geometry';
import { loadAllCreatures } from './creatures/registry';
import { FaunaSim } from './sim';

await loadAllCreatures();

/** A context showing `view` of the world at one pixel per unit; everything drawn is ignored. */
function showing(view: { x: number; y: number; w: number; h: number }): CanvasRenderingContext2D {
  const own: Record<string, unknown> = {
    canvas: { width: view.w, height: view.h },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: -view.x, f: -view.y }),
  };
  return new Proxy({}, { get: (_, k) => own[k as string] ?? (() => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
}

describe('the koi on the frame\'s sheet', () => {
  it('composes every fish in view once, and none out of it', () => {
    const uninstall = new PaintRecorder({ hash: false }).install();
    try {
      const sim = new FaunaSim({ scene: gardenScene, seed: 3, auto: false });
      sim.hourOverride = 12;
      sim.spawn('koi', { count: 1 });
      sim.spawn('koi', { count: 1 });
      // they fade in: half a second makes them show
      for (let i = 0; i < 5; i++) sim.update(0.1, 0);
      const cell = vi.spyOn(sim.world.art, 'cell');
      const owners = () => new Set(cell.mock.calls.map((c) => c[0])).size;
      sim.draw('underwater', showing({ x: 0, y: 0, w: 1600, h: 1000 }));
      expect(owners()).toBe(2);
      cell.mockClear();
      sim.draw('underwater', showing({ x: 0, y: 0, w: 60, h: 40 }));
      expect(owners()).toBe(0);
    } finally {
      uninstall();
    }
  });
});
