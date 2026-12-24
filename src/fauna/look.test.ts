/** Which part of the stage a creature needs redrawn, and how fast it moves (ADR 0427). docs/TESTING.md > P4. */
import { describe, expect, it } from 'vitest';
import { PaintRecorder } from '../scene/paint-record';
import { gardenScene } from '../scene/geometry';
import { loadAllCreatures } from './creatures/registry';
import { lookOf, paceBetween } from './look';
import { FaunaSim } from './sim';
import { ArtCache } from './sprite';

await loadAllCreatures();

const img = { width: 10, height: 20 } as unknown as CanvasImageSource;
const other = { width: 10, height: 20 } as unknown as CanvasImageSource;
const art = new ArtCache();
const rect = (draw: Parameters<typeof lookOf>[1]) => {
  const r = lookOf(art, draw)?.rect;
  return r && [r.x, r.y, r.w, r.h].map((v) => Math.round(v * 100) / 100 + 0);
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

describe('the look of a drawing', () => {
  it('follows transforms, saves and every form of drawImage', () => {
    expect(rect((c) => c.drawImage(img, 5, 6))).toEqual([5, 6, 10, 20]);
    expect(rect((c) => c.drawImage(img, 0, 0, 1, 1, 2, 3, 4, 5))).toEqual([2, 3, 4, 5]);
    expect(
      rect((c) => {
        c.save();
        c.translate(100, 50);
        c.rotate(Math.PI / 2);
        c.scale(2, 1);
        c.drawImage(img, 0, 0, 10, 4);
        c.restore();
        c.drawImage(img, 90, 60, 1, 1);
      }),
    ).toEqual([90, 50, 10, 20]);
    const back = lookOf(art, (c) => {
      const m = c.getTransform();
      c.setTransform(2, 0, 0, 2, 7, 0);
      c.setTransform(m);
      c.drawImage(img, 1, 1);
    });
    expect(back?.rect).toEqual({ x: 1, y: 1, w: 10, h: 20 });
  });

  it('is empty when nothing is drawn, and unknown when something else than an image is', () => {
    expect(lookOf(art, () => {})?.rect.w).toBe(0);
    expect(lookOf(art, (c) => c.fillRect(0, 0, 1, 1))).toBeNull();
  });

  it('counts what moves inside a picture composed on the sheet, without composing it', () => {
    const swim = (tail: number) =>
      lookOf(art, (ctx) => {
        const cell = art.cell({}, 0, 40, (c, x, y) => {
          c.setTransform(art.res, 0, 0, art.res, x, y);
          c.drawImage(img, tail, 0);
        });
        ctx.drawImage(cell.canvas as CanvasImageSource, cell.x, cell.y, 40, 40, 100, 100, 20, 20);
      })!;
    expect(swim(0).rect).toEqual({ x: 100, y: 100, w: 20, h: 20 });
    expect(paceBetween(swim(0), swim(3), 0.5, false)).toBeCloseTo(6);
  });

  it('takes the farthest corner, and a quick fade, a new set of pictures or a wing beat as fast', () => {
    const at = (x: number, w = 10, alpha = 1, image = img) =>
      lookOf(art, (c) => {
        c.globalAlpha = alpha;
        c.drawImage(image, x, 0, w, 1);
      })!;
    expect(paceBetween(at(0), at(1), 0.1, false)).toBeCloseTo(10);
    expect(paceBetween(at(0, 10), at(1, 14), 0.1, false)).toBeCloseTo(50);
    expect(paceBetween(at(0), at(0, 10, 0.9), 0.1, false)).toBe(0);
    expect(paceBetween(at(0), at(0, 10, 0.5), 0.1, false)).toBe(Infinity);
    expect(paceBetween(at(0), lookOf(art, () => {})!, 0.1, false)).toBe(Infinity);
    expect(paceBetween(at(0), at(0, 10, 1, other), 0.1, false)).toBe(0);
    expect(paceBetween(at(0), at(0, 10, 1, other), 0.1, true)).toBe(Infinity);
  });
});

describe('the areas round the fast creatures', () => {
  const garden = () => {
    const sim = new FaunaSim({ scene: gardenScene, seed: 3, auto: false });
    sim.hourOverride = 12;
    return sim;
  };
  /** a step, asked after as the renderer does between frames */
  const step = (sim: FaunaSim, limit: number) => {
    const fast = sim.anyFaster(limit);
    sim.update(1 / 60, 0);
    return { fast, areas: sim.fastAreas(limit) };
  };

  it('covers a bird in the air where it was and where it is, and is small', () => {
    recorded(() => {
      const sim = garden();
      const c = sim.spawn('butterfly')[0]!;
      for (let i = 0; i < 600 && (c.x < 300 || c.x > 1300); i++) sim.update(1 / 30, 0);
      step(sim, 15);
      step(sim, 15);
      const at = () => lookOf(sim.world.art, (ctx) => c.draw('air', ctx, sim.world))!.rect;
      const was = at();
      const { fast, areas } = step(sim, 15);
      expect(fast).toBe(true);
      expect(areas).toHaveLength(1);
      const r = areas![0]!;
      for (const p of [was, at()]) {
        expect(p.w).toBeGreaterThan(0);
        expect(r.x <= p.x && r.y <= p.y && r.x + r.w >= p.x + p.w && r.y + r.h >= p.y + p.h).toBe(true);
      }
      expect(was).not.toEqual(at());
      expect(r.w * r.h).toBeLessThan(100 * 100);
    });
  });

  it('gives each koi its own area: the tail beats faster than the body swims', () => {
    recorded(() => {
      const sim = garden();
      const fish = [sim.spawn('koi')[0]!, sim.spawn('koi')[0]!];
      for (let i = 0; i < 600; i++) sim.update(1 / 30, 0);
      let counted = 0;
      let body = 0;
      for (let i = 0; i < 240; i++) {
        const { x, y } = fish[0]!;
        const { areas } = step(sim, 15);
        if (areas?.length) counted++;
        body = Math.max(body, Math.hypot(fish[0]!.x - x, fish[0]!.y - y) * 60);
      }
      expect(body).toBeLessThan(15);
      expect(counted).toBeGreaterThan(60);
    });
  });

  it('is nothing when nothing is fast, or what is fast is out of view', () => {
    recorded(() => {
      const sim = garden();
      const c = sim.spawn('swallow')[0]!;
      step(sim, 15);
      step(sim, 15);
      expect(step(sim, 1e9).areas).toEqual([]);
      sim.setView({ x: c.x + 3000, y: 0, w: 100, h: 100 });
      step(sim, 15);
      step(sim, 15);
      expect(step(sim, 15)).toEqual({ fast: false, areas: [] });
    });
  });

  it('is not known right after a pause between two looks', () => {
    recorded(() => {
      const sim = garden();
      sim.spawn('butterfly');
      sim.setView({ x: -5000, y: -5000, w: 12000, h: 12000 });
      step(sim, 15);
      for (let i = 0; i < 30; i++) sim.update(1 / 60, 0);
      expect(sim.anyFaster(15)).toBe(true);
      expect(step(sim, 15).areas).toHaveLength(1);
    });
  });
});
