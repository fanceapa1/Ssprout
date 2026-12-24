/**
 * The oasis's land (O4, AO1): the lilac far ranges and golden dunes, the sand, the trodden yard
 * and footpath, and what lies about in the foreground (`paint-plots.ts` has the worked plots,
 * `paint-walls.ts` the pisé walls). Lit from the upper right (ADR 0300), painted on white in
 * world units, in parts (ADR 0226, 0238). docs/systems/scenery.md › Oasis › Land.
 */
import type { Rng } from '../../core/rng';
import { blob, lighten, mix, ribbon, smoothPath, type Painter } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { perspectiveScale } from '../../scene/slots';
import { areaOf, broken, clod, DRY, fillUnder, LAND, layMarks, patch, rough, strip, tick, tuft, type Mark } from './paint-kit';
import { DUNE_BASE, DUNE_CRESTS, FAR_RANGE, FOOTPATH, OUED, PATH_HALF_WIDTH, SEGUIA_RUNS, WET_SAND_HALF_WIDTH } from './layout';
import { EARTH } from './paint-rocks';
import { FALLEN_STONES, NEAR_STONES } from './shapes';

export { LAND };

const LIGHT = -0.8;
const poly = (pts: readonly Pt[]): Pt[] => pts.map((q) => ({ x: q.x, y: q.y }));

/** A line closed down to `bottom`. */
function belowLine(line: readonly Pt[], bottom: number): Pt[] {
  return [...line, { x: line[line.length - 1]!.x, y: bottom }, { x: line[0]!.x, y: bottom }];
}

/** Height of a polyline at x (linear, clamped at its ends). */
function yAt(line: readonly Pt[], x: number): number {
  if (x <= line[0]!.x) return line[0]!.y;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    if (x <= b.x) return a.y + ((b.y - a.y) * (x - a.x)) / Math.max(1e-6, b.x - a.x);
  }
  return line[line.length - 1]!.y;
}

// ── far ───────────────────────────────────────────────────────────────────────────────────

/** The far flat-topped ranges: lilac and rose, low contrast, lost into the haze at their foot. */
export function* paintRanges(p: Painter, rng: Rng): Strokes {
  const range = smoothPath(poly(FAR_RANGE), 10);
  yield* p.parts.wetInWet(belowLine(range, 430), mix(LAND.lilac, LAND.lilacDeep, 0.35), mix(LAND.lilacDeep, LAND.rose, 0.5), { rng, angle: Math.PI / 2, split: 0.35, softness: 0.7, opacity: 0.64, deform: 0.03, spread: 0.04, edge: 0.22, edgeWidth: 2, sharpness: 0.55, granulation: 0.2, flow: 0.5, flowScale: 140, fade: { angle: Math.PI / 2, start: 0.45, amount: 0.6, ragged: 0.5 } });
  // the mesas' flat caps catch the light; their gullies a shade deeper
  for (let x = 800; x < 1620; x += rng.range(26, 50)) {
    const y = yAt(range, x);
    p.dryBrush([{ x, y: y + 3 }, { x: x + rng.range(-3, 3), y: y + rng.range(12, 22) }], { rng, pigment: LAND.lilacDeep, width: rng.range(4, 8), opacity: 0.22, dryness: 0.6 });
  }
  yield;
  const near = range.map((q) => ({ x: q.x, y: q.y + 18 + Math.sin(q.x / 90) * 5 }));
  yield* p.parts.glaze(belowLine(near, 430), mix(LAND.lilacDeep, LAND.rose, 0.3), { rng, opacity: 0.3, deform: 0.05, spread: 0.08, edge: 0.15, fade: { angle: Math.PI / 2, start: 0.3, amount: 0.8, ragged: 0.5 } });
}

/** The golden dunes behind the grove: soft crests, their lee (west) flanks in rose shade, faint ripples. */
export function* paintDunes(p: Painter, rng: Rng): Strokes {
  const crest = smoothPath(poly(DUNE_CRESTS), 8);
  yield* p.parts.wetInWet(belowLine(crest, DUNE_BASE), LAND.sand, mix(LAND.sand, LAND.sandShade, 0.3), { rng, angle: Math.PI / 2, split: 0.4, softness: 0.7, opacity: 0.6, deform: 0.04, spread: 0.05, edge: 0.2, edgeWidth: 2, sharpness: 0.6, granulation: 0.3, granules: 0.1, flow: 0.4, flowScale: 120 });
  for (let i = 1; i < DUNE_CRESTS.length; i++) {
    const c = DUNE_CRESTS[i]!;
    const w = (c.x - DUNE_CRESTS[i - 1]!.x) * 0.65;
    const top: Pt[] = [];
    const low: Pt[] = [];
    for (let k = 0; k <= 10; k++) {
      const x = c.x - w + (w * k) / 10;
      const y = yAt(crest, x);
      top.push({ x, y: y + 1 });
      low.push({ x: x + 8, y: y + Math.sin((Math.PI * k) / 10) ** 0.7 * 40 + 4 });
    }
    yield* p.parts.wash([...top, ...low.reverse()], mix(LAND.sandShade, LAND.rose, 0.3), { rng, opacity: 0.3, deform: 0.06, spread: 0.08, edge: 0.25, sharpness: 0.6, granulation: 0.4, fade: { angle: Math.PI / 2 + 0.3, start: 0.25, amount: 0.95, ragged: 0.5 } });
  }
  for (let i = 0; i < 18; i++) {
    const x = rng.range(820, 1600);
    const y = yAt(crest, x) + rng.range(16, 50);
    if (y > DUNE_BASE - 16) continue;
    p.dryBrush([{ x: x - 26, y: y + 3 }, { x, y }, { x: x + 30, y: y + 4 }], { rng, pigment: LAND.sandShade, width: 1.4, opacity: 0.22, dryness: 0.5 });
  }
  yield;
}

// ── ground ────────────────────────────────────────────────────────────────────────────────

/** The bank line of the oued: left (outer) and right, upstream first. */
const OUED_LEFT = smoothPath(OUED.slice(0, 8), 6);
const OUED_RIGHT = smoothPath(OUED.slice(8).reverse(), 6);

/** The sand everywhere under the far range: gold, warm and cool in drifts, damp along the seguia and the oued. */
export function* paintGround(p: Painter, rng: Rng): Strokes {
  // one flat gold, a little redder toward the bluff's foot: at half the resolution, for it covers most of the sheet
  const sheet = (y0: number, y1: number): Pt[] => rough([{ x: -40, y: y0 }, { x: 1640, y: y0 }, { x: 1640, y: y1 }, { x: -40, y: y1 }], rng, 5, 40);
  const GOLD = lighten(LAND.sand, 0.04);
  const base: Mark[] = [{ poly: sheet(400, 1040), pigment: GOLD, alpha: 0.88 }];
  for (const y of [505, 545, 585, 630]) base.push({ poly: sheet(400, y), pigment: mix(LAND.sand, LAND.soil, 0.3), alpha: 0.24 });
  yield* layMarks(p, { x: -40, y: 390, w: 1680, h: 660 }, base, { opacity: 0.6, edge: 0, sharpness: 0.1, centreLift: 0.1, granulation: 0.42, granules: 0.12, flow: 0.55, flowScale: 160 }, 0.55);
  // drifts of warmer, cooler and shaded sand, soft enough to lay at a third of the resolution
  const drifts: Mark[] = [];
  for (let i = 0; i < 16; i++) {
    const cx = 60 + i * 102 + rng.range(-50, 50);
    const cy = rng.range(610, 960);
    drifts.push(...patch(cx, cy, rng.range(90, 210), rng.range(16, 44), i % 3 === 0 ? mix(LAND.sandShade, LAND.rose, 0.45) : i % 3 === 1 ? mix(LAND.sand, LAND.soil, 0.6) : LAND.sandShade, rng.range(0.4, 0.75), rng));
  }
  // the yard before the basin, packed by feet: a long shallow hollow, darker where it dips
  for (const [x, y, rx, ry] of [[690, 742, 180, 16], [1000, 736, 170, 15], [1130, 700, 90, 18], [1180, 560, 120, 20], [560, 770, 90, 12]] as const) drifts.push(...patch(x, y, rx, ry, mix(LAND.sandShade, LAND.soil, 0.4), 0.7, rng));
  yield* layMarks(p, areaOf(drifts), drifts, { ...DRY.soft, opacity: 0.5 }, 0.35);
  // damp sand along the seguia's last run, wider toward the viewer
  const run = smoothPath(poly(SEGUIA_RUNS[2]!), 8);
  const wet = (k: number): Pt[] => ribbon(run, (t) => (WET_SAND_HALF_WIDTH.far + (WET_SAND_HALF_WIDTH.near - WET_SAND_HALF_WIDTH.far) * t) * k * rng.range(0.92, 1.08));
  const damp = [1, 0.78, 0.55].map((k): Mark => ({ poly: rough(wet(k), rng, 4, 9), pigment: mix(LAND.sandWet, LAND.soilDamp, 0.3 + 0.3 * (1 - k)), alpha: 0.4 }));
  yield* layMarks(p, areaOf(damp), damp, { ...DRY.soft, sharpness: 0.3, granulation: 0.5, opacity: 0.5 }, 0.5);
  // the oued's banks: a dark damp band hugging each, a lit cut-bank lip beyond it with its shadow
  const banks: Mark[] = [];
  const lips: Mark[] = [];
  for (const bank of [OUED_LEFT, OUED_RIGHT]) {
    const side = bank === OUED_LEFT ? -1 : 1;
    banks.push({ poly: rough(ribbon(bank, (t) => 10 + 20 * t, (t) => 6 + 12 * t), rng, 4, 9), pigment: mix(LAND.sandWet, LAND.soilDamp, 0.45), alpha: 0.6 });
    banks.push({ poly: rough(ribbon(bank, (t) => 2 + 3 * t, (t) => 26 + 30 * t), rng, 2.5, 7), pigment: mix(LAND.sandShade, EARTH.shade, 0.35), alpha: 0.55 });
    const lip = bank.map((q, i) => ({ x: q.x + side * (32 + 30 * (i / bank.length)), y: q.y - 2 }));
    for (const seg of broken(lip, 3, 9, 2, rng)) lips.push({ poly: strip(seg, () => 4.5, rng), pigment: LAND.sandLight, alpha: 0.75 });
  }
  yield* layMarks(p, areaOf(banks), banks, { ...DRY.body, opacity: 0.6 }, 0.6);
  yield* layMarks(p, areaOf(lips), lips, DRY.lit, 0.6);
}

// ── the yard and the footpath ─────────────────────────────────────────────────────────────

/** Where the donkey goes: from the footpath's head past the basin's near face to the sluice, and off to the west field. */
const TRACKS: readonly (readonly Pt[])[] = [
  [{ x: 846, y: 1000 }, { x: 812, y: 900 }, { x: 838, y: 800 }, { x: 900, y: 728 }, { x: 1010, y: 716 }, { x: 1130, y: 716 }, { x: 1210, y: 726 }],
  [{ x: 842, y: 770 }, { x: 770, y: 734 }, { x: 650, y: 730 }, { x: 560, y: 742 }],
];

/** The footpath: trodden pale from the viewer's feet to the basin's rim, prints and droppings of straw along it. */
export function* paintFootpath(p: Painter, rng: Rng): Strokes {
  const walk = smoothPath(poly(FOOTPATH).reverse(), 6);
  const half = (t: number) => PATH_HALF_WIDTH.far + (PATH_HALF_WIDTH.near - PATH_HALF_WIDTH.far) * t;
  // worn pale by feet, and fanning out along the basin's face; soft, so a third of the resolution does
  const pale: Mark[] = [1, 0.82, 0.62, 0.4].map((k) => ({ poly: rough(ribbon(walk, (t) => half(t) * k), rng, 4, 9), pigment: lighten(LAND.sandLight, 0.3), alpha: 0.4 }));
  for (const [x, y, rx, ry] of [[852, 700, 120, 15], [700, 696, 130, 11], [1010, 696, 130, 11], [840, 548, 260, 9]] as const) pale.push(...patch(x, y, rx, ry, lighten(LAND.sandLight, 0.2), 0.8, rng));
  yield* layMarks(p, areaOf(pale), pale, { ...DRY.soft, opacity: 1, granulation: 0.15, blend: 'source-over' }, 0.35);
  const dark: Mark[] = [];
  const lit: Mark[] = [];
  const PRINT = mix(LAND.sandShade, EARTH.shade, 0.35);
  // the path's shoulders, where the sand is pushed up either side
  for (const side of [-1, 1]) {
    const edge = walk.map((q, i) => ({ x: q.x + side * half(i / (walk.length - 1)) * (0.96 + 0.08 * Math.sin(i * 0.8 + side)), y: q.y }));
    for (const seg of broken(edge, 2, 6, 3, rng)) {
      dark.push({ poly: strip(seg, () => 2.6 * perspectiveScale(seg[0]!.y), rng), pigment: PRINT, alpha: rng.range(0.15, 0.35) });
      lit.push({ poly: strip(seg.map((q) => ({ x: q.x + 3.2, y: q.y - 0.6 })), () => 2.4, rng), pigment: lighten(LAND.sandLight, 0.3), alpha: 0.4 });
    }
  }
  // a hollow each foot leaves: dark at the near left, its far right rim catching the light
  const print = (x: number, y: number, w: number, h: number, a: number) => {
    dark.push({ poly: blob(x, y, w, h, rng, { points: 9, irregularity: 0.25 }), pigment: PRINT, alpha: a });
    lit.push({ poly: blob(x + w * 0.5, y + h * 0.9, w * 0.8, h * 0.42, rng, { points: 7, irregularity: 0.3 }), pigment: lighten(LAND.sandLight, 0.35), alpha: a });
  };
  for (const lane of [-0.4, 0.28]) {
    let foot = 0;
    for (let t = 0.03; t < 0.98; foot++) {
      const q = walk[Math.min(walk.length - 1, Math.round(t * (walk.length - 1)))]!;
      const s = perspectiveScale(q.y);
      if (rng.chance(0.5)) print(q.x + half(t) * lane + (foot % 2 ? -1 : 1) * 3.4 * s, q.y, 2.1 * s, 1.5 * s, rng.range(0.35, 0.7));
      t += (rng.range(9, 13) * s) / 330;
    }
  }
  for (const track of TRACKS) {
    const l = smoothPath(poly(track), 4);
    for (let i = 1; i < l.length - 1; i += rng.int(2, 3)) {
      const q = l[i]!;
      const s = perspectiveScale(q.y);
      if (rng.chance(0.8)) print(q.x + rng.range(-3, 3) * s, q.y + (i % 2 ? -2.6 : 2.6) * s, 1.7 * s, 1.1 * s, rng.range(0.4, 0.8));
    }
  }
  // grit, crumbs of earth and straw blown over the yard
  const bare = (): Pt => {
    const y = rng.range(676, 1000);
    const [x0, x1] = y < 775 ? [500, 1220] : [776, 924];
    return { x: rng.range(x0, x1), y };
  };
  for (let i = 0; i < 230; i++) {
    const q = bare();
    const s = perspectiveScale(q.y);
    if (i % 3) dark.push({ poly: blob(q.x, q.y, rng.range(0.6, 1.7) * s, rng.range(0.4, 0.9) * s, rng, { points: 6, irregularity: 0.35 }), pigment: rng.chance(0.5) ? LAND.soilDamp : mix(LAND.sandShade, '#a79a90', 0.6), alpha: rng.range(0.35, 0.7) });
    else {
      const a = rng.range(-0.5, 0.5);
      const len = rng.range(3, 7) * s;
      lit.push({ poly: tick(q, { x: q.x + Math.cos(a) * len, y: q.y + Math.sin(a) * len * 0.5 }, 0.9 * s), pigment: rng.chance(0.5) ? LAND.strawDark : lighten(LAND.straw, 0.25), alpha: 0.75 });
    }
  }
  for (const [x, y, r] of [[792, 980, 6], [874, 900, 4.4], [880, 724, 3.4], [772, 766, 3], [1104, 748, 3.6], [560, 716, 3]] as const) clod({ x, y }, r, rng, dark, lit, mix(EARTH.shade, LAND.soilDamp, 0.5), '#d8c3a0');
  const area = areaOf([...dark, ...lit]);
  yield* layMarks(p, area, dark, DRY.dark);
  yield* layMarks(p, area, lit, DRY.lit);
}

// ── the near foreground ───────────────────────────────────────────────────────────────────

/** Where the bund meets the seguia: a small stone-lined channel letting water into the left plot. */
const CULVERT = { from: { x: 372, y: 794 }, to: { x: 324, y: 808 } };
/** Dry grass at the foot of the basin's stone and by the oued. */
const TUFTS: readonly (readonly [number, number, number])[] = [[1236, 690, 28], [990, 662, 20], [560, 668, 22], [1128, 664, 15]];
/** Fronds the palms have dropped: the butt, how long, which way it points, how it bows. */
const FRONDS: readonly (readonly [number, number, number, number, number])[] = [[1212, 588, 62, 0.16, -0.12], [1330, 602, 50, 2.98, 0.1], [1150, 612, 38, -0.12, 0.14], [1122, 738, 46, 3.24, -0.1]];
/** The mat spread in the yard, and what stands on it. */
const MAT = { x: 684, y: 694, w: 62, d: 15 };
/** The ground each of the loose things takes up, so a test can keep it off slots, perches and creatures. */
export const LOOSE_THINGS: readonly { id: string; x0: number; y0: number; x1: number; y1: number }[] = [
  { id: 'mat', x0: MAT.x - 36, y0: MAT.y - 9, x1: MAT.x + 54, y1: MAT.y + 10 },
  { id: 'hoe', x0: 638, y0: 784, x1: 704, y1: 806 },
  ...FRONDS.map(([x, y, len, dir], i) => ({ id: `frond-${i + 1}`, x0: Math.min(x, x + Math.cos(dir) * len), y0: y - 8, x1: Math.max(x, x + Math.cos(dir) * len), y1: y + 10 })),
];

/** What people and palms leave about: the stone inlet, fallen earth, dates drying on a mat, a jar, a hoe, dry fronds. */
export function* paintForeground(p: Painter, rng: Rng): Strokes {
  // the stone channel: a wet clay cut with flat stones either side
  const cut = [CULVERT.from, { x: (CULVERT.from.x + CULVERT.to.x) / 2, y: CULVERT.from.y + 6 }, CULVERT.to];
  yield* p.parts.wash(ribbon(cut, () => 6), mix(LAND.soilDamp, '#5f7d6e', 0.25), { rng, opacity: 0.55, layers: 6, deform: 0.1, spread: 0.1, edge: 0.3, sharpness: 0.6 });
  for (const [k, side] of [[0, -1], [0.5, -1], [1, -1], [0, 1], [0.5, 1], [1, 1]] as const) {
    const q = { x: CULVERT.from.x + (CULVERT.to.x - CULVERT.from.x) * k, y: CULVERT.from.y + (CULVERT.to.y - CULVERT.from.y) * k + side * 9 + (k === 0.5 ? 6 : 0) };
    yield* p.parts.stone({ x: q.x, y: q.y, w: rng.range(14, 20), h: rng.range(7, 10) }, { rng, pigment: mix('#c9ae8a', '#a79a90', 0.4), warm: 0.5, moss: 0, ink: 0.15, light: LIGHT });
  }
  // earth fallen from the middle wall's end into the basin's near-left corner
  yield* p.parts.wash([{ x: 486, y: 612 }, { x: 510, y: 610 }, { x: 518, y: 646 }, { x: 512, y: 666 }, { x: 480, y: 664 }, { x: 474, y: 636 }], mix(LAND.pise, LAND.soil, 0.4), { rng, opacity: 0.6, deform: 0.15, spread: 0.2, edge: 0.15, granulation: 0.5 });
  for (const [x, y, w] of FALLEN_STONES) yield* p.parts.stone({ x, y, w, h: w * 0.6 }, { rng, pigment: mix(LAND.pise, '#c9ae8a', 0.5), warm: 0.6, moss: 0, ink: 0.1, light: LIGHT });
  for (const [x, y, w] of NEAR_STONES) yield* p.parts.stone({ x, y, w, h: w * 0.52 }, { rng, pigment: mix('#c9ae8a', EARTH.lit, 0.3), warm: 0.6, moss: 0, ink: 0.12, light: LIGHT });
  yield* paintYard(p, rng.fork('yard'));
  const dark: Mark[] = [];
  const lit: Mark[] = [];
  const r = rng.fork('litter');
  for (const f of FRONDS) fallenFrond(f, r, dark, lit);
  for (const [x, y, h] of TUFTS) tuft({ x, y }, h, r, dark, lit);
  const area = areaOf([...dark, ...lit]);
  yield* layMarks(p, area, dark, DRY.dark);
  yield* layMarks(p, area, lit, DRY.lit);
}

/** A dry frond on the sand: its bowed rib, the leaflets folded back along it, its thin shade. */
function fallenFrond([x, y, len, dir, bow]: (typeof FRONDS)[number], rng: Rng, dark: Mark[], lit: Mark[]): void {
  const to = { x: x + Math.cos(dir) * len, y: y + Math.sin(dir) * len * 0.5 };
  const rib = Array.from({ length: 13 }, (_, i) => i / 12).map((t) => ({ x: x + (to.x - x) * t, y: y + (to.y - y) * t + Math.sin(Math.PI * t) * bow * len }));
  dark.push({ poly: strip(rib.map((q) => ({ x: q.x - 2, y: q.y + 2.2 })), (i) => 5 - i * 0.25, rng), pigment: mix(EARTH.shade, LAND.soilDamp, 0.5), alpha: 0.4 });
  const d = Math.sign(to.x - x);
  for (let i = 2; i < 12; i++) {
    for (const side of [-1, 1]) {
      if (rng.chance(0.12)) continue;
      const q = rib[i]!;
      const l = len * rng.range(0.14, 0.24) * (1 - Math.abs(i - 6) / 11);
      lit.push({ poly: tick(q, { x: q.x + d * l, y: q.y + side * l * rng.range(0.25, 0.5) }, 1.5, side * 0.12), pigment: mix(LAND.strawDark, side < 0 ? LAND.straw : LAND.soilDamp, rng.range(0.1, 0.5)), alpha: 0.85 });
    }
  }
  lit.push({ poly: strip(rib, (i) => 2.6 - i * 0.16, rng), pigment: lighten(LAND.straw, 0.2), alpha: 0.95 });
}

/** The yard by the basin: a reed mat with dates drying on it, two baskets, a water jar, and a hoe laid on the bund. */
function* paintYard(p: Painter, rng: Rng): Strokes {
  const { x, y, w, d } = MAT;
  const body: Mark[] = [];
  const dark: Mark[] = [];
  const lit: Mark[] = [];
  const SHADE = mix(EARTH.shade, LAND.soilDark, 0.4);
  // the mat, seen low: its far edge shorter, woven in bands
  const on = (u: number, v: number): Pt => ({ x: x + (u - 0.5) * w * (0.86 + 0.14 * v) + (v - 0.5) * -5, y: y + (v - 0.5) * d });
  const mat = [on(0, 0), on(0.5, 0.03), on(1, 0), on(1.01, 0.5), on(1, 1), on(0.5, 1.03), on(0, 1)];
  fillUnder(p, mat, lighten(LAND.straw, 0.35));
  body.push({ poly: mat, pigment: LAND.straw, alpha: 0.7 });
  for (const v of [0.12, 0.5, 0.86]) body.push({ poly: [on(0, v - 0.05), on(1, v - 0.05), on(1, v + 0.06), on(0, v + 0.06)], pigment: mix(LAND.pise, LAND.soilDamp, 0.4), alpha: 0.6 });
  for (let i = 1; i < 26; i++) dark.push({ poly: strip([on(i / 26, 0.02), on(i / 26 + rng.range(-0.004, 0.004), 0.5), on(i / 26, 0.98)], () => 0.6, rng), pigment: LAND.strawDark, alpha: 0.5 });
  dark.push({ poly: strip([on(0, 1.04), on(0.3, 1.08), on(0.7, 1.07), on(1, 1.03)], () => 1.6, rng), pigment: SHADE, alpha: 0.7 });
  // dates spread to dry at the mat's near end
  for (let i = 0; i < 70; i++) {
    const q = on(0.5 + rng.gaussian(0.02, 0.11), 0.56 + rng.gaussian(0, 0.14));
    dark.push({ poly: blob(q.x, q.y, 1.2, 0.75, rng, { points: 6, irregularity: 0.25 }), pigment: mix('#8a4a2c', EARTH.dark, rng.range(0, 0.5)), alpha: 0.8 });
    if (i % 4 === 0) lit.push({ poly: blob(q.x + 0.4, q.y - 0.35, 0.5, 0.25, rng, { points: 5 }), pigment: '#e0a468', alpha: 0.8 });
  }
  // two palm-leaf baskets, one heaped with dates
  const baskets = [{ bx: x + 21, by: y - 1.5, r: 9.5, full: true }, { bx: x - 25, by: y - 0.5, r: 7.5, full: false }];
  for (const { bx, by, r, full } of baskets) {
    const h = r * 1.15;
    const side = [{ x: bx - r, y: by - h }, { x: bx + r, y: by - h }, { x: bx + r * 0.8, y: by - h * 0.3 }, { x: bx + r * 0.62, y: by }, { x: bx, y: by + r * 0.16 }, { x: bx - r * 0.62, y: by }, { x: bx - r * 0.8, y: by - h * 0.3 }];
    fillUnder(p, side, lighten(LAND.straw, 0.3));
    body.push({ poly: blob(bx - r * 0.7, by + r * 0.05, r * 1.2, r * 0.26, rng, { irregularity: 0.2 }), pigment: SHADE, alpha: 0.6 });
    body.push({ poly: side, pigment: mix(LAND.straw, LAND.strawDark, 0.35), alpha: 0.85 });
    body.push({ poly: [side[0]!, { x: bx - r * 0.1, y: by - h }, { x: bx - r * 0.15, y: by + r * 0.14 }, side[5]!, side[6]!], pigment: mix(LAND.strawDark, LAND.soilDark, 0.35), alpha: 0.5 });
    for (let j = 1; j < 5; j++) dark.push({ poly: strip([-1, -0.5, 0, 0.5, 1].map((u) => ({ x: bx + u * r * (0.98 - j * 0.07), y: by - h * (1 - j / 5) + (1 - u * u) * r * 0.16 })), () => 0.9, rng), pigment: j % 2 ? LAND.soilDark : mix(LAND.pise, LAND.soilDamp, 0.5), alpha: 0.6 });
    dark.push({ poly: blob(bx, by - h, r, r * 0.24, rng, { points: 14, irregularity: 0.04 }), pigment: mix(LAND.soilDark, EARTH.dark, 0.5), alpha: 0.9 });
    if (full) for (let i = 0; i < 26; i++) {
      const q = { x: bx + rng.range(-0.8, 0.8) * r, y: by - h - rng.range(0, 0.3) * r };
      lit.push({ poly: blob(q.x, q.y, 1.5, 1, rng, { points: 6 }), pigment: mix('#9a5630', rng.chance(0.4) ? '#c98a4c' : '#6a3826', rng.range(0.2, 0.8)), alpha: 0.95 });
    }
    lit.push({ poly: strip([-1, -0.6, 0, 0.6, 1].map((u) => ({ x: bx + u * r, y: by - h + Math.sqrt(1 - u * u) * r * 0.24 })), () => 1.6, rng), pigment: lighten(LAND.straw, 0.35), alpha: 0.95 });
  }
  jar({ x: x + 44, y: y - 2 }, 23, p, body, dark, lit, rng);
  // the hoe laid across the middle plot's bund: a rubbed handle, its broad iron blade turned up
  const [a, b] = [{ x: 640, y: 803 }, { x: 692, y: 786 }];
  dark.push({ poly: strip([{ x: a.x - 2, y: a.y + 3 }, { x: (a.x + b.x) / 2 - 2, y: (a.y + b.y) / 2 + 3 }, { x: b.x - 2, y: b.y + 3 }], () => 2.4, rng), pigment: SHADE, alpha: 0.6 });
  lit.push({ poly: strip([a, { x: 666, y: 794 }, b], () => 2.6, rng), pigment: '#a97f56', alpha: 1 });
  lit.push({ poly: strip([{ x: 641, y: 801.8 }, { x: 666, y: 793.2 }, { x: 690, y: 785.6 }], () => 1, rng), pigment: '#e2bd8c', alpha: 0.9 });
  const blade = [{ x: 687, y: 789 }, { x: 693, y: 784 }, { x: 703, y: 789 }, { x: 698, y: 797 }];
  lit.push({ poly: blade, pigment: '#6d6664', alpha: 1 }, { poly: [blade[1]!, blade[2]!, { x: 701, y: 791 }, { x: 692, y: 786 }], pigment: '#b7aca2', alpha: 0.8 });
  const area = areaOf([...body, ...dark, ...lit]);
  yield* layMarks(p, area, body, { ...DRY.body, opacity: 0.95, granulation: 0.35, granules: 0, flowScale: 9 });
  yield* layMarks(p, area, dark, { ...DRY.dark, dry: 0.1, sharpness: 0.6 });
  yield* layMarks(p, area, lit, { ...DRY.lit, dry: 0.08, sharpness: 0.6 });
}

/** A tall water jar: a round shoulder on a narrow foot, lit on the right, wet down one side. */
function jar(at: Pt, h: number, p: Painter, body: Mark[], dark: Mark[], lit: Mark[], rng: Rng): void {
  const w = h * 0.38;
  const side = (k: number): Pt[] => [[0.45, 0], [0.86, 0.3], [1, 0.58], [0.72, 0.82], [0.36, 0.92], [0.46, 1]].map(([u, v]) => ({ x: at.x + k * u! * w, y: at.y - v! * h }));
  const shape = smoothPath([...side(-1).reverse(), ...side(1)], 1.5);
  const POT = mix(LAND.pot, LAND.pise, 0.45);
  const POT_DARK = mix(POT, EARTH.dark, 0.5);
  body.push({ poly: blob(at.x - w * 1.1, at.y + 0.5, w * 1.5, h * 0.07, rng, { irregularity: 0.2 }), pigment: mix(EARTH.shade, LAND.soilDark, 0.4), alpha: 0.6 });
  fillUnder(p, shape, lighten(POT, 0.55));
  body.push({ poly: shape, pigment: POT, alpha: 0.72 });
  for (const u of [0.32, 0, -0.34]) body.push({ poly: smoothPath([...side(-1).reverse(), { x: at.x + w * (u - 0.1), y: at.y }, { x: at.x + w * u, y: at.y - h * 0.5 }, { x: at.x + w * (u - 0.1), y: at.y - h }], 1.5), pigment: POT_DARK, alpha: 0.22 });
  dark.push({ poly: blob(at.x, at.y - h, w * 0.42, h * 0.035, rng, { points: 10, irregularity: 0.05 }), pigment: EARTH.dark, alpha: 0.95 });
  dark.push({ poly: strip([-0.95, -0.4, 0.2, 0.95].map((u) => ({ x: at.x + u * w, y: at.y - h * 0.62 + (1 - u * u) * 1.4 })), () => 0.9, rng), pigment: POT_DARK, alpha: 0.6 });
  lit.push({ poly: strip([[0.5, 0.18], [0.72, 0.45], [0.6, 0.74]].map(([u, v]) => ({ x: at.x + u! * w, y: at.y - v! * h })), () => 1.8, rng), pigment: '#f0c090', alpha: 0.5 });
}
