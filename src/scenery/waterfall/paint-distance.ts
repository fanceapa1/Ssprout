/**
 * The waterfall garden's distance, right of the buttress (PV2): two forested ridges paling into mist,
 * then stands of cedar at the edge of the far meadow. Paler than anything planted; on white, in parts.
 * docs/systems/scenery.md › Waterfall › Painting › The distance.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, blob, createSimplex2D, mix, type DryOptions, type Painter, type Pigment, type WetLayer } from '../../paint';
import { cutTo } from '../../paint/cut';
import type { Pt } from '../../render/viewport';
import { atmos, type Strokes } from '../../scene/paint-land';
import { THICKETS } from './land-forms';
import { BUTTRESS_END, skylineAt } from './layout';
import { band } from './rock-marks';
import { smooth } from './water-form';

const FAR: Pigment = atmos(mix(PIGMENTS.bellflower, PIGMENTS.stoneDark, 0.5), 0.3);
const FAR_SHADE: Pigment = atmos(mix(PIGMENTS.bellflower, PIGMENTS.indigo, 0.3), 0.35);
const MID: Pigment = atmos(mix(PIGMENTS.celadonDeep, PIGMENTS.stoneDark, 0.4), 0.3);
const MID_SHADE: Pigment = atmos(mix(PIGMENTS.celadonDeep, PIGMENTS.indigo, 0.35), 0.25);
const CEDAR: Pigment = atmos(mix(mix(PIGMENTS.olive, PIGMENTS.celadonDeep, 0.55), PIGMENTS.indigo, 0.14), 0.3);
const CEDAR_LIT: Pigment = atmos(mix(PIGMENTS.sage, PIGMENTS.celadonMid, 0.3), 0.3);

const DARK: Pigment = mix(mix(PIGMENTS.olive, PIGMENTS.celadonDeep, 0.35), PIGMENTS.indigo, 0.1);
const MIDDLE: Pigment = mix(PIGMENTS.sage, PIGMENTS.celadonDeep, 0.2);

const SOFT: DryOptions = { opacity: 0.8, edge: 0.12, edgeWidth: 1.4, sharpness: 0.3, centreLift: 0.03, granulation: 0.34, granules: 0.05, flow: 0.45, flowScale: 50 };

/** A stand of cedars: where it grows and how tall its trees are. Low behind the far slots. */
export const STANDS: readonly { x0: number; x1: number; y: number; h: number }[] = [
  { x0: 1046, x1: 1124, y: 446, h: 34 },
  { x0: 1132, x1: 1206, y: 440, h: 19 },
  { x0: 1214, x1: 1290, y: 442, h: 29 },
  { x0: 1296, x1: 1382, y: 436, h: 15 },
  { x0: 1392, x1: 1500, y: 442, h: 32 },
  { x0: 1494, x1: 1610, y: 446, h: 40 },
];

/** Mist: how much of a wash is left at `d` (0 at the crest, 1 at the foot), as strips each a little deeper. */
function slope(L: WetLayer, crest: (x: number) => number, depth: number, pigment: Pigment, alpha: number, n = 9): void {
  for (let q = 0; q < n; q++) {
    const t = (q + 1) / n;
    L.fill(band(1000, 1620, crest, (x) => crest(x) + depth * t, 5), pigment, alpha / n * 1.6);
  }
}

/** One conifer: a dark spire of drooping tiers, its right side lit, its foot lost in the mist. */
function cedar(L: WetLayer, x: number, y: number, h: number, rng: Rng, alpha: number): void {
  const half = h * rng.range(0.16, 0.27);
  const tiers = Math.max(4, Math.round(h / 4));
  const lean = rng.range(-0.02, 0.02) * h;
  const side = (s: number): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i <= tiers; i++) {
      const t = i / tiers;
      const w = half * t ** 0.8 * rng.range(0.75, 1.2);
      const at = { x: x + lean * (1 - t), y: y - h + h * t * 0.92 };
      out.push({ x: at.x + s * w * 0.55, y: at.y }, { x: at.x + s * w, y: at.y + (h / tiers) * 0.55 });
    }
    return out;
  };
  const [l, r] = [side(-1), side(1)];
  L.fill([{ x: x + lean, y: y - h * 1.03 }, ...r, ...l.slice().reverse()], CEDAR, alpha);
  // only the upper part stays dark
  L.fill([{ x: x + lean, y: y - h }, ...r.slice(0, tiers), ...l.slice(0, tiers).reverse()], CEDAR, alpha * 0.6);
  for (let i = 1; i < tiers; i++) {
    const t = i / tiers;
    const w = half * t ** 0.8;
    const cy = y - h + h * t * 0.92;
    L.fill([{ x: x + w * 0.15, y: cy }, { x: x + w * 0.9, y: cy + h * 0.045 }, { x: x + w * 0.35, y: cy + h * 0.05 }], CEDAR_LIT, alpha * 0.5);
  }
}

export function* paintDistance(p: Painter, rng: Rng): Strokes {
  const area = { x: 1000, y: 330, w: 620, h: 170 };
  const noise = createSimplex2D(rng.fork('ridge'));
  const L = p.layer(area);
  // the far ridge, along the skyline: spurs run down from its crest, one side of each in shade
  // the skyline with its corners worn round
  const far = (x: number) => [-24, -12, 0, 12, 24].reduce((a, d) => a + skylineAt(Math.max(1012, x + d)), 0) / 5 - 0.6 + 0.9 * noise(x / 17, 12);
  slope(L, far, 64, FAR, 0.62);
  for (let x = 1010; x < 1620; ) {
    const w = rng.range(12, 40);
    const [run, reach] = [rng.range(-26, 14), rng.range(16, 40)];
    for (let q = 1; q <= 4; q++) L.fill([{ x, y: far(x) + 1 }, { x: x + w * 0.4, y: far(x + w * 0.4) + 3 }, { x: x + run + w * 0.5 * (q / 4), y: far(x) + (reach * q) / 4 }, { x: x + run - w * 0.25, y: far(x) + (reach * q) / 4 + 2 }], FAR_SHADE, 0.09);
    x += w * rng.range(0.7, 1.5);
  }
  L.flush();
  yield;
  // the nearer ridge: its crest is trees
  const mid = (x: number) => 402 - 11 * smooth(1240, 1040, x) - 13 * smooth(1360, 1600, x) + 5 * noise(x / 120, 2) + 2.2 * noise(x / 34, 4);
  for (let x = 1000; x < 1620; x += rng.range(2.2, 4.6)) {
    const h = rng.range(3, 8.5) * (0.6 + 0.6 * smooth(-0.4, 0.5, noise(x / 40, 8)));
    const w = h * rng.range(0.22, 0.36);
    L.fill([{ x, y: mid(x) - h }, { x: x + w, y: mid(x) + 4 }, { x: x - w, y: mid(x) + 4 }], MID, 0.5);
  }
  slope(L, mid, 40, MID, 0.66);
  for (let i = 0; i < 260; i++) {
    const x = rng.range(1010, 1612);
    const t = rng.next() ** 1.5;
    const [y, h] = [mid(x) + 3 + t * 24, rng.range(3, 7)];
    if (noise(x / 30, y / 12) > 0.1) L.fill([{ x, y: y - h }, { x: x + h * 0.32, y: y + 1 }, { x: x - h * 0.32, y: y + 1 }], MID_SHADE, 0.34 * (1 - t));
  }
  cutTo(L, [{ x: 1010, y: 330 }, { x: 1680, y: 330 }, { x: 1680, y: 500 }, { x: 1040, y: 500 }, ...BUTTRESS_END.slice().reverse(), { x: 1010, y: 358 }]);
  L.flush();
  yield;
  yield* L.dryParts(SOFT);
  yield;
  // cedars at the meadow's far edge, a farther row behind a nearer one, both standing in mist
  const T = p.layer(area);
  for (const [row, up, scale, alpha] of [['back', 7, 0.72, 0.3], ['front', 0, 1, 0.55]] as const) {
    const r = rng.fork(row);
    for (const s of STANDS) {
      // the stand as one mass low down, its trees showing only at the top
      const top = (x: number) => s.y - up - s.h * scale * (0.3 + 0.22 * noise(x / 13, s.x0)) * Math.sin(Math.PI * Math.max(0.03, Math.min(0.97, (x - s.x0) / (s.x1 - s.x0)))) ** 0.5;
      for (let q = 0; q < 4; q++) T.fill(band(s.x0 - 6, s.x1 + 6, (x) => top(x) + q * 2.4, () => s.y - up + 1 - q, 4), CEDAR, alpha * 0.3);
      for (let x = s.x0 + r.range(0, 8); x < s.x1; x += r.range(2, 17) * scale) {
        const u = (x - s.x0) / (s.x1 - s.x0);
        const h = s.h * scale * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.1 + 0.05))) * (0.45 + 0.75 * r.next() ** 0.7);
        cedar(T, x, s.y - up + r.range(-2, 2), h, r, alpha * r.range(0.75, 1.1));
      }
    }
    T.flush();
    yield;
  }
  // broadleaf scrub closes the stands' feet
  for (let i = 0; i < 420; i++) {
    const s = rng.pick(STANDS);
    const x = rng.range(s.x0 - 6, s.x1 + 6);
    const w = rng.range(1.2, 3.4);
    T.fill([{ x: x - w, y: s.y }, { x: x - w * 0.5, y: s.y - w * 1.1 }, { x: x + w * 0.4, y: s.y - w * 1.2 }, { x: x + w, y: s.y - 0.2 * w }, { x, y: s.y + w * 0.4 }].map((q) => ({ x: q.x, y: q.y + 1 + 3 * noise(x / 16, 3) })), rng.chance(0.6) ? CEDAR : CEDAR_LIT, 0.4);
  }
  T.flush();
  yield;
  yield* T.dryParts({ ...SOFT, opacity: 0.72, sharpness: 0.45, edgeWidth: 0.8, flowScale: 24 });
  yield;
  // and the mist itself, paper left between the ridges
  const M = p.layer(area);
  for (let i = 0; i < 26; i++) {
    const [x, w] = [rng.range(1060, 1610), rng.range(50, 150)];
    const y = (rng.chance(0.5) ? 440 : mid(x) + 22) + rng.gaussian(0, 0.5) * 7;
    for (let q = 1; q <= 4; q++) M.fill(band(x - (w * q) / 4, x + (w * q) / 4, (v) => y - ((5 * q) / 4) * Math.cos(((v - x) / ((w * q) / 4)) * 1.57), (v) => y + ((4 * q) / 4) * Math.cos(((v - x) / ((w * q) / 4)) * 1.57), 10), '#ffffff', 0.07);
  }
  M.flush();
  yield;
  yield* M.dryParts({ opacity: 0.8, edge: 0, sharpness: 0, centreLift: 0, granulation: 0.12, flow: 0.4, flowScale: 40, darken: 0, blend: 'source-over' });
  yield;
}

/** Thickets of azalea and dwarf bamboo on the far banks: a dark heart, leaf dabs lit from the right, a ragged foot. */
export function* paintThickets(p: Painter, rng: Rng): Strokes {
  const L = p.layer({ x: 1030, y: 450, w: 590, h: 165 });
  const noise = createSimplex2D(rng.fork('crown'));
  for (const [i, t] of THICKETS.entries()) {
    const r = rng.fork(`t${i}`);
    const far = 0.5 - 0.3 * smooth(500, 610, t.y);
    const tone = (c: Pigment) => atmos(c, far);
    const top = (x: number) => {
      const u = (x - t.x) / (t.w / 2);
      return t.y - t.h * Math.sqrt(Math.max(0, 1 - u * u)) * (0.72 + 0.3 * noise(x / 21, i * 5) + 0.05 * noise(x / 4, i));
    };
    // the leaves hang unevenly over the ground, higher toward both ends
    const foot = (x: number) => t.y - t.h * (0.1 + 0.1 * noise(x / 7, i + 9)) * (0.6 + 1.6 * ((x - t.x) / t.w) ** 2);
    for (let q = 0; q < 5; q++) L.fill(band(t.x - t.w / 2, t.x + t.w / 2, (x) => Math.min(foot(x), top(x) + q * t.h * 0.11), foot, 3), tone(DARK), 0.13);
    // its shade on the ground, lost outward and longer on the left
    for (let q = 1; q <= 7; q++) L.fill(blob(t.x - t.w * 0.05, t.y - 0.5, t.w * (0.36 + 0.03 * q), t.h * 0.034 * q, r, { points: 18, irregularity: 0.3 }), tone(DARK), 0.07);
    for (let q = 0; q < t.w * t.h * 0.42; q++) {
      const x = t.x + r.range(-0.5, 0.5) * t.w;
      const y = Math.min(foot(x), top(x) - 1 + r.next() ** 1.2 * (foot(x) + 1.5 - top(x)));
      const down = (y - top(x)) / Math.max(1, t.y - top(x));
      const lit = 0.75 - down + (0.3 * (x - t.x)) / t.w + 0.5 * noise(x / 8, y / 6) + r.range(-0.2, 0.2);
      const s = r.range(0.8, 1.8);
      const a = r.range(-0.7, 0.7);
      L.fill([{ x: x - s * 1.2, y: y + a * s * 0.5 }, { x, y: y - s * 0.6 }, { x: x + s * 1.2, y: y - a * s * 0.5 }, { x, y: y + s * 0.6 }], tone(lit > 0.62 ? PIGMENTS.sap : lit > 0.25 ? MIDDLE : DARK), 0.5);
    }
    L.flush();
    yield;
  }
  yield* L.dryParts({ opacity: 0.88, edge: 0.2, edgeWidth: 0.7, sharpness: 0.5, centreLift: 0.04, granulation: 0.3, flow: 0.4, flowScale: 16 });
  yield;
}
