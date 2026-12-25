/**
 * The oasis's vegetation (O4): the palmeraie behind the basin in three storeys (palms over fruit
 * trees over crops) and the big date palms on the right, the same tree as the date-palm species
 * (devlog 106), simplified with distance. Lit from the upper right (ADR 0300), painted on white
 * in world units, in parts (ADR 0226, 0238). docs/systems/scenery.md › Oasis › Vegetation.
 */
import { createRng, type Rng } from '../../core/rng';
import { WetLayer, blob, bounds, lighten, mix, padRect, ribbon, type DryOptions, type Painter, type Pigment } from '../../paint';
import { along, paintDates, pinnaOutline, rachisPath, type DateMark, type RachisMark } from '../../scene/palm-paint';
import type { Pt, Rect } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { BIG_PALMS, GROVE_FROM } from './layout';
import { BARK, paintDapple, paintOffshoot, paintOrchard, paintSkirt, paintTrunk } from './paint-trunk';
import { BIG_PALM_SHAPES, GROVE_PALMS, type PalmFrond, type PalmShape } from './shapes';

const UP = -Math.PI / 2;

/** The date palm's own colours (species `date-palm`), and the warm haze the grove fades into. */
export const PALM = {
  trunk: '#9a7a56',
  trunkShade: '#6b5440',
  trunkPale: '#dcc9a6',
  light: '#b5b98a',
  mid: '#7f9268',
  shadow: '#5f7d6e',
  dark: '#4c6458',
  dryLight: '#e3c98a',
  dryMid: '#c9a560',
  rachis: '#c4bf8c',
  stalk: '#d9883e',
  dateYellow: '#e5c05a',
  dateAmber: '#c98a3e',
  dateBrown: '#7a4a32',
  haze: '#d6c7b6',
} satisfies Record<string, Pigment>;

const CROPS: readonly Pigment[] = ['#a9b862', '#8fa456', '#c2c47a'];

/** Toward the warm haze by `k` (0 near … 1 lost). */
export function haze(p: Pigment, k: number): Pigment {
  return k <= 0 ? p : lighten(mix(p, PALM.haze, k * 0.6), k * 0.25);
}

/** The fruit-tree storey: rounded masses along the grove's floor, behind its wall. */
export const GROVE_TREES: readonly { at: Pt; r: number; kind: 'fig' | 'pomegranate' | 'olive' }[] = (() => {
  const rng = createRng('oasis-grove-trees');
  const kinds = ['fig', 'pomegranate', 'olive'] as const;
  const out: { at: Pt; r: number; kind: 'fig' | 'pomegranate' | 'olive' }[] = [];
  for (let x = GROVE_FROM - 6; x < 1640; x += rng.range(46, 78)) {
    out.push({ at: { x, y: rng.range(430, 446) }, r: rng.range(30, 46), kind: kinds[rng.int(0, 2)]! });
  }
  return out;
})();

/** The grove's outline for daylight: from the far palms' crowns down to the grove wall. */
export const GROVE_OUTLINE: readonly Pt[] = (() => {
  const top: Pt[] = [];
  for (let x = GROVE_FROM - 20; x <= 1640; x += 20) {
    let y = 470;
    for (const s of GROVE_PALMS) for (const q of s.crown) if (Math.abs(q.x - x) < 12) y = Math.min(y, q.y);
    top.push({ x, y });
  }
  return [...top, { x: 1640, y: 486 }, { x: GROVE_FROM - 20, y: 486 }];
})();

/** The shapes daylight (O5) shades: each big palm's trunk, crown and width, and the grove. */
export const VEG_SHAPES = { bigPalms: BIG_PALM_SHAPES, grovePalms: GROVE_PALMS, groveTrees: GROVE_TREES, grove: GROVE_OUTLINE } as const;

function layerOver(p: Painter, area: Rect, rng: Rng, res?: number): WetLayer {
  return new WetLayer(p.ctx, area, { ...p.env, rng }, res);
}

const softRes = (p: Painter): number | undefined => (p.quality === 'high' ? undefined : p.quality === 'draft' ? 0.45 : 0.6);

/** The frond's tone: lit where it faces the sun on the right, cool where it turns away or hangs low. */
function frondPigment(f: PalmFrond, t: number, far: number): Pigment {
  const lit = f.side > 0 ? 0.15 : 0.6;
  const deep = f.front ? 0 : 0.4;
  const green = mix(mix(PALM.light, PALM.mid, Math.min(1, lit + t)), PALM.shadow, deep);
  return haze(mix(green, mix(PALM.dryLight, PALM.dryMid, t), f.dry), far);
}

interface FrondMarks {
  wash: { poly: Pt[]; pig: Pigment; a: number }[];
  back: { poly: Pt[]; pig: Pigment; a: number }[];
  front: { poly: Pt[]; pig: Pigment; a: number }[];
}

/** One palm's crown as polygons: soft masses along each rachis, and its V-set leaflets and ribs. */
function crownMarks(s: PalmShape, rng: Rng, detail: number, out: FrondMarks): void {
  for (const f of s.fronds) {
    const P = f.len * 0.19;
    const hw = (t: number) => P * 0.55 * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94)) ** 0.7;
    out.wash.push({ poly: ribbon(f.path.slice(1), hw), pig: haze(mix(mix(PALM.mid, PALM.shadow, f.front ? 0.25 : 0.6), PALM.dryMid, f.dry), s.far), a: 0.3 });
    const list = f.front ? out.front : out.back;
    const count = Math.max(6, Math.round((f.len / 5) * detail));
    for (let j = 0; j < count; j++) {
      const t = 0.08 + (0.9 * j) / (count - 1) + rng.range(-0.01, 0.01);
      const { at, heading } = along(f.path, t);
      const sh = (0.2 + 0.8 * Math.sin(Math.PI * (0.1 + 0.85 * t)) ** 0.8) * (0.4 + 0.6 * Math.min(1, t / 0.24));
      for (const sgn of [-1, 1]) {
        const spread = (0.42 + 0.32 * ((j + (sgn > 0 ? 1 : 0)) % 2)) * rng.range(0.85, 1.15);
        const angle = heading + sgn * spread * (1 - 0.25 * t);
        const up = Math.sin(angle) < -0.15;
        const tone = Math.min(1, Math.max(0, (up ? 0.1 : 0.55) + rng.range(-0.15, 0.2) + 0.3 * f.age));
        const len = P * sh * rng.range(0.82, 1.12) / Math.max(0.6, detail);
        const width = (1.6 + f.len / 110) / Math.max(0.6, detail);
        list.push({ poly: pinnaOutline(at, angle, len, width, (0.06 + 0.12 * f.age) * (f.dry > 0.3 ? 2 : 1)), pig: frondPigment(f, tone, s.far), a: (f.front ? 0.78 : 0.6) * (1 - 0.35 * f.dry * rng.range(0, 1)) });
      }
    }
    list.push({ poly: ribbon(f.path, (t) => (1.1 + f.len / 120) * (1 - 0.75 * t) + 0.2), pig: haze(mix(mix(PALM.rachis, PALM.mid, f.front ? 0.1 : 0.5), PALM.dryMid, f.dry), s.far), a: 0.75 });
  }
}

/** The trunk as a tapering column, its left flank turned from the sun. */
function trunkMarks(L: WetLayer, s: PalmShape, k: number): void {
  const hw = (t: number) => (s.width / 2) * (1.05 - 0.25 * t + 0.5 * Math.max(0, 0.06 - t) * 16);
  const body = haze(PALM.trunk, s.far);
  const dark = haze(PALM.trunkShade, s.far);
  L.fill(ribbon(s.trunk, hw), body, 0.6 * k);
  L.fill(ribbon(s.trunk, (t) => hw(t) * 0.5, (t) => -hw(t) * 0.5), dark, 0.45 * k);
  L.fill(ribbon(s.trunk, (t) => hw(t) * 0.2, (t) => -hw(t) * 0.78), dark, 0.35 * k);
}

/** A far trunk's leaf bases: short dark ticks across it, uneven, and a broken line of sun down its right. */
function trunkRings(L: WetLayer, s: PalmShape, rng: Rng): void {
  const n = Math.round((s.base.y - s.top.y) / (s.width * 0.55));
  for (let i = 1; i < n; i++) {
    const { at } = along(s.trunk, (i + rng.range(-0.3, 0.3)) / n);
    const w = s.width * 0.46;
    const u = rng.range(-0.9, 0.1);
    L.fill([{ x: at.x + u * w, y: at.y - 0.6 }, { x: at.x + u * w + w * rng.range(0.6, 1.1), y: at.y + rng.range(-1, 0.8) }, { x: at.x + u * w + w * 0.3, y: at.y + s.width * 0.16 }], haze(BARK.deep, s.far), rng.range(0.25, 0.6));
    if (rng.chance(0.5)) L.lift([{ x: at.x + w * 0.45, y: at.y - 1 }, { x: at.x + w * 0.95, y: at.y - 0.5 }, { x: at.x + w * 0.9, y: at.y + s.width * 0.3 }, { x: at.x + w * 0.5, y: at.y + s.width * 0.2 }], rng.range(0.25, 0.55));
  }
}

/** Palms of different age: some keep a skirt of dead fronds, some have been cleaned. */
function oldFronds(s: PalmShape, rng: Rng, out: FrondMarks): void {
  const count = rng.chance(0.4) ? 0 : rng.int(3, 8);
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const len = s.fronds[0]!.len * rng.range(0.42, 0.8);
    const path = rachisPath({ from: { x: s.top.x + side * s.width * 0.3, y: s.top.y + 3 }, heading: Math.PI / 2 - side * rng.range(0.25, 1), length: len, bend: 0.5, side }, 7);
    const pig = haze(mix(PALM.dryMid, PALM.trunk, rng.range(0.1, 0.7)), s.far);
    for (let j = 1; j < path.length; j++) for (const k of [-1, 1]) {
      const q = path[j]!;
      const l = len * rng.range(0.16, 0.28);
      out.back.push({ poly: [q, { x: q.x + k * l * 0.4 + 0.8, y: q.y + l * 0.9 }, { x: q.x + k * l * 0.3 - 0.8, y: q.y + l }], pig, a: 0.7 });
    }
    out.back.push({ poly: ribbon(path, () => 0.8), pig: haze(PALM.trunkShade, s.far), a: 0.6 });
  }
}

const WASH_DRY: DryOptions = { opacity: 0.72, edge: 0.05, edgeWidth: 3, sharpness: 0.12, centreLift: 0.1, granulation: 0.25, flow: 0.6, flowScale: 16 };
const FROND_DRY: DryOptions = { opacity: 0.88, edge: 0.4, edgeWidth: 0.6, sharpness: 0.8, centreLift: 0.15, granulation: 0.15, flow: 0.3, flowScale: 10, darken: 0.2 };
const TRUNK_DRY: DryOptions = { opacity: 0.88, edge: 0.35, edgeWidth: 1.2, sharpness: 0.65, centreLift: 0.12, granulation: 0.45, flow: 0.5, flowScale: 9, darken: 0.2 };

function* fillAndDry(p: Painter, marks: readonly { poly: Pt[]; pig: Pigment; a: number }[], rng: Rng, dry: DryOptions, res?: number): Strokes {
  const live = marks.filter((m) => m.poly.length > 2);
  if (!live.length) return;
  // the last layer's composite in its own part, apart from this layer's start
  yield;
  const L = layerOver(p, padRect(bounds(live.flatMap((m) => m.poly)), 6), rng, res);
  if (L.empty) return;
  for (const m of live) L.fill(m.poly, m.pig, m.a);
  yield;
  yield* L.dryParts(dry);
}

// ── the grove ─────────────────────────────────────────────────────────────────────────────

/**
 * The palmeraie behind the basin: a hazy back row of palms, a nearer row, the rounded fruit trees
 * under them and the crops as soft green bands on the grove's floor, hazier at the back.
 */
export function* paintGrove(p: Painter, rng: Rng): Strokes {
  // the shade under the canopy: a soft, warm-green floor the trees stand in
  const floor: Pt[] = [{ x: GROVE_FROM - 40, y: 404 }, { x: 1640, y: 396 }, { x: 1640, y: 480 }, { x: GROVE_FROM - 30, y: 482 }];
  yield* p.parts.wetInWet(floor, haze(mix(PALM.mid, '#c2b07a', 0.5), 0.5), mix(PALM.shadow, '#8a7a5a', 0.3), { rng, angle: Math.PI / 2, split: 0.5, softness: 0.7, opacity: 0.45, deform: 0.12, spread: 0.2, edge: 0.05, granulation: 0.3, fade: { angle: -Math.PI / 2, start: 0.45, amount: 1, ragged: 0.7 } });
  for (const [r, far] of [[0, 0.75], [1, 0.4]] as const) {
    yield;
    const row = GROVE_PALMS.filter((s) => s.far === far);
    const L = layerOver(p, padRect(bounds(row.flatMap((s) => s.trunk)), 10), rng.fork(`trunks-${r}`));
    if (!L.empty) {
      for (const s of row) trunkMarks(L, s, 1);
      for (const s of row) trunkRings(L, s, rng.fork(`rings-${Math.round(s.top.x)}`));
      yield;
      yield* L.dryParts(TRUNK_DRY);
    }
    const marks: FrondMarks = { wash: [], back: [], front: [] };
    // a crown's marks are plain sums (no canvas call): a pause after each palm keeps a row's from one long part
    for (const s of row) {
      crownMarks(s, rng.fork(`crown-${r}-${Math.round(s.top.x)}`), far > 0.5 ? 0.45 : 0.6, marks);
      oldFronds(s, rng.fork(`old-${r}-${Math.round(s.top.x)}`), marks);
      yield;
    }
    yield* fillAndDry(p, marks.wash, rng.fork(`wash-${r}`), WASH_DRY, softRes(p));
    yield* fillAndDry(p, [...marks.back, ...marks.front], rng.fork(`fronds-${r}`), { ...FROND_DRY, edge: 0.3 });
  }
  // light through the crowns, and the fruit trees standing in it
  yield* paintDapple(p, GROVE_FROM - 6, 1640, 456, 476, rng.fork('dapple'));
  yield* paintOrchard(p, GROVE_TREES, rng.fork('orchard'), haze);
  // the understorey crops: soft green bands, barley and alfalfa, on the floor before the wall
  for (let i = 0; i < 3; i++) {
    const y = 452 + i * 8;
    const band: Pt[] = [];
    for (let x = GROVE_FROM - 20; x <= 1640; x += 40) band.push({ x, y: y + Math.sin(x / 70 + i * 2) * 2 });
    const poly = [...band, ...band.slice().reverse().map((q) => ({ x: q.x, y: q.y + 7 + i * 2 }))];
    yield* p.parts.glaze(poly, haze(CROPS[i]!, 0.3 - i * 0.12), { rng, opacity: 0.4, deform: 0.2, spread: 0.3, edge: 0.15, granulation: 0.3, fade: { angle: 0, start: 0.85, amount: 0.6, ragged: 0.8 } });
  }
  for (let x = GROVE_FROM; x < 1630; x += rng.range(8, 16)) {
    p.dab({ x, y: rng.range(458, 474) }, haze(CROPS[rng.int(0, 2)]!, 0.2), { rng, variant: 'blade', angle: UP + rng.range(-0.4, 0.4), length: rng.range(6, 11), width: 2.2, opacity: 0.45, layers: 2 });
  }
  yield;
}

// ── the big palms ─────────────────────────────────────────────────────────────────────────

/** How long a skirt of dead fronds each big palm keeps, of its own fronds' length (0: cleaned). */
const SKIRTS = [0.42, 0, 0.36, 0.5];

/** The big date palms on the right, cut by the top edge: trunks of old leaf bases, wet crowns, dates on the near ones. */
export function* paintBigPalms(p: Painter, rng: Rng): Strokes {
  // back to front: the small notch palm, then the tallest
  const order = BIG_PALM_SHAPES.map((s, i) => ({ s, i, size: BIG_PALMS[i]!.size })).sort((a, b) => a.s.base.y - b.s.base.y);
  for (const { s, i, size } of order) {
    const r = rng.fork(`palm-${i}`);
    // its shadow on the ground, cast to the left
    yield* p.parts.glaze(blob(s.base.x - 30 * size, s.base.y + 4, 46 * size, 7 * size, r, { irregularity: 0.3 }), mix('#9e7183', '#8a6a4e', 0.4), { rng: r, opacity: 0.3, deform: 0.3, spread: 0.3, edge: 0.05, fade: { angle: Math.PI, start: 0.4, amount: 1, ragged: 0.6 } });
    const marks: FrondMarks = { wash: [], back: [], front: [] };
    crownMarks(s, r.fork('crown'), 1, marks);
    yield* fillAndDry(p, marks.wash, r.fork('wash'), WASH_DRY, softRes(p));
    yield* fillAndDry(p, marks.back, r.fork('back'), FROND_DRY);
    if (i === 1 || i === 3) yield* paintOffshoot(p, { x: s.base.x + s.width * (i === 1 ? 0.78 : 0.95), y: s.base.y + 2 }, i === 1 ? 46 : 24, r.fork('offshoot'));
    yield* paintTrunk(p, s, r.fork('trunk'));
    if (SKIRTS[i]) yield* paintSkirt(p, s, 66 * size * SKIRTS[i]!, 9, r.fork('skirt'));
    // the crown's heart: sheathing frond bases where the fronds meet the trunk
    const heart: { poly: Pt[]; pig: Pigment; a: number }[] = [];
    for (let h = 0; h < 7; h++) {
      const a = UP + (h / 6 - 0.5) * 2.6 + r.range(-0.15, 0.15);
      const l = r.range(9, 15) * size * 0.9;
      const path = [{ x: s.top.x - Math.cos(a) * 2, y: s.top.y + 4 }, { x: s.top.x + Math.cos(a) * l * 0.5, y: s.top.y + Math.sin(a) * l * 0.5 }, { x: s.top.x + Math.cos(a) * l, y: s.top.y + Math.sin(a) * l }];
      heart.push({ poly: ribbon(path, (t) => 3.2 * size * 0.8 * (1 - t * 0.7)), pig: h % 2 ? PALM.trunkShade : mix(PALM.trunk, PALM.dark, 0.4), a: 0.6 });
    }
    yield* fillAndDry(p, heart, r.fork('heart'), { opacity: 0.8, edge: 0.3, edgeWidth: 1, sharpness: 0.5, centreLift: 0.1, granulation: 0.4, flow: 0.4, flowScale: 8 });
    yield* fillAndDry(p, marks.front, r.fork('front'), { ...FROND_DRY, blend: 'source-over' });
    if (size >= 2.8) {
      paintBunches(p, s, size, r.fork('dates'));
      yield;
    }
  }
}

/** Date bunches hanging under a near crown: amber stalks, strands, the dates ripening. */
function paintBunches(p: Painter, s: PalmShape, size: number, rng: Rng): void {
  const k = size / 2.2;
  const stalks: RachisMark[] = [];
  const dates: DateMark[] = [];
  const n = rng.int(3, 4);
  for (let c = 0; c < n; c++) {
    const side = c % 2 ? 1 : -1;
    const stalk = rachisPath({ from: { x: s.top.x + side * rng.range(2, 8) * k, y: s.top.y + rng.range(2, 8) * k }, heading: side > 0 ? rng.range(-0.5, 0.3) : Math.PI - rng.range(-0.5, 0.3), length: rng.range(18, 34) * k, bend: rng.range(0.9, 1.5), side }, 8);
    stalks.push({ path: stalk, width: 1.6 * k, pigment: mix(PALM.stalk, PALM.trunk, 0.4), alpha: 0.75 });
    const end = stalk.at(-1)!;
    for (let st = 0; st < 7; st++) {
      const a = Math.PI / 2 + rng.range(-0.5, 0.5) + side * 0.1;
      const sl = rng.range(18, 28) * k;
      const strand: Pt[] = [end, { x: end.x + Math.cos(a) * sl * 0.5, y: end.y + Math.sin(a) * sl * 0.5 }, { x: end.x + Math.cos(a) * sl, y: end.y + Math.sin(a) * sl }];
      stalks.push({ path: strand, width: 0.5 * k, pigment: mix(PALM.stalk, PALM.trunk, 0.35), alpha: 0.35 });
      for (let d = 0; d < 5; d++) {
        const q = along(strand, 0.25 + d * 0.18).at;
        const ripe = rng.range(0.3, 1);
        dates.push({ at: { x: q.x + (d % 2 ? 1.7 : -1.7) * k, y: q.y + 1.5 * k }, angle: Math.PI / 2 + rng.range(-0.4, 0.4), size: 6 * k * rng.range(0.85, 1.1), pigment: mix(mix(PALM.dateYellow, PALM.dateAmber, ripe), PALM.dateBrown, ripe * 0.25), alpha: 0.85 });
      }
    }
  }
  paintDates(p, stalks, dates, rng);
}

