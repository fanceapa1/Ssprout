/**
 * The oasis's basin (AO2): a tank of mud brick under worn lime, its coping rubbed by hands and feet;
 * a still mirror of the bluff, the ksar and the nearest palms over deep green water; the steps going
 * down into it and the sluice gate. Everything dries in shared layers. docs/systems/scenery.md › Oasis › Water.
 */
import type { Rng } from '../../core/rng';
import { blob, bounds, closedResample, createSimplex2D, jitter, lighten, mix, padRect, smoothPolygon, type Painter, type Pigment } from '../../paint';
import type { Pt, Rect } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { BASIN_STONE, BASIN_WATER, WATERLINE } from './geometry';
import { KSAR_SHAPES } from './ksar';
import { BASIN, SEGUIA_RUNS, silhouetteAt } from './layout';
import { broken, clod, DRY, fillUnder, LAND, layMarks, patch, rough, strip, tick, type Mark } from './paint-kit';
import { EARTH } from './paint-rocks';
import { BASIN_INLET, STONE } from './paint-water';
import { BASIN_STEPS, BIG_PALM_SHAPES, GROVE_PALMS, SLUICE_GATE } from './shapes';
import { DEEPS, lerp, mirrorInto, rushes, sliver, smooth, WET, WET_EARTH, type Chord } from './water-kit';

const [FL, FR, NR, NL] = BASIN as readonly [Pt, Pt, Pt, Pt];
const [WFL, WFR, WNR, WNL] = BASIN_WATER as unknown as readonly [Pt, Pt, Pt, Pt];
const FACE_FOOT = BASIN_STONE[3]!.y;

/** Old lime over mud brick. */
const LIME = { lit: '#fffaf0', body: '#efe5d2', warm: '#dcc6a4', stain: '#a3907c', grey: '#bdb3ab' } as const satisfies Record<string, Pigment>;
const BRICK = { lit: '#dcab7c', body: '#bd8560', deep: '#935f49', joint: '#6b4436' } as const satisfies Record<string, Pigment>;

/** The reflection's squeeze, and the height its rock and walls mirror about (the bluff's foot). */
const SQUEEZE = 0.185;
const MIRROR_FOOT = 470;
const under = (y: number): number => WATERLINE + (MIRROR_FOOT - y) * SQUEEZE;
const above = (y: number): number => MIRROR_FOOT - (y - WATERLINE) / SQUEEZE;

/** The painting's box, with the shade the tank throws. */
const AREA: Rect = padRect(bounds(BASIN_STONE), 14);

/** The tank's worn lines and the hand-cut edge of its water, fixed for one painting. */
export interface Form {
  stone: Pt[];
  water: Pt[];
  /** the coping's near arris, the lower edge of the lime still on the face, and the face's foot, at x */
  arris: (x: number) => number;
  lime: (x: number) => number;
  foot: (x: number) => number;
}

export function basinForm(rng: Rng): Form {
  const n = createSimplex2D(rng);
  const nick = (x: number, at: number, w: number, d: number) => d * Math.exp(-(((x - at) / w) ** 2));
  const arris = (x: number) => NL.y + 0.5 + n(x / 60, 1) * 1 + n(x / 13, 2) * 0.55 + nick(x, 716, 5, 2.6) + nick(x, 968, 8, 2) + nick(x, 1052, 3, 2);
  const lime = (x: number) => {
    const worn = 0.58 + 0.42 * n(x / 95, 11) + 0.24 * Math.max(-0.4, n(x / 24, 12)) + 0.08 * n(x / 6, 13);
    const ends = smooth(NL.x + 2, NL.x + 74, x) * smooth(NR.x - 4, NR.x - 60, x);
    return arris(x) + 1.5 + (FACE_FOOT - NL.y) * Math.max(0, Math.min(0.96, worn * (0.25 + 0.95 * ends)));
  };
  const foot = (x: number) => FACE_FOOT + 0.6 + n(x / 40, 21) * 1.3 + n(x / 9, 22) * 0.6;
  const wob = (poly: readonly Pt[], amp: number) => closedResample(poly.map((q) => ({ ...q })), 4).map((q) => ({ x: q.x + n(q.x / 16, q.y / 16 + 30) * amp, y: q.y + n(q.y / 16 + 60, q.x / 16) * amp * 0.75 }));
  const stone = wob(BASIN_STONE, 1.1).map((q) => ({ x: q.x, y: q.y > FACE_FOOT - 2 ? foot(q.x) : q.y }));
  return { stone, water: wob(BASIN_WATER, 0.9), arris, lime, foot };
}

const span = (x0: number, x1: number, step: number): number[] => Array.from({ length: Math.max(2, Math.ceil((x1 - x0) / step) + 1) }, (_, i, a = x1 - x0) => x0 + (a * i) / Math.max(1, Math.ceil(a / step)));
/** The face or the coping between two heights, from x0 to x1. */
const band = (x0: number, x1: number, top: (x: number) => number, low: (x: number) => number, step = 4): Pt[] => {
  const xs = span(x0, x1, step);
  return [...xs.map((x) => ({ x, y: top(x) })), ...xs.reverse().map((x) => ({ x, y: low(x) }))];
};

/** The basin: the tank, its water, then what stands in it and the cracks and lights over all. */
export function* paintBasin(p: Painter, rng: Rng): Strokes {
  const f = basinForm(rng.fork('form'));
  const dark: Mark[] = [];
  const lit: Mark[] = [];
  yield* groundShade(p, rng.fork('shade'));
  yield* tank(p, rng.fork('tank'), f, dark, lit);
  yield* water(p, rng.fork('water'), f);
  yield* fittings(p, rng.fork('fittings'), dark, lit);
  yield* layMarks(p, AREA, dark, { ...DRY.dark, dry: 0.12, sharpness: 0.5 });
  yield* layMarks(p, AREA, lit, { ...DRY.lit, dry: 0.14, sharpness: 0.55 });
}

/** The shade at the tank's foot and the damp where it weeps. */
function* groundShade(p: Painter, rng: Rng): Strokes {
  const y = FACE_FOOT;
  const SHADE = mix(EARTH.shade, LAND.soilDamp, 0.55);
  const marks: Mark[] = [9, 6.5, 4, 2].map((d, i) => ({ poly: rough([{ x: NL.x - 8, y: y - 5 }, { x: NR.x, y: y - 5 }, { x: NR.x - 3, y: y + d * 0.7 }, { x: NL.x - 4 - d, y: y + d }], rng, 1.6, 8), pigment: SHADE, alpha: 0.2 + i * 0.06 }));
  for (const [x, w] of [[1086, 40], [742, 26], [930, 20]] as const) marks.push(...patch(x, y + 2, w, 5, WET_EARTH, 0.6, rng));
  marks.push(...patch(NR.x + 6, 652, 22, 8, WET_EARTH, 0.7, rng));
  yield* layMarks(p, { x: AREA.x - 10, y: 630, w: AREA.w + 30, h: 52 }, marks, { ...DRY.soft, opacity: 0.62, sharpness: 0.12 }, 0.6);
}

/** Coping, inner faces and the near face: brick courses where the lime has fallen, stains, damp climbing. */
function* tank(p: Painter, rng: Rng, f: Form, dark: Mark[], lit: Mark[]): Strokes {
  fillUnder(p, f.stone, '#fbf5e8');
  const body: Mark[] = [{ poly: f.stone, pigment: LIME.body, alpha: 0.62 }];
  const [x0, x1] = [NL.x - 3, NR.x + 3];
  // the near face: brick first, every one a little different, then the lime that is left on it
  body.push({ poly: band(x0, x1, f.arris, (x) => f.foot(x) + 2), pigment: BRICK.body, alpha: 0.8 });
  const COURSE = 4.7;
  const face = FACE_FOOT - NL.y;
  for (let row = 0; (row + 0.7) * COURSE < face; row++) {
    const y = (x: number) => f.arris(x) + 1.4 + row * COURSE;
    for (let x = x0 + (row % 2 ? -5 : 0) + rng.range(-2, 2); x < x1; ) {
      const w = rng.range(9, 13);
      const mid = x + w / 2;
      if (f.lime(mid) < y(mid) + COURSE) {
        const tone = rng.next();
        body.push({ poly: rough([{ x: x + 0.5, y: y(x) + 0.5 }, { x: x + w - 0.5, y: y(x + w) + 0.4 }, { x: x + w - 0.6, y: y(x + w) + COURSE - 0.5 }, { x: x + 0.6, y: y(x) + COURSE - 0.4 }], rng, 0.5, 2.5), pigment: jitter(tone < 0.55 ? BRICK.body : tone < 0.85 ? BRICK.lit : BRICK.deep, rng, 0.04), alpha: rng.range(0.4, 0.8) });
        const inside = x > NL.x + 2 && x + w < NR.x - 3;
        if (rng.chance(0.85) && inside) dark.push({ poly: strip([{ x, y: y(x) + COURSE }, { x: mid, y: y(mid) + COURSE + rng.range(-0.3, 0.3) }, { x: x + w, y: y(x + w) + COURSE }], () => 1, rng), pigment: BRICK.joint, alpha: rng.range(0.3, 0.7) });
        if (rng.chance(0.8) && inside) dark.push({ poly: strip([{ x, y: y(x) + 0.6 }, { x: x + rng.range(-0.3, 0.3), y: y(x) + COURSE - 0.2 }], () => 0.9, rng), pigment: BRICK.joint, alpha: rng.range(0.3, 0.65) });
        if (rng.chance(0.5) && inside) lit.push({ poly: strip([{ x: x + 1.5, y: y(x) + 1 }, { x: x + w - 1.5, y: y(x + w) + 1 }], () => 0.7, rng), pigment: BRICK.lit, alpha: rng.range(0.3, 0.7) });
      }
      x += w;
    }
  }
  const coat = band(x0, x1, f.arris, f.lime, 2);
  body.push({ poly: coat, pigment: LIME.body, alpha: 0.96 });
  // scraps of lime left further down
  for (let i = 0; i < 15; i++) {
    const x = rng.range(NL.x + 12, NR.x - 12);
    const y = rng.range(NL.y + 9, FACE_FOOT - 4);
    const w = rng.range(4, 15);
    if (y < f.lime(x) + 2) continue;
    const scrap = rough(blob(x, y, w, rng.range(1.6, 3.6), rng, { points: 14, irregularity: 0.35 }), rng, 0.8, 2);
    body.push({ poly: scrap, pigment: LIME.warm, alpha: 0.85 });
    dark.push({ poly: strip([{ x: x - w * 0.8, y: y + 2.2 }, { x, y: y + 3 }, { x: x + w * 0.7, y: y + 2 }], () => 0.8, rng), pigment: BRICK.joint, alpha: 0.45 });
  }
  // the coat is dirtier low down and where water has run from the coping
  for (let i = 0; i < 26; i++) {
    const x = rng.range(x0, x1);
    body.push(...patch(x, f.arris(x) + rng.range(4, 18), rng.range(10, 36), rng.range(3, 7), rng.pick([LIME.warm, LIME.stain, LIME.grey, mix(LIME.warm, LAND.rose, 0.4)]), rng.range(0.35, 0.8), rng));
  }
  for (let i = 0; i < 34; i++) {
    const x = rng.range(x0 + 4, x1 - 4);
    const len = rng.range(6, 20);
    const y = f.arris(x) + 1.5;
    body.push({ poly: strip([{ x, y }, { x: x + rng.range(-0.8, 0.8), y: y + len * 0.5 }, { x: x + rng.range(-1.4, 1.4), y: y + len }], (k) => rng.range(1.6, 4.4) * (1 - k * 0.3), rng), pigment: rng.chance(0.3) ? STONE.algae : LIME.stain, alpha: rng.range(0.14, 0.4) });
  }
  // damp climbing from the ground, highest where the tank weeps
  const weep = (x: number) => Math.exp(-(((x - SEGUIA_RUNS[2]![0]!.x) / 26) ** 2)) + Math.exp(-(((x - 1090) / 30) ** 2)) + 0.6 * Math.exp(-(((x - 742) / 24) ** 2));
  const climb = createSimplex2D(rng.fork('damp'));
  for (const [k, a] of [[1, 0.2], [0.68, 0.24], [0.36, 0.34]] as const) body.push({ poly: band(x0, x1, (x) => f.foot(x) - (5 + 3 * climb(x / 30, k) + 11 * weep(x)) * k * 1.3, (x) => f.foot(x) + 2), pigment: mix(LAND.piseDamp, WET_EARTH, 0.4), alpha: a });
  // the inner faces: the far one a sliver in shade, the left one lit, the right one turned away
  const left = [lerp(FL, WFL, 0.5), WFL, WNL, lerp(NL, WNL, 0.62)];
  const right = [WFR, lerp(FR, WFR, 0.5), lerp(NR, WNR, 0.62), WNR];
  const far = [lerp(FL, WFL, 0.5), lerp(FR, WFR, 0.5), WFR, WFL];
  body.push({ poly: rough(left, rng, 0.5), pigment: mix(LIME.warm, BRICK.lit, 0.45), alpha: 0.85 });
  body.push({ poly: rough(right, rng, 0.5), pigment: mix(BRICK.deep, LIME.stain, 0.35), alpha: 0.8 });
  body.push({ poly: rough(far, rng, 0.3), pigment: mix(BRICK.deep, LIME.stain, 0.3), alpha: 0.8 });
  // the coping's top, trodden dusty; its corners worn to the brick
  for (let i = 0; i < 26; i++) {
    const side = i % 4;
    const t = rng.next();
    const q = side === 0 ? lerp(FL, FR, t) : side === 1 ? lerp(NL, WNL, 0.5) : side === 2 ? lerp(lerp(FL, NL, t), lerp(WFL, WNL, t), 0.35) : lerp(lerp(FR, NR, t), lerp(WFR, WNR, t), 0.35);
    const at = side === 1 ? { x: NL.x + 20 + t * (NR.x - NL.x - 40), y: NL.y - 4 } : q;
    body.push(...patch(at.x, at.y + 1, rng.range(6, 24), rng.range(1.6, 4), rng.pick([LIME.warm, LIME.warm, LIME.stain, LIME.grey]), rng.range(0.3, 0.65), rng));
  }
  yield* layMarks(p, AREA, body, { ...DRY.body, opacity: 0.96, edge: 0.12, edgeWidth: 1, sharpness: 0.5, granulation: 0.45, flowScale: 18 }, undefined, f.stone);

  // edges: the flaked rim of the lime, the shade under the coping's arris, the wet line inside
  const xs = span(x0 + 2, x1 - 2, 3);
  for (const seg of broken(xs.filter((x) => f.lime(x) < f.foot(x) - 1.5 && x < NR.x - 4).map((x) => ({ x, y: f.lime(x) + 0.8 })), 2, 9, 2, rng)) if (seg.at(-1)!.x - seg[0]!.x < 40) dark.push({ poly: strip(seg, () => rng.range(0.5, 1), rng), pigment: BRICK.joint, alpha: rng.range(0.15, 0.5) });
  for (const seg of broken(xs.map((x) => ({ x, y: f.arris(x) + 1.7 })), 2, 24, 7, rng)) dark.push({ poly: strip(seg, () => rng.range(0.4, 1.9), rng), pigment: LIME.stain, alpha: rng.range(0.2, 0.55) });
  for (const seg of broken(xs.map((x) => ({ x, y: f.arris(x) - 0.4 })), 3, 14, 2, rng)) lit.push({ poly: strip(seg, () => rng.range(1.4, 2.6), rng), pigment: LIME.lit, alpha: rng.range(0.6, 0.95) });
  for (const seg of broken(xs.filter((x) => x > NL.x + 3 && x < NR.x - 4).map((x) => ({ x, y: f.foot(x) + 0.4 })), 3, 9, 1, rng)) dark.push({ poly: strip(seg, () => rng.range(1.4, 2.6), rng), pigment: WET_EARTH, alpha: 0.6 });
  // cracks: across the coping, and wandering down the coat
  for (let x = NL.x + rng.range(12, 40); x < NR.x - 8; x += rng.range(26, 74)) {
    const y = f.arris(x);
    dark.push({ poly: strip([{ x: x + rng.range(-3, 3), y: WNL.y + 0.8 }, { x: x + rng.range(-1, 1), y: y - 4 }, { x, y: y + 0.5 }], () => 0.8, rng), pigment: LIME.stain, alpha: rng.range(0.5, 0.9) });
    if (rng.chance(0.55)) dark.push({ poly: strip([0, 0.3, 0.6, 1].map((t) => ({ x: x + t * 5 * (x % 2 > 1 ? 1 : -1) + rng.range(-1.6, 1.6), y: y + 1 + t * (f.lime(x) - y) })), (k) => 1 - k * 0.2, rng), pigment: BRICK.joint, alpha: 0.6 });
  }
  for (const [o0, o1, i0, i1, c] of [[FL, NL, WFL, WNL, LIME.stain], [FR, NR, WFR, WNR, BRICK.deep]] as const) {
    for (let t = rng.range(0.06, 0.12); t < 0.95; t += rng.range(0.1, 0.2)) {
      const o = lerp(o0, o1, t);
      const i = lerp(i0, i1, (o.y - i0.y) / (i1.y - i0.y));
      if (o.y > i0.y) dark.push({ poly: strip([o, lerp(o, i, 0.4), lerp(o, i, 0.66)].map((q) => ({ x: q.x, y: q.y + rng.range(-0.4, 0.4) })), () => 0.9, rng), pigment: c, alpha: rng.range(0.4, 0.8) });
    }
    // the arris between the coping's top and the inner face
    const cut = o0 === FR ? SLUICE_GATE.cut[0]!.y - 3 : Infinity;
    const edge = span(0, 1, 0.05).map((t) => lerp(lerp(o0, i0, 0.5), lerp(o1, i1, 0.62), t)).filter((q) => q.y < cut);
    for (const seg of broken(edge, 2, 6, 1, rng)) dark.push({ poly: strip(seg, () => 1.1, rng), pigment: c, alpha: 0.6 });
    for (const seg of broken(edge.map((q) => ({ x: q.x + Math.sign(o1.x - i1.x) * 1.4, y: q.y })), 2, 5, 2, rng)) lit.push({ poly: strip(seg, () => 1.4, rng), pigment: LIME.lit, alpha: 0.7 });
  }
  const farEdge = span(FL.x + 5, FR.x - 5, 6);
  for (const seg of broken(farEdge.map((x) => ({ x, y: FL.y + 0.8 })), 2, 12, 2, rng)) lit.push({ poly: strip(seg, () => rng.range(0.9, 1.8), rng), pigment: LIME.lit, alpha: rng.range(0.5, 0.9) });
  for (const seg of broken(farEdge.map((x) => ({ x, y: FL.y + 3 })), 3, 14, 1, rng)) dark.push({ poly: strip(seg, () => 0.9, rng), pigment: BRICK.joint, alpha: 0.5 });
  // algae and wet lime just above the water, thick and thin
  for (const [a, b] of [[WFL, WNL], [WFR, WNR]] as const) {
    const out = a === WFL ? -1 : 1;
    const l = span(0, 1, 0.05).map((t) => lerp(a, b, t)).filter((q) => out < 0 || q.y < SLUICE_GATE.cut[0]!.y - 2);
    for (const [d, w, c, al] of [[1.2, 3, STONE.algae, 0.6], [2.8, 2, WET_EARTH, 0.35]] as const) for (const seg of broken(l.map((q) => ({ x: q.x + out * d, y: q.y })), 3, 8, 1, rng)) dark.push({ poly: strip(seg, () => rng.range(0.6, 1.2) * w, rng), pigment: c, alpha: al });
  }
}

/** The palms near enough to lie on the water. */
const MIRRORED_PALMS = [...GROVE_PALMS, ...BIG_PALM_SHAPES].filter((s) => s.top.x < 1160);

/** The water: its depth in one wet layer, what is mirrored on it, then level light. */
function* water(p: Painter, rng: Rng, f: Form): Strokes {
  const b = bounds(BASIN_WATER);
  const box = padRect(b, 5);
  const xs = span(b.x - 6, b.x + b.w + 6, 12);
  const wander = createSimplex2D(rng.fork('wander'));
  fillUnder(p, f.water, DEEPS.under);
  const body: Mark[] = [{ poly: [{ x: b.x - 9, y: b.y - 9 }, { x: b.x + b.w + 9, y: b.y - 9 }, { x: b.x + b.w + 9, y: b.y + b.h + 9 }, { x: b.x - 9, y: b.y + b.h + 9 }], pigment: DEEPS.pale, alpha: 0.72 }];
  // the far water is all mirror; nearer the eye goes down into the green
  for (let k = 0; k < 15; k++) {
    const d = 3 + k * 3.5;
    body.push({ poly: [...xs.map((x) => ({ x, y: WNL.y - d * (1 + 0.45 * wander(x / 120, k * 0.35)) })), { x: b.x + b.w + 9, y: b.y + b.h + 9 }, { x: b.x - 9, y: b.y + b.h + 9 }], pigment: k < 5 ? DEEPS.dark : k < 9 ? DEEPS.deep : DEEPS.green, alpha: k < 5 ? 0.13 : 0.14 });
  }
  // a silted floor and old weed glimpsed near the left wall, where the channel comes in
  for (const [x, y, rx, ry, c, a] of [[590, 616, 58, 10, DEEPS.bed, 0.9], [640, 624, 70, 6, DEEPS.bed, 0.7], [566, 624, 26, 5, DEEPS.bedDark, 0.7], [780, 625, 60, 5, DEEPS.bedDark, 0.5], [990, 624, 54, 5, DEEPS.bed, 0.55], [890, 621, 40, 5, DEEPS.dark, 0.6]] as const) body.push(...patch(x, y, rx, ry, c, a, rng));
  // the flight goes on down under the water, each tread dimmer
  const flight: Mark[] = [];
  for (const s of BASIN_STEPS) if (s.depth > 0) {
    const a = Math.max(0.14, 0.95 - s.depth * 0.24);
    flight.push({ poly: rough(s.tread, rng, 0.6, 4), pigment: DEEPS.dark, alpha: a * 0.9, lift: true }, { poly: rough(s.tread, rng, 0.6, 4), pigment: mix(LIME.warm, DEEPS.pale, 0.55), alpha: a * 0.7 }, { poly: rough(s.riser, rng, 0.4, 4), pigment: DEEPS.dark, alpha: 0.42 - s.depth * 0.09 });
  }
  // what stands beyond lies on it, wet in the same layer: the bluff, then the walls
  const m: Mark[] = [];
  const ROCK = mix(mix(EARTH.body, EARTH.deep, 0.1), DEEPS.sky, 0.14);
  const crest = (x: number) => (x < 1020 ? under(Math.max(312, silhouetteAt(x))) : WATERLINE + 5);
  for (const reach of [1, 0.86, 0.66, 0.4]) {
    const edge = xs.map((x) => ({ x, y: WATERLINE + (crest(x) - WATERLINE) * reach * (1 + 0.16 * wander(x / 34, reach * 9)) }));
    body.push({ poly: [{ x: b.x - 9, y: b.y - 6 }, { x: b.x + b.w + 9, y: b.y - 6 }, ...edge.reverse()], pigment: ROCK, alpha: 0.4 });
  }
  // its gullies and beds: upright passages, darker, none alike
  for (let x = 545; x < 1010; ) {
    const w = rng.range(8, 30);
    if (rng.chance(0.62)) mirrorInto(m, rng, WATERLINE - 1, WATERLINE + rng.range(12, 27), () => [x, x + w], rng.chance(0.5) ? mix(EARTH.deep, DEEPS.dark, 0.4) : mix(EARTH.gold, EARTH.body, 0.5), 0.3);
    x += w * rng.range(0.8, 1.7);
  }
  // the walls hang from the bluff's edge, the two towers deepest, each with its shaded side
  for (const { block: k } of KSAR_SHAPES) {
    if (k.kind === 'curtain' || k.x + k.w < 540) continue;
    const tower = k.kind === 'tower';
    const [y0, y1] = [under(k.base) - (tower ? 9 : 4), under(k.base - k.h - (tower ? 12 : 0))];
    const lean = (y: number) => (tower ? (k.w * 0.09 * (y - y0)) / (y1 - y0) : 0);
    // the horns at a tower's corners: its end parts in two
    const at: Chord = (y) => [k.x + lean(y), k.x + k.w + k.side * 0.6 - lean(y)];
const wall = mix(mix(EARTH.body, EARTH.gold, tower ? 0.4 : 0.2), DEEPS.green, tower ? 0.06 : 0.2);
    // laid in passes that begin at different heights, so no wall starts on a line
    if (tower) for (const [d, a] of [[-5, 0.3], [1, 0.38], [7, 0.5]] as const) mirrorInto(body, rng, y0 + d, under(k.base - k.h), at, wall, a, 5);
    else mirrorInto(body, rng, y0, y1, at, wall, 0.7, 4);
    if (!tower) continue;
    for (const c of [0.5, 0.36, 0.2]) mirrorInto(body, rng, y0 + 14 * c, y1 - 3, (y) => [k.x + lean(y), k.x + k.w * c], mix(EARTH.deep, EARTH.body, 0.35), 0.4, 9);
    for (const [a, c] of [[0, 0.26], [0.74, 1]] as const) mirrorInto(body, rng, under(k.base - k.h) - 1, y1, (y) => [k.x + lean(y) + k.w * a, k.x + k.w * c - lean(y) * c], mix(EARTH.body, DEEPS.green, 0.1), 0.6, 9);
  }
  body.push(...flight);
  yield* layMarks(p, box, body, { ...WET.body, flowScale: 60 }, undefined, f.water);
  // the nearest palms: wavering trunks, and their fronds as thin bowed strokes
  for (const s of MIRRORED_PALMS) {
    const near = 1 - s.far * 0.55;
    const trunk = s.trunk.map((q) => ({ x: q.x, y: under(Math.min(MIRROR_FOOT, q.y)) }));
    const c = mix(REED_DARK, EARTH.dark, 0.35);
    mirrorInto(m, rng, WATERLINE - 1, under(s.top.y), (y) => {
      const up = above(y);
      const i = s.trunk.findIndex((q) => q.y <= up);
      const x = i < 0 ? trunk.at(-1)!.x : trunk[i]!.x;
      return [x - s.width * 0.42, x + s.width * 0.42];
    }, c, 0.5 * near, 9);
    for (const fr of s.fronds) {
      if (rng.chance(0.25)) continue;
      const line = fr.path.filter((_, i) => i % 2 === 0).map((q) => ({ x: q.x, y: under(q.y) + rng.range(-0.5, 0.5) }));
      m.push({ poly: strip(line, (i) => (2.6 - i * 0.22) * (0.6 + near * 0.6), rng), pigment: mix(REED_DARK, DEEPS.dark, 0.35), alpha: 0.34 * near });
    }
  }
  // deep shade under the far wall and along the right one, ragged
  for (const [d, a] of [[6, 0.2], [3.6, 0.3], [2, 0.5]] as const) m.push({ poly: [{ x: b.x, y: b.y - 4 }, { x: b.x + b.w, y: b.y - 4 }, ...xs.slice().reverse().map((x) => ({ x, y: b.y + d * (1 + 0.4 * wander(x / 26, d)) }))], pigment: DEEPS.dark, alpha: a });
  for (const d of [13, 7, 3]) m.push({ poly: rough([WFR, { x: WFR.x + 6, y: WFR.y }, { x: WNR.x + 6, y: WNR.y }, { x: WNR.x - d, y: WNR.y }, { x: WFR.x - d * 0.6, y: WFR.y }], rng, 1), pigment: DEEPS.dark, alpha: 0.2 });
  // small dark ripples, in two drifts
  for (const [cx, cy, rx, ry, n] of [[640, 606, 70, 13, 30], [905, 612, 110, 12, 34]] as const) for (let i = 0; i < n; i++) {
    const [x, y, w] = [cx + rng.gaussian(0, 0.5) * rx, cy + rng.gaussian(0, 0.5) * ry, rng.range(7, 30)];
    m.push({ poly: sliver(x - w / 2, x + w / 2, y, rng.range(0.6, 1.3), rng.range(-0.8, 0.6)), pigment: DEEPS.dark, alpha: rng.range(0.2, 0.42) });
  }
  yield* layMarks(p, box, m, WET.mirror, undefined, f.water);

  yield* surface(p, rng.fork('surface'), f, box);
}
const REED_DARK: Pigment = '#54643f';

/** Light on the water: level breaks through what is mirrored, sky in the gaps, rings from the inlet, a rush or two. */
function* surface(p: Painter, rng: Rng, f: Form, box: Rect): Strokes {
  const light: Mark[] = [];
  const dark: Mark[] = [];
  for (let i = 0; i < 52; i++) {
    const near = rng.next();
    const x = rng.range(box.x, box.x + box.w);
    const y = WATERLINE + 5 + near * 52;
    for (let k = rng.int(1, 5); k > 0; k--) {
      const w = rng.range(8, 62) * (0.7 + 0.5 * near);
      const at = x + rng.gaussian(0, 30);
      light.push({ poly: sliver(at - w / 2, at + w / 2, y + rng.gaussian(0, 2.4), rng.range(0.4, 1.1) * (0.8 + 0.5 * near), rng.range(-0.5, 0.5)), pigment: mix(DEEPS.light, DEEPS.sky, rng.range(0.1, 0.6)), alpha: rng.range(0.2, 0.62) * (1 - 0.35 * near) });
    }
  }
  // the open sky between the towers and past the shoulder, as a soft pale lane
  for (const [x, y, rx, ry] of [[760, 611, 46, 7], [946, 602, 60, 10]] as const) light.push(...patch(x, y, rx, ry, DEEPS.sky, 0.7, rng));
  const to = BASIN_INLET.to;
  for (let k = 0; k < 6; k++) {
    const rx = 12 + k * 15;
    for (let a = -1.25; a < 1.5; ) {
      const len = rng.range(0.25, 0.7);
      const arc = span(a, a + len, 0.12).map((t) => ({ x: to.x - 4 + Math.cos(t) * rx, y: to.y + 1 + Math.sin(t) * rx * 0.17 }));
      if (rng.chance(0.78 - k * 0.08)) (k % 2 ? dark : light).push({ poly: strip(arc, () => 1.2 - k * 0.1, rng), pigment: k % 2 ? DEEPS.deep : DEEPS.light, alpha: 0.75 - k * 0.09 });
      a += len + rng.range(0.05, 0.4);
    }
  }
  for (let i = 0; i < 16; i++) light.push({ poly: blob(to.x - 3 + rng.next() ** 2 * 26, to.y + rng.range(-2, 2.6), rng.range(0.7, 2.4), rng.range(0.4, 0.9), rng, { points: 7, irregularity: 0.35 }), pigment: DEEPS.light, alpha: rng.range(0.5, 0.9) });
  light.unshift(...dark);
  yield* layMarks(p, box, light, WET.light, undefined, f.water);
}

/** The dry steps with their wet foot, the gate's cut, board and posts, and rushes in the silted corner. */
function* fittings(p: Painter, rng: Rng, dark: Mark[], lit: Mark[]): Strokes {
  const body: Mark[] = [];
  const g = SLUICE_GATE;
  for (const s of BASIN_STEPS) {
    if (s.depth > 0) continue;
    const [tread, riser] = [rough(s.tread, rng, 0.5, 4), rough(s.riser, rng, 0.4, 4)];
    fillUnder(p, tread, '#f6ead0');
    fillUnder(p, riser, '#f6ead0');
    const wet = s.depth > -1;
    body.push({ poly: tread, pigment: wet ? LIME.warm : LIME.body, alpha: 0.75 }, { poly: riser, pigment: mix(BRICK.deep, DEEPS.dark, wet ? 0.45 : 0.1), alpha: 0.85 });
    const [a, b, c, d] = s.tread as [Pt, Pt, Pt, Pt];
    body.push(...patch((c.x + d.x) / 2 + 12, d.y + 1, 9, 2, LIME.stain, 0.9, rng));
    if (wet) dark.push({ poly: strip([lerp(d, c, 0), lerp(d, a, 0.4), lerp(d, a, 0.9)].map((q) => ({ x: q.x, y: q.y + 1 })), () => 1.2, rng), pigment: STONE.algae, alpha: 0.6 });
    lit.push({ poly: strip([lerp(c, b, 0.04), lerp(c, b, 0.5), lerp(c, b, 0.95)].map((q) => ({ x: q.x, y: q.y - 0.2 })), () => 1.2, rng), pigment: LIME.lit, alpha: 0.9 });
  }
  // the cut through the coping holds the basin's own green
  fillUnder(p, g.cut, DEEPS.under);
  const [c0, c1, c2, c3] = g.cut as unknown as readonly [Pt, Pt, Pt, Pt];
  body.push({ poly: g.cut, pigment: DEEPS.green, alpha: 0.8 }, { poly: [c0, lerp(c0, c1, 0.45), lerp(c3, c2, 0.45), c3], pigment: DEEPS.dark, alpha: 0.5 });
  dark.push({ poly: strip([c0, lerp(c0, c1, 0.5), c1], () => 1.8, rng), pigment: WET_EARTH, alpha: 0.8 });
  // the board: weathered palm wood, wet below
  fillUnder(p, g.board, '#e4cfa8');
  body.push({ poly: g.board, pigment: STONE.wood, alpha: 0.9 });
  lit.push({ poly: strip([g.board[0]!, lerp(g.board[0]!, g.board[3]!, 0.5), g.board[3]!].map((q) => ({ x: q.x + 0.9, y: q.y })), () => 1, rng), pigment: STONE.woodLit, alpha: 0.95 });
  const [s0, s1, s2, s3] = g.spill as unknown as readonly [Pt, Pt, Pt, Pt];
  fillUnder(p, g.spill, DEEPS.light);
  body.push({ poly: [s0, lerp(s0, s1, 0.5), lerp(s3, s2, 0.5), s3], pigment: DEEPS.green, alpha: 0.7 });
  for (const post of g.posts) {
    const shape = rough(post, rng, 0.45, 3);
    const [a, b, c, d] = post as [Pt, Pt, Pt, Pt];
    fillUnder(p, shape, '#f6ead0');
    body.push({ poly: shape, pigment: LIME.warm, alpha: 0.8 }, { poly: [a, lerp(a, b, 0.4), lerp(d, c, 0.36), d], pigment: BRICK.deep, alpha: 0.5 }, { poly: [lerp(a, d, 0.7), lerp(b, c, 0.66), c, d], pigment: STONE.algae, alpha: 0.4 });
    dark.push({ poly: strip([{ x: a.x - 1, y: d.y - 1 }, { x: (a.x + b.x) / 2, y: d.y + 0.8 }, { x: b.x + 1, y: c.y }], () => 1.4, rng), pigment: WET_EARTH, alpha: 0.75 });
    dark.push({ poly: strip([lerp(a, b, 0.5), lerp(lerp(a, b, 0.5), lerp(d, c, 0.5), 0.5), lerp(d, c, 0.5)].map((q) => ({ x: q.x, y: q.y + 1.2 })), () => 1, rng), pigment: BRICK.joint, alpha: 0.8 });
    lit.push({ poly: strip([a, lerp(a, b, 0.5), b].map((q) => ({ x: q.x, y: q.y + 0.6 })), () => 1.6, rng), pigment: LIME.lit, alpha: 0.95 }, { poly: strip([lerp(b, c, 0.1), lerp(b, c, 0.6)].map((q) => ({ x: q.x - 0.8, y: q.y })), () => 1.2, rng), pigment: LIME.lit, alpha: 0.7 });
  }
  for (const [x, y, h] of [[601, 573, 13], [612, 571, 9], [1032, 571, 8]] as const) rushes({ x, y, h }, rng, dark, lit);
  yield* layMarks(p, padRect(bounds([...g.cut, ...g.posts.flat(), ...BASIN_STEPS.flatMap((s) => s.tread)]), 6), body, { ...DRY.body, opacity: 0.95, edge: 0.2, edgeWidth: 0.7, sharpness: 0.55, granulation: 0.35, flowScale: 8 });
}

// ── the slope at the near left corner ─────────────────────────────────────────────────────

/** Where the middle terrace's wall has come down beside the tank: toe, shoulders and head of the heap. */
const HEAP: readonly Pt[] = [{ x: 497, y: 610 }, { x: 516, y: 613 }, { x: 521, y: 626 }, { x: 516, y: 640 }, { x: 519, y: 654 }, { x: 512, y: 667 }, { x: 494, y: 672 }, { x: 474, y: 667 }, { x: 462, y: 655 }, { x: 470, y: 640 }, { x: 480, y: 627 }, { x: 488, y: 615 }];

/** Earth and broken brick fallen from the wall's end against the tank, stones lying in it, dry grass at its toe. */
export function* paintHeap(p: Painter, rng: Rng, stones: readonly (readonly [number, number, number])[]): Strokes {
  const noise = createSimplex2D(rng);
  const edge = smoothPolygon(closedResample(HEAP.map((q) => ({ ...q })), 4).map((q) => ({ x: q.x + noise(q.x / 9, q.y / 9) * 2.2, y: q.y + noise(q.y / 9 + 20, q.x / 9) * 1.5 })), 1);
  const body: Mark[] = [...patch(474, 664, 30, 9, mix(EARTH.shade, LAND.soilDamp, 0.5), 0.9, rng)];
  // solid at its heart, running out thin over the sand
  const heart = { x: 503, y: 640 };
  for (const k of [1.08, 1, 0.93, 0.86, 0.78, 0.7]) body.push({ poly: edge.map((q) => ({ x: heart.x + (q.x - heart.x) * (q.x > heart.x ? 1 : k) + noise(q.y / 6, k * 9) * 1.6, y: heart.y + (q.y - heart.y) * (q.y < 630 ? 1 : k) + noise(q.x / 6, k * 7) * 1.2 })), pigment: mix(LAND.pise, LAND.sandShade, 0.35 + (k - 0.7) * 1.2), alpha: 0.42 });
  body.push(...patch(480, 650, 16, 17, mix(LAND.piseShade, WET_EARTH, 0.25), 1, rng), ...patch(508, 628, 10, 16, LAND.piseLit, 1.1, rng));
  const at = (u: number, v: number): Pt => ({ x: 506 - v * 22 + (u - 0.5) * (18 + v * 40), y: 613 + v * 55 });
  // it slid in tongues: each with a lit back and a shaded left
  for (let i = 0; i < 30; i++) {
    const [u, v] = [rng.range(0.08, 0.92), rng.range(0.05, 0.92)];
    const q = at(u, v);
    const len = rng.range(8, 20);
    body.push({ poly: strip([q, { x: q.x - len * 0.24, y: q.y + len * 0.5 }, { x: q.x - len * 0.34, y: q.y + len }], () => rng.range(3, 7), rng), pigment: u < 0.42 ? mix(LAND.piseShade, WET_EARTH, 0.3) : rng.chance(0.55) ? LAND.piseLit : LAND.pise, alpha: rng.range(0.25, 0.5) });
  }
  const dark: Mark[] = [];
  const lit: Mark[] = [];
  for (let i = 0; i < 76; i++) {
    const v = rng.next() ** 0.6;
    clod(at(rng.range(-0.08, 1), v * 1.06), 0.6 + 3.2 * rng.next() ** 4, rng, dark, lit, mix(EARTH.shade, LAND.soilDark, 0.55), rng.chance(0.4) ? LAND.piseLit : LAND.pise);
  }
  // bricks that came down whole
  for (const [x, y, w, a] of [[494, 624, 7, 0.5], [476, 655, 8, -0.3], [503, 641, 6, 0.15], [486, 664, 6.5, 0.35]] as const) {
    const [c, s] = [Math.cos(a), Math.sin(a) * 0.7];
    const box = (h0: number, h1: number): Pt[] => [{ x: x - w * c * 0.5, y: y - w * s * 0.5 - h0 }, { x: x + w * c * 0.5, y: y + w * s * 0.5 - h0 }, { x: x + w * c * 0.5, y: y + w * s * 0.5 - h1 }, { x: x - w * c * 0.5, y: y - w * s * 0.5 - h1 }];
    dark.push({ poly: blob(x - 1, y + 0.6, w * 0.7, 1.6, rng, { points: 9 }), pigment: WET_EARTH, alpha: 0.7 });
    lit.push({ poly: rough(box(0, 2.6), rng, 0.4, 2), pigment: BRICK.deep, alpha: 0.95 }, { poly: rough(box(2.4, 4), rng, 0.3, 2).map((q) => ({ x: q.x + 1.2, y: q.y })), pigment: BRICK.lit, alpha: 0.95 });
  }
  for (const [x, y, w] of stones) boulder({ x, y }, w, rng, dark, lit);
  for (const [x, y, h] of [[470, 662, 12], [481, 671, 9], [517, 668, 10]] as const) for (let i = 0; i < 9; i++) {
    const u = rng.gaussian(0, 0.5);
    lit.push({ poly: tick({ x: x + u * 3, y }, { x: x + u * h * 0.9, y: y - h * rng.range(0.5, 1) }, 0.9, -u * 0.2), pigment: rng.pick([LAND.straw, LAND.strawDark, '#8f8c56']), alpha: 0.85 });
  }
  const area = padRect(bounds(HEAP), 16);
  yield* layMarks(p, area, body, { ...DRY.body, opacity: 0.98, sharpness: 0.2, edge: 0.04, flowScale: 12, blend: 'source-over' });
  yield* layMarks(p, area, dark, { ...DRY.dark, dry: 0.12 });
  yield* layMarks(p, area, lit, { ...DRY.lit, dry: 0.1, sharpness: 0.5 });
}

const FIELD_STONE: readonly Pigment[] = ['#c3ab8f', '#b39c8c', '#cdb594', '#a99a90'];

/** A field stone half sunk in the ground, `w` wide at (x, y): cut planes, a lit top, a shaded left, dust at its foot. */
export function boulder(at: Pt, w: number, rng: Rng, dark: Mark[], lit: Mark[]): void {
  const h = w * 0.56;
  const tone = jitter(rng.pick(FIELD_STONE), rng, 0.03);
  const lean = rng.range(-0.16, 0.16);
  const k = [[-0.5, 0], [-0.47, -0.42], [-0.28, -0.84], [0.02, -1], [0.3, -0.86], [0.47, -0.4], [0.5, 0.02], [0.2, 0.1], [-0.2, 0.11]].map(([u, v]) => ({ x: at.x + (u! - lean * v! + rng.range(-0.06, 0.06)) * w, y: at.y + (v! * (1 + lean * 0.5) + rng.range(-0.07, 0.07)) * h }));
  const ridge = [k[2]!, { x: at.x - w * 0.06, y: at.y - h * 0.58 }, { x: at.x + w * 0.2, y: at.y - h * 0.5 }, k[5]!];
  dark.push({ poly: blob(at.x - w * 0.16, at.y + h * 0.05, w * 0.62, h * 0.2, rng, { points: 12, irregularity: 0.2 }), pigment: mix(EARTH.shade, LAND.soilDark, 0.45), alpha: 0.65 });
  lit.push({ poly: smoothPolygon(rough(k, rng, w * 0.025, Math.max(1.5, w * 0.12)), 1), pigment: tone, alpha: 1 });
  lit.push({ poly: [...ridge, k[6]!, k[7]!, k[8]!, k[0]!, k[1]!], pigment: mix(tone, EARTH.shade, 0.45), alpha: 0.62 });
  lit.push({ poly: [k[0]!, k[1]!, k[2]!, ridge[1]!, { x: at.x - w * 0.14, y: at.y + h * 0.08 }, k[8]!], pigment: mix(tone, LAND.soilDark, 0.55), alpha: 0.5 });
  lit.push({ poly: [{ x: at.x - w * 0.18, y: at.y - h * 0.86 }, k[3]!, k[4]!, { x: at.x + w * 0.34, y: at.y - h * 0.62 }, { x: at.x + w * 0.04, y: at.y - h * 0.7 }], pigment: lighten(tone, 0.6), alpha: 0.8 });
  lit.push({ poly: blob(at.x + w * 0.02, at.y + h * 0.08, w * 0.5, h * 0.09, rng, { points: 12, irregularity: 0.4 }), pigment: LAND.sandShade, alpha: 0.6 });
}
