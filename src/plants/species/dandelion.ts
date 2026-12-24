import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, mix, saturate, shade, type Pigment, type WetLayer } from '../../paint';
import { dandelionBud, dandelionClock, dandelionHead, dandelionLeaf } from '../lib/dandelion-paint';
import { ease, easeOut, lerp, smooth, stagger, visible } from '../lib/small-growth';
import { plantFrame, seedMound } from '../lib/small-paint';
import { SMALL_DESIGN, SMALL_SIZE } from '../lib/small-size';
import { UP, makeStem, pointAt, stemPoints, type StemPlan } from '../lib/small-structure';
import { GREENS, PETALS, foot, leafTones, paintBlade, paintStalk, settle } from '../lib/wildflower-paint';
import type { SpeciesDef } from '../types';

/**
 * Dandelion (tanpopo): a flat rosette of jagged, back-toothed leaves; hollow stalks carrying
 * round heads of countless narrow golden florets in rings — and sometimes one stalk already
 * holding a pale seed clock, a sphere of fine silk.
 */

interface Leaf {
  angle: number;
  length: number;
  width: number;
  curve: number;
  teeth: number;
  window: [number, number];
  tone: Pigment;
}

interface Head {
  stem: StemPlan;
  tilt: number;
  roll: number;
  size: number;
  clock: boolean;
  /** ray florets per ring, outermost first: [angle, length factor] */
  rings: { a: number; len: number }[][];
  /** seed clock filaments: direction on the sphere (u across, h up, z toward the viewer) */
  silk: { u: number; h: number; z: number; len: number }[];
  bud: [number, number];
  open: [number, number];
}

export interface DandelionPlan {
  leaves: Leaf[];
  heads: Head[];
  gold: Pigment;
}

export function planDandelion(rng: Rng): DandelionPlan {
  const green = jitter(mix(PIGMENTS.sage, PIGMENTS.sap, 0.4), rng, 0.03);
  const gold = jitter(mix(PIGMENTS.gold, '#edb600', 0.6), rng, 0.02);
  const n = rng.int(6, 9);
  const rot = rng.range(0, 1);
  const leaves: Leaf[] = [];
  for (let i = 0; i < n; i++) {
    // a rosette seen from the side: leaves fan from almost flat to steeply up
    const u = (i + rot) / n - 0.5;
    leaves.push({
      angle: UP + u * 2.9 + rng.gaussian(0, 0.12),
      length: rng.range(13, 19) * (1 - Math.abs(u) * 0.35),
      width: rng.range(3.4, 4.6),
      curve: rng.gaussian(0, 0.12) - u * 0.25,
      teeth: rng.int(3, 5),
      window: [...stagger(i, n, [0.06, 0.48], 0.45)] as [number, number],
      tone: jitter(green, rng, 0.035),
    });
  }
  const nh = rng.int(2, 3);
  const clockAt = rng.chance(0.4) ? rng.int(0, nh - 1) : -1;
  const heads: Head[] = [];
  const flip = rng.chance(0.5) ? 1 : -1;
  for (let i = 0; i < nh; i++) {
    const side = (i % 2 === 0 ? 1 : -1) * flip;
    const rings: { a: number; len: number }[][] = [];
    for (const [count, len] of [
      [26, 1],
      [20, 0.78],
      [14, 0.55],
    ] as const) {
      const ring: { a: number; len: number }[] = [];
      const r0 = rng.range(0, Math.PI * 2);
      for (let j = 0; j < count; j++) ring.push({ a: r0 + (j / count) * Math.PI * 2 + rng.gaussian(0, 0.06), len: len * rng.range(0.85, 1.12) });
      rings.push(ring);
    }
    const silk: Head['silk'] = [];
    for (let j = 0; j < 34; j++) {
      const h = rng.range(-1, 1);
      const a = rng.range(0, Math.PI * 2);
      const ring = Math.sqrt(1 - h * h);
      silk.push({ u: Math.cos(a) * ring, h, z: Math.sin(a) * ring, len: rng.range(0.85, 1.1) });
    }
    heads.push({
      stem: makeStem(rng, { length: rng.range(22, 32) * (i === 0 ? 1 : rng.range(0.72, 0.9)) * (i === clockAt ? 1.12 : 1), angle: UP + side * rng.range(0.14, 0.38) * (i === 0 ? 0.6 : i === 1 ? 1.5 : 2), bend: -side * rng.range(0, 0.3), segments: 8 }),
      tilt: rng.range(0.45, 0.8),
      roll: UP + side * rng.range(0, 0.4),
      size: rng.range(5.2, 6.4),
      clock: i === clockAt,
      rings,
      silk,
      bud: [...stagger(i, nh, [0.45, 0.76], 0.6)] as [number, number],
      open: [...stagger(i, nh, [0.75, 1], 0.7)] as [number, number],
    });
  }
  return { leaves, heads, gold };
}

const STEM = mix(PIGMENTS.sap, PIGMENTS.sakura, 0.18);
const STALK = { lit: mix(STEM, '#f0e6c0', 0.55), body: STEM, deep: mix(shade(STEM, 0.36), '#8a5a50', 0.3) };

function drawLeaf(L: WetLayer, rng: Rng, l: Leaf, back: number, g: number) {
  const k = ease(g, l.window[0], l.window[1]);
  if (!visible(k)) return;
  const held = rng.fork('held');
  const e = smooth(k);
  const near = held.chance(0.5);
  const turned = held.range(0.55, 1);
  const t = leafTones(mix(saturate(l.tone, 1.28), '#3f6547', 0.28 * back));
  paintBlade(
    L,
    rng.fork('blade'),
    dandelionLeaf(rng.fork('form'), l.teeth),
    {
      at: { x: 0, y: -0.3 },
      angle: lerp(UP, l.angle, e),
      length: l.length * 1.06 * e,
      width: l.width * 1.7 * lerp(0.3, 1, e) * e,
      curve: (l.curve + held.range(-0.1, 0.1)) * e,
      lit: near ? 1 : turned,
      dark: near ? turned : 1,
    },
    { ...t, vein: mix(t.vein, '#e9b7a4', 0.35) },
    { alpha: smooth(k * 5), midrib: 1.7, veins: l.teeth, sweep: 0.05, veinSpan: [0.26, 0.76], cast: 0.1 },
  );
}

function drawHead(L: WetLayer, rng: Rng, h: Head, plan: DandelionPlan, g: number) {
  const grow = ease(g, h.bud[0] - 0.16, h.open[0] + 0.05);
  if (!visible(grow)) return;
  const budK = ease(g, h.bud[0], h.bud[1]);
  const openK = smooth(ease(g, h.open[0], h.open[1]));
  const pts = stemPoints(h.stem, grow, 1);
  // hollow, pale stalks with a blush toward the base
  paintStalk(L, pts, 1.05, STALK, { alpha: smooth(grow * 4), tip: 0.82 });
  if (!visible(budK)) return;
  const tip = pointAt(pts, 1);
  const c = { x: tip.x, y: tip.y };
  dandelionBud(L, {
    at: c,
    angle: tip.angle,
    size: h.size * 0.98 * easeOut(budK),
    tuft: h.clock ? '#e9e5e2' : plan.gold,
    show: ease(g, h.bud[1] - 0.12, h.open[0] + 0.08),
    alpha: smooth(budK * 5) * (1 - smooth(openK / 0.35)),
  });
  if (!visible(openK)) return;
  const view = { tilt: lerp(0.25, h.tilt, openK), roll: h.roll };
  if (h.clock) dandelionClock(L, rng.fork('clock'), { c, size: h.size, open: openK, silk: h.silk, view });
  else dandelionHead(L, rng.fork('head'), { c, view, size: h.size, open: openK, rings: h.rings, gold: saturate(plan.gold, 1.08) });
}

const dandelion: SpeciesDef = {
  id: 'dandelion',
  name: 'Dandelion',
  nativeName: 'Tanpopo',
  // the European kind, introduced in Japan
  range: { realms: ['europe'], biomes: ['grassland'], climates: ['oceanic', 'cool-temperate'], cultivatedIn: ['japan'] },
  tier: 1,
  habitats: ['meadow', 'path'],
  sizeClass: 'small',
  // drawn in a 70-unit design box, shown larger so it reads at garden scale
  size: { w: SMALL_SIZE, h: SMALL_SIZE },
  anchor: { x: 0.5, y: 0.88 },
  description: 'Dandelion — a small sun, and later, a hundred wishes.',
  bloomColor: '#e8bc1f',
  pollinators: true,
  draw(p, rng, opts) {
    const plan = planDandelion(rng.fork('plan'));
    const g = opts.growth;
    const end = plantFrame(p, this, opts, SMALL_DESIGN);
    try {
      const r = rng.fork('paint');
      foot(p, r, { rx: 16, k: ease(g, 0.08, 0.6) });
      seedMound(p, r, g, { rx: 6 });
      const box = { x: -35, y: -61, w: 70, h: 69 };
      // the upright leaves stand behind, those lying out to the sides in front
      const order = plan.leaves.map((l, i) => ({ l, i })).sort((a, b) => Math.abs(a.l.angle - UP) - Math.abs(b.l.angle - UP));
      const greens = p.layer(box);
      order.forEach(({ l, i }, d) => drawLeaf(greens, r.fork(`leaf-${i}`), l, 1 - d / order.length, g));
      greens.dry(GREENS.dry);
      settle(p, box, { amount: 0.8 });
      const heads = p.layer(box);
      // a seed clock is see-through, so it stands behind the flowers
      for (const clock of [true, false]) plan.heads.forEach((h, i) => h.clock === clock && drawHead(heads, r.fork(`head-${i}`), h, plan, g));
      heads.dry(PETALS.dry);
      settle(p, box, { amount: 0.3 });
    } finally {
      end();
    }
  },
};

export default dandelion;
