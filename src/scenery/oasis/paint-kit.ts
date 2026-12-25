/**
 * The oasis's land painters' shared kit (AO1): their palette and the small marks (ticks, broken
 * lines, clods, tufts) that dry together in one layer, whatever their pigments. Lazy chunk only.
 * docs/systems/scenery.md › Oasis › Land.
 */
import type { Rng } from '../../core/rng';
import { blob, bounds, closedResample, createSimplex2D, jitter, lighten, mix, padRect, rgba, smoothPolygon, WetLayer, type DryOptions, type Painter, type Pigment, type Rect } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';

/** The land's palette: gold sand, worked soil, pisé, and the lilac of the far ranges. */
export const LAND = {
  sand: '#ebcb8b',
  sandLight: '#f4dfb0',
  sandShade: '#c99a72',
  sandWet: '#b08868',
  soil: '#c48a5c',
  soilDamp: '#946650',
  soilDark: '#6e4c3e',
  sprout: '#9fae5c',
  sproutDeep: '#6f8248',
  pise: '#d6a072',
  piseLit: '#efc492',
  piseShade: '#a7705a',
  piseDamp: '#7f5a4a',
  lilac: '#b9a8cc',
  lilacDeep: '#9a88b2',
  rose: '#c9a0aa',
  straw: '#d6bf86',
  strawDark: '#a88c56',
  pot: '#c47a4e',
  skyWater: '#b4c4bf',
} satisfies Record<string, Pigment>;

/** One mark of a shared layer: a filled shape, or paint taken out of the layer there (`lift`). */
export interface Mark {
  poly: readonly Pt[];
  pigment: Pigment;
  alpha: number;
  lift?: boolean;
}

/** Marks laid between two pauses: a few hundred small fills are a few ms. */
const MARKS_PER_BATCH = 120;

/** Lay `marks` into one wet layer over `area` and dry them once, at `res` work pixels per device pixel, trimmed to `keep`. */
export function* layMarks(p: Painter, area: Rect, marks: readonly Mark[], dry: DryOptions, res?: number, keep?: readonly Pt[]): Strokes {
  const L = new WetLayer(p.ctx, area, p.env, res);
  if (!L.empty) {
    for (const [i, m] of marks.entries()) {
      if (m.lift) L.lift(m.poly, m.alpha);
      else L.fill(m.poly, m.pigment, m.alpha);
      if (i % MARKS_PER_BATCH === MARKS_PER_BATCH - 1) {
        L.flush();
        yield;
      }
    }
    if (keep) trimTo(L, keep);
    L.flush();
  }
  yield;
  yield* L.dryParts(dry);
  yield;
}

/** Take out of the layer all that lies outside `shape`: a smooth edge, which `clip()` does not give on every canvas. */
function trimTo(L: WetLayer, shape: readonly Pt[]): void {
  L.ctx.save();
  L.ctx.globalCompositeOperation = 'destination-in';
  L.fill(shape, '#000000', 1);
  L.ctx.restore();
}

/** The area a run of marks covers. */
export const areaOf = (marks: readonly Mark[], pad = 5): Rect => padRect(bounds(marks.flatMap((m) => m.poly)), pad);

/** How body colour, small darks and small lights dry. */
export const DRY = {
  body: { opacity: 0.8, edge: 0.18, edgeWidth: 1.8, sharpness: 0.35, centreLift: 0.1, granulation: 0.5, granules: 0.2, flow: 0.45, flowScale: 26 },
  dark: { opacity: 0.85, edge: 0.2, edgeWidth: 0.8, sharpness: 0.4, centreLift: 0.05, granulation: 0.45, flow: 0.7, flowScale: 14, dry: 0.34 },
  lit: { opacity: 0.95, edge: 0.1, edgeWidth: 0.6, sharpness: 0.45, centreLift: 0, granulation: 0.25, flow: 0.5, flowScale: 14, darken: 0.1, dry: 0.28, blend: 'source-over' },
  soft: { opacity: 0.6, edge: 0, sharpness: 0.05, centreLift: 0, granulation: 0.3, flow: 0.5, flowScale: 70 },
} satisfies Record<string, DryOptions>;

/** An opaque underlayer: hides what is behind, so no ground shows through a thing. */
export function fillUnder(p: Painter, shape: readonly Pt[], pigment: Pigment): void {
  const c = p.ctx;
  c.save();
  c.beginPath();
  shape.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  c.closePath();
  c.fillStyle = rgba(pigment);
  c.fill();
  c.restore();
}

/** A hand-cut outline: resampled and nudged by noise, so no edge is ruled. */
export function rough(poly: readonly Pt[], rng: Rng, amp = 1.2, spacing = 5): Pt[] {
  const noise = createSimplex2D(rng.fork('rough'));
  return closedResample(poly.map((q) => ({ x: q.x, y: q.y })), spacing).map((q) => ({ x: q.x + noise(q.x / 14, q.y / 14) * amp, y: q.y + noise(q.y / 14 + 40, q.x / 14) * amp * 0.7 }));
}

/** A soft-edged patch: nested blobs, each a thin film. */
export function patch(cx: number, cy: number, rx: number, ry: number, pigment: Pigment, alpha: number, rng: Rng): Mark[] {
  return [1, 0.86, 0.72, 0.58, 0.44, 0.3].map((k) => ({ poly: blob(cx + rng.range(-0.06, 0.06) * rx, cy + rng.range(-0.06, 0.06) * ry, rx * k, ry * k, rng, { irregularity: 0.35 }), pigment, alpha: alpha * 0.24 }));
}

/** A tapering flick from `a` to `b`, `w` wide at its foot, bowed by `bow` of its length. */
export function tick(a: Pt, b: Pt, w: number, bow = 0): Pt[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const n = { x: (-dy / l) * w * 0.5, y: (dx / l) * w * 0.5 };
  const m = { x: a.x + dx * 0.55 - dy * bow, y: a.y + dy * 0.55 + dx * bow };
  return [{ x: a.x + n.x, y: a.y + n.y }, { x: m.x + n.x * 0.8, y: m.y + n.y * 0.8 }, b, { x: m.x - n.x * 0.8, y: m.y - n.y * 0.8 }, { x: a.x - n.x, y: a.y - n.y }];
}

/** A strip along `line`, `w(i)` wide, its width uneven as a loaded brush leaves it. */
export function strip(line: readonly Pt[], w: (i: number) => number, rng: Rng): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  const last = line.length - 1;
  for (let i = 0; i <= last; i++) {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(last, i + 1)]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const end = i === 0 || i === last ? 0.35 : 1;
    const h = (w(i) / 2) * end * rng.range(0.7, 1.25);
    const g = (w(i) / 2) * end * rng.range(0.7, 1.25);
    left.push({ x: line[i]!.x - ((b.y - a.y) / l) * h, y: line[i]!.y + ((b.x - a.x) / l) * h });
    right.push({ x: line[i]!.x + ((b.y - a.y) / l) * g, y: line[i]!.y - ((b.x - a.x) / l) * g });
  }
  return smoothPolygon([...left, ...right.reverse()], 1);
}

/** `line` broken into runs of `min`..`max` samples with gaps between, as a dragged brush skips. */
export function broken(line: readonly Pt[], min: number, max: number, gap: number, rng: Rng): Pt[][] {
  const out: Pt[][] = [];
  for (let k = 0; k < line.length - 1; ) {
    const n = rng.int(min, max);
    const seg = line.slice(k, k + n + 1);
    if (seg.length > 1) out.push(seg);
    k += n + rng.int(0, gap);
  }
  return out;
}

/** A lump of earth `r` across its half: its shade at the lower left into `dark`, its lit top into `lit`. */
export function clod(q: Pt, r: number, rng: Rng, dark: Mark[], lit: Mark[], shade: Pigment, light: Pigment): void {
  dark.push({ poly: blob(q.x - r * 0.35, q.y + r * 0.2, r * 1.1, r * 0.6, rng, { points: 7, irregularity: 0.4 }), pigment: shade, alpha: rng.range(0.4, 0.65) });
  lit.push({ poly: blob(q.x + r * 0.15, q.y - r * 0.15, r * 0.85, r * 0.45, rng, { points: 7, irregularity: 0.4 }), pigment: jitter(light, rng, 0.03), alpha: rng.range(0.55, 0.8) });
}

const GRASS: readonly Pigment[] = [lighten(LAND.straw, 0.1), LAND.straw, LAND.strawDark, mix(LAND.strawDark, '#7f9268', 0.45), mix(LAND.strawDark, LAND.soilDark, 0.4)];

/** A tuft of dry halfa: blades fanning from one crown, dark ones behind, pale ones in front. */
export function tuft(at: Pt, h: number, rng: Rng, dark: Mark[], lit: Mark[]): void {
  const n = rng.int(12, 18);
  const lean = rng.range(-0.18, 0.12);
  dark.push({ poly: blob(at.x - h * 0.12, at.y + h * 0.02, h * 0.42, h * 0.07, rng, { irregularity: 0.4 }), pigment: LAND.soilDamp, alpha: 0.5 });
  for (let i = 0; i < n; i++) {
    const u = rng.gaussian(0, 0.36);
    const len = h * rng.range(0.45, 1) * (1 - Math.min(0.5, Math.abs(u) * 0.45));
    const a = -Math.PI / 2 + lean + u * 0.95;
    const from = { x: at.x + u * h * 0.32, y: at.y + rng.range(-0.02, 0.04) * h };
    const behind = i < n * 0.4;
    lit.push({ poly: tick(from, { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }, h * rng.range(0.03, 0.05), -u * 0.28), pigment: behind ? GRASS[rng.int(3, 4)]! : GRASS[rng.int(0, 3)]!, alpha: behind ? 0.6 : 0.85 });
  }
}
