import type { Rng } from '../../core/rng';
import { PIGMENTS, jitter, lighten, mix, ribbon, saturate, shade, type Pigment, type WetLayer } from '../../paint';
import { FORGET_LEAF, forgetBud, forgetFlower } from '../lib/forget-me-not-paint';
import { ease, easeOut, lerp, phase, smooth, stagger, visible } from '../lib/small-growth';
import { plantFrame, seedMound } from '../lib/small-paint';
import { SMALL_DESIGN, SMALL_SIZE } from '../lib/small-size';
import { UP, lerpAngle, makeStem, petalRing, pointAt, stemPoints, type PetalPlan, type StemPlan } from '../lib/small-structure';
import { PETALS, foot, leafTones, paintBlade, paintStalk, settle } from '../lib/wildflower-paint';
import type { SpeciesDef } from '../types';

/**
 * Forget-me-not (wasurenagusa): a loose tuft of soft, narrow leaves and slender stems, each
 * ending in a curled spray of tiny sky-blue flowers with yellow eyes — opening from the bottom
 * of the spray while the tightly curled tip still holds pink buds.
 */

interface Leaf {
  t: number;
  side: number;
  length: number;
  width: number;
  curve: number;
  tone: Pigment;
}

interface Blossom {
  t: number;
  side: number;
  petals: PetalPlan[];
  size: number;
  tilt: number;
  roll: number;
  /** index from the bottom of the spray; the top ones stay buds */
  bud: boolean;
  pink: number;
}

interface Spray {
  stem: StemPlan;
  window: [number, number];
  leaves: Leaf[];
  /** curled flower spray (relative turtle; positioned at the stem tip when drawn) */
  cyme: StemPlan;
  cymeTurn: number;
  blossoms: Blossom[];
}

interface Basal {
  angle: number;
  length: number;
  width: number;
  curve: number;
  window: [number, number];
  tone: Pigment;
}

export interface ForgetMeNotPlan {
  basal: Basal[];
  sprays: Spray[];
  blue: Pigment;
  spread: number;
}

export function planForgetMeNot(rng: Rng): ForgetMeNotPlan {
  const lean = rng.range(-0.2, 0.2);
  const green = jitter(mix(PIGMENTS.sap, PIGMENTS.sage, 0.6), rng, 0.03);
  const blue = jitter(lighten(PIGMENTS.bellflower, rng.range(0.02, 0.14)), rng, 0.025);
  const nb = rng.int(3, 5);
  const basal: Basal[] = [];
  for (let i = 0; i < nb; i++) {
    const u = i / (nb - 1) - 0.5;
    basal.push({
      angle: UP + lean * 0.5 + u * 2.4 + rng.gaussian(0, 0.15),
      length: rng.range(6, 9),
      width: rng.range(2.1, 2.7),
      curve: -Math.sign(u || 1) * rng.range(0.1, 0.3),
      window: [...stagger(i, nb, [0.06, 0.38], 0.5)] as [number, number],
      tone: jitter(green, rng, 0.03),
    });
  }
  const ns = rng.int(4, 6);
  const sprays: Spray[] = [];
  const flip = rng.chance(0.5) ? 1 : -1;
  for (let s = 0; s < ns; s++) {
    const side = (s % 2 === 0 ? 1 : -1) * flip;
    const length = rng.range(22, 34) * (s === 0 ? 1 : rng.range(0.6, 0.9));
    const stem = makeStem(rng, {
      base: { x: side * rng.range(0, 3), y: 0 },
      length,
      angle: UP + lean + side * rng.range(0.08, 0.28) * (1 + Math.floor(s / 2) * 0.9),
      bend: -side * rng.range(0, 0.25),
      segments: 8,
    });
    const nl = rng.int(2, 3);
    const leaves: Leaf[] = [];
    for (let i = 0; i < nl; i++) {
      leaves.push({
        t: 0.22 + (0.5 * i) / Math.max(1, nl - 1) + rng.gaussian(0, 0.04),
        side: i % 2 === 0 ? 1 : -1,
        length: rng.range(5, 7.5) * (1 - i * 0.15),
        width: rng.range(1.9, 2.5),
        curve: rng.gaussian(0, 0.12),
        tone: jitter(green, rng, 0.03),
      });
    }
    const curl = rng.chance(0.5) ? 1 : -1;
    const cyme = makeStem(rng, { length: rng.range(7, 11), angle: 0, bend: curl * rng.range(1.8, 2.6), segments: 8, tipBias: 1, wobble: 0.02 });
    const n = rng.int(6, 10);
    const nBud = rng.int(2, 3);
    const blossoms: Blossom[] = [];
    for (let j = 0; j < n; j++) {
      blossoms.push({
        t: 0.05 + (0.92 * j) / (n - 1),
        side: j % 2 === 0 ? 1 : -1,
        petals: petalRing(rng, 5, { angJit: 0.1, lenJit: 0.08 }),
        size: rng.range(1.9, 2.4) * (1 - (j / n) * 0.3),
        tilt: rng.range(0.55, 0.95),
        roll: UP + rng.gaussian(0, 0.4),
        bud: j >= n - nBud,
        pink: rng.next(),
      });
    }
    sprays.push({
      stem,
      window: [...stagger(s, ns, [0.1, 0.5], 0.7)] as [number, number],
      leaves,
      cyme,
      cymeTurn: rng.gaussian(0, 0.25),
      blossoms,
    });
  }
  return { basal, sprays, blue, spread: 12 + ns * 2 };
}

const STEM = mix(PIGMENTS.sage, PIGMENTS.sap, 0.3);
const STALK = { lit: mix(STEM, '#dfe2a8', 0.5), body: STEM, deep: shade(STEM, 0.42) };

function drawLeaf(L: WetLayer, rng: Rng, at: { x: number; y: number }, l: Pick<Leaf, 'length' | 'width' | 'curve' | 'tone'>, angle: number, fold: number, back: number, k: number) {
  if (!visible(k)) return;
  const held = rng.fork('held');
  const e = easeOut(k);
  paintBlade(
    L,
    rng.fork('blade'),
    FORGET_LEAF,
    {
      at,
      angle: lerpAngle(fold, angle, smooth(k)),
      length: l.length * e * 1.08,
      width: l.width * e * 1.16 * lerp(0.4, 1, smooth(k)),
      curve: (l.curve + held.range(-0.12, 0.12)) * k,
      lit: held.range(0.7, 1),
      dark: held.range(0.7, 1),
    },
    leafTones(mix(saturate(l.tone, 1.14), '#3f6547', 0.32 * back)),
    { alpha: smooth(k * 5), midrib: 1.5, veins: 2, sweep: 0.4, veinSpan: [0.12, 0.4] },
  );
}

function drawSpray(L: WetLayer, rng: Rng, s: Spray, plan: ForgetMeNotPlan, back: number, g: number) {
  const ext = ease(g, s.window[0], s.window[1]);
  if (!visible(ext)) return;
  const pts = stemPoints(s.stem, ext, lerp(0.5, 1, ext));
  paintStalk(L, pts, 0.72, STALK, { alpha: smooth(ext * 5), tip: 0.62 });
  s.leaves.forEach((l, i) => {
    const at = pointAt(pts, l.t);
    drawLeaf(L, rng.fork(`leaf-${i}`), at, { ...l, curve: l.curve - l.side * 0.15 }, at.angle + l.side * 0.8, at.angle, back, smooth(phase(ext, l.t + 0.05, l.t + 0.5)));
  });
  // the flower spray unrolls from a tight curl as it lengthens
  const cy = ease(g, 0.38 + s.window[0] * 0.2, 0.74);
  if (!visible(cy)) return;
  const tip = pointAt(pts, 1);
  const cyme: StemPlan = { ...s.cyme, base: { x: tip.x, y: tip.y }, angle: tip.angle + s.cymeTurn };
  const cpts = stemPoints(cyme, cy, lerp(1.6, 1, cy));
  paintStalk(L, cpts, 0.46, STALK, { alpha: smooth(cy * 5), tip: 0.5, foot: 0 });
  const n = s.blossoms.length;
  const nOpen = n - s.blossoms.filter((x) => x.bud).length;
  // from the curled tip down, so the open flowers lie over the buds
  for (let j = n - 1; j >= 0; j--) {
    const b = s.blossoms[j]!;
    const budK = ease(g, 0.42 + (j / n) * 0.12, 0.72);
    if (!visible(budK)) continue;
    const at = pointAt(cpts, b.t);
    const off = (b.bud ? 0.7 : lerp(0.4, 1.5, budK)) * b.side;
    const c = { x: at.x - Math.sin(at.angle) * off, y: at.y + Math.cos(at.angle) * off };
    const open = b.bud ? 0 : smooth(ease(g, 0.74 + (0.2 * j) / Math.max(1, nOpen), 0.86 + (0.14 * j) / Math.max(1, nOpen)));
    // young flowers open pink and turn blue
    const pink = mix(PIGMENTS.sakura, PIGMENTS.irisLight, 0.3 + b.pink * 0.35);
    const colour = mix(mix(PIGMENTS.sage, pink, smooth(budK * 1.2)), saturate(plan.blue, 1.12), open * lerp(0.82, 1, b.pink));
    const size = b.size * lerp(0.4, 0.62, budK) * lerp(1, 1.12 / 0.62, open);
    const face = lerpAngle(at.angle + b.side * 0.7, b.roll, open);
    const a = smooth(budK * 5);
    L.fill(ribbon([at, c], () => 0.13), STALK.body, a);
    const shut = 1 - smooth(open / 0.4);
    if (visible(shut)) forgetBud(L, { at: { x: c.x - Math.cos(face) * size * 0.3, y: c.y - Math.sin(face) * size * 0.3 }, angle: face, size: size * 1.1, colour, alpha: a * shut });
    if (visible(open)) forgetFlower(L, rng.fork(`fl-${j}`), { c, petals: b.petals, view: { tilt: lerp(0.5, b.tilt, open), roll: face }, size, open, colour, alpha: a * smooth(open / 0.25) });
  }
}

const forgetMeNot: SpeciesDef = {
  id: 'forget-me-not',
  name: 'Forget-me-not',
  nativeName: 'Wasurenagusa',
  // European; an invasive escape along Japanese rivers
  range: { realms: ['europe'], biomes: ['wetland', 'montane-stream'], climates: ['oceanic', 'cool-temperate'], cultivatedIn: ['japan'] },
  tier: 1,
  habitats: ['shore', 'meadow'],
  sizeClass: 'small',
  // drawn in a 70-unit design box, shown larger so it reads at garden scale
  size: { w: SMALL_SIZE, h: SMALL_SIZE },
  anchor: { x: 0.5, y: 0.88 },
  description: 'Forget-me-not — a little sky kept close to the water.',
  bloomColor: '#8ca9e3',
  pollinators: true,
  draw(p, rng, opts) {
    const plan = planForgetMeNot(rng.fork('plan'));
    const g = opts.growth;
    const end = plantFrame(p, this, opts, SMALL_DESIGN);
    try {
      const r = rng.fork('paint');
      foot(p, r, { rx: plan.spread * 0.8, k: ease(g, 0.08, 0.6) });
      seedMound(p, r, g, { rx: 6 });
      const box = { x: -35, y: -61, w: 70, h: 69 };
      const n = plan.sprays.length;
      const L = p.layer(box);
      plan.sprays.forEach((s, i) => i % 2 === 1 && drawSpray(L, r.fork(`spray-${i}`), s, plan, 1 - i / n, g));
      plan.sprays.forEach((s, i) => i % 2 === 0 && drawSpray(L, r.fork(`spray-${i}`), s, plan, 0.4, g));
      plan.basal.forEach((b, i) => drawLeaf(L, r.fork(`basal-${i}`), { x: 0, y: 0 }, { ...b, width: b.width * 1.1 }, b.angle, UP, 0, ease(g, b.window[0], b.window[1])));
      L.dry(PETALS.dry);
      settle(p, box, { amount: 0.6 });
    } finally {
      end();
    }
  },
};

export default forgetMeNot;
