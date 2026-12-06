/**
 * A creature's first appearance waits for its sprites when the sim is the running app's (GO5b,
 * ADR 0394): nothing is drawn until the pieces are in, and then the same creature is.
 */
import { describe, expect, it } from 'vitest';
import type { PlantInstance } from '../core/state';
import { PaintRecorder } from '../scene/paint-record';
import { COAST } from '../scenery/coast';
import { COAST_FAUNA } from '../scenery/coast/fauna';
import { loadAllCreatures } from './creatures/registry';
import type { RockThrush } from './creatures/rock-thrush';
import { FaunaSim } from './sim';

await loadAllCreatures();

const plants: PlantInstance[] = [];
const ONLY = COAST_FAUNA.filter((r) => r.kind === 'rock-thrush');

/** A context that only counts the images drawn. */
function counting(): { ctx: CanvasRenderingContext2D; images: () => number } {
  let n = 0;
  const ctx = new Proxy({}, { get: (_, k) => (k === 'drawImage' ? () => n++ : () => undefined) }) as unknown as CanvasRenderingContext2D;
  return { ctx, images: () => n };
}

function thrushIn(stagger: boolean): { sim: FaunaSim; thrush: RockThrush } {
  const sim = new FaunaSim({ scene: COAST.geometry, seed: 4, habitat: COAST.fauna, auto: false });
  sim.setGarden(plants, ONLY, () => undefined);
  sim.hourOverride = 12;
  sim.world.art.stagger = stagger;
  const thrush = sim.spawn('rock-thrush', { forced: true })[0] as RockThrush;
  return { sim, thrush };
}

const drawAll = (t: RockThrush, sim: FaunaSim, ctx: CanvasRenderingContext2D) => {
  for (const layer of ['entities', 'air'] as const) t.draw(layer, ctx, sim.world);
};

/** Painting runs on the recorder's stand-in canvases (there is no canvas in Node). */
function recorded(fn: () => void): void {
  const uninstall = new PaintRecorder({ hash: false }).install();
  try {
    fn();
  } finally {
    uninstall();
  }
}

describe('a first appearance in pieces (GO5b, ADR 0394)', () => {
  it('draws nothing while its sprites are painted in idle time, then draws', () => {
    recorded(() => {
      const { sim, thrush } = thrushIn(true);
      const a = counting();
      drawAll(thrush, sim, a.ctx);
      expect(a.images()).toBe(0);
      expect(sim.world.art.pending).toBe(1);
      sim.world.art.paintPending(0, () => 0);
      drawAll(thrush, sim, a.ctx);
      expect(a.images()).toBe(0);
      sim.world.art.paintPending(Infinity);
      expect(sim.world.art.pending).toBe(0);
      drawAll(thrush, sim, a.ctx);
      expect(a.images()).toBeGreaterThan(0);
    });
  });

  it('paints in the frame when the sim is not the running app (tests, the studio)', () => {
    recorded(() => {
      const { sim, thrush } = thrushIn(false);
      const a = counting();
      drawAll(thrush, sim, a.ctx);
      expect(a.images()).toBeGreaterThan(0);
      expect(sim.world.art.pending).toBe(0);
    });
  });
});
