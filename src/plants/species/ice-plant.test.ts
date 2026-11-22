import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import { floraOf } from '../flora';
import { openness, silhouette } from '../lib/ice-plant-paint';
import { smallSuite } from '../lib/suites';
import { allSpecies, getSpecies } from '../registry';
import icePlant, { planIcePlant } from './ice-plant';

smallSuite('ice-plant');

const plan = (seed: number) => planIcePlant(createRng(seed).fork('ice-plant').fork('plan'));

describe('ice plant', () => {
  it('seeds vary the colourway: magenta, hot pink and crimson all turn up', () => {
    const seen = new Set<string>();
    for (let s = 1; s <= 60; s++) seen.add(plan(s).colourway);
    expect([...seen].sort()).toEqual(['crimson', 'hot-pink', 'magenta']);
  });

  it('is a low mat of 4–5 lobes with a hundred or so flowers spaced over the leaves, each opening after its lobe is under way', () => {
    for (let s = 1; s <= 30; s++) {
      const p = plan(s);
      expect(p.lobes.length).toBeGreaterThanOrEqual(4);
      expect(p.lobes.length).toBeLessThanOrEqual(5);
      const flowers = p.lobes.flatMap((l) => l.flowers.length);
      const n = flowers.reduce((a, b) => a + b, 0);
      expect(n, `seed ${s}`).toBeGreaterThan(80);
      expect(n, `seed ${s}: the leaves show between the flowers`).toBeLessThan(200);
      for (const l of p.lobes) expect(l.lobe.h, `seed ${s}: a mat, not a heap`).toBeLessThanOrEqual(7.5);
      for (const l of p.lobes) for (const f of l.flowers) {
        expect(f.open[0]).toBeGreaterThanOrEqual(l.window[1] - 0.14 - 1e-9);
        expect(f.open[1]).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it('gathers its daisies in drifts, some half open, some edge on, over tufts of fingers', () => {
    let half = 0;
    let edge = 0;
    let all = 0;
    const cv: number[] = [];
    for (let s = 1; s <= 20; s++) {
      const p = plan(s);
      const main = p.lobes.find((l) => l.lobe.rx > 16)!;
      expect(main.fingers.length, `seed ${s}`).toBeGreaterThan(80);
      const fs = main.flowers;
      const cells = new Array<number>(25).fill(0);
      for (const f of fs) cells[Math.min(4, Math.floor((f.a + 1) * 2.5)) * 5 + Math.min(4, Math.floor((f.b + 1) * 2.5))]!++;
      const inside = cells.filter((_, i) => Math.hypot(((i / 5) | 0) * 0.4 - 0.8, (i % 5) * 0.4 - 0.8) < 0.9);
      const mean = inside.reduce((a, b) => a + b, 0) / inside.length;
      cv.push(inside.reduce((a, b) => a + (b - mean) ** 2, 0) / inside.length / mean);
      for (const f of p.lobes.flatMap((l) => l.flowers)) {
        all++;
        if (f.maxOpen < 0.8) half++;
        if (f.tilt < 0.22) edge++;
      }
    }
    expect(half / all).toBeGreaterThan(0.2);
    expect(edge / all).toBeGreaterThan(0.1);
    expect(cv.reduce((a, b) => a + b, 0) / cv.length, 'drifts: counts per patch vary more than chance').toBeGreaterThan(1.2);
  });

  it('opens flowers smoothly: no step bigger than a few percent per 1/400 of growth', () => {
    const p = plan(4);
    for (const f of p.lobes.flatMap((l) => l.flowers).slice(0, 80)) {
      let prev = openness(0, f.open);
      for (let i = 1; i <= 400; i++) {
        const cur = openness(i / 400, f.open);
        expect(Math.abs(cur - prev)).toBeLessThan(0.05);
        prev = cur;
      }
      expect(openness(1, f.open)).toBe(1);
    }
  });

  it('stays inside its low box (70 design units wide, anchor .5/.55) at full growth', () => {
    const h = (70 * icePlant.size.h) / icePlant.size.w;
    for (let s = 1; s <= 40; s++) {
      for (const { lobe } of plan(s).lobes) {
        for (const q of silhouette(lobe, 1)) {
          expect(Math.abs(q.x), `seed ${s}`).toBeLessThan(31);
          expect(q.y, `seed ${s}`).toBeGreaterThan(-h * 0.55 + 4);
          expect(q.y, `seed ${s}`).toBeLessThan(h * 0.45 - 3);
        }
      }
    }
  });

  it('is a garden plant of the Mediterranean only: no wild range, cultivated there, offered by no existing garden', () => {
    const r = icePlant.range;
    expect(r.realms).toEqual([]);
    expect(r.cultivatedIn).toEqual(['mediterranean']);
    expect(icePlant.habitats).toEqual(['meadow', 'rock', 'path']);
    const profiles = [
      { realm: 'japan', biomes: ['garden'], climate: 'warm-temperate', cultivated: true },
      { realm: 'japan', biomes: ['montane-stream', 'wet-cliff'], climate: 'cool-temperate', cultivated: false },
      { realm: 'n-africa-arabia', biomes: ['desert'], climate: 'arid', cultivated: true },
    ] as const;
    for (const pr of profiles) {
      expect(floraOf(allSpecies(), { ...pr, biomes: [...pr.biomes] }).map((s) => s.id)).not.toContain('ice-plant');
    }
    expect(floraOf(allSpecies(), { realm: 'mediterranean', biomes: ['garden', 'coast'], climate: 'warm-temperate', cultivated: true }).map((s) => s.id)).toContain('ice-plant');
    expect(getSpecies('ice-plant')).toBe(icePlant);
  });
});
