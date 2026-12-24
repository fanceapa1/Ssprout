import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, mix, ribbon, saturate, shade, type Pigment, type WetLayer } from '../../paint';
import { ease, easeOut, lerp, smooth, stagger, visible } from '../lib/small-growth';
import { plantFrame, seedMound } from '../lib/small-paint';
import { SMALL_DESIGN, SMALL_SIZE } from '../lib/small-size';
import { UP, lerpAngle, makeStem, pointAt, stemPoints, type PetalPlan, type StemPlan } from '../lib/small-structure';
import { VIOLET_LEAF, violetBud, violetFront, violetSide } from '../lib/violet-paint';
import { GREENS, PETALS, foot, leafTones, paintBlade, paintStalk, settle } from '../lib/wildflower-paint';
import type { SpeciesDef } from '../types';

/**
 * Violet (sumire): a low rosette of broad heart-shaped leaves on slender stalks, and a few
 * deep violet flowers held on hooked stems just above them — two upper petals, two side
 * petals and a broad lower lip with a pale throat and fine dark veins.
 */

interface VioletLeaf {
  stem: StemPlan;
  length: number;
  width: number;
  turn: number;
  curve: number;
  window: [number, number];
  front: boolean;
  tone: Pigment;
}

interface VioletFlower {
  stem: StemPlan;
  petals: PetalPlan[];
  tilt: number;
  roll: number;
  size: number;
  bud: [number, number];
  open: [number, number];
  colour: Pigment;
}

export interface VioletPlan {
  leaves: VioletLeaf[];
  flowers: VioletFlower[];
  spread: number;
}

const DEEP = mix(PIGMENTS.iris, '#513796', 0.35);

export function planViolet(rng: Rng): VioletPlan {
  const lean = rng.range(-0.2, 0.2);
  const nLeaves = rng.int(6, 9);
  const greenBase = jitter(mix(PIGMENTS.sap, PIGMENTS.sage, 0.55), rng, 0.03);
  const leaves: VioletLeaf[] = [];
  for (let i = 0; i < nLeaves; i++) {
    const u = nLeaves === 1 ? 0 : i / (nLeaves - 1) - 0.5;
    const a = UP + lean * 0.5 + u * 2.3 + rng.gaussian(0, 0.12);
    const length = rng.range(7, 15) * (1 - Math.abs(u) * 0.4);
    leaves.push({
      stem: makeStem(rng, { length, angle: a, bend: -Math.sign(u || 1) * rng.range(0.1, 0.45), segments: 5, tipBias: 0.2 }),
      length: rng.range(10, 14),
      width: rng.range(0.72, 0.9),
      turn: rng.gaussian(0, 0.18),
      curve: rng.gaussian(0, 0.1),
      window: [0, 0],
      front: rng.chance(0.3),
      tone: jitter(greenBase, rng, 0.035),
    });
  }
  // leaves unfurl one after another, the innermost first
  const order = rng.shuffle(leaves.map((_, i) => i));
  order.forEach((li, k) => {
    leaves[li]!.window = [...stagger(k, nLeaves, [0.06, 0.5], 0.42)];
  });

  const nFlowers = rng.int(3, 5);
  const hue = rng.next();
  const flowers: VioletFlower[] = [];
  const flip = rng.chance(0.5) ? 1 : -1;
  for (let i = 0; i < nFlowers; i++) {
    const side = i % 2 === 0 ? flip : -flip;
    const height = rng.range(34, 44) * (i < 2 ? rng.range(0.85, 1) : rng.range(0.55, 0.72));
    const a = UP + lean + side * (i < 2 ? rng.range(0.1, 0.28) : rng.range(0.45, 0.65));
    const stem = makeStem(rng, { length: height, angle: a, bend: side * rng.range(0.7, 1.25), segments: 9, tipBias: 1, wobble: 0.03 });
    const colour = jitter(mix(PIGMENTS.iris, hue < 0.25 ? PIGMENTS.irisLight : DEEP, hue < 0.25 ? 0.5 : hue * 0.8), rng, 0.03);
    // two upper, two side and the broad lower lip (plane angles: −π/2 = flower's up)
    const petals: PetalPlan[] = [
      { a: UP - 0.62, len: 0.95, wid: 0.88, curve: 0.08, tone: rng.next() },
      { a: UP + 0.62, len: 0.95, wid: 0.88, curve: -0.08, tone: rng.next() },
      { a: Math.PI - 0.22, len: 0.86, wid: 0.8, curve: -0.06, tone: rng.next() },
      { a: 0.22, len: 0.86, wid: 0.8, curve: 0.06, tone: rng.next() },
      { a: Math.PI / 2, len: 1.08, wid: 1.25, curve: 0, tone: rng.next() },
    ].map((pl) => ({ ...pl, a: pl.a + rng.gaussian(0, 0.08), len: pl.len * rng.range(0.93, 1.07) }));
    flowers.push({
      stem,
      petals,
      tilt: rng.range(0.6, 0.95),
      roll: UP + side * rng.range(0.15, 0.45),
      size: rng.range(7.5, 9),
      bud: [...stagger(i, nFlowers, [0.42, 0.78], 0.55)] as [number, number],
      open: [...stagger(i, nFlowers, [0.74, 1], 0.62)] as [number, number],
      colour,
    });
  }
  return { leaves, flowers, spread: 20 + nLeaves };
}

/** `back` 0..1: how far behind the others a leaf stands (cooler and darker). */
function drawLeaf(L: WetLayer, rng: Rng, l: VioletLeaf, back: number, g: number) {
  const k = ease(g, l.window[0], l.window[1]);
  if (!visible(k)) return;
  const pts = stemPoints(l.stem, lerp(0.15, 1, k) * smooth(k * 3), lerp(0.3, 1, k));
  const t = leafTones(mix(saturate(l.tone, 1.12), '#3f6547', 0.34 * back));
  paintStalk(L, pts, 0.75, { lit: t.lit, body: mix(t.body, PIGMENTS.sap, 0.4), deep: t.deep }, { alpha: smooth(k * 4) });
  const end = pointAt(pts, 1);
  // how the blade is held: some face us, some are turned, folded or nod at the tip
  const held = rng.fork('held');
  const turned = held.range(0.5, 1);
  const open = ease(g, lerp(l.window[0], l.window[1], 0.25), l.window[1] + 0.06);
  if (!visible(open)) return;
  const e = easeOut(open);
  const near = held.chance(0.5);
  paintBlade(
    L,
    rng.fork('blade'),
    VIOLET_LEAF,
    {
      at: end,
      angle: lerpAngle(end.angle, end.angle + l.turn, smooth(open)),
      length: l.length * 0.92 * e,
      width: l.length * l.width * 1.06 * e * lerp(0.3, 1, smooth(open)),
      curve: (l.curve + held.range(-0.16, 0.16)) * open,
      lit: near ? 1 : turned,
      dark: near ? turned : 1,
    },
    t,
    { alpha: smooth(open * 6), veins: 4, sweep: 0.3, veinSpan: [0.01, 0.6], curl: held.chance(0.4) ? held.range(0.16, 0.3) * smooth(open) : 0 },
  );
}

function drawFlower(L: WetLayer, rng: Rng, f: VioletFlower, i: number, g: number) {
  const grow = ease(g, f.bud[0] - 0.14, f.open[0]);
  if (!visible(grow)) return;
  const budK = ease(g, f.bud[0], f.bud[1]);
  const openK = smooth(ease(g, f.open[0], f.open[1]));
  // a flower that would leave the box leans in a little
  const reach = Math.abs(stemPoints(f.stem, 1).at(-1)!.x);
  const inside = Math.min(1, (33 - f.size) / Math.max(1, reach));
  const pts = stemPoints(f.stem, grow, lerp(0.15, 1, budK)).map((q) => ({ x: q.x * inside, y: q.y }));
  const tip = pointAt(pts, 1);
  const size = f.size;
  // the stalk crooks over just behind the flower, so the head hangs from it
  const side = Math.sign(f.roll - UP) || 1;
  const profile = i > 0 && rng.fork('held').chance(0.42);
  const neck = pointAt(pts, 0.9);
  const crook = size * (profile ? 0.42 : 0.3) * budK;
  const path = [...pts.slice(0, -1), { x: neck.x + (tip.x - neck.x) * 0.55, y: Math.min(neck.y, tip.y) - crook }, tip];
  const green = mix(PIGMENTS.sage, PIGMENTS.olive, 0.3);
  paintStalk(L, path, 0.85, { lit: mix(green, '#cfc9a0', 0.5), body: mix(green, PIGMENTS.iris, 0.12), deep: mix(shade(green, 0.35), '#4b3a5c', 0.3) }, { alpha: smooth(grow * 4), tip: 0.62 });
  // two small bracts halfway up
  const node = pointAt(path, 0.56);
  for (const s of [-1, 1]) {
    const a = node.angle + s * 0.5;
    const end = { x: node.x + Math.cos(a) * 2 * grow, y: node.y + Math.sin(a) * 2 * grow };
    L.fill(ribbon([node, { x: (node.x + end.x) / 2, y: (node.y + end.y) / 2 }, end], (q) => 0.24 * (1 - q) + 0.02), s > 0 ? shade(green, 0.25) : green, smooth(budK * 2));
  }
  if (!visible(budK)) return;
  const hang = lerpAngle(tip.angle, Math.PI / 2 - side * 0.5, 0.6 * budK);
  const fade = 1 - smooth(openK / 0.4);
  const e = easeOut(budK);
  if (visible(fade)) {
    violetBud(L, rng.fork('bud'), {
      at: tip,
      angle: hang,
      length: size * 0.68 * e * lerp(1, 1.15, openK),
      width: size * 0.36 * e * lerp(1, 1.2, openK),
      colour: f.colour,
      ripe: ease(g, f.bud[0] + 0.1, f.bud[1] + 0.04),
      alpha: smooth(budK * 5) * fade,
    });
  }
  if (!visible(openK)) return;
  const look = { c: { x: tip.x, y: tip.y }, petals: f.petals, tilt: lerp(0.35, f.tilt, openK), roll: lerpAngle(hang, f.roll, openK), size: size * lerp(0.55, 1, smooth(openK / 0.6)), colour: saturate(f.colour, 1.1), open: openK, alpha: smooth(openK / 0.2) };
  if (profile) violetSide(L, rng.fork('petals'), { ...look, side });
  else violetFront(L, rng.fork('petals'), look);
}

const violet: SpeciesDef = {
  id: 'violet',
  name: 'Violet',
  nativeName: 'Sumire',
  // roadsides, mountain woods and rocks
  range: { realms: ['japan', 'east-asia'], biomes: ['grassland', 'temperate-forest'], climates: ['warm-temperate', 'cool-temperate'], cultivatedIn: ['japan'] },
  tier: 1,
  habitats: ['meadow', 'path', 'rock'],
  sizeClass: 'small',
  // drawn in a 70-unit design box, shown larger so it reads at garden scale
  size: { w: SMALL_SIZE, h: SMALL_SIZE },
  anchor: { x: 0.5, y: 0.9 },
  description: 'Violet — small courage at the foot of stones.',
  bloomColor: '#715aae',
  pollinators: true,
  draw(p, rng, opts) {
    const plan = planViolet(rng.fork('plan'));
    const g = opts.growth;
    const end = plantFrame(p, this, opts, SMALL_DESIGN);
    try {
      const r = rng.fork('paint');
      foot(p, r, { rx: plan.spread * 0.8, k: ease(g, 0.08, 0.6) });
      seedMound(p, r, g, { rx: 7 });
      const box = { x: -35, y: -62, w: 70, h: 68 };
      const back = p.layer(box);
      plan.leaves.forEach((l, i) => !l.front && drawLeaf(back, r.fork(`leaf-${i}`), l, 1 - i / plan.leaves.length, g));
      back.dry(GREENS.dry);
      const heads = p.layer(box);
      plan.flowers.forEach((f, i) => drawFlower(heads, r.fork(`flower-${i}`), f, i, g));
      heads.dry(PETALS.dry);
      const front = p.layer(box);
      plan.leaves.forEach((l, i) => l.front && drawLeaf(front, r.fork(`leaf-${i}`), l, 0, g));
      front.dry(GREENS.dry);
      settle(p, box);
    } finally {
      end();
    }
  },
};

export default violet;
