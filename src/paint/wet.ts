/**
 * Wet layers: the heart of the engine.
 *
 * Every mark is first laid down, as many low-alpha fills, into a private CPU work canvas (the
 * "wet" layer, in the target's own coordinate space). `dry()` then runs a per-pixel pass that
 * turns that soft coverage into watercolour — crisp-but-irregular wet edges, pigment pooled at
 * the rims, lighter centres, mottled flow, granulation in the paper grain, optional dry-brush
 * breakup — and composites the result onto the target (multiply by default: subtractive).
 *
 * The pixel maths lives in pure functions (`shapeAlpha`, `boxBlur`, `dryPixels`) so it can be
 * unit-tested on plain typed arrays.
 */
import type { Rng } from '../core/rng';
import { acquireWork, releaseWork, type Ctx2D } from './canvas';
import type { Pt, Rect } from './geometry';
import { noiseGrid, type Noise2D, type NoiseGrid } from './noise';
import { GRAIN_SIZE, type PaperGrain } from './paper';
import { rgba, type Pigment } from './pigments';

export type Quality = 'draft' | 'normal' | 'high';

/** Shared painting environment (one per Painter). */
export interface PaintEnv {
  readonly rng: Rng;
  readonly grain: PaperGrain;
  /** grain texel size in device pixels */
  readonly grainScale: number;
  readonly quality: Quality;
  /** noise used for pigment flow; each layer samples it at a random offset */
  readonly flowNoise: Noise2D;
}

/** How a wet layer dries. All amounts are 0..1 unless noted; sizes are in user units. */
export interface DryOptions {
  /** overall opacity of the dried layer (default 0.85) */
  opacity?: number;
  /** pigment pooled at the wet edge — darker rim (default 0.5) */
  edge?: number;
  /** width of the pooled rim, user units (default 2.5) */
  edgeWidth?: number;
  /** how crisp the wet edge is: 0 = soft layered fringe, 1 = hard edge (default 0.6) */
  sharpness?: number;
  /** lighter interior, as pigment migrates to the edge (default 0.25) */
  centreLift?: number;
  /** pigment settling into paper valleys (default 0.2) */
  granulation?: number;
  /** keep only granules — speckle without a body wash (used by `granulate`, default 0) */
  speckle?: number;
  /** extra pigment settled as clustered dark granules on top of the body, in the same pass
   * (cheaper than a separate `granulate`; default 0) */
  granules?: number;
  /** mottled, uneven pigment flow (default 0.35) */
  flow?: number;
  /** size of flow mottling, user units (default 40) */
  flowScale?: number;
  /** dry-brush breakup: pigment only catches paper peaks (default 0) */
  dry?: number;
  /** how much the rim colour darkens (default 0.3) */
  darken?: number;
  /** composite operation onto the target (default `multiply`) */
  blend?: GlobalCompositeOperation;
}

export const DRY_DEFAULTS = {
  opacity: 0.85,
  edge: 0.5,
  edgeWidth: 2.5,
  sharpness: 0.6,
  centreLift: 0.25,
  granulation: 0.2,
  speckle: 0,
  granules: 0,
  flow: 0.35,
  flowScale: 40,
  dry: 0,
  darken: 0.3,
  blend: 'multiply' as GlobalCompositeOperation,
} satisfies Required<DryOptions>;

export type ResolvedDry = Required<DryOptions>;

export function resolveDry(opts: DryOptions = {}, base: ResolvedDry = DRY_DEFAULTS): ResolvedDry {
  const out = { ...base };
  for (const k of Object.keys(opts) as (keyof DryOptions)[]) {
    const v = opts[k];
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// pure pixel maths

const smoothstep = (a: number, b: number, x: number) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

/**
 * Sharpen soft layered coverage into a wet edge: low coverage (stray single layers) fades out,
 * mid coverage snaps up to a body, interior variation is kept.
 */
export function shapeAlpha(a: number, sharpness: number): number {
  if (a <= 0) return 0;
  const hard = smoothstep(0.1, 0.48, a) * (0.62 + 0.38 * a);
  return a + sharpness * (hard - a);
}

/**
 * Sides of a buffer where the painted shape was cut off (by the canvas edge) rather than ending:
 * the blur extends the border pixels outward there instead of treating outside as empty, so the
 * drying pass does not pool pigment into a false edge along the cut (a hard frame line).
 */
export interface OpenSides {
  l: boolean;
  t: boolean;
  r: boolean;
  b: boolean;
}

const CLOSED: OpenSides = { l: false, t: false, r: false, b: false };

/**
 * A paint call in parts (ADR 0238): a generator that paints one part per `next()` (a few fills,
 * a band of rows of a drying pass), so a cooperative caller can pause between parts. Draining it
 * paints exactly what the one-call form paints: the same canvas calls, rng draws and pixels,
 * however often it pauses. `T` is what the call returns at the end.
 */
export type PaintParts<T = void> = Generator<void, T, undefined>;

/** Run a call's parts to the end without pausing: the one-call form. */
export function drain<T>(parts: PaintParts<T>): T {
  for (;;) {
    const r = parts.next();
    if (r.done) return r.value;
  }
}

/**
 * Pixels one part of a drying pass handles, per pass over the buffer (a band of whole rows):
 * about 1 ms of work on a laptop, a few ms on a busy one. The passes are row loops over one
 * buffer, so a band is the same arithmetic in the same order, only paused (ADR 0238).
 */
export const DRY_BAND = 1 << 16;

/** Rows of a `w`-wide buffer in a band of `band` pixels (at least one). */
const bandRows = (w: number, band: number) => Math.max(1, Math.floor(band / Math.max(1, w)));

/**
 * Separable box blur of a scalar field, run `passes` times (≈ Gaussian). Outside = 0, except on
 * `open` sides, where the border value continues.
 */
export function boxBlur(src: Float32Array, w: number, h: number, radius: number, passes = 2, open: OpenSides = CLOSED): Float32Array {
  return drain(boxBlurParts(src, w, h, radius, passes, open));
}

/** `boxBlur` in parts: each pass pauses after every band of rows (ADR 0238). */
export function* boxBlurParts(src: Float32Array, w: number, h: number, radius: number, passes = 2, open: OpenSides = CLOSED, band = DRY_BAND): PaintParts<Float32Array> {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return src.slice();
  const a = src.slice();
  const b = new Float32Array(src.length);
  const col = new Float64Array(w);
  const rows = bandRows(w, band);
  for (let p = 0; p < passes; p++) {
    // horizontal a → b
    for (let y = 0; y < h; y += rows) {
      blurRows(a, b, w, r, open, y, Math.min(h, y + rows));
      yield;
    }
    // vertical b → a, row by row with a running column sum (cache friendly); the sum carries
    // over from one band to the next
    startColumns(b, col, w, h, r, open);
    for (let y = 0; y < h; y += rows) {
      blurColumns(b, a, col, w, h, r, open, y, Math.min(h, y + rows));
      yield;
    }
  }
  return a;
}

/** Horizontal box blur of rows `y0`…`y1 − 1`, `a` → `b`. */
function blurRows(a: Float32Array, b: Float32Array, w: number, r: number, open: OpenSides, y0: number, y1: number): void {
  const inv = 1 / (2 * r + 1);
  // index along a line, or -1 for "outside, empty"
  const hx = (k: number) => (k < 0 ? (open.l ? 0 : -1) : k >= w ? (open.r ? w - 1 : -1) : k);
  for (let y = y0; y < y1; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k < r; k++) {
      const i = hx(k);
      if (i >= 0) acc += a[row + i]!;
    }
    for (let x = 0; x < w; x++) {
      const add = hx(x + r);
      if (add >= 0) acc += a[row + add]!;
      const sub = x > 0 ? hx(x - r - 1) : -1;
      if (sub >= 0) acc -= a[row + sub]!;
      b[row + x] = acc * inv;
    }
  }
}

const vIndex = (k: number, h: number, open: OpenSides) => (k < 0 ? (open.t ? 0 : -1) : k >= h ? (open.b ? h - 1 : -1) : k);

/** The vertical pass's running column sum before row 0. */
function startColumns(b: Float32Array, col: Float64Array, w: number, h: number, r: number, open: OpenSides): void {
  col.fill(0);
  for (let k = -r; k < r; k++) {
    const yy = vIndex(k, h, open);
    if (yy < 0) continue;
    const row = yy * w;
    for (let x = 0; x < w; x++) col[x] = col[x]! + b[row + x]!;
  }
}

/** Vertical box blur of rows `y0`…`y1 − 1`, `b` → `a`, continuing the running column sum `col`. */
function blurColumns(b: Float32Array, a: Float32Array, col: Float64Array, w: number, h: number, r: number, open: OpenSides, y0: number, y1: number): void {
  const inv = 1 / (2 * r + 1);
  for (let y = y0; y < y1; y++) {
    const add = vIndex(y + r, h, open);
    const sub = y > 0 ? vIndex(y - r - 1, h, open) : -1;
    const row = y * w;
    if (add >= 0) {
      const ra = add * w;
      for (let x = 0; x < w; x++) col[x] = col[x]! + b[ra + x]!;
    }
    if (sub >= 0) {
      const rs = sub * w;
      for (let x = 0; x < w; x++) col[x] = col[x]! - b[rs + x]!;
    }
    for (let x = 0; x < w; x++) a[row + x] = col[x]! * inv;
  }
}

/**
 * Blur used for edge detection. Wide radii are computed on a half-resolution copy and
 * upsampled bilinearly — 4× less work, visually identical for a soft rim profile.
 */
export function edgeBlur(src: Float32Array, w: number, h: number, radius: number, open: OpenSides = CLOSED): Float32Array {
  return drain(edgeBlurParts(src, w, h, radius, open));
}

/** Whether `edgeBlur` runs at half resolution for a `w`×`h` buffer. */
const halvesEdge = (w: number, h: number, radius: number) => !(radius < 2 || w < 8 || h < 8);

/**
 * `edgeBlur` in parts: the halving, each blur pass and the upsampling pause after every band of
 * rows (ADR 0238). `halve` lets a crop of a buffer blur the way the whole buffer would (ADR 0349).
 */
export function* edgeBlurParts(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  open: OpenSides = CLOSED,
  band = DRY_BAND,
  halve = halvesEdge(w, h, radius),
): PaintParts<Float32Array> {
  if (!halve) return yield* boxBlurParts(src, w, h, radius, 2, open, band);
  const bw = Math.ceil(w / 2);
  const bh = Math.ceil(h / 2);
  const half = new Float32Array(bw * bh);
  // a half row reads two full rows
  const halfRows = bandRows(w * 2, band);
  for (let y = 0; y < bh; y += halfRows) {
    halveRows(src, half, w, h, bw, y, Math.min(bh, y + halfRows));
    yield;
  }
  const hb = yield* boxBlurParts(half, bw, bh, radius / 2, 2, open, band);
  const out = new Float32Array(w * h);
  const rows = bandRows(w, band);
  for (let y = 0; y < h; y += rows) {
    upsampleRows(hb, out, w, bw, bh, y, Math.min(h, y + rows));
    yield;
  }
  return out;
}

/** Half-resolution rows `y0`…`y1 − 1` of `src` (2×2 means). */
function halveRows(src: Float32Array, half: Float32Array, w: number, h: number, bw: number, y0: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    const yA = y * 2;
    const yB = Math.min(h - 1, yA + 1);
    for (let x = 0; x < bw; x++) {
      const x0 = x * 2;
      const x1 = Math.min(w - 1, x0 + 1);
      half[y * bw + x] = (src[yA * w + x0]! + src[yA * w + x1]! + src[yB * w + x0]! + src[yB * w + x1]!) * 0.25;
    }
  }
}

/** Full-resolution rows `y0`…`y1 − 1` of the half-resolution blur, bilinear. */
function upsampleRows(hb: Float32Array, out: Float32Array, w: number, bw: number, bh: number, y0: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    const fy = Math.max(0, Math.min(bh - 1.001, (y - 0.5) / 2));
    const yi = fy | 0;
    const v = fy - yi;
    const r0 = yi * bw;
    const r1 = Math.min(bh - 1, yi + 1) * bw;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(bw - 1.001, (x - 0.5) / 2));
      const xi = fx | 0;
      const u = fx - xi;
      const a = hb[r0 + xi]!;
      const b = hb[r0 + xi + 1]!;
      const c = hb[r1 + xi]!;
      const d = hb[r1 + xi + 1]!;
      out[y * w + x] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
  }
}

/** Per-pixel lookups into the paper grain for a layer: `grain[rows[y] + cols[x]]`. */
export interface GrainLookup {
  data: Float32Array;
  cols: Int32Array;
  rows: Int32Array;
}

/** A flat grain (all 0.5) — for tests. */
export function flatGrain(w: number, h: number): GrainLookup {
  return { data: new Float32Array([0.5]), cols: new Int32Array(w), rows: new Int32Array(h) };
}

/**
 * The drying pass. `data` is unpremultiplied RGBA (as from `getImageData`) and is rewritten in
 * place. `edgePx`/flow are in pixels of this buffer.
 */
export function dryPixels(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  o: ResolvedDry,
  edgePx: number,
  grain: GrainLookup,
  flow: NoiseGrid | null,
  open: OpenSides = CLOSED,
): void {
  drain(dryPixelsParts(data, w, h, o, edgePx, grain, flow, open));
}

/**
 * `dryPixels` in parts (ADR 0238): every pass over the buffer (the wet edge, the edge blur's
 * passes, the pigment) pauses after each band of `band` pixels. The passes are row loops, the
 * blur's running sums carry over from band to band, and no pass starts before the one it reads
 * has finished, so the result is the whole-buffer pass's, byte for byte.
 *
 * After finding the painted box, the passes run only over `dryCrop` of it (ADR 0349): the same
 * bytes as the whole buffer (`crop = false`), without the empty paper around the marks.
 */
export function* dryPixelsParts(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  o: ResolvedDry,
  edgePx: number,
  grain: GrainLookup,
  flow: NoiseGrid | null,
  open: OpenSides = CLOSED,
  band = DRY_BAND,
  crop = true,
): PaintParts {
  const rows = bandRows(w, band);
  const box = { x0: w, y0: h, x1: 0, y1: 0 };
  for (let y = 0; y < h; y += rows) {
    paintedBounds(data, w, y, Math.min(h, y + rows), box);
    yield;
  }
  if (box.x1 <= box.x0) return;
  const radius = edgePx / 1.7;
  const halve = halvesEdge(w, h, radius);
  const c = crop ? dryCrop(box, w, h, radius, halve) : { x0: 0, y0: 0, x1: w, y1: h };
  const cw = c.x1 - c.x0;
  const ch = c.y1 - c.y0;
  const s = new Float32Array(cw * ch);
  const cRows = bandRows(cw, band);
  for (let y = c.y0; y < c.y1; y += cRows) {
    wetEdgeRows(data, s, w, c, grain, o.sharpness, y, Math.min(c.y1, y + cRows));
    yield;
  }
  // a side of the crop inside the buffer is closed: the buffer is empty well beyond it
  const cOpen = { l: open.l && c.x0 === 0, t: open.t && c.y0 === 0, r: open.r && c.x1 === w, b: open.b && c.y1 === h };
  const blur = yield* edgeBlurParts(s, cw, ch, radius, cOpen, band, halve);
  const k = pigmentKernel(w, o, grain, flow);
  for (let y = c.y0; y < c.y1; y += cRows) {
    pigmentRows(data, s, blur, w, c, k, y, Math.min(c.y1, y + cRows));
    yield;
  }
}

/** A rectangle of buffer pixels, `x1`/`y1` exclusive. */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Grow `box` to every pixel of rows `y0`…`y1 − 1` with any paint (alpha > 0). */
function paintedBounds(data: Uint8ClampedArray, w: number, y0: number, y1: number, box: Box): void {
  for (let y = y0; y < y1; y++) {
    const row = y * w * 4 + 3;
    let x = 0;
    while (x < w && data[row + x * 4] === 0) x++;
    if (x === w) continue;
    let e = w - 1;
    while (data[row + e * 4] === 0) e--;
    if (x < box.x0) box.x0 = x;
    if (e + 1 > box.x1) box.x1 = e + 1;
    if (y < box.y0) box.y0 = y;
    box.y1 = y + 1;
  }
}

/**
 * The part of a buffer the drying must compute (ADR 0349): the painted box plus the edge blur's
 * whole reach, on even pixels so the half-resolution grid lines up. Outside it the buffer is
 * empty and stays so, and every blur value a painted pixel reads comes out bit for bit the same.
 */
export function dryCrop(box: Box, w: number, h: number, radius: number, halve: boolean): Box {
  const r = Math.max(0, Math.round(halve ? radius / 2 : radius));
  const m = halve ? 2 * (2 * r + 2) + 2 : 2 * r + 2;
  return {
    x0: Math.max(0, box.x0 - m) & ~1,
    y0: Math.max(0, box.y0 - m) & ~1,
    x1: Math.min(w, box.x1 + m),
    y1: Math.min(h, box.y1 + m),
  };
}

/** The wet edge of rows `y0`…`y1 − 1` of the crop `c`: shaped coverage into `s` (the crop's own buffer). */
function wetEdgeRows(data: Uint8ClampedArray, s: Float32Array, w: number, c: Box, grain: GrainLookup, sharpness: number, y0: number, y1: number): void {
  const gd0 = grain.data;
  const cw = c.x1 - c.x0;
  for (let y = y0; y < y1; y++) {
    const gRow = grain.rows[y]!;
    const so = (y - c.y0) * cw - c.x0;
    for (let x = c.x0; x < c.x1; x++) {
      let a = data[(y * w + x) * 4 + 3]! / 255;
      if (a > 0) {
        // the wet front creeps along paper fibres: perturb coverage by the grain where it is
        // partial, so dried edges get a fine, paper-driven irregularity
        a += (gd0[gRow + grain.cols[x]!]! - 0.5) * 0.25 * a * (1 - a);
        s[so + x] = shapeAlpha(a, sharpness);
      }
    }
  }
}

/** What the pigment pass needs for every row: the options' amounts and the flow lookups per column. */
interface PigmentKernel {
  o: ResolvedDry;
  grain: GrainLookup;
  flow: NoiseGrid | null;
  fxi: Int32Array;
  fxu: Float32Array;
  colVal: Float32Array;
}

function pigmentKernel(w: number, o: ResolvedDry, grain: GrainLookup, flow: NoiseGrid | null): PigmentKernel {
  const fCols = flow?.cols ?? 0;
  const fInv = flow ? 1 / flow.cell : 0;
  // flow is bilinear in the coarse grid: per row, interpolate the grid columns vertically once,
  // then each pixel only lerps between two neighbouring column values
  const fxi = new Int32Array(w);
  const fxu = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = Math.min(fCols - 1.001, x * fInv);
    fxi[x] = Math.max(0, fx | 0);
    fxu[x] = fx - (fx | 0);
  }
  return { o, grain, flow, fxi, fxu, colVal: new Float32Array(Math.max(2, fCols)) };
}

/** Pigment density, rim, flow, granulation and dry brush for rows `y0`…`y1 − 1` of the crop `c`, in place. */
function pigmentRows(data: Uint8ClampedArray, s: Float32Array, blur: Float32Array, w: number, c: Box, k: PigmentKernel, y0: number, y1: number): void {
  const { o, grain, flow, fxi, fxu, colVal } = k;
  const edge = o.edge * 0.95;
  const lift = o.centreLift;
  const flowAmt = o.flow * 1.7;
  const gran = o.granulation;
  const speckle = o.speckle;
  const granules = o.granules;
  const dry = o.dry;
  const darken = o.darken;
  const opacity = o.opacity;
  const gd = grain.data;
  const gCols = grain.cols;
  const fCols = flow?.cols ?? 0;
  const fData = flow?.data;
  const fInv = flow ? 1 / flow.cell : 0;
  const cw = c.x1 - c.x0;
  for (let y = y0; y < y1; y++) {
    const gRow = grain.rows[y]!;
    if (fData) {
      const fy = Math.min(flow!.rows - 1.001, y * fInv);
      const fyi = fy | 0;
      const fv = fy - fyi;
      const r0 = fyi * fCols;
      const r1 = r0 + fCols;
      for (let q = 0; q < fCols; q++) colVal[q] = fData[r0 + q]! + (fData[r1 + q]! - fData[r0 + q]!) * fv;
    }
    const so = (y - c.y0) * cw - c.x0;
    for (let x = c.x0; x < c.x1; x++) {
      const i = so + x;
      const sv = s[i]!;
      const j = (y * w + x) * 4;
      if (sv < 0.003) {
        data[j + 3] = 0;
        continue;
      }
      const bv = blur[i]!;
      let e = (sv - bv) * 2.2;
      e = e < 0 ? 0 : e > 1 ? 1 : e;
      let f = 0.5;
      if (fData) {
        const q = fxi[x]!;
        const c0 = colVal[q]!;
        f = c0 + (colVal[q + 1]! - c0) * fxu[x]!;
      }
      const g = gd[gRow + gCols[x]!]!;
      let dens = sv * (1 - lift * bv) + edge * e;
      dens *= 1 + flowAmt * (f - 0.5);
      dens *= 1 + gran * (0.5 - g) * 2.6;
      // granules cluster: paper valleys (low g) gated by a coarser noise so speckle comes in drifts
      if (speckle > 0) dens *= smoothstep(0.7 - speckle * 0.15, 0.9, (1 - g) * 0.85 + (f - 0.5) * 0.9 + 0.12);
      let gk = 0;
      if (granules > 0) {
        gk = granules * smoothstep(0.7 - granules * 0.15, 0.9, (1 - g) * 0.85 + (f - 0.5) * 0.9 + 0.12);
        dens += gk * sv * 0.6;
      }
      // dry brush: pigment only catches paper peaks, and breaks up most at the stroke's edges
      if (dry > 0) dens *= smoothstep(dry - 0.1, dry + 0.1, g * 0.75 + f * 0.35 + (sv - 0.7) * 0.2 - e * 0.3);
      let alpha = dens * opacity;
      alpha = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
      const dk = 1 - darken * e * 0.9 - gran * 0.16 * (0.5 - g) - gk * 0.3;
      data[j] = data[j]! * dk;
      data[j + 1] = data[j + 1]! * dk;
      data[j + 2] = data[j + 2]! * dk;
      data[j + 3] = alpha * 255;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// the layer

/** Flow offsets are drawn in noise units: ±5000 work px used to be ±125 units at 40 px per unit. */
const FLOW_UNITS = 40;

/** Work resolution (work pixels per device pixel) for a layer of `devArea` device pixels. */
export function layerResolution(quality: Quality, devArea: number): number {
  if (quality === 'draft') return 0.5;
  if (quality === 'high') return 1;
  return devArea > 1_500_000 ? 0.7 : devArea > 250_000 ? 0.8 : 1;
}

export function tracePath(ctx: Ctx2D, poly: readonly Pt[]): void {
  ctx.beginPath();
  const first = poly[0];
  if (!first) return;
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i]!.x, poly[i]!.y);
  ctx.closePath();
}

/**
 * A wet layer over `area` (user units of `target`, or the whole target when `null`). Draw raw
 * pigment into `ctx` (same coordinates as the target) with `fill` / `lift` / `clip` or plain
 * canvas calls, then call `dry()` exactly once.
 */
export class WetLayer {
  /** work context — draws in the target's user space */
  readonly ctx: Ctx2D;
  /** work pixels per user unit (for converting sizes) */
  readonly scale: number;
  readonly empty: boolean;
  private readonly target: Ctx2D;
  private readonly env: PaintEnv;
  private readonly work: ReturnType<typeof acquireWork>;
  private readonly dx: number;
  private readonly dy: number;
  private readonly res: number;
  private readonly W: number;
  private readonly H: number;
  /** sides cut off by the target canvas (the shape continues beyond them) */
  private readonly open: OpenSides;
  /** where the area's own corner lies (device px, before clipping to the canvas): flow is anchored there */
  private readonly ax: number;
  private readonly ay: number;
  private done = false;

  /** `anchor`: where the flow is anchored instead of the area's own corner, so a larger area flows alike */
  constructor(target: Ctx2D, area: Rect | null, env: PaintEnv, res?: number, anchor?: Pt) {
    this.target = target;
    this.env = env;
    const m = target.getTransform();
    const cw = target.canvas.width;
    const ch = target.canvas.height;
    let x0 = 0;
    let y0 = 0;
    let x1 = cw;
    let y1 = ch;
    let open: OpenSides = { l: true, t: true, r: true, b: true };
    let ax = 0;
    let ay = 0;
    if (area) {
      const cs: [number, number][] = [
        [area.x, area.y],
        [area.x + area.w, area.y],
        [area.x, area.y + area.h],
        [area.x + area.w, area.y + area.h],
      ];
      x0 = Infinity;
      y0 = Infinity;
      x1 = -Infinity;
      y1 = -Infinity;
      for (const [x, y] of cs) {
        const X = m.a * x + m.c * y + m.e;
        const Y = m.b * x + m.d * y + m.f;
        x0 = Math.min(x0, X);
        y0 = Math.min(y0, Y);
        x1 = Math.max(x1, X);
        y1 = Math.max(y1, Y);
      }
      open = { l: x0 < 0, t: y0 < 0, r: x1 > cw, b: y1 > ch };
      ax = x0;
      ay = y0;
      x0 = Math.max(0, Math.floor(x0));
      y0 = Math.max(0, Math.floor(y0));
      x1 = Math.min(cw, Math.ceil(x1));
      y1 = Math.min(ch, Math.ceil(y1));
    }
    if (anchor) {
      ax = m.a * anchor.x + m.c * anchor.y + m.e;
      ay = m.b * anchor.x + m.d * anchor.y + m.f;
    }
    this.open = open;
    this.ax = ax;
    this.ay = ay;
    this.empty = !(x1 > x0 && y1 > y0);
    const dw = Math.max(1, x1 - x0);
    const dh = Math.max(1, y1 - y0);
    this.res = res ?? layerResolution(env.quality, dw * dh);
    this.dx = x0;
    this.dy = y0;
    this.W = Math.max(1, Math.ceil(dw * this.res));
    this.H = Math.max(1, Math.ceil(dh * this.res));
    this.work = acquireWork(this.empty ? 1 : this.W, this.empty ? 1 : this.H);
    this.ctx = this.work.ctx;
    const r = this.res;
    this.ctx.setTransform(r * m.a, r * m.b, r * m.c, r * m.d, r * (m.e - x0), r * (m.f - y0));
    this.scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) * r;
  }

  /** Fill `poly` with `pigment` at `alpha` (source-over inside the layer). */
  fill(poly: readonly Pt[], pigment: Pigment, alpha: number): void {
    tracePath(this.ctx, poly);
    this.ctx.fillStyle = rgba(pigment, alpha);
    this.ctx.fill();
  }

  /** Lift (remove) pigment inside `poly` by `amount` (0..1) — blooms, highlights, lost edges. */
  lift(poly: readonly Pt[], amount: number): void {
    const c = this.ctx;
    const prev = c.globalCompositeOperation;
    c.globalCompositeOperation = 'destination-out';
    tracePath(c, poly);
    c.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, amount))})`;
    c.fill();
    c.globalCompositeOperation = prev;
  }

  /** Restrict subsequent marks to `poly` (wrap in `ctx.save()/restore()` to undo). */
  clip(poly: readonly Pt[]): void {
    tracePath(this.ctx, poly);
    this.ctx.clip();
  }

  /**
   * Rasterise the marks laid so far. The browser records canvas calls and rasterises them at the
   * next pixel read, so a layer filled over many parts would pay for all of its marks in the
   * drying pass's read; a caller that pauses between batches of marks flushes before each pause
   * to pay for each batch in its own part (ADR 0238). A one-pixel read: pixels are unchanged.
   */
  flush(): void {
    if (this.done || this.empty) return;
    this.ctx.getImageData(0, 0, 1, 1);
  }

  /** Run the drying pass and composite onto the target. Releases the layer. */
  dry(opts: DryOptions = {}, base?: ResolvedDry): void {
    drain(this.dryParts(opts, base));
  }

  /**
   * `dry` in parts (ADR 0238): it pauses after reading the layer's pixels, after each band of
   * rows of every pass of the drying (`dryPixelsParts`) and after writing them back, before the
   * composite. The read, the write-back and the composite stay one canvas call each (a banded
   * composite would resample differently at the seams), so the canvas calls are `dry`'s.
   */
  *dryParts(opts: DryOptions = {}, base?: ResolvedDry): PaintParts {
    if (this.done) return;
    this.done = true;
    try {
      const o = resolveDry(opts, base);
      // the flow field's offset is drawn even for a layer that paints nothing here, so every
      // later layer of a painting draws the same numbers whatever part of the world it covers
      const fx = o.flow > 0 ? this.env.rng.range(-5000, 5000) / FLOW_UNITS : 0;
      const fy = o.flow > 0 ? this.env.rng.range(-5000, 5000) / FLOW_UNITS : 0;
      if (this.empty) return;
      const { W, H } = this;
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const img = ctx.getImageData(0, 0, W, H);
      yield;
      const grain = this.grainLookup();
      const flowPx = Math.max(4, o.flowScale * this.scale);
      // flow is a function of the place (anchored at the area's own corner, in flow-scale units),
      // not of the buffer: a layer cut by the canvas, or painted at another resolution, mottles
      // exactly like the whole one (ADR 0185)
      const flow =
        o.flow > 0
          ? noiseGrid(this.env.flowNoise, W, H, Math.max(3, Math.min(24, flowPx / 5)), flowPx, {
              octaves: 3,
              ox: fx * flowPx + (this.dx - this.ax) * this.res,
              oy: fy * flowPx + (this.dy - this.ay) * this.res,
            })
          : null;
      const edgePx = Math.max(1, Math.min(48, o.edgeWidth * this.scale));
      yield* dryPixelsParts(img.data, W, H, o, edgePx, grain, flow, this.open);
      ctx.putImageData(img, 0, 0);
      yield;
      const t = this.target;
      t.save();
      t.setTransform(1, 0, 0, 1, 0, 0);
      t.globalAlpha = 1;
      t.globalCompositeOperation = o.blend;
      t.imageSmoothingEnabled = true;
      t.drawImage(this.work.canvas, 0, 0, W, H, this.dx, this.dy, W / this.res, H / this.res);
      t.restore();
    } finally {
      releaseWork(this.work);
    }
  }

  /** Abandon the layer without painting. */
  discard(): void {
    if (this.done) return;
    this.done = true;
    releaseWork(this.work);
  }

  private grainLookup(): GrainLookup {
    const gs = this.env.grainScale;
    const cols = new Int32Array(this.W);
    const rows = new Int32Array(this.H);
    const mask = GRAIN_SIZE - 1;
    const k = 1 / (this.res * gs);
    for (let x = 0; x < this.W; x++) cols[x] = Math.floor(this.dx / gs + x * k) & mask;
    for (let y = 0; y < this.H; y++) rows[y] = (Math.floor(this.dy / gs + y * k) & mask) * GRAIN_SIZE;
    return { data: this.env.grain.data, cols, rows };
  }
}
