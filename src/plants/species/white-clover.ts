import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, mix, saturate, shade, type Pigment, type WetLayer } from '../../paint';
import { ease, easeOut, lerp, smooth, stagger, visible } from '../lib/small-growth';
import { plantFrame, seedMound } from '../lib/small-paint';
import { SMALL_DESIGN, SMALL_SIZE } from '../lib/small-size';
import { UP, arc, makeStem, pointAt, stemPoints, type PetalPlan, type StemPlan } from '../lib/small-structure';
import { cloverHead, cloverLeaf } from '../lib/white-clover-paint';
import { GREENS, PETALS, foot, leafTones, paintStalk, settle } from '../lib/wildflower-paint';
import type { SpeciesDef } from '../types';

/**
 * White clover (shirotsumekusa): a low spread of three-part leaves with pale chevrons, held
 * flat and seen from the side, and a few round heads of tiny white florets on bare stalks —
 * the oldest florets at the bottom of each head turning down and blush brown.
 */

interface CloverLeaf {
  stem: StemPlan;
  leaflets: PetalPlan[];
  size: number;
  tilt: number;
  roll: number;
  window: [number, number];
  tone: Pigment;
  front: boolean;
}

interface Floret {
  a: number;
  /** −1 (bottom) … 1 (top) of the head */
  h: number;
  len: number;
  tone: number;
}

interface CloverHead {
  stem: StemPlan;
  florets: Floret[];
  radius: number;
  bud: [number, number];
  open: [number, number];
}

export interface CloverPlan {
  leaves: CloverLeaf[];
  heads: CloverHead[];
  spread: number;
}

export function planWhiteClover(rng: Rng): CloverPlan {
  const lean = rng.range(-0.15, 0.15);
  const n = rng.int(7, 11);
  const green = jitter(mix(PIGMENTS.sage, PIGMENTS.sap, 0.45), rng, 0.03);
  const leaves: CloverLeaf[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1) - 0.5;
    const a = UP + lean * 0.5 + u * 2.4 + rng.gaussian(0, 0.25);
    leaves.push({
      stem: makeStem(rng, { base: { x: u * rng.range(10, 20), y: rng.range(-1, 0.5) }, length: rng.range(9, 19) * (1 - Math.abs(u) * 0.35), angle: a, bend: -Math.sign(u || 1) * rng.range(0.25, 0.8), segments: 6, tipBias: 0.6 }),
      leaflets: [UP, UP + 2.15, UP - 2.15].map((b, j) => ({
        a: b + rng.gaussian(0, 0.12),
        len: 1 + rng.gaussian(0, 0.08) - (j === 0 ? 0 : 0.05),
        wid: 1 + rng.gaussian(0, 0.07),
        curve: rng.gaussian(0, 0.06),
        tone: rng.next(),
      })),
      size: rng.range(6.5, 8.5),
      tilt: rng.range(0.38, 0.75),
      roll: UP + rng.gaussian(0, 0.25) + u * 0.3,
      window: [0, 0],
      tone: jitter(green, rng, 0.035),
      front: rng.chance(0.35),
    });
  }
  rng.shuffle(leaves.map((_, i) => i)).forEach((li, k) => {
    leaves[li]!.window = [...stagger(k, n, [0.06, 0.5], 0.4)] as [number, number];
  });

  const nh = rng.int(2, 4);
  const heads: CloverHead[] = [];
  const flip = rng.chance(0.5) ? 1 : -1;
  for (let i = 0; i < nh; i++) {
    const side = (i % 2 === 0 ? 1 : -1) * flip;
    const florets: Floret[] = [];
    const nf = rng.int(22, 30);
    for (let j = 0; j < nf; j++) {
      const h = 1 - (2 * (j + 0.5)) / nf;
      florets.push({ a: rng.range(0, Math.PI * 2), h: h + rng.gaussian(0, 0.05), len: rng.range(0.85, 1.15), tone: rng.next() });
    }
    heads.push({
      stem: makeStem(rng, { base: { x: side * rng.range(0, 8) * (i === 0 ? 0.3 : 1), y: 0 }, length: rng.range(24, 34) * (i === 0 ? 1 : rng.range(0.62, 0.82)), angle: UP + lean + side * rng.range(0.12, 0.3) * (i === 0 ? 0.6 : 1.5), bend: -side * rng.range(0.05, 0.3), segments: 8, tipBias: 0.5 }),
      florets,
      radius: rng.range(5, 6.2),
      bud: [...stagger(i, nh, [0.44, 0.78], 0.6)] as [number, number],
      open: [...stagger(i, nh, [0.74, 1], 0.7)] as [number, number],
    });
  }
  return { leaves, heads, spread: 18 + n * 1.2 };
}

function drawLeaf(L: WetLayer, rng: Rng, l: CloverLeaf, back: number, g: number) {
  const k = ease(g, l.window[0], l.window[1]);
  if (!visible(k)) return;
  const t = leafTones(mix(saturate(l.tone, 1.12), '#3f6547', 0.36 * back));
  const base = l.stem.base;
  // leaves that root away from the crown sit on a runner creeping over the ground
  const run = Math.abs(base.x) > 3 ? smooth(k * 2.5) : 1;
  if (Math.abs(base.x) > 3) {
    const creep = arc({ x: 0, y: 0 }, { x: base.x * run, y: base.y * run }, 0.06 * Math.sign(base.x), 5);
    paintStalk(L, creep, 0.7, { lit: mix(t.lit, '#d9a08c', 0.4), body: mix(t.body, PIGMENTS.wood, 0.4), deep: t.deep }, { alpha: smooth(run * 3) });
  }
  const pts = stemPoints({ ...l.stem, base: { x: base.x * run, y: base.y * run } }, lerp(0.12, 1, k) * smooth(k * 3), lerp(0.4, 1, k));
  paintStalk(L, pts, 0.62, { lit: t.lit, body: mix(t.body, PIGMENTS.sap, 0.35), deep: t.deep }, { alpha: smooth(k * 4), tip: 0.75 });
  cloverLeaf(L, rng.fork('leaflets'), pointAt(pts, 1), {
    leaflets: l.leaflets,
    view: { tilt: l.tilt, roll: l.roll },
    open: ease(g, lerp(l.window[0], l.window[1], 0.35), l.window[1] + 0.05),
    size: l.size * easeOut(k),
    tone: t.body,
    alpha: smooth(k * 5),
  });
}

function drawHead(L: WetLayer, rng: Rng, h: CloverHead, g: number) {
  const grow = ease(g, h.bud[0] - 0.16, h.open[0]);
  if (!visible(grow)) return;
  const budK = ease(g, h.bud[0], h.bud[1]);
  const openK = ease(g, h.open[0], h.open[1]);
  const pts = stemPoints(h.stem, grow, lerp(0.3, 1, budK));
  const green = mix(PIGMENTS.sage, PIGMENTS.olive, 0.25);
  paintStalk(L, pts, 0.85, { lit: mix(green, '#d5d69a', 0.6), body: green, deep: shade(green, 0.4) }, { alpha: smooth(grow * 4), tip: 0.8 });
  const tip = pointAt(pts, 1);
  const r = h.radius * 0.72 * easeOut(budK) * lerp(1, 1.42, openK);
  cloverHead(L, rng.fork('head'), {
    c: { x: tip.x, y: tip.y - r * 0.7 },
    r,
    open: openK,
    white: ease(g, h.bud[0] + 0.12, h.open[0] + 0.06),
    alpha: smooth(budK * 5),
  });
}

const whiteClover: SpeciesDef = {
  id: 'white-clover',
  name: 'White Clover',
  nativeName: 'Shirotsumekusa',
  // European, introduced in Japan
  range: { realms: ['europe'], biomes: ['grassland'], climates: ['oceanic', 'cool-temperate'], cultivatedIn: ['japan'] },
  tier: 1,
  habitats: ['meadow', 'path'],
  sizeClass: 'small',
  // drawn in a 70-unit design box, shown larger so it reads at garden scale
  size: { w: SMALL_SIZE, h: SMALL_SIZE },
  anchor: { x: 0.5, y: 0.88 },
  description: 'White clover — three leaves for patience, a fourth for luck.',
  bloomColor: '#f5f0e0',
  pollinators: true,
  draw(p, rng, opts) {
    const plan = planWhiteClover(rng.fork('plan'));
    const g = opts.growth;
    const end = plantFrame(p, this, opts, SMALL_DESIGN);
    try {
      const r = rng.fork('paint');
      foot(p, r, { rx: plan.spread * 0.72, k: ease(g, 0.08, 0.6) });
      seedMound(p, r, g, { rx: 6 });
      const box = { x: -35, y: -61, w: 70, h: 69 };
      // tall leaves stand at the back
      const order = plan.leaves.map((l, i) => ({ l, i })).sort((a, b) => b.l.stem.length - a.l.stem.length);
      const greens = p.layer(box);
      order.forEach(({ l, i }, d) => !l.front && drawLeaf(greens, r.fork(`leaf-${i}`), l, 1 - d / order.length, g));
      greens.dry(GREENS.dry);
      settle(p, box);
      const heads = p.layer(box);
      plan.heads.forEach((h, i) => drawHead(heads, r.fork(`head-${i}`), h, g));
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

export default whiteClover;
