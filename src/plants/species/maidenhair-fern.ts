import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, mix, saturate, type Pigment, type WetLayer } from '../../paint';
import { fernFan } from '../lib/maidenhair-fern-paint';
import { ease, lerp, smooth, stagger, visible } from '../lib/small-growth';
import { plantFrame, seedMound } from '../lib/small-paint';
import { UP, makeStem, pointAt, stemPoints, subPath, type StemPlan } from '../lib/small-structure';
import { GREENS, foot, paintStalk, settle } from '../lib/wildflower-paint';
import type { SpeciesDef } from '../types';

/**
 * Maidenhair fern (kujakushida): fine, glossy near-black stalks that arch out and fork at the
 * top into a level fan of fingers, each lined with small notched leaflets in fresh green. It grows by uncurling: tight
 * fiddleheads unroll as each frond lengthens and the leaflets open along it; the youngest frond
 * keeps a blush of bronze.
 */

interface Pinnule {
  t: number;
  side: number;
  size: number;
  turn: number;
}

interface Pinna {
  t: number;
  side: number;
  stem: StemPlan;
  pinnules: Pinnule[];
}

interface Frond {
  stem: StemPlan;
  window: [number, number];
  pinnae: Pinna[];
  tone: Pigment;
  young: boolean;
}

export interface FernPlan {
  fronds: Frond[];
}

const STIPE = { lit: '#9c8076', body: mix(PIGMENTS.sumi, '#4a2a34', 0.55), deep: '#2b2024' };
const BRONZE = mix(PIGMENTS.sakura, PIGMENTS.woodLight, 0.5);

export function planMaidenhairFern(rng: Rng): FernPlan {
  const n = rng.int(4, 6);
  const green = jitter(mix(PIGMENTS.sap, PIGMENTS.sage, 0.35), rng, 0.03);
  const lean = rng.range(-0.15, 0.15);
  const fronds: Frond[] = [];
  const youngest = rng.int(0, n - 1);
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : i / (n - 1) - 0.5;
    const side = Math.sign(u || (rng.chance(0.5) ? 1 : -1));
    const stem = makeStem(rng, {
      base: { x: u * 4, y: 0 },
      length: rng.range(28, 40) * (1 - Math.abs(u) * 0.25),
      angle: UP + lean + u * 1.1 + rng.gaussian(0, 0.08),
      bend: side * rng.range(0.6, 1.1),
      segments: 10,
      tipBias: 0.65,
      wobble: 0.02,
    });
    const np = rng.int(5, 7);
    const pinnae: Pinna[] = [];
    for (let j = 0; j < np; j++) {
      const t = 0.36 + (0.6 * j) / np + rng.gaussian(0, 0.02);
      const ps = j % 2 === 0 ? 1 : -1;
      const len = rng.range(7, 11) * (1 - (j / np) * 0.45);
      const pinnules: Pinnule[] = [];
      const nq = rng.int(4, 6);
      for (let q = 0; q < nq; q++) {
        pinnules.push({ t: 0.12 + (0.88 * q) / nq, side: q % 2 === 0 ? 1 : -1, size: rng.range(2.4, 3.3) * (1 - (q / nq) * 0.35), turn: rng.gaussian(0, 0.2) });
      }
      pinnae.push({
        t,
        side: ps,
        stem: makeStem(rng, { length: len, angle: 0, bend: ps * rng.range(0.2, 0.5), segments: 5 }),
        pinnules,
      });
    }
    fronds.push({
      stem,
      window: [...stagger(i, n, [0.06, 0.62], 0.55)] as [number, number],
      pinnae,
      tone: jitter(green, rng, 0.03),
      young: i === youngest,
    });
  }
  return { fronds };
}

/** where along the planned stem a frond forks */
const FORK = 0.7;

/**
 * One frond: the stalk rises curled, then its top forks into a flat fan of leaflet fingers held
 * level, seen a little from above. The plan's pinnae are the fan's fingers, in their order.
 */
function frondPose(f: Frond, g: number) {
  const e = ease(g, f.window[0], f.window[1]);
  const curl = lerp(6, 1, smooth(e));
  const pts = stemPoints({ ...f.stem, bends: f.stem.bends.map((b, i) => b * (i > f.stem.bends.length * 0.65 ? curl : 1)) }, e, 1);
  // the stalk ends where it forks: the fan reaches on from there
  const stalk = subPath(pts, lerp(1, FORK, smooth(e)));
  return { e, pts: stalk, top: pointAt(stalk, 1) };
}

function drawFrond(L: WetLayer, rng: Rng, f: Frond, back: number, g: number) {
  const { e, pts, top } = frondPose(f, g);
  if (!visible(e)) return;
  paintStalk(L, pts, 0.46, STIPE, { alpha: smooth(e * 5), tip: 0.62, foot: 0.4 });
  const spread = ease(e, 0.55, 1) * lerp(0.7, 1, ease(g, 0.45, 0.8));
  if (!visible(spread)) return;
  const colour = mix(mix(saturate(f.tone, 1.2), '#a0cb5c', 0.42), '#3f6b4c', 0.36 * back);
  fernFan(L, rng.fork('fan'), top, {
    // the fan opens the way the stalk leans, turned a little toward us
    facing: Math.cos(pointAt(stemPoints(f.stem, 1), FORK).angle) >= 0 ? 0.55 : Math.PI - 0.55,
    fingers: f.pinnae.map((pn) => ({ length: pn.stem.length * 1.42, leaflets: pn.pinnules, side: pn.side })),
    open: spread,
    tone: f.young ? mix(colour, BRONZE, 0.42 * (1 - 0.4 * ease(g, 0.8, 1))) : colour,
    stalk: STIPE,
  });
}

const maidenhairFern: SpeciesDef = {
  id: 'maidenhair-fern',
  name: 'Maidenhair Fern',
  nativeName: 'Kujakushida',
  // cool mountain woods, spray and wet rock
  range: { realms: ['japan', 'east-asia'], biomes: ['temperate-forest', 'montane-stream', 'wet-cliff'], climates: ['cool-temperate'], cultivatedIn: ['japan'] },
  tier: 1,
  habitats: ['rock', 'shore'],
  sizeClass: 'small',
  size: { w: 70, h: 70 },
  anchor: { x: 0.5, y: 0.88 },
  description: 'Maidenhair fern — green lace in the cool of the stones.',
  bloomColor: '#a7b66e',
  pollinators: false,
  draw(p, rng, opts) {
    const plan = planMaidenhairFern(rng.fork('plan'));
    const g = opts.growth;
    const end = plantFrame(p, this, opts);
    try {
      const r = rng.fork('paint');
      foot(p, r, { rx: 15, k: ease(g, 0.08, 0.6) });
      seedMound(p, r, g, { rx: 6 });
      const box = { x: -35, y: -61, w: 70, h: 69 };
      const L = p.layer(box);
      // the highest fans stand behind the lower ones
      const order = plan.fronds.map((f, i) => ({ f, i, y: pointAt(stemPoints(f.stem, 1), FORK).y })).sort((a, b) => a.y - b.y);
      order.forEach(({ f, i }, d) => drawFrond(L, r.fork(`frond-${i}`), f, 1 - d / (order.length - 1), g));
      L.dry(GREENS.dry);
      settle(p, box);
    } finally {
      end();
    }
  },
};

export default maidenhairFern;
