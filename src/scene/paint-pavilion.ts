/**
 * The pavilion: an engawa corner at the right edge, on the bank by the pond. A bark roof with a
 * thick layered eave, two posts on foundation stones, a plastered wall with shoji slid open on a
 * dim room, a board veranda with dark space below, a shoe stone, a tea tray and a paper lantern
 * (its night glow belongs to the lighting system). docs/systems/scene.md › The engawa.
 */
import type { Rng } from '../core/rng';
import { insetPolygon, mix, rgba, type Painter, type Pigment } from '../paint';
import { holdParts } from '../paint/cut';
import type { Pt } from '../render/viewport';
import type { Pavilion } from './geometry';
import type { Strokes } from './paint-land';
import { band, box, ellipse, fall, fillUnder, mixBatch, rough, spot, trace, type Wash } from './pavilion-kit';

/** Key points of the structure (world units), derived from the scene's pavilion box. */
export function pavilionFrame(pv: Pavilion) {
  const x0 = pv.x;
  const right = pv.x + pv.w + 20; // runs off the right edge of the world
  const eaveL: Pt = { x: x0 + 2, y: pv.y + 78 };
  const eaveR: Pt = { x: right, y: pv.y + 38 };
  const ridgeL: Pt = { x: x0 + 62, y: pv.y + 26 };
  const ridgeR: Pt = { x: right, y: pv.y - 10 };
  const deckY = pv.y + pv.h - 40; // top of the deck at the front post
  const post: Pt = { x: x0 + 32, y: deckY + 22 };
  const inner: Pt = { x: x0 + 194, y: deckY + 8 };
  const eaveAt = (x: number) => eaveL.y + ((eaveR.y - eaveL.y) * (x - eaveL.x)) / (eaveR.x - eaveL.x);
  return { x0, right, eaveL, eaveR, ridgeL, ridgeR, deckY, post, inner, eaveAt, lantern: pv.lantern };
}

type Frame = ReturnType<typeof pavilionFrame>;
type LineY = (x: number) => number;

/** Cypress bark, weathered timber, clay plaster and shoji paper: under is opaque, the rest is washed over it. */
const BARK = { under: '#bfb19d', warm: '#7f654c', grey: '#77716b', deep: '#463c37', moss: '#78864a' } satisfies Record<string, Pigment>;
const TIMBER = { under: '#dccbb0', honey: '#b4926a', body: '#86705a', shade: '#6b636c', deep: '#40362f', lit: '#f7ecd4' } satisfies Record<string, Pigment>;
const CLAY = { under: '#efe3c8', ochre: '#d2b88c', shade: '#8a7f92' } satisfies Record<string, Pigment>;
const PAPER = { under: '#fbf6e9', warm: '#ecd9b0', shade: '#a9a4b4' } satisfies Record<string, Pigment>;
const STONE = { under: '#d9d3c6', body: '#9d9787', shade: '#77748a', moss: '#7f8d4e' } satisfies Record<string, Pigment>;

const SOFT = { edge: 0.02, sharpness: 0.06, centreLift: 0.05, granulation: 0.35 };
const CRISP = { edge: 0.22, edgeWidth: 0.8, sharpness: 0.75, granulation: 0.3 };

/** The roof's edges: the bark's upper and lower arris (the corner lifts a little), the ridge, the beam below. */
function roofLines(f: Frame) {
  const up: LineY = (x) => 5 * Math.exp(-Math.max(0, x - f.eaveL.x) / 18);
  const top: LineY = (x) => f.eaveAt(x) - 4 - up(x);
  const low: LineY = (x) => f.eaveAt(x) + 9 - up(x);
  const ridge: LineY = (x) => f.ridgeL.y + ((f.ridgeR.y - f.ridgeL.y) * (x - f.ridgeL.x)) / (f.ridgeR.x - f.ridgeL.x);
  const beamTop: LineY = (x) => f.eaveAt(x) + 20;
  const beamLow: LineY = (x) => f.eaveAt(x) + 31;
  return { top, low, ridge, beamTop, beamLow };
}

/** The roof with its ridge cap, down to the bark's lower arris. */
function roofShape(f: Frame): Pt[] {
  const r = roofLines(f);
  const tip = { x: f.eaveL.x - 2, y: r.top(f.eaveL.x) };
  const hip: Pt[] = [];
  for (let i = 1; i <= 8; i++) {
    // a shallow concave hip, as bark roofs are laid
    const t = i / 9;
    const c = { x: f.ridgeL.x - 24, y: f.ridgeL.y + 31 };
    hip.push({ x: (1 - t) ** 2 * tip.x + 2 * t * (1 - t) * c.x + t * t * f.ridgeL.x, y: (1 - t) ** 2 * tip.y + 2 * t * (1 - t) * c.y + t * t * f.ridgeL.y });
  }
  const cap = [{ x: f.ridgeL.x - 7, y: f.ridgeL.y + 1 }, { x: f.ridgeL.x - 9, y: f.ridgeL.y - 9 }, { x: f.ridgeL.x + 1, y: f.ridgeL.y - 8 }];
  const low = band(f.eaveL.x, f.right, r.low, r.low, 6).slice(0, Math.ceil((f.right - f.eaveL.x) / 6) + 1).reverse();
  return [tip, ...hip, ...cap, { x: f.right, y: r.ridge(f.right) - 7 }, ...low];
}

/** The shoji panes' paper, near one first: what lamp light shows through (light.ts). */
export function shojiPanes(f: Frame): Pt[][] {
  const y = f.deckY - 210;
  return [f.inner.x + 30, f.inner.x + 96].map((x) => {
    const dy = -0.065 * (x - f.inner.x - 30);
    return [{ x, y: y + dy }, { x: x + 62, y: y + dy - 4 }, { x: x + 62, y: y + dy + 104 }, { x, y: y + dy + 108 }];
  });
}

/** Everything solid that stands against the sky, a hair inside the painted edges: the sky plate is kept off it. */
export function pavilionSolids(pv: Pavilion): Pt[][] {
  const f = pavilionFrame(pv);
  const r = roofLines(f);
  const L = f.lantern;
  // the plate is coarse: cut on the edge itself, a pale rim of bare paper would show round the house
  return [
    insetPolygon(roofShape(f), 1.2),
    band(f.eaveL.x + 8, f.right, r.top, (x) => (x < f.post.x - 12 ? r.low(x) - 1 : r.beamLow(x) - 1.2), 4),
    box(f.post.x - 4.6, r.beamTop(f.post.x), f.post.x + 4.6, f.post.y),
    band(f.inner.x - 3.4, f.right, r.beamTop, () => f.deckY, 12),
    ellipse(L.x, L.y, 9, 13),
  ];
}

/** A thin brushed line along `y` from x0 to x1, thick in the middle, never quite even. */
function sliver(x0: number, x1: number, y: LineY, w: number, rng: Rng): Pt[] {
  const n = Math.max(3, Math.round((x1 - x0) / 7));
  const a: Pt[] = [];
  const b: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t;
    const hw = (w / 2) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)) ** 0.5) * rng.range(0.75, 1.25);
    const yy = y(x) + rng.range(-0.12, 0.12) * w;
    a.push({ x, y: yy - hw });
    b.push({ x, y: yy + hw });
  }
  return [...a, ...b.reverse()];
}

/** The same line standing up, leaning by `lean` at its foot. */
const hair = (x: number, y0: number, y1: number, w: number, rng: Rng, lean = 0): Pt[] =>
  sliver(y0, y1, (y) => x + (lean * (y - y0)) / (y1 - y0 || 1), w, rng).map((q) => ({ x: q.y, y: q.x }));

/** Thin lit arrises: paper colour laid straight on, too fine to need a drying pass. */
function arris(p: Painter, polys: readonly Pt[][], alpha: number, pigment: Pigment = TIMBER.lit): void {
  p.ctx.save();
  p.ctx.fillStyle = rgba(pigment, alpha);
  for (const s of polys) {
    trace(p, s);
    p.ctx.fill();
  }
  p.ctx.restore();
}

export function* paintPavilion(p: Painter, rng: Rng, pv: Pavilion): Strokes {
  const f = pavilionFrame(pv);
  yield* paintFoot(p, rng.fork('foot'), f);
  yield* paintWall(p, rng.fork('wall'), f);
  yield* paintDeck(p, rng.fork('deck'), f);
  yield* paintPost(p, rng.fork('inner'), f.inner.x, 9, roofLines(f).beamLow(f.inner.x) - 5, f.inner.y - 1);
  yield* paintPost(p, rng.fork('post'), f.post.x, 11.5, roofLines(f).beamLow(f.post.x) - 5, f.deckY + 44);
  yield* paintEave(p, rng.fork('eave'), f);
  yield* paintRoof(p, rng.fork('roof'), f);
  yield* paintShoeStone(p, rng.fork('stone'), f);
  yield* paintTea(p, rng.fork('tea'), f);
  yield* paintLantern(p, rng.fork('lantern'), f);
}

/** The deck's front edge and what hangs under it. */
const deckBack = (f: Frame): LineY => (x) => f.deckY - ((x - f.x0) * 12) / (f.right - f.x0);
const deckFront = (f: Frame): LineY => (x) => deckBack(f)(x) + 16;

/** The dark space under the deck with its short posts, and the house's shade on the grass. */
function* paintFoot(p: Painter, rng: Rng, f: Frame): Strokes {
  const front = deckFront(f);
  const foot: LineY = (x) => front(x) + 31 + Math.sin(x / 17) * 1.2 + Math.sin(x / 6.3) * 0.7;
  // the house's shade on the grass, gone a step out from the deck
  yield* mixBatch(p, [
    ...spot(f.x0 + 196, f.deckY + 45, 206, 19, 0.34, STONE.shade, rng, 12),
    ...spot(f.x0 + 210, f.deckY + 42, 200, 11, 0.38, mix(STONE.shade, STONE.moss, 0.45), rng, 12),
  ], SOFT);
  const dark = band(f.x0 + 13, f.right, (x) => front(x) + 10, foot, 5);
  dark[dark.length - 1] = { x: f.x0 + 19, y: foot(f.x0 + 19) };
  fillUnder(p, dark, '#94857b');
  const marks: Wash[] = [{ poly: dark, alpha: 0.6, pigment: TIMBER.deep }, ...fall(f.x0 + 14, f.right, (x) => front(x) + 10, 24, 0.6, '#2c272c', rng, 5)];
  yield* mixBatch(p, marks, { ...SOFT, sharpness: 0.2 });
  // short posts holding the deck up, half lost in the dark, each on its stone
  const stubs = [f.x0 + 118, f.x0 + 206, f.x0 + 282];
  for (const x of stubs) {
    fillUnder(p, box(x - 3, front(x) + 10, x + 3, foot(x) - 3), '#7a6656');
    fillUnder(p, rough(ellipse(x, foot(x) - 1.5, 7, 2.8, 14), rng, 0.5, 2), '#a59d90');
  }
  yield* mixBatch(p, stubs.flatMap((x) => [
    { poly: box(x - 0.5, front(x) + 9, x + 3.2, foot(x) - 3), alpha: 0.6, pigment: TIMBER.deep },
    { poly: box(x - 4, front(x) + 9, x + 4, front(x) + 16), alpha: 0.6, pigment: TIMBER.deep },
    { poly: ellipse(x + 1, foot(x) - 0.4, 6.5, 2, 12), alpha: 0.5, pigment: STONE.shade },
  ]), CRISP);
  // grass reaching up into the dark in clumps, so the house sits in the bank
  const blades: Wash[] = [];
  for (let x = f.x0 + 14; x < f.right; x += rng.range(7, 26)) {
    const tall = rng.range(5, 13);
    for (let k = rng.int(3, 7); k > 0; k--) {
      const bx = x + rng.range(-5, 5);
      const h = tall * rng.range(0.45, 1);
      const lean = (bx - x) * 0.7 + rng.range(-1.5, 1.5);
      const y = foot(bx) + rng.range(1, 4);
      blades.push({ poly: [{ x: bx - 0.7, y }, { x: bx + lean * 0.3 - 0.5, y: y - h * 0.55 }, { x: bx + lean, y: y - h }, { x: bx + lean * 0.35 + 0.5, y: y - h * 0.5 }, { x: bx + 0.7, y }], alpha: 0.75, pigment: rng.pick(['#a3ad68', '#8b9853', '#74844c']) });
    }
  }
  arris(p, blades.map((b) => [...b.poly]), 0.7, '#cfd3a0');
  yield* mixBatch(p, blades, CRISP);
}

/** Plaster above the lintel in the eave's shadow, the dim room in the gap, two shoji with a boarded foot. */
function* paintWall(p: Painter, rng: Rng, f: Frame): Strokes {
  const r = roofLines(f);
  const x0 = f.inner.x;
  const back = deckBack(f);
  const panes = shojiPanes(f);
  const lintel: LineY = (x) => panes[0]![0]!.y - 5 - 0.065 * (x - panes[0]![0]!.x);
  const wall = band(x0, f.right, r.beamTop, back, 8);
  fillUnder(p, wall, CLAY.under);
  const lay = yield* holdParts(p.ctx, [wall]);
  // the room behind: a dark gap where the near screen is slid aside, a little floor light at its foot
  const gap = [{ x: x0, y: lintel(x0) }, { x: x0 + 29, y: lintel(x0 + 29) }, { x: x0 + 29, y: back(x0 + 29) }, { x: x0, y: back(x0) }];
  fillUnder(p, gap, '#9c8877');
  for (const q of panes) {
    const xa = q[0]!.x - 3;
    fillUnder(p, [{ x: xa, y: lintel(xa) }, { x: q[1]!.x + 3, y: lintel(q[1]!.x) }, { x: q[1]!.x + 3, y: back(q[1]!.x) }, { x: xa, y: back(xa) }], TIMBER.under);
    fillUnder(p, q, PAPER.under);
  }
  yield;
  const plaster: LineY = (x) => lintel(x) - 11;
  const tone: Wash[] = [
    { poly: band(x0, f.right, r.beamTop, plaster, 8), alpha: 0.4, pigment: CLAY.ochre },
    { poly: [...gap], alpha: 0.6, pigment: '#5a4a45' },
  ];
  // the eave's shadow, deep under the beam and lost down the wall; the room, darkest under its lintel
  const shades: Wash[] = [
    ...fall(x0 - 2, f.right, r.beamTop, 100, 0.62, CLAY.shade, rng, 22),
    ...fall(x0 - 2, f.right, r.beamTop, 44, 0.5, mix(CLAY.shade, TIMBER.deep, 0.4), rng, 14),
    ...fall(x0, x0 + 29, lintel, 200, 0.75, '#332b30', rng, 20),
  ];
  for (let k = 0; k < 6; k++) {
    const x = rng.range(x0 + 14, f.right - 10);
    shades.push(...spot(x, rng.range(r.beamLow(x) + 40, plaster(x) - 6), rng.range(12, 30), rng.range(7, 14), rng.range(0.1, 0.2), k % 2 ? '#c59d68' : '#a58d74', rng));
  }
  for (const q of panes) {
    const [a, b, , d] = q as [Pt, Pt, Pt, Pt];
    const top: LineY = (x) => a.y - 0.065 * (x - a.x);
    tone.push({ poly: [...q], alpha: 0.16, pigment: PAPER.warm });
    tone.push({ poly: band(a.x - 3, b.x + 3, (x) => d.y - 0.065 * (x - a.x) + 1, back, 8), alpha: 0.5, pigment: TIMBER.honey });
    // paper: cool under the lintel, warmer low down where the floor throws light back
    shades.push(...fall(a.x, b.x, top, 62, 0.4, PAPER.shade, rng, 16));
    shades.push(...spot(a.x + 26, d.y - 22, 34, 24, 0.22, '#e6c58c', rng));
    shades.push(...fall(a.x - 3, b.x + 3, (x) => d.y - 0.065 * (x - a.x) + 3, 26, 0.3, TIMBER.shade, rng, 5));
    shades.push(...spot((a.x + b.x) / 2, back(b.x) - 2, 40, 18, 0.35, TIMBER.body, rng));
  }
  yield* mixBatch(p, tone, { edge: 0.08, sharpness: 0.4, granulation: 0.4, flowScale: 34 });
  yield* mixBatch(p, shades, { ...SOFT, granulation: 0.3 });

  const wood: Wash[] = [];
  const line = (poly: Pt[], alpha: number, pigment: Pigment) => wood.push({ poly, alpha, pigment });
  // lintel, a short strut in the plaster, the sill
  const lintelBand = band(x0, f.right, plaster, lintel, 6);
  fillUnder(p, lintelBand, TIMBER.under);
  const strut = box(x0 + 66, r.beamLow(x0 + 66) - 2, x0 + 72, plaster(x0 + 70) + 1);
  fillUnder(p, strut, TIMBER.under);
  line(lintelBand, 0.62, TIMBER.body);
  line(strut, 0.66, TIMBER.body);
  line(band(x0, f.right, (x) => lintel(x) - 2.5, lintel, 8), 0.6, TIMBER.deep);
  line(band(x0, f.right, lintel, (x) => lintel(x) + 2.2, 8), 0.5, TIMBER.shade);
  line(box(x0 + 69.5, r.beamLow(x0 + 66), x0 + 72.2, plaster(x0 + 70)), 0.45, TIMBER.deep);
  line(band(x0, f.right, (x) => back(x) - 4.5, back, 8), 0.55, TIMBER.body);
  line(sliver(x0 + 2, f.right, (x) => back(x) - 4.4, 1.1, rng), 0.7, TIMBER.deep);
  for (let k = 0; k < 9; k++) {
    const a = rng.range(x0, f.right - 30);
    line(sliver(a, a + rng.range(14, 42), (x) => plaster(x) + 1.5 + (k % 3) * 2.6, 0.6, rng), 0.4, TIMBER.deep);
  }
  panes.forEach((q) => {
    const [a, b, , d] = q as [Pt, Pt, Pt, Pt];
    const slope: LineY = (x) => -0.065 * (x - a.x);
    const foot = (x: number) => back(x) - 4.5;
    // the frame's stiles and rails
    line(box(a.x - 3.4, a.y - 5, a.x + 0.4, foot(a.x)), 0.6, TIMBER.body);
    line(box(b.x - 0.4, b.y - 5, b.x + 3, foot(b.x)), 0.6, TIMBER.body);
    line(band(a.x - 3, b.x + 3, (x) => a.y + slope(x) - 4, (x) => a.y + slope(x) + 0.4, 10), 0.55, TIMBER.body);
    line(band(a.x - 3, b.x + 3, (x) => d.y + slope(x) - 0.5, (x) => d.y + slope(x) + 4, 10), 0.62, TIMBER.body);
    line(hair(a.x + 0.7, a.y, foot(a.x), 0.8, rng), 0.55, TIMBER.deep);
    line(hair(a.x - 3.6, a.y - 4, foot(a.x), 0.9, rng), 0.7, TIMBER.deep);
    // the lattice: fine bars over the paper, never all the same weight
    for (let c = 1; c < 4; c++) line(hair(a.x + (62 * c) / 4, a.y + slope(a.x + 15 * c), d.y + slope(a.x + 15 * c), 1.25, rng, rng.range(-0.3, 0.3)), rng.range(0.6, 0.8), TIMBER.body);
    for (let row = 1; row < 6; row++) line(sliver(a.x, b.x, (x) => a.y + slope(x) + (108 * row) / 6, 1.15, rng), rng.range(0.55, 0.78), TIMBER.body);
    // boards below, their seams and grain
    for (let c = 1; c < 5; c++) {
      const x = a.x + (62 * c) / 5 + rng.range(-0.8, 0.8);
      line(hair(x, d.y + slope(x) + 5, foot(x) - 1, 0.9, rng), rng.range(0.5, 0.7), TIMBER.deep);
    }
    for (let k = 0; k < 12; k++) {
      const x = rng.range(a.x + 2, b.x - 2);
      const y = rng.range(d.y + 6, foot(x) - 26);
      line(hair(x, y, y + rng.range(10, 26), 0.5, rng, rng.range(-0.8, 0.8)), 0.35, TIMBER.body);
    }
    line(band(a.x - 3, b.x + 3, (x) => d.y + slope(x) + 4, (x) => d.y + slope(x) + 6.5, 10), 0.4, TIMBER.shade);
  });
  // the room's floor: the edge of a tatami catching a little light, and the back wall's post
  arris(p, [band(x0 + 5, x0 + 26, (x) => back(x) - 13, (x) => back(x) - 6, 5)], 0.3, '#cdbf86');
  arris(p, [hair(x0 + 16, f.deckY - 176, f.deckY - 20, 1.4, rng)], 0.14, '#d8b98c');
  yield* mixBatch(p, wood, CRISP);
  arris(p, [sliver(x0 + 4, f.right, (x) => plaster(x) + 0.7, 0.9, rng), ...panes.map((q) => sliver(q[0]!.x - 2, q[1]!.x + 2, (x) => q[3]!.y - 0.065 * (x - q[0]!.x) + 0.3, 0.8, rng))], 0.5);
  yield* lay();
}

/** The veranda: boards laid front to back with their end grain showing, the beam set back below, a low rail behind. */
function* paintDeck(p: Painter, rng: Rng, f: Frame): Strokes {
  const back = deckBack(f);
  const front = deckFront(f);
  const x0 = f.x0 + 5;
  // the rail along the far edge, between the posts
  const rails = [
    { y: (x: number) => back(x) - 56, w: 3.4 },
    { y: (x: number) => back(x) - 22, w: 2.2 },
  ];
  const xs = [f.post.x + 50, f.post.x + 106];
  const railShapes = [...rails.map((q) => band(f.post.x, f.inner.x, (x) => q.y(x) - q.w / 2, (x) => q.y(x) + q.w / 2, 12)), ...xs.map((x) => box(x - 1.3, back(x) - 55, x + 1.3, back(x) + 1))];
  for (const s of railShapes) fillUnder(p, s, TIMBER.under);
  yield* mixBatch(p, [
    ...railShapes.map((poly) => ({ poly, alpha: 0.6, pigment: TIMBER.body })),
    ...rails.map((q) => ({ poly: sliver(f.post.x + 4, f.inner.x - 3, (x) => q.y(x) + q.w / 2 - 0.4, 1.1, rng), alpha: 0.75, pigment: TIMBER.deep })),
    ...xs.map((x) => ({ poly: hair(x + 0.9, back(x) - 54, back(x), 0.9, rng), alpha: 0.6, pigment: TIMBER.deep })),
  ], CRISP);

  const top = band(x0, f.right, back, front, 10);
  const ends = band(x0, f.right, front, (x) => front(x) + 6.5, 10);
  const beam = band(x0 + 6, f.right, (x) => front(x) + 6, (x) => front(x) + 17, 10);
  fillUnder(p, beam, '#a58c72');
  fillUnder(p, top, '#ead9b8');
  fillUnder(p, ends, TIMBER.under);
  const tone: Wash[] = [
    { poly: top, alpha: 0.4, pigment: TIMBER.honey },
    { poly: ends, alpha: 0.55, pigment: TIMBER.honey },
    { poly: beam, alpha: 0.75, pigment: TIMBER.body },
    { poly: band(x0 + 6, f.right, (x) => front(x) + 6, (x) => front(x) + 11.5, 10), alpha: 0.65, pigment: TIMBER.deep },
  ];
  const lines: Wash[] = [];
  const lit: Pt[][] = [];
  for (let x = x0; x < f.right; ) {
    const w = rng.range(12, 16);
    const y0 = back(x);
    const y1 = front(x);
    // each board a little warmer or greyer than its neighbour, its end a tone of its own
    const own = rng.next();
    tone.push({ poly: [{ x: x + 2, y: y0 }, { x: x + w + 2, y: back(x + w) }, { x: x + w, y: front(x + w) }, { x, y: y1 }], alpha: rng.range(0.05, 0.3), pigment: own < 0.4 ? TIMBER.honey : own < 0.75 ? TIMBER.body : '#9a9088' });
    tone.push({ poly: box(x, y1, x + w, y1 + 6.5), alpha: rng.range(0.05, 0.4), pigment: own < 0.5 ? TIMBER.body : TIMBER.shade });
    if (x > x0) {
      lines.push({ poly: hair(x + 2, y0 + 0.5, y1, rng.range(0.6, 1), rng, -2), alpha: rng.range(0.45, 0.75), pigment: TIMBER.deep });
      lines.push({ poly: hair(x, y1, y1 + 6.4, 1.1, rng), alpha: 0.8, pigment: TIMBER.deep });
    }
    for (let k = 0; k < 2; k++) if (rng.chance(0.6)) lines.push({ poly: hair(x + rng.range(4, w - 1), y0 + rng.range(1, 5), y1 - rng.range(1, 6), 0.5, rng, -1.5), alpha: 0.35, pigment: TIMBER.body });
    // growth rings on the sawn end
    const cx = x + w * rng.range(0.3, 0.7);
    lines.push({ poly: sliver(cx - w * 0.28, cx + w * 0.28, (q) => y1 + 3 + ((q - cx) / w) ** 2 * 9, 0.6, rng), alpha: 0.4, pigment: TIMBER.body });
    lit.push(sliver(x + 1, x + w - 1, (q) => front(q) + 0.2, 1, rng));
    x += w;
  }
  yield* mixBatch(p, tone, { edge: 0.1, sharpness: 0.45, granulation: 0.4 });
  lines.push({ poly: sliver(x0 + 2, f.right, (x) => front(x) + 6.6, 1.5, rng), alpha: 0.85, pigment: TIMBER.deep });
  lines.push({ poly: sliver(x0, f.post.x, back, 0.9, rng), alpha: 0.5, pigment: TIMBER.body }, { poly: hair(x0, back(x0), front(x0) + 6, 1, rng), alpha: 0.6, pigment: TIMBER.deep });
  for (let k = 0; k < 9; k++) {
    const a = rng.range(x0 + 10, f.right - 50);
    const dy = rng.range(12, 15.5);
    lines.push({ poly: sliver(a, a + rng.range(20, 60), (x) => front(x) + dy, 0.6, rng), alpha: 0.4, pigment: TIMBER.deep });
  }
  // the wall's foot and the posts shade the boards; the garden end stays pale
  yield* mixBatch(p, [
    ...fall(f.inner.x - 4, f.right, (x) => back(x) - 0.5, 13, 0.5, TIMBER.shade, rng, 5),
    ...spot(f.post.x + 16, front(f.post.x) - 6, 15, 5, 0.32, TIMBER.shade, rng),
    ...spot(f.inner.x + 2, back(f.inner.x) + 11, 14, 3.5, 0.4, TIMBER.shade, rng),
  ], SOFT);
  yield* mixBatch(p, lines, CRISP);
  arris(p, lit, 0.5);
  yield;
}

/** A square post seen on its corner: a lit left face, a shaded right one, grain, a damp foot on its stone. */
function* paintPost(p: Painter, rng: Rng, x: number, w: number, y0: number, y1: number): Strokes {
  const hw = w / 2;
  const onStone = y1 > 600;
  if (onStone) {
    const stone = rough(ellipse(x + 0.5, y1 + 1.5, 12.5, 5, 20), rng, 0.8, 3);
    fillUnder(p, stone, STONE.under);
    const lay = yield* holdParts(p.ctx, [stone]);
    yield* mixBatch(p, [
      { poly: stone, alpha: 0.5, pigment: STONE.body },
      { poly: band(x - 12, x + 14, () => y1 + 2.6, () => y1 + 8, 5), alpha: 0.5, pigment: STONE.shade },
      { poly: rough(ellipse(x + 9, y1 + 5, 9, 2.4, 12), rng, 0.8, 3), alpha: 0.4, pigment: STONE.moss },
    ], CRISP);
    yield* lay();
  }
  const shape = rough(box(x - hw, y0, x + hw, y1), rng, 0.35, 9);
  fillUnder(p, shape, TIMBER.under);
  // every mark stays inside the post: a clip steps visibly along an upright edge
  const foot = Array.from({ length: 10 }, (_, k): Wash => ({ poly: box(x - hw, y1 - 3 * (k + 1), x + hw, y1), alpha: 0.06, pigment: TIMBER.shade }));
  const marks: Wash[] = [
    { poly: shape, alpha: 0.5, pigment: TIMBER.honey },
    { poly: box(x + hw * 0.02, y0, x + hw, y1), alpha: 0.5, pigment: TIMBER.body },
    { poly: rough(box(x + hw * 0.45, y0, x + hw - 0.3, y1), rng, 0.3, 10), alpha: 0.4, pigment: TIMBER.shade },
    ...fall(x - hw, x + hw, () => y0, 44, 0.65, TIMBER.shade, rng, 12),
    ...fall(x - hw, x + hw, () => y0, 10, 0.6, TIMBER.deep, rng, 4),
    ...foot,
    { poly: hair(x + hw * 0.02, y0, y1, 0.8, rng), alpha: 0.5, pigment: TIMBER.deep },
    { poly: hair(x + hw - 0.5, y0, y1, 0.9, rng), alpha: 0.75, pigment: TIMBER.deep },
  ];
  for (let y = y0 + 8; y < y1 - 20; y += rng.range(8, 24)) {
    marks.push({ poly: hair(x + rng.range(-hw + 1, hw - 1.4), y, y + rng.range(14, 50), rng.range(0.4, 0.8), rng, rng.range(-0.6, 0.6)), alpha: rng.range(0.3, 0.55), pigment: rng.chance(0.5) ? TIMBER.body : TIMBER.deep });
    if (rng.chance(0.12)) marks.push({ poly: ellipse(x + rng.range(-2.5, 2), y, 1, 1.9, 9), alpha: 0.6, pigment: TIMBER.deep });
  }
  yield* mixBatch(p, marks, CRISP);
  arris(p, [hair(x - hw + 0.8, y0 + 24, y1 - 20, 1, rng), hair(x - hw * 0.35, y0 + 60, y0 + 190, 0.7, rng)], 0.45);
}

/** Under the eave: the rafters' ends in shadow and the beam the posts carry. */
function* paintEave(p: Painter, rng: Rng, f: Frame): Strokes {
  const r = roofLines(f);
  const nose = f.post.x - 13;
  const soffit = [{ x: f.eaveL.x + 5, y: r.low(f.eaveL.x + 5) - 3 }, { x: f.right, y: r.low(f.right) - 3 }, { x: f.right, y: r.beamTop(f.right) + 2 }, { x: nose, y: r.beamTop(nose) + 2 }];
  const beam = band(nose, f.right, r.beamTop, r.beamLow, 9);
  fillUnder(p, soffit, '#8d7867');
  const marks: Wash[] = [{ poly: soffit, alpha: 0.8, pigment: TIMBER.deep }];
  const rafters: Pt[][] = [];
  for (let x = nose + 3; x < f.right; x += rng.range(10.6, 11.6)) {
    // seen from below: the near end, then the length of it going back to the beam
    rafters.push([{ x: x - 2.3, y: r.low(x) - 1 }, { x: x + 2.3, y: r.low(x) - 1.3 }, { x: x + 4.2, y: r.beamTop(x) + 1 }, { x: x + 0.2, y: r.beamTop(x) + 1.4 }]);
  }
  fillUnder(p, beam, TIMBER.under);
  for (const s of rafters) fillUnder(p, s, '#cbb08a');
  yield;
  for (const s of rafters) {
    marks.push({ poly: s, alpha: rng.range(0.4, 0.62), pigment: TIMBER.body });
    marks.push({ poly: [{ x: s[1]!.x - 1.3, y: s[1]!.y }, s[1]!, s[2]!, { x: s[2]!.x - 1.3, y: s[2]!.y }], alpha: 0.7, pigment: TIMBER.deep });
  }
  marks.push(...fall(nose - 6, f.right, (x) => r.low(x) - 2, 9, 0.6, TIMBER.deep, rng, 4));
  marks.push({ poly: beam, alpha: 0.6, pigment: TIMBER.body });
  marks.push({ poly: band(nose, f.right, r.beamTop, (x) => r.beamTop(x) + 4.5, 9), alpha: 0.6, pigment: TIMBER.deep });
  marks.push({ poly: sliver(nose, f.right, (x) => r.beamLow(x) - 0.7, 1.7, rng), alpha: 0.8, pigment: TIMBER.deep });
  marks.push({ poly: hair(nose + 0.5, r.beamTop(nose), r.beamLow(nose), 1.2, rng), alpha: 0.6, pigment: TIMBER.deep });
  for (let k = 0; k < 16; k++) {
    const a = rng.range(nose, f.right - 40);
    marks.push({ poly: sliver(a, a + rng.range(18, 60), (x) => r.beamTop(x) + 5 + (k % 4) * 1.4, 0.6, rng), alpha: 0.42, pigment: TIMBER.deep });
  }
  yield* mixBatch(p, marks, CRISP);
  arris(p, [sliver(nose + 2, f.right, (x) => r.beamTop(x) + 6.2, 0.8, rng)], 0.28);
}

/** The bark roof: courses following the eave, weather and moss, a thick layered edge, a capped ridge. */
function* paintRoof(p: Painter, rng: Rng, f: Frame): Strokes {
  const r = roofLines(f);
  const shape = rough(roofShape(f), rng, 0.6, 5);
  fillUnder(p, shape, BARK.under);
  const lay = yield* holdParts(p.ctx, [shape]);
  const x0 = f.eaveL.x - 4;
  const course = (v: number): LineY => (x) => r.top(x) + (r.ridge(x) - r.top(x)) * v;
  const tone: Wash[] = [
    { poly: shape, alpha: 0.5, pigment: BARK.warm },
    { poly: rough(band(x0, f.right, course(1.2), course(0.62), 10), rng, 3, 8), alpha: 0.3, pigment: BARK.grey },
    { poly: rough(band(x0, f.right, course(0.16), r.top, 10), rng, 1.5, 6), alpha: 0.3, pigment: BARK.deep },
    { poly: band(x0, f.right, r.top, r.low, 8), alpha: 0.6, pigment: BARK.warm },
    { poly: rough(band(x0, f.right, (x) => r.top(x) + 6, r.low, 8), rng, 0.7, 5), alpha: 0.6, pigment: BARK.deep },
  ];
  // patches of older and newer bark, rain-streaked down the slope
  for (let k = 0; k < 26; k++) {
    const x = rng.range(x0 + 10, f.right);
    const v = rng.range(0.1, 0.9);
    const y = course(v)(x);
    const w = rng.range(12, 40);
    tone.push({ poly: rough(band(x, x + w, (q) => y - 0.12 * (q - x) - rng.range(3, 6), (q) => y - 0.12 * (q - x) + rng.range(3, 7), 7), rng, 1.4, 5), alpha: rng.range(0.12, 0.34), pigment: rng.pick([BARK.grey, BARK.warm, BARK.deep]) });
  }
  // rain has run down the slope from the ridge
  for (let k = 0; k < 22; k++) {
    const x = rng.range(f.ridgeL.x - 10, f.right);
    const v = rng.range(0.5, 1);
    tone.push({ poly: hair(x, course(v)(x), course(Math.max(0, v - rng.range(0.3, 0.8)))(x), rng.range(3, 9), rng, rng.range(-7, -3)), alpha: rng.range(0.14, 0.3), pigment: rng.chance(0.7) ? BARK.deep : BARK.grey });
  }
  yield* mixBatch(p, tone, { edge: 0.06, sharpness: 0.25, granulation: 0.65, granules: 0.2, flowScale: 30 });

  const marks: Wash[] = [];
  const lit: Pt[][] = [];
  const n = 15;
  for (let k = 1; k < n; k++) {
    const at = course(k / n);
    for (let x = x0 + rng.range(0, 14); x < f.right; ) {
      const len = rng.range(6, 38);
      if (rng.chance(0.75)) marks.push({ poly: sliver(x, x + len, at, rng.range(0.5, 1.15), rng), alpha: rng.range(0.22, 0.6), pigment: BARK.deep });
      if (rng.chance(0.4)) lit.push(sliver(x + 2, x + len * 0.7, (q) => at(q) + 1, 0.7, rng));
      x += len + rng.range(1, 9);
    }
  }
  // the shingles' torn ends: short ticks between the courses, thicker in drifts
  for (let k = 0; k < 260; k++) {
    const x = rng.range(x0, f.right);
    const at = course(rng.range(0.03, 0.93));
    marks.push({ poly: sliver(x, x + rng.range(2, 7), at, rng.range(0.6, 1.4), rng), alpha: rng.range(0.15, 0.42), pigment: rng.chance(0.6) ? BARK.deep : BARK.grey });
  }
  // the laid bark shows in the cut edge as fine strata
  for (let k = 0; k < 4; k++) for (let x = x0; x < f.right; ) {
    const len = rng.range(16, 60);
    marks.push({ poly: sliver(x, x + len, (q) => r.top(q) + 2.4 + k * 2.6, 0.7, rng), alpha: rng.range(0.4, 0.7), pigment: BARK.deep });
    x += len + rng.range(1, 6);
  }
  // moss where the wet lingers: the hip, the eave, under the ridge
  for (let k = 0; k < 34; k++) {
    const corner = k < 14;
    const x = corner ? f.eaveL.x + 6 + rng.next() ** 1.6 * 70 : rng.range(f.ridgeL.x, f.right);
    const at = course(corner ? rng.range(0.02, 0.5) : rng.chance(0.65) ? rng.range(0.01, 0.12) : rng.range(0.8, 0.95));
    // a cushion is a drift of small tufts, denser in its middle
    for (let j = rng.int(4, 11); j > 0; j--) {
      const dx = rng.gaussian(0, 4.5);
      marks.push({ poly: ellipse(x + dx, at(x + dx) + rng.gaussian(0, 1), rng.range(0.8, 2.3), rng.range(0.6, 1.4), 8), alpha: rng.range(0.4, 0.8), pigment: rng.pick([BARK.moss, '#929d58', mix(BARK.moss, BARK.deep, 0.4)]) });
    }
  }
  // the ridge: a boarded cap bound down with cords
  const capLow: LineY = (x) => r.ridge(x) + 2.5;
  const cap = band(f.ridgeL.x - 9, f.right, (x) => r.ridge(x) - 10, capLow, 10);
  marks.push({ poly: cap, alpha: 0.42, pigment: BARK.deep });
  marks.push({ poly: sliver(f.ridgeL.x - 8, f.right, capLow, 2, rng), alpha: 0.8, pigment: BARK.deep });
  marks.push({ poly: sliver(f.ridgeL.x - 8, f.right, (x) => r.ridge(x) - 2.6, 0.8, rng), alpha: 0.6, pigment: BARK.deep });
  for (let x = f.ridgeL.x + 10; x < f.right; x += 34) {
    marks.push({ poly: hair(x, r.ridge(x) - 8, capLow(x) + 2, 1.7, rng, -0.8), alpha: 0.8, pigment: BARK.deep });
    marks.push({ poly: hair(x + 3, r.ridge(x) - 8, capLow(x) + 2, 1.3, rng, -0.8), alpha: 0.7, pigment: BARK.deep });
  }
  yield* mixBatch(p, marks, { ...CRISP, granulation: 0.35 });
  arris(p, lit, 0.3, '#efe0c2');
  // light along the two arrises, broken where the bark is worn
  const worn: Pt[][] = [];
  for (const [from, y] of [[f.eaveL.x + 2, (x: number) => r.top(x) + 0.6], [f.ridgeL.x - 4, (x: number) => r.ridge(x) - 6.4]] as const)
    for (let x = from; x < f.right; ) {
      const len = rng.range(18, 70);
      worn.push(sliver(x, x + len, y, 1.2, rng));
      x += len + rng.range(1, 12);
    }
  arris(p, worn, 0.42, '#efe0c2');
  yield* lay();
}

/** The shoe stone (kutsunugi-ishi): a low flat slab sunk in the moss, a pair of geta left on it. */
function* paintShoeStone(p: Painter, rng: Rng, f: Frame): Strokes {
  const cx = f.x0 + 96;
  const cy = f.deckY + 57;
  // a split slab: a level top, its front face a hand deep, the corners worn off
  const tilt = (x: number) => -0.03 * (x - cx);
  const top = rough([[-34, 1], [-31, -4.5], [-20, -7.6], [2, -8.6], [22, -8], [33, -4], [36, 1.5], [29, 5.6], [8, 7.6], [-14, 7.8], [-29, 5.2]].map(([x, y]) => ({ x: cx + x!, y: cy + y! + tilt(cx + x!) })), rng, 0.7, 3);
  const side = rough([[-34.5, 0], [36.5, 0], [35, 7.5], [28, 12.4], [8, 14.4], [-15, 14.6], [-30, 11.8], [-35, 6.5]].map(([x, y]) => ({ x: cx + x!, y: cy + y! + tilt(cx + x!) })), rng, 0.8, 3);
  yield* mixBatch(p, [...spot(cx + 7, cy + 11, 50, 9, 0.5, STONE.shade, rng), ...spot(cx + 2, cy + 12, 41, 5, 0.55, mix(STONE.shade, STONE.moss, 0.5), rng)], SOFT);
  fillUnder(p, side, STONE.under);
  fillUnder(p, top, '#ece6d8');
  const marks: Wash[] = [
    { poly: side, alpha: 0.6, pigment: STONE.body },
    { poly: side, alpha: 0.45, pigment: STONE.shade },
    { poly: top, alpha: 0.34, pigment: STONE.body },
    ...spot(cx + 16, cy, 16, 4.5, 0.3, '#a89070', rng),
    ...spot(cx - 22, cy + 1, 11, 4, 0.35, STONE.body, rng),
    { poly: hair(cx - 9, cy + 8, cy + 13, 0.9, rng, 1.5), alpha: 0.6, pigment: TIMBER.deep },
    { poly: hair(cx + 21, cy + 7, cy + 11, 0.8, rng, -1), alpha: 0.5, pigment: TIMBER.deep },
    ...fall(cx - 36, cx + 37, (x) => cy + 5 + tilt(x) + Math.sqrt(Math.max(0, 1 - ((x - cx) / 37) ** 2)) * 2.4, 9, 0.5, STONE.shade, rng, 4),
  ];
  for (let k = 0; k < 16; k++) {
    const t = rng.range(-1, 1);
    marks.push({ poly: rough(ellipse(cx + t * 37, cy + 7 + tilt(cx + t * 37) + Math.sqrt(1 - t * t) * 7, rng.range(2, 6), rng.range(1.2, 2.4), 10), rng, 0.5, 2), alpha: rng.range(0.45, 0.75), pigment: rng.chance(0.6) ? STONE.moss : '#a4ad66' });
  }
  yield* mixBatch(p, marks, { ...CRISP, granulation: 0.7, granules: 0.25 });

  // geta, toes to the garden, one a little askew: a board on two teeth, the thong a V from the toe
  const ink: Wash[] = [];
  const limb = (a: Pt, b: Pt, w: number): Pt[] => {
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const n = { x: (-(b.y - a.y) / l) * (w / 2), y: ((b.x - a.x) / l) * (w / 2) };
    return [{ x: a.x + n.x, y: a.y + n.y }, { x: b.x + n.x, y: b.y + n.y }, { x: b.x - n.x, y: b.y - n.y }, { x: a.x - n.x, y: a.y - n.y }];
  };
  const geta = (x: number, y: number, skew: number): void => {
    const board = [[-3.4, -10.6], [-1.6, -11.6], [1.6, -11.6], [3.4, -10.6], [4.4, -1.4], [3.2, 0], [-3.2, 0], [-4.4, -1.4]].map(([bx, by]) => ({ x: x + bx! + (skew * -by!) / 11, y: y + by! }));
    const edge = band(x - 4.4, x + 4.4, () => y - 1, () => y + 1.5, 3);
    const tooth = box(x - 3.9, y + 1.2, x + 3.9, y + 4);
    fillUnder(p, tooth, '#7c6350');
    fillUnder(p, edge, '#b89873');
    fillUnder(p, board, '#dcc19a');
    ink.push(...spot(x + 2, y + 4, 7, 1.6, 0.6, TIMBER.deep, rng, 3));
    ink.push({ poly: board, alpha: 0.3, pigment: TIMBER.honey }, { poly: edge, alpha: 0.6, pigment: TIMBER.body }, { poly: tooth, alpha: 0.7, pigment: TIMBER.deep });
    const toe = { x: x + skew * 0.25, y: y - 3 };
    for (const side of [-1, 1]) {
      const knee = { x: x + side * 2.9 + skew * 0.5, y: y - 6.8 };
      const heel = { x: x + side * 3.3 + skew * 0.75, y: y - 9 };
      ink.push({ poly: limb(toe, knee, 1.3), alpha: 0.95, pigment: '#7c3a40' }, { poly: limb(knee, heel, 1.1), alpha: 0.95, pigment: '#7c3a40' });
    }
  };
  geta(cx - 9, cy + 1.6, 0.4);
  geta(cx + 2.5, cy + 0.8, 2);
  yield* mixBatch(p, ink, CRISP);
}

/** A tea tray left on the boards: an iron kettle and two cups. */
function* paintTea(p: Painter, rng: Rng, f: Frame): Strokes {
  const x = f.x0 + 142;
  const y = deckBack(f)(x) + 8;
  const tray = ellipse(x, y, 19, 4.6, 26);
  const rim = ellipse(x, y - 1.2, 18.6, 4.2, 26);
  const body = rough([{ x: x - 11, y: y - 3 }, { x: x - 12.8, y: y - 7 }, { x: x - 10.5, y: y - 11 }, { x: x - 7, y: y - 12.4 }, { x: x - 2.4, y: y - 12.4 }, { x: x + 1, y: y - 11 }, { x: x + 3.2, y: y - 7 }, { x: x + 1.5, y: y - 3 }, { x: x - 5, y: y - 1.8 }], rng, 0.25, 2);
  const spout = [{ x: x + 1.5, y: y - 6 }, { x: x + 5.4, y: y - 10.4 }, { x: x + 6.6, y: y - 10 }, { x: x + 2.8, y: y - 4 }];
  const lid = [{ x: x - 7.4, y: y - 12 }, { x: x - 5.8, y: y - 13.6 }, { x: x - 3.8, y: y - 13.6 }, { x: x - 2.2, y: y - 12 }];
  const knob = ellipse(x - 4.8, y - 14.4, 1.1, 1.1, 8);
  const loop: Pt[] = [];
  for (let i = 0; i <= 12; i++) loop.push({ x: x - 4.8 - Math.cos((i / 12) * Math.PI) * 7, y: y - 11 - Math.sin((i / 12) * Math.PI) * 10 });
  for (let i = 12; i >= 0; i--) loop.push({ x: x - 4.8 - Math.cos((i / 12) * Math.PI) * 5.9, y: y - 11 - Math.sin((i / 12) * Math.PI) * 8.8 });
  const cups = [{ x: x + 9, y: y - 0.4 }, { x: x + 14.6, y: y - 2.2 }].map((c) => [{ x: c.x - 2.7, y: c.y - 5 }, { x: c.x + 2.7, y: c.y - 5 }, { x: c.x + 2, y: c.y - 0.4 }, { x: c.x, y: c.y + 0.2 }, { x: c.x - 2, y: c.y - 0.4 }]);
  fillUnder(p, tray, '#6d4a3d');
  fillUnder(p, rim, '#a8705a');
  for (const s of [loop, spout, body, lid, knob]) fillUnder(p, s, '#8b8784');
  for (const c of cups) fillUnder(p, c, '#e6ece2');
  yield* mixBatch(p, [
    ...spot(x + 5, y + 2.6, 21, 4.2, 0.45, TIMBER.shade, rng, 5),
    { poly: tray, alpha: 0.6, pigment: '#5b2f28' },
    { poly: ellipse(x - 2, y - 0.6, 11, 2.4, 16), alpha: 0.6, pigment: TIMBER.deep },
    ...[loop, spout, body, lid, knob].map((poly) => ({ poly, alpha: 0.75, pigment: '#4b4a4e' })),
    { poly: [{ x: x - 4, y: y - 12 }, { x: x + 1, y: y - 11 }, { x: x + 3.2, y: y - 7 }, { x: x + 1.5, y: y - 3 }, { x: x - 6, y: y - 1.8 }, { x: x - 1, y: y - 5 }], alpha: 0.5, pigment: '#2f2d33' },
    ...cups.flatMap((c) => [
      { poly: c, alpha: 0.4, pigment: '#8fb5a6' },
      { poly: [c[1]!, c[2]!, c[3]!, { x: c[3]!.x + 0.4, y: c[0]!.y }], alpha: 0.4, pigment: '#5d8a86' },
      { poly: ellipse(c[3]!.x, c[0]!.y + 0.3, 2.3, 0.7, 10), alpha: 0.6, pigment: '#7c8a4c' },
    ]),
  ], CRISP);
  arris(p, [hair(x - 10, y - 9.6, y - 5.6, 1, rng, -0.6), sliver(x - 17, x - 6, (q) => y + 1.6 + (q - x + 17) * 0.1, 0.7, rng)], 0.4);
}

/** The paper lantern under the beam: ribbed, a shade darker on its far side. */
function* paintLantern(p: Painter, rng: Rng, f: Frame): Strokes {
  const L = f.lantern;
  const y0 = roofLines(f).beamLow(L.x) - 1;
  const body = rough(ellipse(L.x, L.y, 10, 13.5, 26), rng, 0.3, 3);
  const caps = [-13.2, 13].map((dy) => rough(box(L.x - 6, L.y + dy - 1.7, L.x + 6, L.y + dy + 1.7), rng, 0.25, 2));
  fillUnder(p, body, PAPER.under);
  for (const c of caps) fillUnder(p, c, '#8a7565');
  const marks: Wash[] = [
    { poly: body, alpha: 0.42, pigment: '#e9cd97' },
    // turning away from the light in thin steps
    ...Array.from({ length: 9 }, (_, k): Wash => ({ poly: ellipse(L.x + 1.2 + k * 0.9, L.y, 8.4 - k * 0.92, 12.6 - k * 0.7), alpha: 0.075, pigment: k < 5 ? '#b98d62' : TIMBER.shade })),
    ...caps.map((poly) => ({ poly, alpha: 0.85, pigment: TIMBER.deep })),
    { poly: hair(L.x, y0, L.y - 14, 1.1, rng, 0.2), alpha: 0.9, pigment: TIMBER.deep },
    { poly: hair(L.x, L.y + 14.5, L.y + 24, 1.5, rng, 0.5), alpha: 0.8, pigment: '#a2473c' },
  ];
  for (let k = -4; k <= 4; k++) {
    const hw = 9.6 * Math.sqrt(1 - ((k * 2.7) / 13.5) ** 2);
    marks.push({ poly: sliver(L.x - hw, L.x + hw, (x) => L.y + k * 2.7 + 0.9 * (1 - ((x - L.x) / 10) ** 2), 0.55, rng), alpha: k === 0 ? 0.6 : 0.42, pigment: k === 0 ? '#c0583f' : TIMBER.body });
  }
  yield* mixBatch(p, marks, CRISP);
}
