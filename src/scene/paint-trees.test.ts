/**
 * The garden trees' structure (docs/systems/scene.md › Trees): the leaf sprays stay on the pads the
 * crown lights and reflections read, every limb grows out of wood, and the same seed paints the same tree.
 */
import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { createPainter } from '../paint';
import { makeCanvas } from '../paint/canvas';
import { gardenScene } from './geometry';
import { SHRUBS, TREES } from './layout';
import { PaintRecorder } from './paint-record';
import { paintShrub, paintTree, tiersOf, woodOf } from './paint-trees';

const formOf = (t: (typeof TREES)[number]) => {
  const tiers = tiersOf(t, createRng(t.id).fork('tiers'));
  return { tiers, form: woodOf(t, tiers, createRng(t.id).fork('wood')) };
};

describe('garden trees', () => {
  it.each(TREES.map((t) => [t.id, t] as const))('%s: the sprays stay on their pads, and each pad has leaves in front', (_, t) => {
    const { tiers } = formOf(t);
    for (const [i, [x, y, r]] of t.pads.entries()) {
      const own = tiers.filter((q) => q.id.startsWith(`${i}-`));
      expect(own.length, `pad ${i}`).toBeGreaterThanOrEqual(3);
      expect(own.some((q) => q.front), `pad ${i} front`).toBe(true);
      for (const q of own) {
        expect(Math.abs(q.x - x) + q.w, q.id).toBeLessThan(r * 1.25);
        expect(Math.abs(q.y - y) + q.h, q.id).toBeLessThan(r * 0.8);
      }
    }
  });

  it.each(TREES.map((t) => [t.id, t] as const))('%s: limbs and twigs start inside the wood that carries them and thin toward the tip', (_, t) => {
    const { form } = formOf(t);
    const all = [...form.stems, ...form.limbs, ...form.twigs];
    for (const w of [...form.limbs, ...form.twigs]) {
      const a = w.path[0]!;
      const held = all.some((q) => q !== w && q.path.some((b, i) => Math.hypot(a.x - b.x, a.y - b.y) <= q.hw[i]! + 2.5));
      expect(held, `${Math.round(a.x)},${Math.round(a.y)}`).toBe(true);
      expect(w.hw[w.hw.length - 1]!).toBeLessThan(Math.max(...w.hw));
    }
    for (const r of form.roots) expect(r.path[r.path.length - 1]!.y).toBeGreaterThan(t.base.y);
  });

  it('roots stay clear of the slots', () => {
    for (const t of TREES) {
      for (const r of formOf(t).form.roots) {
        const tip = r.path[r.path.length - 1]!;
        for (const s of gardenScene.slots) expect(Math.hypot(tip.x - s.x, (tip.y - s.y) * 2), `${t.id} ${s.id}`).toBeGreaterThan(12);
      }
    }
  });

  it('paints the same tree and shrub twice', () => {
    const run = () => {
      const rec = new PaintRecorder({ exact: true });
      const uninstall = rec.install();
      try {
        const p = createPainter(makeCanvas(900, 600), { seed: 'trees' });
        for (const _ of paintTree(p, createRng('t'), TREES[3]!));
        for (const _ of paintShrub(p, createRng('s'), SHRUBS[0]!));
        return rec.hash;
      } finally {
        uninstall();
      }
    };
    run();
    expect(run()).toBe(run());
  });
});
