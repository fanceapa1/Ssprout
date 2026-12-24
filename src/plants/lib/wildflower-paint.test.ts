import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import type { Pt } from '../../paint';
import { getSpecies } from '../registry';
import { recordingPainter } from './small-recorder';
import { blade, leafForm } from './wildflower-paint';

/** The six first plants (devlog 280). Their marks are plain fills, which `smallSuite` cannot follow one by one. */
const FIRST = ['violet', 'white-clover', 'maidenhair-fern', 'wild-strawberry', 'forget-me-not', 'dandelion'];

/** What a plant's marks cover (design units), without its thin ground shade and the washes over the whole box. */
function extent(id: string, seed: number, growth: number): { x0: number; x1: number; y0: number } {
  const def = getSpecies(id)!;
  const { painter, calls } = recordingPainter(def.size.w, def.size.h);
  def.draw(painter, createRng(seed).fork(def.id), { w: def.size.w, h: def.size.h, growth });
  const e = { x0: 0, x1: 0, y0: 0 };
  for (const c of calls) {
    if (c.method !== 'layer.fill') continue;
    if ((c.args[3] as number) < 0.2) continue;
    const poly = c.args[1] as Pt[];
    if (poly.length === 4 && poly[0]!.x === -35 && poly[1]!.x === 35) continue;
    for (const q of poly) {
      e.x0 = Math.min(e.x0, q.x);
      e.x1 = Math.max(e.x1, q.x);
      e.y0 = Math.min(e.y0, q.y);
    }
  }
  return e;
}

describe('the six first plants', () => {
  it.each(FIRST)('%s stays inside its box when grown', (id) => {
    for (let seed = 1; seed <= 40; seed++) {
      const e = extent(id, seed, 1);
      expect(e.x0, `seed ${seed}`).toBeGreaterThan(-35);
      expect(e.x1, `seed ${seed}`).toBeLessThan(35);
      expect(e.y0, `seed ${seed}`).toBeGreaterThan(-60);
    }
  }, 60_000);

  it.each(FIRST)('%s spreads and rises without a jump', (id) => {
    let prev = extent(id, 4, 0);
    for (let i = 1; i <= 100; i++) {
      const e = extent(id, 4, i / 100);
      for (const k of ['x0', 'x1', 'y0'] as const) expect(Math.abs(e[k] - prev[k]), `${k} at ${i / 100}`).toBeLessThan(5);
      prev = e;
    }
  }, 60_000);
});

describe('leaves', () => {
  const form = leafForm([[0, 0], [0.5, 0.5], [1, 0]], { teeth: 5, depth: 0.05 });

  it('a form runs from the base to the tip, teeth and all', () => {
    expect(form[0]).toEqual([0, 0]);
    expect(form.at(-1)).toEqual([1, 0]);
    expect(Math.max(...form.map(([, v]) => v))).toBeGreaterThan(0.5);
  });

  it('a turned half is narrower than the other', () => {
    const g = blade(form, { at: { x: 0, y: 0 }, angle: -Math.PI / 2, length: 10, width: 6, lit: 0.5 });
    const [lit, dark] = [g.point(0.5, -0.5), g.point(0.5, 0.5)];
    expect(Math.abs(dark.x)).toBeCloseTo(3);
    expect(Math.abs(lit.x)).toBeCloseTo(1.5);
    // light comes from the upper left
    expect(dark.x).toBeGreaterThan(lit.x);
  });
});
