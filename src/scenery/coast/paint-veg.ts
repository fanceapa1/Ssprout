/**
 * The coast's vegetation (G4): the promontory's pines and dark maquis, phrygana cushions, dry
 * grass and scrub on the shoreline's edge; the big olive (the `olive` species' tree at scenery
 * scale, ADR 0367); the leaning Aleppo pine. Lit from the left (ADR 0360), on white in world
 * units, in parts (ADR 0226, 0238). docs/systems/scenery.md › Coast › Vegetation.
 */
import { createRng, type Rng } from '../../core/rng';
import { blob, bounds, lighten, mix, padRect, ribbon, type DryOptions, type Painter, type Pigment } from '../../paint';
import { pathNormals } from '../../paint/geometry';
import { paintOliveLeaves, paintOliveTrunk, scaffoldLimbs, trunkOutline } from '../../plants/lib/olive-paint';
import { paintSkeleton, softRes, stableLayer, visibleBranches } from '../../plants/lib/tree-paint';
import { branchProgress, treeView, viewPt } from '../../plants/lib/tree-structure';
import { ALEPPO_COLOURS } from '../../plants/species/aleppo-pine';
import { oliveArrivals, planOlive, type OlivePlan } from '../../plants/species/olive';
import type { Pt, Rect } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { batchLayer } from '../oasis/paint-batch';
import { pacer } from '../oasis/paint-pace';
import { PINE } from './layout';
import { EARTH, inView } from './paint-land';
import { fillUnder, liftBatch, mixBatch, tinted, type Mark, type Wash } from './rock-kit';
import {
  CLIFF_TOP_SLOT, GRASS, MAQUIS, OLIVE_SHADOW, OLIVE_TREE, PHRYGANA, PINE_FORM, PINE_ROCK, PROMONTORY_PINE_SHAPES, SHORE_CLUMPS, type PineClump, type PineWood, type WoodPt,
} from './shapes';

/** The vegetation's palette: dark maquis, Aleppo pine, phrygana, straw. */
export const VEG = {
  maquis: '#6f7d52',
  maquisDark: '#3f4e3c',
  maquisLit: '#929b68',
  pine: '#8fa262',
  pineLit: '#c3c884',
  pineDark: '#5d6e48',
  bark: '#8e5640',
  barkLit: '#d9a184',
  barkDark: '#523428',
  cone: '#8a5a3a',
  phrygana: '#9ea586',
  phryganaDark: '#6f7a62',
  rust: '#b48a5e',
} satisfies Record<string, Pigment>;

const LIGHT = -2.3;
const UP = -Math.PI / 2;

/** The olive species' own colours (`plants/species/olive.ts`), so the scenery olive is the same tree. */
const OLIVE_COLOURS = { bark: '#9a8b78', young: '#a19e95', shade: '#6a5d52', groove: '#4a4038', lit: '#ddd6c8' };
const OLIVE_WASH = '#a4b29c';
const OLIVE_SHADE = '#6d8070';
const OLIVE_LEAF: Record<0 | 1 | 2, Pigment> = { 0: '#4f6354', 1: '#7a8f76', 2: '#e1e6d8' };
const FRUIT = { green: '#8a9a4e', purple: '#6a4560', black: '#3f3240' };
const fruitColour = (ripe: number): Pigment => (ripe < 0.5 ? mix(FRUIT.green, FRUIT.purple, ripe * 2) : mix(FRUIT.purple, FRUIT.black, ripe * 2 - 1));

interface Clump {
  x: number;
  y: number;
  rx: number;
  ry: number;
  lit: Pigment;
  dark: Pigment;
  a: number;
}

/** A clump as a cloud of small scalloped lobes over a flat bottom, top to bottom. */
function lobes(c: Clump, rng: Rng): Pt[][] {
  const n = Math.max(6, Math.min(24, Math.round((c.rx / c.ry) * 4.5 + 2)));
  const out: { y: number; poly: Pt[] }[] = [];
  for (let k = 0; k < n; k++) {
    const a = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next());
    const r = c.ry * rng.range(0.32, 0.56);
    const x = c.x + Math.cos(a) * (c.rx - r) * d;
    const y = Math.min(c.y + c.ry * 0.45 - r * 0.5, c.y + Math.sin(a) * (c.ry - r * 0.6) * d);
    out.push({ y, poly: blob(x, y, r * rng.range(1, 1.35), r, rng, { points: 18, irregularity: 0.25, scallop: 0.35, scallops: 6, flatBottom: 0.3 }) });
  }
  return out.sort((p, q) => p.y - q.y).map((o) => o.poly);
}

/**
 * Clumps in two batched layers: the lobes' body, lifted where the sun catches the dome's upper
 * left; then the shade, gathered in the clump's foot and in the lowest lobes' lower right (GA1:
 * a crescent on every lobe read as cut paper).
 */
function* clumps(p: Painter, list: readonly Clump[], rng: Rng, sample: Rect, dry: DryOptions): Strokes {
  const live = list.map((c) => ({ c, lobes: lobes(c, rng) })).filter((x) => inView(p, padRect(bounds(x.lobes.flat()), 6)));
  for (const all of near(live, (x) => bounds(x.lobes.flat()))) yield* clumpGroup(p, all, rng, sample, dry);
}

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/** Items in groups that lie close together, so a batched layer covers each group's box and not the land between (GO2). */
function near<T>(items: readonly T[], box: (t: T) => Rect, max = 320): T[][] {
  const groups: { items: T[]; r: Rect }[] = [];
  for (const it of [...items].sort((a, b) => box(a).x - box(b).x)) {
    const b = box(it);
    const g = groups.find((q) => {
      const u = union(q.r, b);
      return u.w <= max && u.h <= max * 0.6;
    });
    if (g) {
      g.items.push(it);
      g.r = union(g.r, b);
    } else groups.push({ items: [it], r: b });
  }
  return groups.map((g) => g.items);
}

function* clumpGroup(p: Painter, all: readonly { c: Clump; lobes: Pt[][] }[], rng: Rng, sample: Rect, dry: DryOptions): Strokes {
  if (!all.length) return;
  const area = padRect(bounds(all.flatMap((x) => x.lobes.flat())), 6);
  const B = batchLayer(p, area, sample, 4);
  if (B.empty) return;
  for (const { c, lobes: ls } of all) for (const l of ls) B.fill(l, c.lit, c.a * 0.66);
  for (const { c, lobes: ls } of all) {
    for (const l of ls.slice(0, Math.ceil(ls.length / 2))) {
      const b = bounds(l);
      if (b.x + b.w / 2 > c.x + c.rx * 0.35) continue;
      B.lift(blob(b.x + b.w * 0.38, b.y + b.h * 0.32, b.w * 0.3, b.h * 0.24, rng, { irregularity: 0.4, points: 10 }), 0.6);
    }
  }
  B.flush();
  yield;
  yield* B.dryParts({ ...dry, edge: Math.min(dry.edge ?? 0.4, 0.2), sharpness: Math.min(dry.sharpness ?? 0.6, 0.4) });
  const D = batchLayer(p, area, sample, 4);
  for (const { c, lobes: ls } of all) {
    D.fill(blob(c.x + c.rx * 0.12, c.y + c.ry * 0.2, c.rx * 0.95, c.ry * 0.5, rng, { irregularity: 0.35, points: 16, flatBottom: 0.4 }), c.dark, c.a * 0.7);
    for (const l of ls.slice(Math.floor(ls.length / 2))) {
      const b = bounds(l);
      D.fill(l, c.dark, c.a * 0.35);
      D.lift(l.map((q) => ({ x: q.x - b.w * 0.2, y: q.y - b.h * 0.4 })), 1);
    }
  }
  D.flush();
  yield;
  yield* D.dryParts({ ...dry, opacity: (dry.opacity ?? 0.8) * 0.9, edge: Math.min(dry.edge ?? 0.4, 0.15), sharpness: Math.min(dry.sharpness ?? 0.6, 0.35) });
}

const CLUMP_DRY: DryOptions = { opacity: 0.85, edge: 0.4, edgeWidth: 0.9, sharpness: 0.6, centreLift: 0.2, granulation: 0.4, granules: 0.15, flow: 0.4, flowScale: 8 };

// ── maquis, phrygana, grass and scrub ────────────────────────────────────────────────────

/** The promontory's pines and maquis, the phrygana and scrub on the slopes and the shoreline's edge, dry grass. */
export function* paintMaquis(p: Painter, rng: Rng): Strokes {
  // a pocket of soil on the cliff top where the tree slot stands, scrub either side of it
  const s = CLIFF_TOP_SLOT;
  if (inView(p, { x: s.x - 60, y: s.y - 20, w: 120, h: 40 })) {
    const r = rng.fork('cliff-pocket');
    yield* p.parts.glaze(blob(s.x + 3, s.y + 1, 36, 7, r, { irregularity: 0.35, flatBottom: 0.3 }), mix(EARTH.soil, EARTH.earth, 0.4), { rng: r, opacity: 0.55, deform: 0.3, spread: 0.25, edge: 0.15, sharpness: 0.4 });
    for (const [dx, k] of [[-40, 1], [44, 0.8], [-22, 0.55], [26, 0.5]] as const) {
      p.grassTuft({ x: s.x + dx, y: s.y + 3 }, { rng: r, height: 9 * k + 4, blades: 7, spread: 9, lean: r.range(-0.2, 0.3), pigments: [EARTH.straw, EARTH.strawDark, VEG.phryganaDark], ground: false, opacity: 0.7 });
    }
  }
  // the maquis over the promontory's back: dense dark rounded shrubs, hazier toward the temple
  const maquis = MAQUIS.map((m) => {
    const far = Math.max(0, Math.min(1, (1100 - m.x) / 300)) * 0.35;
    const k = (pig: Pigment) => lighten(mix(pig, '#b9c4c6', far * 0.4), far * 0.3);
    return { x: m.x, y: m.y, rx: m.r, ry: m.r * 0.62, lit: k(mix(VEG.maquis, VEG.maquisLit, rng.range(0, 0.4))), dark: k(VEG.maquisDark), a: 0.8 };
  });
  yield* clumps(p, maquis, rng.fork('maquis'), { x: 0, y: 0, w: 30, h: 18 }, CLUMP_DRY);
  yield* paintPromontoryPines(p, rng.fork('pines'));
  // phrygana: low domes, grey-green or summer-rust, with a short shadow to the right
  const shadows = PHRYGANA.map((c) => blob(c.x + c.r * 0.5, c.y + 1, c.r * 1.1, c.r * 0.18, rng, { irregularity: 0.3 })).filter((q) => inView(p, padRect(bounds(q), 4)));
  for (const group of near(shadows, bounds)) {
    const S = batchLayer(p, padRect(bounds(group.flat()), 4), { x: 0, y: 0, w: 30, h: 6 }, 3);
    if (S.empty) continue;
    for (const q of group) S.fill(q, mix(EARTH.shadow, EARTH.gravelShade, 0.3), 0.45);
    yield* S.dryParts({ opacity: 0.6, edge: 0.05, edgeWidth: 2, sharpness: 0.2, centreLift: 0.05, granulation: 0.2, flow: 0.4, flowScale: 12 });
  }
  const cushions = [
    ...PHRYGANA.map((c) => ({ x: c.x, y: c.y - c.r * 0.42, rx: c.r, ry: c.r * 0.5, lit: c.rust ? mix(VEG.rust, VEG.phrygana, 0.3) : VEG.phrygana, dark: c.rust ? mix(VEG.rust, VEG.phryganaDark, 0.6) : VEG.phryganaDark, a: 0.75 })),
    ...SHORE_CLUMPS.map((c) => ({ ...c, lit: mix(VEG.maquis, VEG.phrygana, 0.4), dark: VEG.maquisDark, a: 0.8 })),
  ];
  yield* clumps(p, cushions, rng.fork('cushions'), { x: 0, y: 0, w: 30, h: 14 }, CLUMP_DRY);
  // their twiggy texture: short flicks out of each dome's top
  const pace = pacer(3);
  for (const [i, c] of PHRYGANA.entries()) {
    if (!inView(p, { x: c.x - c.r * 2, y: c.y - c.r * 2, w: c.r * 4, h: c.r * 3 })) continue;
    const rc = rng.fork(`flicks-${i}`);
    for (let k = 0; k < c.r * 0.7; k++) {
      const a = UP + rc.range(-1.2, 1.2);
      const x = c.x + Math.cos(a) * c.r * 0.7;
      const y = c.y - c.r * 0.42 + Math.sin(a) * c.r * 0.45;
      p.dab({ x, y }, c.rust ? VEG.rust : VEG.phryganaDark, { rng: rc, variant: 'blade', angle: a, length: rc.range(3, 6), width: 1.2, opacity: 0.45, layers: 2 });
    }
    if (pace()) yield;
  }
  // dry golden grass
  for (const [i, [x, y, h]] of GRASS.entries()) {
    if (!inView(p, { x: x - h, y: y - h * 1.3, w: h * 2, h: h * 1.5 })) continue;
    const rg = rng.fork(`grass-${i}`);
    p.grassTuft({ x, y }, { rng: rg, height: h, blades: rg.int(8, 14), spread: h * 0.6, lean: rg.range(-0.15, 0.3), pigments: [lighten(EARTH.straw, 0.12), EARTH.straw, EARTH.strawDark, mix(EARTH.strawDark, VEG.phryganaDark, 0.4)], ground: false, opacity: 0.72 });
    if (pace()) yield;
  }
  yield;
}

/**
 * The promontory's far Aleppo pines, a few strokes each: a slender stem and limbs, then pale soft
 * needle clouds with sky between them, a lit fringe of needles on top; hazier toward the temple.
 */
function* paintPromontoryPines(p: Painter, rng: Rng): Strokes {
  const all = PROMONTORY_PINE_SHAPES.filter((t) => inView(p, { x: t.x - t.rx - 8, y: t.y - t.ry - 8, w: t.rx * 2 + 16, h: t.trunk[0]!.y - t.y + t.ry + 16 }));
  if (!all.length) return;
  const haze = (x: number) => Math.max(0, Math.min(1, (1120 - x) / 260)) * 0.4;
  const far = (pig: Pigment, x: number) => lighten(mix(pig, '#b9c4c6', haze(x)), haze(x) * 0.4);
  for (const t of all) {
    const r = rng.fork(`far-pine-${Math.round(t.x)}`);
    const bark = far(mix(ALEPPO_COLOURS.silver, ALEPPO_COLOURS.red, 0.35), t.x);
    p.stroke(t.trunk, { rng: r, pigment: bark, width: 1.6 + t.rx / 30, taper: [0.1, 0.55], opacity: 0.8, wetness: 0.25, wobble: 0.3 });
    for (const l of t.limbs) p.stroke(l, { rng: r, pigment: bark, width: 1 + t.rx / 50, taper: [0.2, 0.7], opacity: 0.75, wetness: 0.2, wobble: 0.4 });
  }
  yield;
  const clouds = all.flatMap((t) => t.clouds.map((c) => ({ c, x: t.x })));
  const area = padRect(bounds(clouds.flatMap(({ c }) => [{ x: c.x - c.rx, y: c.y - c.ry }, { x: c.x + c.rx, y: c.y + c.ry }])), 8);
  const W = batchLayer(p, area, { x: 0, y: 0, w: 20, h: 10 }, 4);
  if (!W.empty) {
    for (const { c, x } of clouds) {
      const r = rng.fork(`far-cloud-${Math.round(c.x)}-${Math.round(c.y)}`);
      // a body of small tufts, not one flat disc: round on top, thinner and darker below
      W.fill(blob(c.x, c.y, c.rx * 0.92, c.ry * 0.8, r, { points: 28, irregularity: 0.35, scallop: 0.35, scallops: 9, flatBottom: 0.3 }), far(ALEPPO_COLOURS.wash[1], x), 0.4);
      const tufts = Math.round(c.rx * 0.35) + 3;
      for (let k = 0; k < tufts; k++) {
        const u = ((k + r.range(0.1, 0.9)) / tufts) * 2 - 1;
        const up = Math.sqrt(1 - u * u);
        const q = { x: c.x + u * c.rx * 0.88, y: c.y - c.ry * up * r.range(0.1, 0.7) };
        W.fill(blob(q.x, q.y, c.rx * r.range(0.16, 0.26), c.ry * r.range(0.26, 0.4), r, { points: 14, irregularity: 0.5 }), far(ALEPPO_COLOURS.wash[1], x), 0.4);
      }
      W.fill(blob(c.x + c.rx * 0.12, c.y + c.ry * 0.3, c.rx * 0.76, c.ry * 0.4, r, { points: 20, irregularity: 0.45 }), far(ALEPPO_COLOURS.wash[2], x), 0.45);
      W.lift(blob(c.x - c.rx * 0.25, c.y - c.ry * 0.3, c.rx * 0.45, c.ry * 0.35, r, { points: 8, irregularity: 0.3 }), 0.5);
    }
    W.flush();
    yield;
    yield* W.dryParts({ opacity: 0.85, edge: 0.3, edgeWidth: 1, sharpness: 0.5, centreLift: 0.2, granulation: 0.3, flow: 0.45, flowScale: 8 });
  }
  // short needle flicks through each cloud and just over its top, lit on the left
  const N = batchLayer(p, area, { x: 0, y: 0, w: 10, h: 2 }, 3);
  if (!N.empty) {
    for (const { c, x } of clouds) {
      const r = rng.fork(`far-flicks-${Math.round(c.x)}-${Math.round(c.y)}`);
      const n = Math.round(c.rx * 2.2) + 10;
      for (let k = 0; k < n; k++) {
        const u = r.range(-1, 1);
        const from = { x: c.x + u * c.rx * 0.9, y: c.y - c.ry * Math.sqrt(1 - u * u) * r.range(-0.35, 0.8) };
        const a = UP + u * 0.8 + r.range(-0.6, 0.6);
        const len = c.ry * r.range(0.2, 0.42);
        N.fill(ribbon([from, { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }], (v) => 0.42 * (1 - v * 0.7)), far(u < r.range(-0.2, 0.6) ? ALEPPO_COLOURS.needle[0] : ALEPPO_COLOURS.needle[1], x), 0.5);
      }
    }
    N.flush();
    yield;
    yield* N.dryParts({ opacity: 0.8, edge: 0.4, edgeWidth: 0.5, sharpness: 0.8, centreLift: 0.1, granulation: 0.1, flow: 0.2, flowScale: 6 });
  }
}

// ── the olive ────────────────────────────────────────────────────────────────────────────

/** Everything the olive paints, crown, trunk and shadow, with room to spare. */
const OLIVE_BOX = { x: OLIVE_TREE.base.x - 260, y: OLIVE_TREE.base.y - 500, w: 560, h: 540 };

/** The plan, planned once: the same tree as the species' sprite for `OLIVE_TREE.seed`. */
let planned: { plan: OlivePlan; paint: Rng } | null = null;
function olivePlan(): { plan: OlivePlan; paint: Rng } {
  if (!planned) {
    const r = createRng(OLIVE_TREE.seed);
    const plan = planOlive(r);
    planned = { plan, paint: r.fork('paint') };
  }
  return planned;
}

/** Run `fn` with the olive's box units mapped onto the world (its base on `OLIVE_TREE.base`). */
function inOlive(p: Painter, plan: OlivePlan, fn: () => void): void {
  const k = OLIVE_TREE.scale;
  const b = plan.tree.base;
  p.ctx.save();
  p.ctx.transform(k, 0, 0, k, OLIVE_TREE.base.x - b.x * k, OLIVE_TREE.base.y - b.y * k);
  try {
    fn();
  } finally {
    p.ctx.restore();
  }
}

/**
 * The big olive on the top terrace: its shadow on the gravel, then the species' own layers (limbs,
 * fluted trunk, tuft washes, leaves, the silver leaves and olives), each in a part of its own.
 */
export function* paintOlive(p: Painter, rng: Rng): Strokes {
  if (!inView(p, OLIVE_BOX)) return;
  const s = OLIVE_SHADOW;
  yield* p.parts.glaze(blob(s.cx, s.cy, s.rx, s.ry, rng, { irregularity: 0.35 }), mix(EARTH.shadow, EARTH.gravelShade, 0.3), { rng, opacity: 0.4, deform: 0.3, spread: 0.3, edge: 0.04, fade: { angle: 0, start: 0.5, amount: 1, ragged: 0.7 } });
  const { plan, paint } = olivePlan();
  const pr = paint.fork('scenery');
  const view = treeView(1, plan.tree.base);
  const arrive = oliveArrivals(1);
  const trunk = plan.tree.branches[0]!;
  yield* paintOliveGround(p, rng.fork('olive-ground'));
  inOlive(p, plan, () => {
    const limbs = { base: plan.tree.base, branches: plan.tree.branches.filter((b) => b.order > 1) };
    reservePaper(p, visibleBranches(limbs, view, { flare: 0 }).map((v) => ribbon(v.path, (t) => v.hw(t) * 0.85, v.off)));
    paintSkeleton(p, limbs, view, pr.fork('limbs'), { pigment: OLIVE_COLOURS.bark, texture: 0.4, modelling: 0.45, textureMin: 6, flare: 0, opacity: 0.88 });
  });
  yield;
  // paper under the trunk, so the cliff and the terrace behind do not show through its wash
  inOlive(p, plan, () => {
    const o = trunkOutline(trunk, plan.trunk, view, branchProgress(trunk, view.tau), arrive.age);
    // inside the body's own flanks, which the trunk painter lays across the stem, not normal to it
    const shape = [...o.c.map((q, i) => ({ x: q.x - o.left[i]! * 0.85, y: q.y })), ...o.c.map((q, i) => ({ x: q.x + o.right[i]! * 0.85, y: q.y })).reverse()];
    // and under the scaffold limbs, or the trunk ends in a pale collar where they part
    const scaffold = scaffoldLimbs(o, plan.tree.branches.filter((b) => b.parent === trunk.id), view, arrive.age);
    reservePaper(p, [shape, ...scaffold.map((sc) => ribbon(sc.path, (u) => sc.hw(u) * 0.88))]);
  });
  // clipped at the foot: the trunk's layers leave a pale box on the gravel below its sole
  p.ctx.save();
  p.ctx.beginPath();
  p.ctx.rect(OLIVE_TREE.base.x - 400, -200, 800, OLIVE_TREE.base.y + 203);
  p.ctx.clip();
  inOlive(p, plan, () => paintOliveTrunk(p, trunk, plan.trunk, view, branchProgress(trunk, view.tau), arrive.age, pr.fork('trunk'), OLIVE_COLOURS, plan.tree.branches.filter((b) => b.parent === trunk.id)));
  p.ctx.restore();
  yield;
  yield* paintOliveAge(p, plan, rng.fork('olive-age'));
  const sc = view.scale;
  inOlive(p, plan, () => {
    const tufts = plan.tufts.map((t) => ({ t, at: viewPt(view, t) }));
    const W = stableLayer(p, padRect(bounds(tufts.map((x) => x.at)), 20 * sc), pr.fork('wash'), softRes(p));
    for (const { t, at } of tufts) {
      const r = createRng(t.id * 97 + 5);
      const rad = t.r * sc;
      W.fill(blob(at.x, at.y, rad, rad * 0.7, r, { points: 10, irregularity: 0.3, rotation: r.range(-0.6, 0.6) }), t.lit > -0.2 ? OLIVE_WASH : OLIVE_SHADE, 0.4);
    }
    W.dry({ opacity: 0.7, edge: 0.12, edgeWidth: 2, sharpness: 0.35, centreLift: 0.15, granulation: 0.15, flow: 0.5, flowScale: 14 });
  });
  yield;
  yield* paintOliveMasses(p, plan, view.scale, rng.fork('olive-masses'));
  const leaves = plan.leaves.map((l) => ({ l, k: arrive.leaf(l), at: viewPt(view, l) }));
  const leafDry = { opacity: 0.85, edge: 0.45, edgeWidth: 0.6, sharpness: 0.75, centreLift: 0.25, granulation: 0.12, flow: 0.35, flowScale: 10, darken: 0.2 };
  // each layer in two halves, left and right of the trunk, so no part dries the whole crown at once
  const halves = [(x: { at: Pt }) => x.at.x < plan.tree.base.x, (x: { at: Pt }) => x.at.x >= plan.tree.base.x];
  for (const [h, half] of halves.entries()) {
    inOlive(p, plan, () => paintOliveLeaves(p, leaves.filter((x) => x.l.tone < 2 && half(x)), view, (l) => OLIVE_LEAF[l.tone], pr.fork(`leaves-${h}`), leafDry));
    yield;
  }
  const olives = plan.fruits.map((f) => ({ id: f.id, at: viewPt(view, f), rx: f.r * sc, ry: f.r * 0.74 * sc, rot: f.rot, pigment: fruitColour(arrive.ripe(f)), alpha: 0.95 }));
  for (const [h, half] of halves.entries()) {
    inOlive(p, plan, () => paintOliveLeaves(p, leaves.filter((x) => x.l.tone === 2 && half(x)), view, () => OLIVE_LEAF[2], pr.fork(`leaves-silver-${h}`), { ...leafDry, opacity: 0.92, edge: 0.3, blend: 'source-over' }, olives.filter(half), []));
    yield;
  }
  yield* paintOliveSheen(p, plan, view.scale, rng.fork('olive-sheen'));
}

/** Paper over each of `shapes`, so what was painted before does not show through what is laid on them. */
function reservePaper(p: Painter, shapes: readonly (readonly Pt[])[]): void {
  p.ctx.fillStyle = '#fffdf8';
  for (const shape of shapes) {
    p.ctx.beginPath();
    shape.forEach((q, i) => (i ? p.ctx.lineTo(q.x, q.y) : p.ctx.moveTo(q.x, q.y)));
    p.ctx.closePath();
    p.ctx.fill();
  }
}

/** The dug earth the olive stands in, running out into the beds either side: under the trunk, never over it. */
function* paintOliveGround(p: Painter, rng: Rng): Strokes {
  const b = OLIVE_TREE.base;
  const soft = { rng, deform: 0.4, spread: 0.45, edge: 0.05, sharpness: 0.2, granulation: 0.5 };
  yield* p.parts.glaze(blob(b.x + 6, b.y + 3, 128, 14, rng, { points: 24, irregularity: 0.4 }), mix(EARTH.soil, EARTH.earthDark, 0.5), { ...soft, opacity: 0.5 });
  yield* p.parts.glaze(blob(b.x + 6, b.y + 4, 78, 8, rng, { points: 18, irregularity: 0.4 }), mix(EARTH.soil, EARTH.earthDark, 0.7), { ...soft, opacity: 0.4 });
}

/** A point of the olive's plan (box units, at growth 1) in the world. */
function oliveWorld(plan: OlivePlan, q: Pt): Pt {
  const k = OLIVE_TREE.scale;
  return { x: OLIVE_TREE.base.x + (q.x - plan.tree.base.x) * k, y: OLIVE_TREE.base.y + (q.y - plan.tree.base.y) * k };
}

/**
 * The crown in masses (GO2): the tufts gathered into clouds, each dark in its lower right and
 * its heart (the inner shade the leaves sit on), so the leaves read as foliage and not a spray.
 */
function* paintOliveMasses(p: Painter, plan: OlivePlan, sc: number, rng: Rng): Strokes {
  const view = treeView(1, plan.tree.base);
  const tufts = plan.tufts.map((t) => ({ t, at: oliveWorld(plan, viewPt(view, t)), r: t.r * sc * OLIVE_TREE.scale }));
  const body: Mark[] = [];
  const shade: Mark[] = [];
  const heart: Mark[] = [];
  for (const { t, at, r } of tufts) {
    body.push({ poly: blob(at.x, at.y, r * 1.05, r * 0.72, rng, { points: 12, irregularity: 0.4, scallop: 0.3, scallops: 6 }), alpha: 0.22 });
    if (t.lit < 0.35) shade.push({ poly: blob(at.x + r * 0.2, at.y + r * 0.3, r * 0.85, r * 0.45, rng, { points: 10, irregularity: 0.45, flatBottom: 0.3 }), alpha: 0.22 + 0.16 * Math.max(0, -t.lit) });
    if (t.lit < -0.3) heart.push({ poly: blob(at.x + r * 0.1, at.y + r * 0.2, r * 0.5, r * 0.3, rng, { points: 8, irregularity: 0.5 }), alpha: 0.28 });
  }
  yield* mixBatch(p, [...tinted(body, mix(OLIVE_WASH, OLIVE_SHADE, 0.35)), ...tinted(shade, OLIVE_SHADE), ...tinted(heart, mix(OLIVE_SHADE, OLIVE_COLOURS.groove, 0.4))], { edge: 0.12, edgeWidth: 1.5, sharpness: 0.38, granulation: 0.32, flow: 0.45, flowScale: 13 });
}

/** The sun on the crown's upper left (GO2): a silver sheen lifted over the lit tufts' tops. */
function* paintOliveSheen(p: Painter, plan: OlivePlan, sc: number, rng: Rng): Strokes {
  const view = treeView(1, plan.tree.base);
  const lit: Mark[] = [];
  for (const t of plan.tufts) {
    if (t.lit < 0.4) continue;
    const at = oliveWorld(plan, viewPt(view, t));
    const r = t.r * sc * OLIVE_TREE.scale;
    lit.push({ poly: blob(at.x - r * 0.25, at.y - r * 0.3, r * 0.6, r * 0.32, rng, { points: 10, irregularity: 0.45 }), alpha: 0.32 * t.lit });
  }
  yield* liftBatch(p, lit, OLIVE_LEAF[2], { edge: 0.1, sharpness: 0.35, granulation: 0.2 });
}

/**
 * The old trunk's age (GO2): hollows weathered into it, dark pockets with a lit lower lip and a
 * shaded rim, and its foot set into the earth so the roots grip the ground.
 */
function* paintOliveAge(p: Painter, plan: OlivePlan, rng: Rng): Strokes {
  const trunk = plan.tree.branches[0]!;
  const view = treeView(1, plan.tree.base);
  const o = trunkOutline(trunk, plan.trunk, view, branchProgress(trunk, view.tau), oliveArrivals(1).age);
  const n = o.c.length;
  const k = OLIVE_TREE.scale;
  const pocket: Mark[] = [];
  const deep: Mark[] = [];
  const lip: Mark[] = [];
  // narrow, along the flutes, the deepest dark under the upper rim: weathered, not punched
  for (const [t, u, w, h] of [[0.2, -0.3, 0.17, 15], [0.5, 0.32, 0.13, 10]] as const) {
    const i = Math.round(t * (n - 1));
    const c = oliveWorld(plan, o.c[i]!);
    const hw = ((o.left[i]! + o.right[i]!) / 2) * k;
    const x = c.x + u * hw;
    const rx = hw * w;
    const ry = h * k;
    pocket.push({ poly: blob(x, c.y, rx * 1.3, ry, rng, { points: 16, irregularity: 0.4, rotation: 0.12 }), alpha: 0.38 });
    deep.push({ poly: blob(x + rx * 0.15, c.y - ry * 0.25, rx * 0.7, ry * 0.55, rng, { points: 12, irregularity: 0.45, rotation: 0.12 }), alpha: 0.42 });
    lip.push({ poly: ribbon([{ x: x - rx * 1.1, y: c.y + ry * 0.4 }, { x: x - rx * 0.6, y: c.y + ry * 0.85 }, { x: x + rx * 0.3, y: c.y + ry * 1.02 }], (v) => Math.sin(Math.PI * v) * Math.max(0.8, rx * 0.22)), alpha: 0.5 });
  }
  // a dark contact under the roots, grass (the earth round the foot is `paintOliveGround`)
  const b = OLIVE_TREE.base;
  const contact: Mark[] = [
    { poly: blob(b.x + 14, b.y + 1.5, 64, 3.6, rng, { points: 16, irregularity: 0.4 }), alpha: 0.5 },
    { poly: blob(b.x - 40, b.y + 2.5, 26, 2.6, rng, { points: 10, irregularity: 0.4 }), alpha: 0.4 },
    { poly: blob(b.x + 74, b.y + 3, 30, 2.6, rng, { points: 10, irregularity: 0.4 }), alpha: 0.4 },
  ];
  yield* mixBatch(p, [...tinted(pocket, OLIVE_COLOURS.shade), ...tinted(deep, mix(OLIVE_COLOURS.groove, OLIVE_COLOURS.shade, 0.3)), ...tinted(contact, mix(EARTH.soilDark, EARTH.shadow, 0.4))], { edge: 0.12, sharpness: 0.4, granulation: 0.5, granules: 0.2 });
  yield* liftBatch(p, lip, OLIVE_COLOURS.lit, { edge: 0.1, sharpness: 0.6 });
  for (const [dx, h] of [[-96, 12], [-62, 9], [104, 11], [128, 8]] as const) {
    p.grassTuft({ x: b.x + dx, y: b.y + 4 }, { rng: rng.fork(`foot-grass-${dx}`), height: h, blades: 8, spread: h * 0.8, lean: 0.15, pigments: [EARTH.straw, EARTH.strawDark, VEG.phryganaDark], ground: false, opacity: 0.7 });
  }
  yield;
}

/** A ribbon's painted centreline and half widths (box units, per path point) as `n` world samples, each with the leaves over it. */
function sampleWood(centre: readonly Pt[], hw: readonly number[], world: (q: Pt) => Pt, k: number, leaves: (top: Pt) => number, n = 9): WoodPt[] {
  const normals = pathNormals(centre);
  return Array.from({ length: n }, (_, i) => {
    const j = Math.round((i * (centre.length - 1)) / (n - 1));
    const nm = normals[j]!;
    const up = nm.y <= 0 ? 1 : -1;
    const top = world({ x: centre[j]!.x + nm.x * hw[j]! * up, y: centre[j]!.y + nm.y * hw[j]! * up });
    const c = world(centre[j]!);
    return { x: Math.round(c.x), y: Math.round(c.y), hw: Math.round(hw[j]! * k * 10) / 10, leaves: leaves(top) };
  });
}

/** A visible branch's centreline with its wobble, as `ribbon` lays it, and its half widths. */
function wobbled(v: { path: Pt[]; hw: (t: number) => number; off: (t: number) => number }): { centre: Pt[]; hw: number[] } {
  const normals = pathNormals(v.path);
  const t = (i: number) => i / (v.path.length - 1);
  return { centre: v.path.map((q, i) => ({ x: q.x + normals[i]!.x * v.off(t(i)), y: q.y + normals[i]!.y * v.off(t(i)) })), hw: v.path.map((_, i) => v.hw(t(i))) };
}

/**
 * The olive's painted wood as the perches read it (`OLIVE_LIMBS` in `shapes.ts`): its trunk,
 * scaffold limbs and thick boughs, with the leaves round a bird's body above each sample.
 */
export function treeWood(): { olive: WoodPt[][] } {
  const { plan } = olivePlan();
  const view = treeView(1, plan.tree.base);
  const k = OLIVE_TREE.scale;
  const b = plan.tree.base;
  const ow = (q: Pt) => ({ x: OLIVE_TREE.base.x + (q.x - b.x) * k, y: OLIVE_TREE.base.y + (q.y - b.y) * k });
  const trunk = plan.tree.branches[0]!;
  const age = oliveArrivals(1).age;
  const leaves = plan.leaves.map((l) => ow(viewPt(view, l)));
  const crowd = (top: Pt) => leaves.filter((q) => Math.hypot(q.x - top.x, q.y - top.y + 9) < 10).length;
  const o = trunkOutline(trunk, plan.trunk, view, branchProgress(trunk, view.tau), age);
  const scaffold = scaffoldLimbs(o, plan.tree.branches.filter((l) => l.parent === trunk.id), view, age);
  const boughs = visibleBranches({ base: b, branches: plan.tree.branches.filter((l) => l.order === 2) }, view, { flare: 0 }).filter((v) => v.hw(0) * k >= 2.5);
  const olive = [
    sampleWood(o.c, o.c.map((_, i) => (o.left[i]! + o.right[i]!) / 2), ow, k, crowd),
    ...scaffold.map((sc) => sampleWood(sc.path, sc.path.map((_, i) => sc.hw(i / (sc.path.length - 1))), ow, k, crowd)),
    ...boughs.map((v) => {
      const w = wobbled(v);
      return sampleWood(w.centre, w.hw, ow, k, crowd);
    }),
  ];
  return { olive };
}

// ── the leaning pine ─────────────────────────────────────────────────────────────────────

/** The pine's own colours: flaking grey bark over rust plates, needle clumps from lit yellow-green to deep shade. */
const PINE_BARK = { under: '#c9b6a4', body: '#7a6256', grey: '#b6aea6', rust: '#94461f', rustLit: '#cc7f48', fissure: '#2e2024', shade: '#46363f', lit: '#e6d8c4' } satisfies Record<string, Pigment>;
const NEEDLES = { lit: '#b9c06c', mid: '#5c7a45', shade: '#2e4a39', deep: '#1d2f27' } satisfies Record<string, Pigment>;

/** Everything the pine paints, crown, trunk, rock and shadow, with room to spare. */
const PINE_BOX = { x: -140, y: 200, w: 420, h: 620 };

/** The unit vector pointing away from the light (upper left): the shaded side of a limb. */
const AWAY = { x: 0.75, y: 0.66 };

/** A band along one side of a piece of wood: `from`..`to` across it (-1 the lit edge, 1 the shaded edge). */
function side(w: PineWood, from: number, to: number, i0 = 0, i1 = w.path.length - 1, wob?: (i: number) => number): Pt[] {
  const nm = pathNormals(w.path);
  const a: Pt[] = [];
  const b: Pt[] = [];
  for (let i = i0; i <= i1; i++) {
    const q = w.path[i]!;
    const s = nm[i]!.x * AWAY.x + nm[i]!.y * AWAY.y >= 0 ? 1 : -1;
    const n = { x: nm[i]!.x * s, y: nm[i]!.y * s };
    const h = w.hw[i]!;
    const d = wob ? wob(i) : 0;
    a.push({ x: q.x + n.x * h * (from + d), y: q.y + n.y * h * (from + d) });
    b.push({ x: q.x + n.x * h * to, y: q.y + n.y * h * to });
  }
  return [...a, ...b.reverse()];
}

/** The roots gripping the rock: short tapering wood out of the flared foot. */
const ROOTS: readonly PineWood[] = [
  [{ x: 158, y: 758 }, { x: 138, y: 768 }, { x: 116, y: 776 }],
  [{ x: 174, y: 758 }, { x: 196, y: 767 }, { x: 222, y: 774 }],
  [{ x: 164, y: 762 }, { x: 160, y: 774 }, { x: 150, y: 784 }],
].map((ctrl) => ({ path: ctrl, hw: [7, 4, 1.2] }));

/**
 * The Aleppo pine on its rock at the beach's west end (GO2, ADR 0389): its shadow and rock, the
 * flared foot and roots, a trunk of flaking grey and rust plates lit on the left and shaded on the
 * right, bare limbs and dead stubs, twigs, then the umbrella crown's needle clumps in tiers.
 */
export function* paintPine(p: Painter, rng: Rng): Strokes {
  if (!inView(p, PINE_BOX)) return;
  const foot = PINE.base;
  yield* p.parts.glaze(blob(foot.x + 96, foot.y + 7, 120, 9, rng, { irregularity: 0.35 }), mix(EARTH.shadow, EARTH.gravelShade, 0.3), { rng, opacity: 0.42, deform: 0.3, spread: 0.3, edge: 0.04, fade: { angle: 0, start: 0.4, amount: 1, ragged: 0.7 } });
  yield* p.parts.stone(PINE_ROCK, { rng, pigment: mix(EARTH.stone, EARTH.stoneWarm, 0.3), warm: 0.4, moss: 0.05, ink: 0.2, light: LIGHT });
  yield* paintPineWood(p, rng.fork('wood'));
  yield* paintPineCrown(p, rng.fork('crown'));
}

function* paintPineWood(p: Painter, rng: Rng): Strokes {
  const { trunk, limbs, stubs, twigs } = PINE_FORM;
  const big = [trunk, ...limbs, ...stubs, ...ROOTS];
  const shapes = big.map((w) => ribbon(w.path, (_, i) => w.hw[i]!));
  // opaque underneath, so the sea and the far hill never show through the bark
  for (const s of shapes) fillUnder(p, s, PINE_BARK.under);
  yield;
  const n = trunk.path.length - 1;
  const nm = pathNormals(trunk.path);
  const across = (i: number, u: number): Pt => ({ x: trunk.path[i]!.x + nm[i]!.x * trunk.hw[i]! * u, y: trunk.path[i]!.y + nm[i]!.y * trunk.hw[i]! * u });
  // the body: grey-brown, then rust where the outer bark has flaked off in plates, warmer low
  const body: Wash[] = shapes.map((poly) => ({ poly, alpha: 0.62, pigment: PINE_BARK.body }));
  const lifts: Wash[] = [];
  const darks: Wash[] = [];
  const rust: Mark[] = [];
  for (let k = 0; k < 200; k++) {
    const t = Math.pow(rng.next(), 1.25) * 0.95;
    const i = Math.round(t * n);
    const u = rng.range(-0.85, 0.75);
    const c = across(i, u);
    const len = rng.range(5, 13) * (1 - t * 0.4);
    const wid = Math.max(1.4, trunk.hw[i]! * rng.range(0.18, 0.34)) * Math.sqrt(1 - u * u);
    const q = trunk.path[i]!;
    const nx = trunk.path[Math.min(n, i + 1)]!;
    const rot = Math.atan2(nx.y - q.y, nx.x - q.x);
    const plate = blob(c.x, c.y, len, wid, rng, { points: 8, irregularity: 0.35, rotation: rot });
    if (rng.chance(0.72 - t * 0.4)) rust.push({ poly: plate, alpha: rng.range(0.4, 0.65) * (1 - t * 0.45) });
    else if (u < 0.2) lifts.push({ poly: blob(c.x, c.y, len * 0.8, wid * 0.7, rng, { points: 8, irregularity: 0.4, rotation: rot }), alpha: rng.range(0.3, 0.5), pigment: PINE_BARK.grey });
  }
  for (const w of [...limbs, ...stubs]) {
    const m = w.path.length - 1;
    for (let k = Math.round(m * 0.4); k > 0; k--) {
      const j = rng.int(0, Math.round(m * 0.7));
      const q = w.path[j]!;
      const h = w.hw[j]!;
      rust.push({ poly: blob(q.x + rng.range(-0.4, 0.4) * h, q.y + rng.range(-0.4, 0.4) * h, rng.range(2, 5), Math.max(0.8, h * 0.4), rng, { points: 7, irregularity: 0.35, rotation: rng.range(-0.6, 0.6) }), alpha: rng.range(0.25, 0.45) });
    }
  }
  yield* mixBatch(p, [...body, ...tinted(rust, PINE_BARK.rust)], { edge: 0.25, edgeWidth: 1, sharpness: 0.6, granulation: 0.45, granules: 0.15 });
  // fissures along the stem between the plates, and short breaks across them
  for (let l = 0; l < 6; l++) {
    const u = -0.75 + (l / 5) * 1.45 + rng.range(-0.08, 0.08);
    for (let i = rng.int(0, 6); i < n * 0.88; ) {
      const j = Math.min(Math.round(n * 0.9), i + rng.int(4, 12));
      const seg: Pt[] = [];
      for (let k = i; k <= j; k++) seg.push(across(k, u + 0.1 * Math.sin(k * 0.9 + l)));
      const hw = Math.max(0.45, trunk.hw[i]! * 0.07);
      if (seg.length > 1 && rng.chance(0.75)) darks.push({ poly: ribbon(seg, (tt) => hw * Math.sin(Math.PI * Math.min(1, tt * 1.05 + 0.04)) ** 0.6), alpha: rng.range(0.55, 0.8) * (1 - (i / n) * 0.5), pigment: PINE_BARK.fissure });
      i = j + rng.int(1, 4);
    }
  }
  for (let k = 0; k < 40; k++) {
    const i = rng.int(2, Math.round(n * 0.8));
    const u0 = rng.range(-0.8, 0.5);
    const b = across(i, u0 + rng.range(0.2, 0.45));
    darks.push({ poly: ribbon([across(i, u0), { x: b.x, y: b.y + rng.range(-1.5, 1.5) }], () => 0.5), alpha: rng.range(0.4, 0.7), pigment: PINE_BARK.fissure });
  }
  // the turned side: a shade plane away from the light on every piece of wood, deepest at its edge;
  // the limbs and the trunk's top in the crown's shade
  for (const w of big) {
    const wob = (i: number) => 0.12 * Math.sin(i * 0.45 + w.path[0]!.x);
    darks.push({ poly: side(w, -0.05, 1.02, 0, w.path.length - 1, wob), alpha: 0.5, pigment: PINE_BARK.shade });
    darks.push({ poly: side(w, 0.5, 1.02), alpha: 0.4, pigment: PINE_BARK.shade });
    if (w.hw[0]! > 3) lifts.push({ poly: side(w, -0.92, -0.7, 0, w.path.length - 1, (i) => 0.08 * Math.sin(i * 0.7)), alpha: 0.4, pigment: PINE_BARK.lit });
  }
  for (const w of limbs) darks.push({ poly: ribbon(w.path, (_, i) => w.hw[i]!), alpha: 0.22, pigment: PINE_BARK.shade });
  darks.push({ poly: side(trunk, -1, 1.02, Math.round(n * 0.84), n), alpha: 0.3, pigment: PINE_BARK.shade });
  // the foot's dark grip on the rock, and the twigs into the clumps
  for (const r of ROOTS) darks.push({ poly: ribbon(r.path.map((q) => ({ x: q.x + 2, y: q.y + 3 })), (_, i) => r.hw[i]! * 0.9), alpha: 0.35, pigment: PINE_BARK.fissure });
  darks.push({ poly: blob(PINE.base.x + 6, PINE.base.y + 2, 30, 4, rng, { irregularity: 0.3 }), alpha: 0.4, pigment: PINE_BARK.fissure });
  for (const w of twigs) darks.push({ poly: ribbon(w.path, (_, i) => w.hw[i]!), alpha: 0.7, pigment: mix(PINE_BARK.body, PINE_BARK.shade, 0.5) });
  yield* mixBatch(p, darks, { edge: 0.25, edgeWidth: 0.8, sharpness: 0.7, granulation: 0.45, granules: 0.15 });
  // warm light on the lit plates
  for (const [k, m] of rust.entries()) if (k % 3 === 0) lifts.push({ poly: m.poly, alpha: 0.2, pigment: PINE_BARK.rustLit });
  yield* mixBatch(p, lifts, { edge: 0.15, sharpness: 0.55 }, true);
}

/** A clump as a cluster of needle tufts over its ellipse, top to bottom: centre, size, and how low in the clump (0 top, 1 bottom). */
function clumpTufts(c: PineClump, rng: Rng): { x: number; y: number; r: number; v: number }[] {
  const n = Math.max(5, Math.round((c.rx * c.ry) / 70));
  const out = Array.from({ length: n }, () => {
    const a = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next());
    const x = c.x + Math.cos(a) * c.rx * d * 0.85;
    const y = c.y + Math.sin(a) * c.ry * d * 0.75;
    return { x, y, r: rng.range(6, 9.5) * Math.min(1.2, c.ry / 16), v: (y - c.y + c.ry) / (2 * c.ry) };
  });
  return out.sort((p, q) => p.y - q.y);
}

/** A needle-fringed outline: an ellipse, its bottom flattened, edged unevenly with needles standing up on top and drooping beneath. */
function fringe(cx: number, cy: number, rx: number, ry: number, rng: Rng, spike: number, flat = 0.55): Pt[] {
  const n = Math.max(12, Math.round((Math.PI * (rx + ry)) / 2.8));
  const step = (Math.PI * 2) / n;
  const ph = [rng.range(0, 6.3), rng.range(0, 6.3), rng.range(0, 6.3)];
  const rim = (a: number): { x: number; y: number; s: number; c: number } => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const wob = 1 + 0.1 * Math.sin(a * 3 + ph[0]!) + 0.07 * Math.sin(a * 5 + ph[1]!) + 0.05 * Math.sin(a * 8 + ph[2]!);
    return { x: cx + rx * c * wob, y: cy + ry * (s > 0 ? s * flat : s) * wob, s, c };
  };
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i + rng.range(-0.3, 0.3)) * step;
    const q = rim(a);
    out.push({ x: q.x, y: q.y });
    if (rng.chance(0.25)) continue;
    const w = rng.range(0.22, 0.48);
    const tip = rim(a + step * w * 0.5);
    const nx = tip.c / rx;
    const ny = (tip.s > 0 ? tip.s * flat : tip.s) / ry;
    const d = Math.hypot(nx, ny) || 1;
    const turn = Math.atan2(ny / d + (tip.s < 0 ? -0.35 : 0.5), nx / d) + rng.range(-0.35, 0.35);
    const len = spike * rng.range(0.3, 1.5);
    out.push({ x: tip.x + Math.cos(turn) * len, y: tip.y + Math.sin(turn) * len });
    const b = rim(a + step * w);
    out.push({ x: b.x, y: b.y });
  }
  return out;
}

/** A single needle from `(x, y)` at angle `a`. */
const needle = (x: number, y: number, a: number, len: number, w: number): Pt[] =>
  ribbon([{ x, y }, { x: x + Math.cos(a) * len * 0.5, y: y + Math.sin(a) * len * 0.5 + 0.3 }, { x: x + Math.cos(a) * len, y: y + Math.sin(a) * len }], (t) => w * (1 - t * 0.85));

/**
 * The umbrella crown: each clump a dense mass of needle tufts with needle-fringed edges, a dark
 * flat underside with drooping needles, the upper tufts lit yellow-green on the sun's side.
 */
function* paintPineCrown(p: Painter, rng: Rng): Strokes {
  const wet: Wash[] = [];
  const lit: Wash[] = [];
  for (const c of PINE_FORM.clumps) {
    const r = rng.fork(`clump-${c.x}-${c.y}`);
    const tufts = clumpTufts(c, r);
    const tone = mix(NEEDLES.mid, r.chance(0.5) ? NEEDLES.lit : NEEDLES.shade, r.range(0, 0.2));
    // the clump's dense middle hides what is behind it; its broken edges keep the sky
    fillUnder(p, blob(c.x + c.rx * 0.04, c.y + c.ry * 0.12, c.rx * 0.7, c.ry * 0.5, r, { points: 14, irregularity: 0.3, flatBottom: 0.4 }), '#e9eadb');
    wet.push({ poly: fringe(c.x, c.y + c.ry * 0.05, c.rx * 0.86, c.ry * 0.7, r, 4), alpha: 0.5, pigment: tone });
    for (const t of tufts) wet.push({ poly: fringe(t.x, t.y, t.r * r.range(1.1, 1.4), t.r * 0.75, r, 3.6), alpha: 0.32, pigment: tone });
    wet.push({ poly: fringe(c.x + c.rx * 0.05, c.y + c.ry * 0.36, c.rx * 0.86, c.ry * 0.5, r, 5, 0.8), alpha: 0.7, pigment: NEEDLES.shade });
    wet.push({ poly: fringe(c.x + c.rx * 0.1, c.y + c.ry * 0.52, c.rx * 0.68, c.ry * 0.26, r, 5, 1), alpha: 0.5, pigment: NEEDLES.deep });
    for (const t of tufts) {
      if (t.v > 0.5 && r.chance(0.6)) wet.push({ poly: blob(t.x + t.r * 0.4, t.y + t.r * 0.45, t.r * 0.7, t.r * 0.3, r, { points: 8, irregularity: 0.4 }), alpha: 0.6, pigment: NEEDLES.deep });
      const litHere = c.lit * (1 - t.v) * (t.x < c.x + c.rx * 0.3 ? 1 : 0.5);
      // needles standing from the upper tufts, drooping from the lower ones
      const up = t.v < 0.45;
      const k = r.int(3, 6);
      for (let i = 0; i < k; i++) {
        const a = (up ? -Math.PI / 2 : Math.PI / 2) + (i / (k - 1) - 0.5) * 2.2 + r.gaussian(0, 0.12);
        const at = { x: t.x + Math.cos(a) * t.r * 0.5, y: t.y + Math.sin(a) * t.r * 0.35 };
        const m = { poly: needle(at.x, at.y, a, t.r * r.range(0.6, 1.1), r.range(0.45, 0.7)), alpha: r.range(0.5, 0.8) };
        if (up && litHere > 0.35) lit.push({ ...m, pigment: mix(NEEDLES.lit, NEEDLES.mid, 0.25) });
        else wet.push({ ...m, pigment: up ? NEEDLES.mid : NEEDLES.shade });
      }
      if (t.v < 0.42 && litHere > 0.3) lit.push({ poly: fringe(t.x - t.r * 0.15, t.y - t.r * 0.3, t.r * 0.9, t.r * 0.4, r, 3, 0.3), alpha: Math.min(0.55, litHere * 0.6), pigment: NEEDLES.lit });
    }
  }
  yield* mixBatch(p, wet, { edge: 0.3, edgeWidth: 1, sharpness: 0.65, centreLift: 0.08, granulation: 0.35, granules: 0.12, flow: 0.4, flowScale: 12, opacity: 0.92 });
  yield* mixBatch(p, lit, { edge: 0.2, sharpness: 0.6 }, true);
}
