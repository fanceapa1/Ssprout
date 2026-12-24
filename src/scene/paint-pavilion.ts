/**
 * The pavilion: an engawa corner at the right edge, on the bank by the pond. A bark roof with a
 * thick layered eave, two posts on foundation stones, a plastered wall with shoji slid open on a
 * dim room, a board veranda with dark space below, a shoe stone, a tea tray and a paper lantern
 * (its night glow belongs to the lighting system). docs/systems/scene.md › The engawa.
 */
import type { Rng } from '../core/rng';
import { mix, rgba, type Painter, type Pigment } from '../paint';
import type { Pt } from '../render/viewport';
import type { Pavilion } from './geometry';
import type { Strokes } from './paint-land';
import { band, box, clipTo, ellipse, fillUnder, mixBatch, rough, trace, type Wash } from './pavilion-kit';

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
const BARK = { under: '#cdbda3', warm: '#8f6d4c', grey: '#857d74', deep: '#4d4038', moss: '#7c8a48' } satisfies Record<string, Pigment>;
const TIMBER = { under: '#dcc8a6', honey: '#b98f5e', body: '#8c6e52', shade: '#6d5f68', deep: '#40352f', lit: '#f7ebd0' } satisfies Record<string, Pigment>;
const CLAY = { under: '#efe3c8', ochre: '#d3b27c', shade: '#8a7f92' } satisfies Record<string, Pigment>;
const PAPER = { under: '#fbf6e9', warm: '#ecd9b0', shade: '#a9a4b4' } satisfies Record<string, Pigment>;
const STONE = { under: '#d9d3c6', body: '#9d9787', shade: '#77748a', moss: '#7f8d4e' } satisfies Record<string, Pigment>;

const SOFT = { edge: 0.12, sharpness: 0.35, granulation: 0.4 };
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
  return [
    roofShape(f),
    band(f.eaveL.x + 8, f.right, r.top, (x) => (x < f.post.x - 12 ? r.low(x) : r.beamLow(x) - 0.5), 4),
    box(f.post.x - 5, r.beamTop(f.post.x), f.post.x + 5.5, f.post.y),
    box(f.inner.x - 4, r.beamTop(f.inner.x), f.right, f.deckY),
    ellipse(L.x, L.y, 9.5, 14),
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
  yield* paintPost(p, rng.fork('inner'), f.inner.x, 9, roofLines(f).beamLow(f.inner.x) - 1, f.inner.y - 1);
  yield* paintPost(p, rng.fork('post'), f.post.x, 11.5, roofLines(f).beamLow(f.post.x) - 1, f.deckY + 44);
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
  yield* mixBatch(
    p,
    [
      { poly: rough(band(f.x0 - 6, f.right, (x) => front(x) + 24, (x) => front(x) + 46 + Math.sin(x / 23) * 3, 9), rng, 2, 6), alpha: 0.34, pigment: STONE.shade },
      { poly: rough(band(f.x0 + 40, f.right, (x) => front(x) + 24, (x) => front(x) + 38 + Math.sin(x / 14) * 2, 9), rng, 1.5, 6), alpha: 0.3, pigment: mix(STONE.shade, STONE.moss, 0.4) },
    ],
    { edge: 0.05, sharpness: 0.2, granulation: 0.3 },
  );
  const dark = band(f.x0 + 13, f.right, (x) => front(x) + 10, foot, 5);
  fillUnder(p, dark, '#8c7d75');
  const marks: Wash[] = [{ poly: dark, alpha: 0.72, pigment: TIMBER.deep }];
  for (let x = f.x0 + 50; x < f.right; x += rng.range(26, 48)) marks.push({ poly: rough(ellipse(x, front(x) + 20, rng.range(12, 24), rng.range(4, 8), 14), rng, 1.5, 4), alpha: 0.35, pigment: '#2f2a30' });
  yield* mixBatch(p, marks, { ...SOFT, edge: 0.05, granulation: 0.25 });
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
  // grass reaching up into the dark, so the house sits in the bank
  const blades: Wash[] = [];
  for (let x = f.x0 + 16; x < f.right; x += rng.range(2, 13)) {
    if (stubs.some((s) => Math.abs(s - x) < 7)) continue;
    const h = rng.range(3, 9);
    const lean = rng.range(-3, 3);
    const y = foot(x) + 2;
    blades.push({ poly: [{ x: x - 0.9, y }, { x: x + lean * 0.4 - 0.4, y: y - h * 0.6 }, { x: x + lean, y: y - h }, { x: x + lean * 0.4 + 0.7, y: y - h * 0.55 }, { x: x + 0.9, y }], alpha: 0.8, pigment: rng.chance(0.5) ? '#a3ad68' : '#7d8b4c' });
  }
  arris(p, blades.map((b) => [...b.poly]), 0.55, '#c9cd96');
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
  clipTo(p, wall);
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
    { poly: band(x0, f.right, r.beamTop, plaster, 8), alpha: 0.42, pigment: CLAY.ochre },
    // the eave's shadow: deep under the beam, its lower edge lost
    { poly: rough(band(x0 - 4, f.right, r.beamTop, (x) => r.beamLow(x) + 52, 8), rng, 2.5, 7), alpha: 0.4, pigment: CLAY.shade },
    { poly: rough(band(x0 - 4, f.right, r.beamTop, (x) => r.beamLow(x) + 24, 8), rng, 2, 7), alpha: 0.42, pigment: mix(CLAY.shade, TIMBER.deep, 0.25) },
    { poly: [...gap], alpha: 0.82, pigment: '#5a4a45' },
    { poly: box(x0, lintel(x0), x0 + 30, lintel(x0) + 70), alpha: 0.55, pigment: '#352d31' },
    { poly: box(x0 + 3, f.deckY - 128, x0 + 30, f.deckY - 96), alpha: 0.3, pigment: '#352d31' },
  ];
  for (let k = 0; k < 7; k++) {
    const x = rng.range(x0 + 14, f.right - 10);
    tone.push({ poly: rough(ellipse(x, rng.range(r.beamLow(x) + 30, plaster(x)), rng.range(10, 26), rng.range(6, 14), 16), rng, 3, 5), alpha: rng.range(0.1, 0.22), pigment: k % 2 ? CLAY.ochre : CLAY.shade });
  }
  for (const q of panes) {
    const [a, b, , d] = q as [Pt, Pt, Pt, Pt];
    // paper: warmer where the room shows through, cool under the lintel and beside the frame
    tone.push({ poly: [...q], alpha: 0.2, pigment: PAPER.warm });
    tone.push({ poly: rough([a, b, { x: b.x, y: b.y + 26 }, { x: a.x, y: a.y + 34 }], rng, 2, 6), alpha: 0.3, pigment: PAPER.shade });
    tone.push({ poly: rough([{ x: b.x - 16, y: b.y }, b, { x: b.x, y: d.y }, { x: b.x - 9, y: d.y }], rng, 2, 6), alpha: 0.18, pigment: PAPER.shade });
    // the boarded foot
    tone.push({ poly: band(a.x - 3, b.x + 3, (x) => d.y - 0.065 * (x - a.x) + 1, back, 8), alpha: 0.5, pigment: TIMBER.honey });
    tone.push({ poly: rough(band(a.x - 3, b.x + 3, (x) => back(x) - 34, back, 8), rng, 2, 6), alpha: 0.28, pigment: TIMBER.body });
  }
  yield* mixBatch(p, tone, { edge: 0.08, sharpness: 0.4, granulation: 0.45, flowScale: 34 });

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
  panes.forEach((q, i) => {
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
    // the far screen stands in its own groove behind the near one
    if (i === 1) line(box(a.x - 3, a.y - 5, a.x + 5, foot(a.x)), 0.35, TIMBER.shade);
  });
  // the room's floor: the edge of a tatami catching a little light, and the back wall's post
  arris(p, [band(x0 + 5, x0 + 26, (x) => back(x) - 13, (x) => back(x) - 6, 5)], 0.3, '#cdbf86');
  arris(p, [hair(x0 + 15, f.deckY - 180, f.deckY - 24, 1.6, rng)], 0.18, '#d8b98c');
  yield* mixBatch(p, wood, CRISP);
  arris(p, [sliver(x0 + 4, f.right, (x) => plaster(x) + 0.7, 0.9, rng), ...panes.map((q) => sliver(q[0]!.x - 2, q[1]!.x + 2, (x) => q[3]!.y - 0.065 * (x - q[0]!.x) + 0.3, 0.8, rng))], 0.5);
  p.ctx.restore();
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
    // the wall's foot shades the boards; the bright garden end stays pale
    { poly: rough(band(f.inner.x - 14, f.right, (x) => back(x) - 1, (x) => back(x) + 8, 8), rng, 1, 5), alpha: 0.42, pigment: TIMBER.shade },
    { poly: rough([{ x: f.post.x + 4, y: back(f.post.x) }, { x: f.post.x + 13, y: back(f.post.x) }, { x: f.post.x + 34, y: front(f.post.x + 34) }, { x: f.post.x + 8, y: front(f.post.x) }], rng, 0.8, 4), alpha: 0.35, pigment: TIMBER.shade },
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
    if (rng.chance(0.45)) lit.push([{ x: x + 5, y: y0 + 5 }, { x: x + 8, y: y0 + 5 }, { x: x + 6, y: y1 - 1 }, { x: x + 2.5, y: y1 - 1 }]);
    x += w;
  }
  yield* mixBatch(p, tone, { edge: 0.1, sharpness: 0.45, granulation: 0.4 });
  lines.push({ poly: sliver(x0 + 2, f.right, (x) => front(x) + 6.6, 1.5, rng), alpha: 0.85, pigment: TIMBER.deep });
  lines.push({ poly: sliver(x0, f.post.x, back, 0.9, rng), alpha: 0.5, pigment: TIMBER.body }, { poly: hair(x0, back(x0), front(x0) + 6, 1, rng), alpha: 0.6, pigment: TIMBER.deep });
  for (let k = 0; k < 9; k++) {
    const a = rng.range(x0 + 10, f.right - 50);
    lines.push({ poly: sliver(a, a + rng.range(20, 60), (x) => front(x) + rng.range(12, 15), 0.6, rng), alpha: 0.4, pigment: TIMBER.deep });
  }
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
    yield* mixBatch(p, [
      { poly: stone, alpha: 0.5, pigment: STONE.body },
      { poly: band(x - 12, x + 14, () => y1 + 2.6, () => y1 + 8, 5), alpha: 0.5, pigment: STONE.shade },
      { poly: rough(ellipse(x + 9, y1 + 5, 9, 2.4, 12), rng, 0.8, 3), alpha: 0.4, pigment: STONE.moss },
    ], CRISP);
  }
  const shape = rough(box(x - hw, y0, x + hw, y1), rng, 0.35, 9);
  fillUnder(p, shape, TIMBER.under);
  const marks: Wash[] = [
    { poly: shape, alpha: 0.5, pigment: TIMBER.honey },
    { poly: rough(box(x + hw * 0.02, y0, x + hw + 0.5, y1), rng, 0.4, 10), alpha: 0.5, pigment: TIMBER.body },
    { poly: rough(box(x + hw * 0.45, y0, x + hw + 0.5, y1), rng, 0.4, 10), alpha: 0.4, pigment: TIMBER.shade },
    { poly: rough(box(x - hw - 1, y0, x + hw + 1, y0 + 22), rng, 1.5, 6), alpha: 0.42, pigment: TIMBER.shade },
    { poly: box(x - hw - 1, y0, x + hw + 1, y0 + 6), alpha: 0.5, pigment: TIMBER.deep },
    { poly: rough(box(x - hw - 1, y1 - 24, x + hw + 1, y1), rng, 2, 5), alpha: 0.35, pigment: TIMBER.shade },
    { poly: hair(x + hw * 0.02, y0, y1, 0.8, rng), alpha: 0.5, pigment: TIMBER.deep },
    { poly: hair(x + hw - 0.4, y0, y1, 1, rng), alpha: 0.75, pigment: TIMBER.deep },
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
  for (let x = nose + 2; x < f.right; x += 12.5) {
    const y = r.low(x);
    rafters.push([{ x: x - 2.8, y: y - 1 }, { x: x + 2.8, y: y - 1.4 }, { x: x + 2.8, y: y + 6 }, { x: x - 2.8, y: y + 6.4 }]);
  }
  fillUnder(p, beam, TIMBER.under);
  for (const s of rafters) fillUnder(p, s, '#cbb08a');
  yield;
  for (const s of rafters) {
    marks.push({ poly: s, alpha: rng.range(0.4, 0.62), pigment: TIMBER.body });
    marks.push({ poly: box(s[0]!.x, s[0]!.y, s[1]!.x, s[0]!.y + 2.8), alpha: 0.6, pigment: TIMBER.deep });
  }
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
  clipTo(p, shape);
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
  yield* mixBatch(p, tone, { edge: 0.12, sharpness: 0.45, granulation: 0.65, granules: 0.2, flowScale: 30 });

  const marks: Wash[] = [];
  const lit: Pt[][] = [];
  const n = 9;
  for (let k = 1; k < n; k++) {
    const at = course(k / n);
    for (let x = x0 + rng.range(0, 14); x < f.right; ) {
      const len = rng.range(9, 46);
      if (rng.chance(0.82)) marks.push({ poly: sliver(x, x + len, at, rng.range(0.7, 1.6), rng), alpha: rng.range(0.3, 0.68), pigment: BARK.deep });
      if (rng.chance(0.3)) lit.push(sliver(x + 2, x + len * 0.7, (q) => at(q) + 1.4, 0.9, rng));
      for (let j = 0; j < 2; j++) if (rng.chance(0.6)) {
        const q = x + rng.range(0, len);
        marks.push({ poly: hair(q, at(q), at(q) + rng.range(2, 5), 0.6, rng, -0.8), alpha: 0.42, pigment: BARK.deep });
      }
      x += len + rng.range(1, 7);
    }
  }
  // the laid bark shows in the cut edge as fine strata
  for (let k = 0; k < 4; k++) for (let x = x0; x < f.right; ) {
    const len = rng.range(16, 60);
    marks.push({ poly: sliver(x, x + len, (q) => r.top(q) + 2.4 + k * 2.6, 0.7, rng), alpha: rng.range(0.4, 0.7), pigment: BARK.deep });
    x += len + rng.range(1, 6);
  }
  // moss where the wet lingers: the hip, the eave, under the ridge
  for (let k = 0; k < 42; k++) {
    const corner = k < 16;
    const x = corner ? f.eaveL.x + 6 + rng.next() ** 1.6 * 70 : rng.range(f.ridgeL.x, f.right);
    const v = corner ? rng.range(0.02, 0.5) : rng.chance(0.6) ? rng.range(0.01, 0.14) : rng.range(0.78, 0.95);
    marks.push({ poly: rough(ellipse(x, course(v)(x), rng.range(2, 7), rng.range(1.1, 2.6), 10), rng, 0.9, 2.5), alpha: rng.range(0.4, 0.75), pigment: rng.chance(0.7) ? BARK.moss : mix(BARK.moss, BARK.deep, 0.35) });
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
  arris(p, [sliver(f.eaveL.x + 2, f.right, (x) => r.top(x) + 0.6, 1.3, rng), sliver(f.ridgeL.x - 4, f.right, (x) => r.ridge(x) - 6.4, 1.1, rng)], 0.5, '#efe0c2');
  p.ctx.restore();
}

/** The shoe stone (kutsunugi-ishi): a low flat slab sunk in the moss, a pair of geta left on it. */
function* paintShoeStone(p: Painter, rng: Rng, f: Frame): Strokes {
  const cx = f.x0 + 96;
  const cy = f.deckY + 57;
  const top = rough(ellipse(cx, cy, 36, 8.5, 26).map((q) => ({ x: q.x + (q.y < cy ? 2 : -1), y: q.y - 0.03 * (q.x - cx) })), rng, 1.3, 4);
  const side = rough([...band(cx - 36.5, cx + 36, () => cy, (x) => cy + 11 - 0.03 * (x - cx) + Math.sqrt(Math.max(0, 1 - ((x - cx) / 37) ** 2)) * 6.5 - 6, 5)], rng, 1, 4);
  yield* mixBatch(p, [
    { poly: rough(ellipse(cx + 8, cy + 11, 46, 7, 24), rng, 2, 5), alpha: 0.42, pigment: STONE.shade },
    { poly: rough(ellipse(cx + 2, cy + 11, 41, 4.5, 24), rng, 1.5, 4), alpha: 0.5, pigment: mix(STONE.shade, STONE.moss, 0.5) },
  ], SOFT);
  fillUnder(p, side, STONE.under);
  fillUnder(p, top, '#ece6d8');
  const marks: Wash[] = [
    { poly: side, alpha: 0.6, pigment: STONE.body },
    { poly: side, alpha: 0.45, pigment: STONE.shade },
    { poly: top, alpha: 0.34, pigment: STONE.body },
    { poly: rough(ellipse(cx + 14, cy + 1, 18, 4, 16), rng, 1.6, 4), alpha: 0.25, pigment: '#a89070' },
    { poly: rough(ellipse(cx - 20, cy + 1, 10, 3.4, 14), rng, 1.2, 3), alpha: 0.28, pigment: STONE.body },
    { poly: hair(cx - 9, cy + 8, cy + 13, 0.9, rng, 1.5), alpha: 0.6, pigment: TIMBER.deep },
    { poly: hair(cx + 21, cy + 7, cy + 11, 0.8, rng, -1), alpha: 0.5, pigment: TIMBER.deep },
    { poly: sliver(cx - 34, cx + 33, (x) => cy + 0.6 - 0.03 * (x - cx) + Math.sqrt(Math.max(0, 1 - ((x - cx) / 36) ** 2)) * 8.2, 1.1, rng), alpha: 0.5, pigment: STONE.shade },
  ];
  for (let k = 0; k < 16; k++) {
    const t = rng.range(-1, 1);
    marks.push({ poly: rough(ellipse(cx + t * 37, cy + 5.5 + Math.sqrt(1 - t * t) * 6.5, rng.range(2, 6), rng.range(1.2, 2.6), 10), rng, 0.8, 2.5), alpha: rng.range(0.45, 0.75), pigment: rng.chance(0.6) ? STONE.moss : '#a4ad66' });
  }
  yield* mixBatch(p, marks, { ...CRISP, granulation: 0.7, granules: 0.25 });

  // geta, toes to the garden, one a little askew
  const ink: Wash[] = [];
  const geta = (x: number, y: number, skew: number): void => {
    const board = [{ x: x - 4.6 + skew, y: y - 8 }, { x: x + 4 + skew, y: y - 8.2 }, { x: x + 5.4, y }, { x: x - 5.4, y: y + 0.3 }];
    const tooth = box(x - 5, y + 1.6, x + 5, y + 4.4);
    fillUnder(p, tooth, '#8a6b4d');
    fillUnder(p, board, '#d9b98a');
    ink.push({ poly: board, alpha: 0.4, pigment: TIMBER.honey }, { poly: band(x - 5.4, x + 5.4, () => y - 0.2, () => y + 1.8, 4), alpha: 0.75, pigment: TIMBER.body });
    ink.push({ poly: tooth, alpha: 0.7, pigment: TIMBER.deep }, { poly: ellipse(x + 2.5, y + 4.7, 7, 1.3, 12), alpha: 0.5, pigment: TIMBER.deep });
    // the thong: a V from between the toes back to both sides
    const toe = { x: x + skew * 0.3, y: y - 2.4 };
    for (const s of [-1, 1]) {
      const heel = { x: x + s * 3.7 + skew * 0.8, y: y - 6.2 };
      const mid = { x: (toe.x + heel.x) / 2 + s * 1.1, y: (toe.y + heel.y) / 2 - 1.6 };
      ink.push({ poly: [{ x: toe.x - 0.6, y: toe.y }, { x: mid.x - 0.6, y: mid.y - 0.7 }, { x: heel.x - 0.4, y: heel.y - 0.4 }, { x: heel.x + 0.5, y: heel.y + 0.4 }, { x: mid.x + 0.5, y: mid.y + 0.9 }, { x: toe.x + 0.6, y: toe.y + 0.5 }], alpha: 0.95, pigment: '#8c3b3a' });
    }
  };
  geta(cx - 8, cy + 0.2, 0.4);
  geta(cx + 5.5, cy - 0.6, 1.8);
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
    { poly: ellipse(x + 5, y + 2.6, 20, 3.6, 20), alpha: 0.4, pigment: TIMBER.shade },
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
    { poly: ellipse(L.x + 4.4, L.y + 1, 5.2, 12, 18), alpha: 0.34, pigment: '#c49a6c' },
    { poly: ellipse(L.x + 7, L.y + 1, 2.8, 9, 14), alpha: 0.3, pigment: TIMBER.shade },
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
