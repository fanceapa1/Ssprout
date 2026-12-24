import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, mix, ribbon, saturate, shade, type Pigment, type Pt, type WetLayer } from '../../paint';
import { ease, easeOut, lerp, smooth, stagger, visible } from '../lib/small-growth';
import { plantFrame, seedMound } from '../lib/small-paint';
import { SMALL_DESIGN, SMALL_SIZE } from '../lib/small-size';
import { UP, arc, lerpAngle, makeStem, petalRing, pointAt, stemPoints, subPath, type PetalPlan, type StemPlan } from '../lib/small-structure';
import { strawberry, strawberryFlower, strawberryLeaf } from '../lib/wild-strawberry-paint';
import { GREENS, PETALS, foot, leafTones, paintStalk, settle } from '../lib/wildflower-paint';
import type { SpeciesDef } from '../types';

/**
 * Wild strawberry (hebi-ichigo / no-ichigo): a low clump of toothed three-part leaves, a red
 * runner reaching out to root a tiny new plantlet, a few round white flowers with gold hearts
 * — and, already, a berry or two hanging under the leaves.
 */

interface Leaf {
  stem: StemPlan;
  leaflets: PetalPlan[];
  size: number;
  tilt: number;
  roll: number;
  window: [number, number];
  tone: Pigment;
  front: boolean;
}

interface Flower {
  stem: StemPlan;
  petals: PetalPlan[];
  size: number;
  tilt: number;
  roll: number;
  bud: [number, number];
  open: [number, number];
}

interface Berry {
  stem: StemPlan;
  size: number;
  window: [number, number];
  seeds: { u: number; v: number }[];
}

export interface StrawberryPlan {
  leaves: Leaf[];
  flowers: Flower[];
  berries: Berry[];
  runner: { to: Pt; bow: number; leaflets: PetalPlan[] } | null;
  green: Pigment;
}

const BERRY = mix(PIGMENTS.vermilion, PIGMENTS.sakura, 0.35);
const RUNNER = mix(PIGMENTS.sakura, PIGMENTS.wood, 0.55);
const STEM = mix(PIGMENTS.sage, PIGMENTS.olive, 0.25);
const STALK = { lit: mix(STEM, '#dfe0a4', 0.55), body: STEM, deep: shade(STEM, 0.4) };

function trifoliate(rng: Rng): PetalPlan[] {
  return [UP, UP + 1.45, UP - 1.45].map((b, j) => ({
    a: b + rng.gaussian(0, 0.1),
    len: (j === 0 ? 1.05 : 0.92) + rng.gaussian(0, 0.06),
    wid: 1 + rng.gaussian(0, 0.07),
    curve: rng.gaussian(0, 0.08),
    tone: rng.next(),
  }));
}

export function planWildStrawberry(rng: Rng): StrawberryPlan {
  const lean = rng.range(-0.15, 0.15);
  const green = jitter(mix(PIGMENTS.sage, PIGMENTS.olive, 0.3), rng, 0.03);
  const n = rng.int(4, 6);
  const leaves: Leaf[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1) - 0.5;
    leaves.push({
      stem: makeStem(rng, { length: rng.range(11, 19) * (1 - Math.abs(u) * 0.3), angle: UP + lean + u * 1.7 + rng.gaussian(0, 0.12), bend: -Math.sign(u || 1) * rng.range(0.1, 0.5), segments: 6 }),
      leaflets: trifoliate(rng),
      size: rng.range(8, 10.5),
      tilt: rng.range(0.5, 0.85),
      roll: UP + u * 0.7 + rng.gaussian(0, 0.15),
      window: [0, 0],
      tone: jitter(green, rng, 0.035),
      front: rng.chance(0.3),
    });
  }
  rng.shuffle(leaves.map((_, i) => i)).forEach((li, k) => {
    leaves[li]!.window = [...stagger(k, n, [0.06, 0.48], 0.45)] as [number, number];
  });
  const nf = rng.int(2, 4);
  const flowers: Flower[] = [];
  const flip = rng.chance(0.5) ? 1 : -1;
  for (let i = 0; i < nf; i++) {
    const side = (i % 2 === 0 ? 1 : -1) * flip;
    flowers.push({
      stem: makeStem(rng, { length: rng.range(20, 27) * (i === 0 ? 1 : rng.range(0.75, 0.9)), angle: UP + lean + side * rng.range(0.15, 0.45), bend: side * rng.range(0.2, 0.6), segments: 8, tipBias: 0.8 }),
      petals: petalRing(rng, 5, { angJit: 0.1, lenJit: 0.07 }),
      size: rng.range(4.2, 5),
      tilt: rng.range(0.55, 0.9),
      roll: UP + side * rng.range(0.2, 0.6),
      bud: [...stagger(i, nf, [0.45, 0.76], 0.6)] as [number, number],
      open: [...stagger(i, nf, [0.75, 1], 0.65)] as [number, number],
    });
  }
  const nb = rng.int(1, 2);
  const berries: Berry[] = [];
  for (let i = 0; i < nb; i++) {
    const side = (i % 2 === 0 ? -1 : 1) * flip;
    const seeds: { u: number; v: number }[] = [];
    for (let s = 0; s < 7; s++) seeds.push({ u: rng.range(-0.6, 0.6), v: rng.range(0.15, 0.85) });
    berries.push({
      stem: makeStem(rng, { length: rng.range(12, 17), angle: UP + side * rng.range(0.5, 0.9), bend: side * rng.range(1.2, 1.8), segments: 8, tipBias: 0.9 }),
      size: rng.range(3.6, 4.6),
      window: [...stagger(i, nb, [0.4, 0.98], 0.75)] as [number, number],
      seeds,
    });
  }
  const runner = rng.chance(0.6)
    ? { to: { x: -flip * rng.range(22, 29), y: rng.range(-1, 1) }, bow: -flip * rng.range(0.12, 0.25), leaflets: trifoliate(rng) }
    : null;
  return { leaves, flowers, berries, runner, green };
}

function drawLeaf(L: WetLayer, rng: Rng, l: Leaf, back: number, g: number) {
  const k = ease(g, l.window[0], l.window[1]);
  if (!visible(k)) return;
  const t = leafTones(mix(saturate(l.tone, 1.15), '#375f45', 0.34 * back));
  const pts = stemPoints(l.stem, lerp(0.12, 1, k) * smooth(k * 3), lerp(0.4, 1, k));
  paintStalk(L, pts, 0.72, { lit: mix(t.lit, '#d8a48e', 0.35), body: mix(t.body, RUNNER, 0.28), deep: mix(t.deep, '#5a2f33', 0.3) }, { alpha: smooth(k * 4), tip: 0.75 });
  strawberryLeaf(L, rng.fork('leaflets'), pointAt(pts, 1), {
    leaflets: l.leaflets,
    view: { tilt: l.tilt, roll: l.roll },
    open: ease(g, lerp(l.window[0], l.window[1], 0.3), l.window[1] + 0.06),
    size: l.size * easeOut(k),
    tone: t.body,
    alpha: smooth(k * 5),
  });
}

function drawFlower(L: WetLayer, rng: Rng, f: Flower, g: number) {
  const grow = ease(g, f.bud[0] - 0.15, f.open[0]);
  if (!visible(grow)) return;
  const budK = ease(g, f.bud[0], f.bud[1]);
  const pts = stemPoints(f.stem, grow, lerp(0.3, 1, budK));
  paintStalk(L, pts, 0.62, STALK, { alpha: smooth(grow * 4), tip: 0.7 });
  if (!visible(budK)) return;
  const tip = pointAt(pts, 1);
  const openK = smooth(ease(g, f.open[0], f.open[1]));
  strawberryFlower(L, rng.fork('flower'), {
    c: { x: tip.x, y: tip.y },
    petals: f.petals,
    view: { tilt: lerp(0.4, f.tilt, openK), roll: f.roll },
    size: f.size * 1.06,
    bud: budK,
    open: openK,
    budAngle: tip.angle,
  });
}

function drawBerry(L: WetLayer, rng: Rng, b: Berry, g: number) {
  const k = ease(g, b.window[0], b.window[1]);
  if (!visible(k)) return;
  const pts = stemPoints(b.stem, easeOut(k), lerp(0.2, 1, k));
  paintStalk(L, pts, 0.55, STALK, { alpha: smooth(k * 4), tip: 0.8 });
  const tip = pointAt(pts, 1);
  strawberry(L, rng.fork('berry'), {
    at: tip,
    // the weight of the fruit pulls it down
    angle: lerpAngle(tip.angle, Math.PI / 2, 0.55 * k),
    size: b.size * easeOut(k) * 1.12,
    ripe: ease(g, b.window[0] + 0.25, 1),
    red: BERRY,
    alpha: smooth(k * 5),
  });
}

function drawRunner(L: WetLayer, rng: Rng, plan: StrawberryPlan, g: number) {
  const r = plan.runner;
  if (!r) return;
  const k = ease(g, 0.32, 0.8);
  if (!visible(k)) return;
  const full = arc({ x: 0, y: -1 }, r.to, r.bow, 10);
  const red = { lit: '#dba597', body: RUNNER, deep: mix(RUNNER, '#4d2530', 0.6) };
  paintStalk(L, subPath(full, k), 0.55, red, { alpha: smooth(k * 5), tip: 0.8 });
  const leaf = ease(g, 0.62, 0.95);
  if (!visible(leaf)) return;
  // where the runner touches down it roots and lifts a new small leaf
  const at = pointAt(subPath(full, k), 1);
  for (const [dx, dy] of [[-0.9, 1.1], [0.2, 1.5], [1, 0.9]] as const) {
    L.fill(ribbon([at, { x: at.x + dx * 0.6 * leaf, y: at.y + dy * 0.5 * leaf }, { x: at.x + dx * leaf, y: at.y + dy * leaf }], (t) => 0.12 * (1 - t) + 0.02), red.deep, leaf);
  }
  const top = { x: at.x, y: at.y - 4 * leaf };
  paintStalk(L, [at, { x: at.x + 0.25, y: at.y - 2 * leaf }, top], 0.5, STALK, { alpha: leaf });
  strawberryLeaf(L, rng.fork('plantlet'), top, { leaflets: r.leaflets, view: { tilt: 0.7, roll: UP }, open: leaf, size: 5 * leaf, tone: mix(plan.green, '#b5cf62', 0.35), alpha: smooth(leaf * 4) });
}

const wildStrawberry: SpeciesDef = {
  id: 'wild-strawberry',
  name: 'Wild Strawberry',
  nativeName: 'No-ichigo',
  // mountain meadows and forest paths
  range: { realms: ['japan'], biomes: ['temperate-forest', 'alpine'], climates: ['cool-temperate', 'alpine'], cultivatedIn: ['japan'] },
  tier: 1,
  habitats: ['meadow', 'path', 'rock'],
  sizeClass: 'small',
  // drawn in a 70-unit design box, shown larger so it reads at garden scale
  size: { w: SMALL_SIZE, h: SMALL_SIZE },
  anchor: { x: 0.5, y: 0.86 },
  description: 'Wild strawberry — sweetness found by looking down.',
  bloomColor: '#f7f1e3',
  pollinators: true,
  draw(p, rng, opts) {
    const plan = planWildStrawberry(rng.fork('plan'));
    const g = opts.growth;
    const end = plantFrame(p, this, opts, SMALL_DESIGN);
    try {
      const r = rng.fork('paint');
      foot(p, r, { rx: 18, k: ease(g, 0.08, 0.6) });
      seedMound(p, r, g, { rx: 6 });
      const box = { x: -35, y: -60, w: 70, h: 69 };
      const order = plan.leaves.map((l, i) => ({ l, i })).sort((a, b) => b.l.stem.length - a.l.stem.length);
      const greens = p.layer(box);
      drawRunner(greens, r.fork('runner'), plan, g);
      order.forEach(({ l, i }, d) => !l.front && drawLeaf(greens, r.fork(`leaf-${i}`), l, 1 - d / order.length, g));
      greens.dry(GREENS.dry);
      settle(p, box);
      const heads = p.layer(box);
      plan.berries.forEach((b, i) => drawBerry(heads, r.fork(`berry-${i}`), b, g));
      plan.flowers.forEach((f, i) => drawFlower(heads, r.fork(`flower-${i}`), f, g));
      heads.dry(PETALS.dry);
      const front = p.layer(box);
      order.forEach(({ l, i }) => l.front && drawLeaf(front, r.fork(`leaf-${i}`), l, 0, g));
      front.dry(GREENS.dry);
      settle(p, box, { amount: 0.34 });
    } finally {
      end();
    }
  },
};

export default wildStrawberry;
