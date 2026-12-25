/**
 * The Japanese garden's boulders (AJ4): set stones with a lit top, faces turning from the sun, beds
 * or splits, lichen, and moss creeping up from a buried or wet foot. Lit from the upper left.
 * docs/systems/scene.md › Boulders.
 */
import { createRng, type Rng } from '../core/rng';
import { PIGMENTS, bounds, createPainter, createSimplex2D, makeCanvas, mix, pointInPolygon, type DryOptions, type Painter, type Pigment, type Quality } from '../paint';
import { cutTo } from '../paint/cut';
import type { Pt } from '../render/viewport';
import { boulderForm, cutBoulder, type BoulderCut, type BoulderForm } from './boulder-forms';
import type { Rock } from './geometry';
import { atmos, type Strokes } from './paint-land';
import { band, fillUnder } from './pavilion-kit';
import { rockBox } from './sprite-boxes';
import type { Sprite } from './sprites';

const STONE = {
  /** weathered granite: warm grey, violet in shade */
  granite: { paper: '#f7f1e4', body: '#c9c2b4', shade: '#8b8784', deep: '#4d4a4c', stain: '#bf9f74', speck: '#fbf6ea' },
  /** blue-green schist: cooler, darker along its beds */
  schist: { paper: '#e4e7db', body: '#a9b2a5', shade: '#7d8a87', deep: '#48524f', stain: '#a89d74', speck: '#f4f6ea' },
} satisfies Record<BoulderForm['stone'], Record<string, Pigment>>;
type StoneTones = (typeof STONE)['granite'];
const MOSS: readonly Pigment[] = ['#55644a', '#6a7b52', '#84935a', '#9fa866', '#bbbf7d'];
const LICHEN = { pale: '#dfe4cf', grey: '#b9c4b0', gold: '#cfb878' } satisfies Record<string, Pigment>;
const WET: Pigment = '#66736c';

const BODY_DRY: DryOptions = { opacity: 0.95, edge: 0.22, edgeWidth: 1.2, sharpness: 0.45, centreLift: 0.05, granulation: 0.34, granules: 0.07, flow: 0.45, flowScale: 16, darken: 0.25 };
const LINE_DRY: DryOptions = { opacity: 0.9, edge: 0.2, edgeWidth: 0.7, sharpness: 0.75, centreLift: 0, granulation: 0.35, flow: 0.4, flowScale: 9 };
const LIT_DRY: DryOptions = { opacity: 0.9, edge: 0.08, edgeWidth: 0.8, sharpness: 0.55, centreLift: 0, granulation: 0.3, flow: 0.45, flowScale: 10, darken: 0, blend: 'source-over' };
const MOSS_DRY: DryOptions = { opacity: 0.97, edge: 0.25, edgeWidth: 0.8, sharpness: 0.45, centreLift: 0.04, granulation: 0.3, granules: 0.06, flow: 0.3, flowScale: 12, darken: 0.25, blend: 'source-over' };
const GROUND_DRY: DryOptions = { opacity: 0.8, edge: 0.05, edgeWidth: 2, sharpness: 0.2, centreLift: 0, granulation: 0.35, flow: 0.4, flowScale: 18 };

interface Wash {
  poly: readonly Pt[];
  pigment: Pigment;
  alpha: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Marks of several pigments wet in one layer (cut to `clip`), dried once. */
function* wet(p: Painter, marks: readonly Wash[], dry: DryOptions, clip?: readonly Pt[]): Strokes {
  if (!marks.length) return;
  const b = bounds(clip ?? marks.flatMap((m) => m.poly));
  const L = p.layer({ x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 });
  for (const [i, m] of marks.entries()) {
    L.fill(m.poly, m.pigment, m.alpha);
    if (i % 200 !== 199) continue;
    L.flush();
    yield;
  }
  if (clip) cutTo(L, clip);
  L.flush();
  yield;
  yield* L.dryParts(dry);
  yield;
}

/** The strip between two lines over x0..x1. */
const strip = (x0: number, x1: number, top: (x: number) => number, low: (x: number) => number): Pt[] => band(x0, x1, top, low, 2);

/** A short brush dab. */
function dab(x: number, y: number, rx: number, ry: number, turn: number, n = 7): Pt[] {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const [u, v] = [Math.cos(a) * rx, Math.sin(a) * ry];
    return { x: x + u * c - v * s, y: y + u * s + v * c };
  });
}

/** A crack along `path`: `w` wide where it opens, closing to nothing at its end. */
function crack(path: readonly Pt[], w: number, rng: Rng): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  path.forEach((q, i) => {
    const hw = (w / 2) * (1 - (i / (path.length - 1)) * 0.8) * rng.range(0.6, 1.25);
    left.push({ x: q.x - hw, y: q.y });
    right.push({ x: q.x + hw * 0.8, y: q.y + 0.2 });
  });
  return [...left, ...right.reverse()];
}

/** Another garden's stones, painted the same way: their form, pigments and seed name. */
export interface BoulderLook {
  form: BoulderForm;
  stone: StoneTones;
  /** dark to light, as many as `MOSS` */
  moss: readonly Pigment[];
  key: string;
}

interface Work {
  stone: StoneTones;
  moss: readonly Pigment[];
  r: Rock;
  form: BoulderForm;
  cut: BoulderCut;
  rng: Rng;
  noise: (x: number, y: number) => number;
  /** 1 on a full-size near boulder, less on a small one: how large its marks are */
  k: number;
  /** pigment pushed back by distance */
  tone: (c: Pigment) => Pigment;
  /** 0 on the bank, 1 where the foot stands in the pond */
  wetAt: (x: number) => number;
}

/** The faces and the top: each its own tone, the shade gathering toward the ground. */
function bodyMarks({ stone: s, form, cut, rng, noise, tone, k }: Work): Wash[] {
  const out: Wash[] = [{ poly: cut.shape, pigment: tone(s.body), alpha: 0.42 }];
  const edges = [[-1.05, -1.05] as const, ...form.arris, [1.05, 1.05] as const];
  for (const [i, dark] of form.tones.entries()) {
    const [a, b] = [edges[i]!, edges[i + 1]!];
    for (let pass = 0; pass < 3; pass++) {
      const push = pass * 1.6 * k;
      const wob = (q: number, amp: number) => noise(q / 5 + pass * 9, i * 7) * amp * k;
      const [ax, bx] = [cut.at(a[0]) + push * 0.5, cut.at(b[0]) - push * 0.2];
      const [al, bl] = [cut.at(a[1]) + push * 0.5, cut.at(b[1]) - push * 0.2];
      const n = 9;
      const poly: Pt[] = [];
      for (let q = 0; q <= n; q++) {
        const x = ax + ((bx - ax) * q) / n;
        poly.push({ x, y: cut.lip(x) + push + wob(x, 0.9) });
      }
      const side = (from: number, to: number, down: boolean) => {
        for (let q = 1; q < 7; q++) {
          const t = down ? q / 7 : 1 - q / 7;
          const x = from + (to - from) * t;
          poly.push({ x: x + wob(t * 40, 1.6), y: cut.lip(from) + (cut.ground(to) + 3 - cut.lip(from)) * t });
        }
      };
      side(bx, bl, true);
      poly.push({ x: bl, y: cut.ground(bl) + 3 }, { x: al, y: cut.ground(al) + 3 });
      side(ax, al, false);
      out.push({ poly, pigment: tone(mix(s.shade, s.deep, Math.max(0, dark - 0.45) * 0.7)), alpha: 0.05 + 0.42 * dark ** 1.4 });
    }
  }
  // the ground's shade climbing the faces
  for (let q = 1; q <= 7; q++) {
    out.push({ poly: strip(cut.x0 - 2, cut.x1 + 2, (x) => cut.ground(x) - (cut.ground(x) - cut.lip(x)) * (0.08 + 0.085 * q) + noise(x / 9, q) * 1.6 * k, (x) => cut.ground(x) + 3), pigment: tone(s.deep), alpha: 0.055 });
  }
  // the top turning away on the right, and passages of other pigment dropped in wet
  for (let q = 0; q < 4; q++) out.push({ poly: strip(cut.at(0.25 + q * 0.14), cut.x1 + 2, (x) => cut.crown(x) - 2, (x) => cut.lip(x) + 1), pigment: tone(s.shade), alpha: 0.09 });
  for (let i = 0; i < 5; i++) {
    const [x, w] = [cut.at(rng.range(-0.8, 0.8)), rng.range(5, 13) * k];
    const y = cut.crown(x) + (cut.ground(x) - cut.crown(x)) * rng.range(0.1, 0.85);
    const pigment = tone(i < 2 ? s.stain : i < 4 ? s.shade : PIGMENTS.shadow);
    for (let q = 1; q <= 4; q++) out.push({ poly: dab(x + rng.range(-1, 1), y, (w * q) / 4, (w * q * 0.5) / 4, rng.range(-0.3, 0.3), 12), pigment, alpha: 0.08 });
  }
  return out;
}

/** The dark line work: splits, beds, pits, the undercut of the lip, the wet foot and the recess at the ground. */
function lineMarks({ stone: s, r, form, cut, rng, noise, tone, k, wetAt }: Work): Wash[] {
  const deep = tone(s.deep);
  const out: Wash[] = [];
  for (const [u0, u1] of form.splits) {
    const [xa, xb] = [cut.at(u0), cut.at(u1)];
    const n = 11;
    const path = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const x = xa + (xb - xa) * t + noise(t * 4, u0 * 9) * 2.4 * k * Math.sin(Math.PI * t);
      return { x, y: cut.crown(xa) - 1 + (cut.ground(xb) - cut.crown(xa)) * 0.94 * t };
    });
    out.push({ poly: crack(path, 1.4 * k, rng), pigment: deep, alpha: 0.85 });
    out.push({ poly: [...path.map((q) => ({ x: q.x, y: q.y })), ...path.slice().reverse().map((q, i) => ({ x: q.x + (3.5 + 3 * noise(i, 3)) * k, y: q.y + 1 }))], pigment: tone(s.shade), alpha: 0.28 });
  }
  // under the lip, broken
  for (let x = cut.x0 + 2; x < cut.x1 - 3; ) {
    const len = rng.range(7, 22) * k;
    const e = Math.min(cut.x1 - 2, x + len);
    if (rng.chance(0.72)) out.push({ poly: strip(x, e, (q) => cut.lip(q) + 0.3 + noise(q / 6, 2) * 0.7, (q) => cut.lip(q) + 0.5 + Math.sin(((q - x) / (e - x)) * Math.PI) * rng.range(1.2, 2.6) * k), pigment: deep, alpha: 0.3 });
    x = e + rng.range(1, 6) * k;
  }
  if (form.stone === 'schist') {
    const mid = (cut.x0 + cut.x1) / 2;
    const gap = Math.max(3.4, r.h * 0.085);
    for (let y = r.y - r.h * 1.1; y < r.y + r.h * 0.2; y += gap * rng.range(0.6, 1.5)) {
      const bed = (x: number) => y + form.dip * (x - mid) + noise(x / 26, y) * 1.4 * k;
      for (let x = cut.x0 + rng.range(0, 10); x < cut.x1; ) {
        const e = Math.min(cut.x1, x + rng.range(8, 44) * k);
        const m = (x + e) / 2;
        const onTop = bed(m) < cut.lip(m);
        if (rng.chance(onTop ? 0.35 : 0.75)) {
          const w = rng.range(0.6, 1.4) * (onTop ? 0.6 : 1) * Math.max(0.7, k);
          out.push({ poly: strip(x, e, bed, (q) => bed(q) + w * Math.sin(((q - x) / (e - x)) * Math.PI) + 0.15), pigment: deep, alpha: onTop ? 0.24 : 0.46 });
          if (rng.chance(0.55)) out.push({ poly: strip(x, e, bed, (q) => bed(q) + gap * 0.6 * Math.sin(((q - x) / (e - x)) * Math.PI)), pigment: tone(s.shade), alpha: 0.2 });
        }
        x = e + rng.range(2, 14) * k;
      }
    }
  } else {
    // mica and pits, in drifts
    for (let i = 0; i < r.w * 1.3; i++) {
      const x = rng.range(cut.x0, cut.x1);
      const y = rng.range(cut.crown(x) + 1, cut.ground(x));
      if (noise(x / 13, y / 9) < rng.range(-0.3, 0.5)) continue;
      const q = rng.range(0.25, 0.6) * Math.max(0.75, k);
      out.push({ poly: dab(x, y, q * 1.3, q * 0.8, rng.range(-0.6, 0.6), 6), pigment: deep, alpha: rng.range(0.25, 0.6) });
    }
    // a sheeting joint or two, following the lip some way down the faces
    for (let i = 0; i < Math.round(r.w / 70); i++) {
      const [x, down] = [cut.at(rng.range(-0.9, 0.3)), rng.range(0.25, 0.7)];
      const e = Math.min(cut.x1 - 2, x + rng.range(0.2, 0.5) * r.w);
      const y = (q: number) => cut.lip(q) + (cut.ground(q) - cut.lip(q)) * down + noise(q / 24, i * 7) * 1.8 * k;
      out.push({ poly: strip(x, e, y, (q) => y(q) + 1.1 * k * Math.sin(((q - x) / (e - x)) * Math.PI) + 0.1), pigment: deep, alpha: 0.45 });
      out.push({ poly: strip(x, e, y, (q) => y(q) + 4 * k * Math.sin(((q - x) / (e - x)) * Math.PI) + 0.1), pigment: tone(s.shade), alpha: 0.25 });
    }
  }
  // the wet foot: a dark tide with a soft top, and the shut line where stone meets ground
  const tide = (x: number, q: number) => cut.ground(x) - wetAt(x) * r.h * (0.24 - q * 0.03) - noise(x / (6 + q * 3), 5 + q * 4) * 2.4 * k * wetAt(x);
  for (let q = 0; q < 7; q++) out.push({ poly: strip(cut.x0 - 1, cut.x1 + 1, (x) => tide(x, q), (x) => cut.ground(x) + 2), pigment: tone(WET), alpha: 0.11 });
  out.push({ poly: strip(cut.x0 - 1, cut.x1 + 1, (x) => cut.ground(x) - (1.4 + noise(x / 7, 8)) * k, (x) => cut.ground(x) + 2), pigment: deep, alpha: 0.55 });
  return out;
}

/** Light left on the stone: the lip and the crown's sunny rim, chips under the lip, grains, lichen. */
function litMarks({ stone: s, r, form, cut, rng, noise, tone, k, wetAt }: Work): Wash[] {
  const paper = tone(s.speck);
  const out: Wash[] = [];
  const last = cut.at(form.arris.at(-1)?.[0] ?? 0.4);
  for (let x = cut.x0 + 3; x < last; ) {
    const e = Math.min(last, x + rng.range(6, 24) * k);
    if (rng.chance(0.6)) out.push({ poly: strip(x, e, (q) => cut.lip(q) - 1.7 * k * Math.sin(((q - x) / (e - x)) * Math.PI) + noise(q / 5, 1) * 0.4, (q) => cut.lip(q) + 0.2), pigment: paper, alpha: 0.5 });
    x = e + rng.range(2, 12) * k;
  }
  for (let i = 0; i < 3; i++) {
    const x = cut.at(rng.range(-0.8, 0.3));
    const y = cut.lip(x) + 1;
    const w = rng.range(5, 11) * k;
    out.push({ poly: [{ x: x - w * 0.6, y }, { x: x + w * 0.7, y: cut.lip(x + w * 0.7) + 1 }, { x: x + w * rng.range(-0.2, 0.3), y: y + w * rng.range(0.45, 0.8) }], pigment: paper, alpha: 0.34 });
  }
  if (form.stone === 'granite') {
    for (let i = 0; i < r.w * 0.5; i++) {
      const x = rng.range(cut.x0, cut.x1);
      const q = rng.range(0.35, 0.85) * Math.max(0.75, k);
      out.push({ poly: dab(x, rng.range(cut.crown(x) + 1, cut.ground(x) - 2), q * 1.3, q * 0.8, rng.range(-0.6, 0.6), 6), pigment: paper, alpha: rng.range(0.2, 0.45) });
    }
  }
  // lichen: rosettes of small scales, mostly on the top
  for (let i = 0; i < 3 + r.w / 22; i++) {
    const x = cut.at(rng.range(-0.85, 0.7));
    const y = cut.crown(x) + (cut.ground(x) - cut.crown(x)) * rng.next() ** 1.4 * 0.75 + 2;
    const w = rng.range(2.2, 6) * k;
    // none where the tide wets the stone
    if (wetAt(x) > 0.2 && y > cut.lip(x)) continue;
    const pigment = tone(rng.chance(0.14) ? LICHEN.gold : rng.chance(0.6) ? LICHEN.pale : LICHEN.grey);
    for (let q = 0; q < 12; q++) {
      const [a, d] = [rng.range(0, Math.PI * 2), Math.sqrt(rng.next())];
      out.push({ poly: dab(x + Math.cos(a) * d * w * 1.3, y + Math.sin(a) * d * w * 0.7, w * rng.range(0.16, 0.36), w * rng.range(0.1, 0.22), rng.range(-0.4, 0.4), 8), pigment, alpha: rng.range(0.35, 0.7) });
    }
  }
  return out;
}

/** Moss as short dabs, dark to light: climbing from the foot, gathered on the top, thinning into bare stone. */
function mossMarks({ stone, moss, r, form, cut, rng, noise, tone, k, wetAt }: Work): Wash[] {
  const found: (Wash & { light: number })[] = [];
  const put = (x: number, y: number, light: number) => {
    const q = rng.range(0.45, 1.05) * Math.max(0.8, k);
    const lit = light + rng.range(-0.16, 0.16) + noise(x / 9, y / 6) * 0.2;
    const i = Math.max(0, Math.min(moss.length - 1, Math.floor(lit * moss.length)));
    found.push({ poly: dab(x, y, q * 1.25, q * 0.72, rng.range(-0.5, 0.5)), pigment: tone(moss[i]!), alpha: 0.8, light: lit });
  };
  const [w0, w1] = [cut.x0 - r.w * 0.02, cut.x1 + r.w * 0.02];
  const n = Math.round(r.w * 15);
  for (let i = 0; i < n; i++) {
    const x = rng.range(w0, w1);
    const u = clamp01((x - cut.x0) / (cut.x1 - cut.x0));
    const dry = 1 - wetAt(x);
    if (rng.next() > dry - 0.35 * (noise(x / 10, 61) > 0.2 ? 0 : 1 - dry)) continue;
    const climb = 0.13 + form.creep[0] * smooth(0.45, 0, u) + form.creep[1] * smooth(0.55, 1, u);
    const inside = Math.min(cut.x1 - 1, Math.max(cut.x0 + 1, x));
    const g = cut.ground(inside);
    const tall = (g - cut.crown(inside)) * climb * (0.3 + 0.7 * dry) * (1 + 0.5 * noise(x / 11, 21));
    const v = rng.next() ** 1.5;
    const y = g + r.h * 0.055 - v * (tall + r.h * 0.055);
    if (y < cut.crown(inside) + 1 || (x !== inside && y < g - r.h * 0.05)) continue;
    // thinner as it climbs, in drifts
    if (v > 0.35 && noise(x / 8, y / 6) < (v - 0.5) * 1.3) continue;
    put(x, y, 0.3 + 0.42 * v - 0.34 * u + 0.1);
  }
  if (form.cap) {
    const [u0, u1, thick] = form.cap;
    const [xa, xb] = [cut.at(u0), cut.at(u1)];
    for (let i = 0; i < (xb - xa) * 24 * thick; i++) {
      const x = rng.range(xa - 4 * k, xb + 4 * k);
      const drift = x + noise(x / 9, 51) * 5 * k;
      const swell = Math.sin(clamp01((drift - xa) / (xb - xa)) * Math.PI) ** 0.75;
      if (rng.next() > swell * 1.6 + 0.1 * noise(x / 4, 41)) continue;
      const v = rng.next() ** 1.3;
      const y = cut.crown(x) - 1.3 * k * swell + v * (cut.lip(x) - cut.crown(x)) * 1.25 * thick * swell * (1 + 0.6 * noise(x / 7, 33));
      // on the stone, not hanging in the air beside a steep end
      if (noise(x / 9, y / 5) < v * 1.3 - 0.9 || !pointInPolygon({ x, y: y + 2.4 * k }, cut.shape)) continue;
      put(x, y, 0.92 - 0.45 * v - 0.22 * clamp01((x - cut.x0) / (cut.x1 - cut.x0)));
    }
  }
  // a soft cushion under the dabs, so that they hold together
  const under = found.filter((_, i) => i % 5 === 0).map((m) => {
    const c = bounds(m.poly);
    return { poly: dab(c.x + c.w / 2, c.y + c.h / 2, 2.3 * k, 1.2 * k, 0, 9), pigment: tone(moss[1]!), alpha: 0.24 };
  });
  // the line where stone meets ground or water, over the clipped edge of the washes
  const seam = strip(cut.x0 + 1, cut.x1 - 1, (x) => cut.ground(x) - 0.9 * k, (x) => cut.ground(x) + (0.5 + 0.5 * noise(x / 6, 71)) * k);
  return [{ poly: seam, pigment: tone(mix(stone.deep, moss[0]!, 0.4)), alpha: 0.7 }, ...under, ...found.sort((a, b) => a.light - b.light)];
}

/** The stone's weight on the ground: a shade under its foot, longer on the side away from the sun. */
function groundMarks({ r, cut, noise }: Work): Wash[] {
  const pigment = mix(PIGMENTS.olive, PIGMENTS.shadow, 0.55);
  return Array.from({ length: 8 }, (_, q) => {
    const d = (q + 1) / 8;
    const [x0, x1] = [cut.x0 + r.w * (0.05 - 0.07 * d), cut.x1 - r.w * (0.06 - 0.07 * d)];
    const g = (x: number) => cut.ground(Math.max(cut.x0 + 1, Math.min(cut.x1 - 1, x)));
    return {
      poly: strip(x0, x1, (x) => g(x) - r.h * 0.1, (x) => g(x) + r.h * (0.03 + 0.13 * d) * Math.sin(clamp01((x - x0) / (x1 - x0)) * Math.PI) ** 0.5 + noise(x / 9, q) * d * 1.4),
      pigment,
      alpha: 0.13,
    };
  });
}

/**
 * One boulder on its own transparent canvas (its box, depth and `rockOutline` are the scene's). A
 * generator that pauses after each batch of marks and inside each drying pass (ADR 0226).
 */
export function* paintBoulder(r: Rock, seed: number, scale: number, quality: Quality = 'normal', look?: BoulderLook): Generator<void, Sprite, undefined> {
  const box = rockBox(r);
  const key = `${seed}:${r.id}:${look?.key ?? 'boulder'}`;
  const canvas = makeCanvas(box.w * scale, box.h * scale);
  const p = createPainter(canvas, { seed: key, quality });
  p.ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  const rng = createRng(key);
  const form = look?.form ?? boulderForm(r);
  const cut = cutBoulder(r, seed, form);
  const far = clamp01((620 - r.y) / 200) * 0.42;
  const across = (x: number) => ((x - cut.x0) / (cut.x1 - cut.x0)) * 2 - 1;
  // a wet foot that reaches the stone's end is wet past it too
  const [w0, w1] = (form.wet ?? [9, 9]).map((u) => (Math.abs(u) === 1 ? u * 2 : u)) as [number, number];
  const work: Work = {
    stone: look?.stone ?? STONE[form.stone],
    moss: look?.moss ?? MOSS,
    r,
    form,
    cut,
    rng,
    noise: createSimplex2D(rng.fork('grain')),
    k: Math.max(0.5, Math.min(1.1, r.w / 130)),
    tone: (c) => atmos(c, far),
    wetAt: (x) => smooth(w0 - 0.12, w0 + 0.1, across(x)) * smooth(w1 + 0.12, w1 - 0.1, across(x)),
  };
  yield* wet(p, groundMarks({ ...work, rng: rng.fork('ground') }), GROUND_DRY);
  fillUnder(p, cut.shape, work.tone(work.stone.paper));
  yield;
  yield* wet(p, bodyMarks({ ...work, rng: rng.fork('body') }), BODY_DRY, cut.shape);
  yield* wet(p, lineMarks({ ...work, rng: rng.fork('lines') }), LINE_DRY, cut.shape);
  yield* wet(p, litMarks({ ...work, rng: rng.fork('lit') }), LIT_DRY, cut.shape);
  yield* wet(p, mossMarks({ ...work, rng: rng.fork('moss') }), MOSS_DRY);
  // a tuft or two at the dry side of the foot
  const tufts = rng.fork('tufts');
  for (let i = tufts.int(0, 2); i > 0; i--) {
    const u = tufts.pick([-1, 1]) * tufts.range(0.5, 0.92);
    const x = cut.at(u);
    if (work.wetAt(x) > 0.3) continue;
    p.grassTuft({ x, y: cut.ground(x) + 2 }, { rng: tufts, height: Math.max(9, r.h * tufts.range(0.22, 0.34)), blades: tufts.int(5, 8), opacity: 0.7, pigments: [PIGMENTS.sap, PIGMENTS.sage, mix(PIGMENTS.sage, PIGMENTS.olive, 0.4)] });
    yield;
  }
  return { id: r.id, box, depth: r.y, canvas };
}
