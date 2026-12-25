/**
 * The waterfall's falling sheet, still (the pool is `paint-pool.ts`, the stream `paint-stream.ts`).
 * Painted on white in world units, in parts (ADR 0226, 0238), after the rock so the falls lie
 * over the cliff. docs/systems/scenery.md › Waterfall › Painting › Water.
 */
import type { Rng } from '../../core/rng';
import {
  PIGMENTS,
  blob,
  lighten,
  mix,
  type Painter,
  type Pigment,
} from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { FALLS } from './geometry';
import { WET_ROCK } from './paint-rocks';

/** The water's palette: a cooler, bluer celadon than the garden's still pond. */
export const WATER = {
  light: mix(lighten(PIGMENTS.celadon, 0.1), PIGMENTS.cerulean, 0.18),
  mid: mix(PIGMENTS.celadonMid, PIGMENTS.cerulean, 0.22),
  deep: mix(mix(PIGMENTS.celadonDeep, PIGMENTS.indigo, 0.3), PIGMENTS.stoneDark, 0.15),
  shallow: lighten(mix(PIGMENTS.stoneWarm, PIGMENTS.ochre, 0.25), 0.1),
  /** the falling sheet's shadowed streaks */
  sheet: mix(lighten(PIGMENTS.bellflower, 0.2), PIGMENTS.celadonMid, 0.45),
} satisfies Record<string, Pigment>;

const LEFT_EDGE = [FALLS.outline[0]!, FALLS.outline[7]!, FALLS.outline[6]!, FALLS.outline[5]!];
const RIGHT_EDGE = [FALLS.outline[1]!, FALLS.outline[2]!, FALLS.outline[3]!, FALLS.outline[4]!];
const TOP = FALLS.outline[0]!.y;
const BOTTOM = FALLS.outline[4]!.y;

function edgeAt(edge: readonly Pt[], y: number): number {
  for (let i = 1; i < edge.length; i++) {
    const a = edge[i - 1]!;
    const b = edge[i]!;
    if (y <= b.y || i === edge.length - 1) return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
  }
  return edge[0]!.x;
}

/** A point on the sheet: `u` across it (0 left, 1 right), at height `y`. */
export function sheetAt(u: number, y: number): Pt {
  const l = edgeAt(LEFT_EDGE, y);
  return { x: l + (edgeAt(RIGHT_EDGE, y) - l) * u, y };
}

/** A vertical strip of the sheet between `u0` and `u1`, from `y0` down to `y1`, a little wavy. */
export function strip(rng: Rng, u0: number, u1: number, y0: number, y1: number): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  const n = Math.max(3, Math.round((y1 - y0) / 24));
  const ph = rng.range(0, 6);
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    const w = 0.006 * Math.sin(y * 0.04 + ph);
    left.push(sheetAt(u0 + w, y));
    right.push(sheetAt(u1 + w, y));
  }
  return [...left, ...right.reverse()];
}

/** The falls, still: thin dark edges over the wet cliff, streaked washes with paper left white, the lip and the foam. */
export function* paintFalls(p: Painter, rng: Rng): Strokes {
  // reserve the sheet: the alcove's dark is lifted back to paper, less at the thin edges
  yield* p.parts.lift(FALLS.outline, { rng, amount: 0.8, deform: 0.02, spread: 0.04, layers: 6, sharpness: 0.3 });
  yield;
  yield* p.parts.lift(strip(rng, 0.1, 0.9, TOP + 4, BOTTOM), { rng, amount: 1, deform: 0.03, spread: 0.06, layers: 6, sharpness: 0.2 });
  yield;
  // the wet cliff glimpsed through the thin edges, broken where the water thickens
  for (const [u0, u1] of [[-0.01, 0.08], [0.92, 1.01]] as const) {
    for (let y = TOP + rng.range(0, 30); y < BOTTOM - 30; ) {
      const len = rng.range(50, 140);
      yield* p.parts.wash(strip(rng, u0, u1, y, Math.min(BOTTOM - 20, y + len)), WET_ROCK, {
        rng,
        deform: 0.1,
        spread: 0.15,
        layers: 6,
        opacity: rng.range(0.22, 0.36),
        edge: 0.2,
        sharpness: 0.3,
        fade: { angle: Math.PI / 2, start: 0.5, amount: 0.8 },
      });
      yield;
      y += len + rng.range(10, 50);
    }
  }
  // the sheet's shaded side (the light comes from the upper right), bled out toward the lit side
  yield* p.parts.glaze(strip(rng, 0, 0.55, TOP + 10, BOTTOM - 10), WATER.sheet, { rng, opacity: 0.22, deform: 0.1, spread: 0.2, fade: { angle: 0, start: 0.3, amount: 1, ragged: 0.8 } });
  yield;
  // the falling water: streaks of cool shadow, white paper between them
  for (let u = 0.03; u < 0.95; ) {
    const w = rng.range(0.02, 0.08);
    if (rng.chance(0.85)) {
      const y0 = TOP + rng.range(0, 60);
      const y1 = BOTTOM - rng.range(10, 90);
      const deep = rng.chance(0.3);
      yield* p.parts.wash(strip(rng, u, u + w, y0, y1), deep ? WATER.mid : WATER.sheet, {
        rng,
        deform: 0.08,
        spread: 0.14,
        layers: 6,
        opacity: deep ? rng.range(0.28, 0.42) : rng.range(0.22, 0.36),
        edge: 0.35,
        sharpness: 0.35,
        centreLift: 0.15,
        flow: 0.6,
        flowScale: 24,
        fade: { angle: rng.chance(0.6) ? Math.PI / 2 : -Math.PI / 2, start: rng.range(0.25, 0.6), amount: rng.range(0.7, 1), ragged: 0.8 },
      });
      yield;
    }
    u += w + rng.range(0.015, 0.05);
  }
  // lifted lines: the brightest falling threads drawn back out of the streaks
  for (let i = 0; i < 9; i++) {
    const u = rng.range(0.12, 0.88);
    const y0 = TOP + rng.range(20, 140);
    yield* p.parts.lift(strip(rng, u, u + rng.range(0.006, 0.014), y0, Math.min(BOTTOM - 8, y0 + rng.range(120, 260))), { rng, amount: rng.range(0.5, 0.8), deform: 0.05, spread: 0.05, layers: 4, sharpness: 0.5 });
    yield;
  }
  // the lip: a glassy, darker roll where the water bends over, a lifted gleam on top
  const lip: Pt[] = [...FALLS.lip.map((q) => ({ x: q.x, y: q.y - 2 })), ...FALLS.lip.slice().reverse().map((q) => ({ x: q.x + (q.x - 612) * 0.04, y: q.y + 14 }))];
  yield* p.parts.wash(lip, WATER.mid, { rng, deform: 0.1, spread: 0.1, layers: 6, opacity: 0.4, edge: 0.4, sharpness: 0.5, fade: { angle: Math.PI / 2, start: 0.35, amount: 1 } });
  yield;
  yield* p.parts.lift({ cx: 612, cy: 296, rx: 40, ry: 2 }, { rng, amount: 0.7, deform: 0.2, spread: 0.2, layers: 4 });
  yield;
  yield* paintFoam(p, rng);
}

/** The foam at the foot: a pale, churning mass in soft lifts, a cool shade under it. */
function* paintFoam(p: Painter, rng: Rng): Strokes {
  const { foot } = FALLS;
  yield* p.parts.glaze({ cx: foot.x + 6, cy: foot.y + 16, rx: 120, ry: 22 }, WATER.sheet, { rng, opacity: 0.3, deform: 0.3, spread: 0.3, fade: { angle: -Math.PI / 2, start: 0.4, amount: 1 } });
  yield;
  for (let i = 0; i < 9; i++) {
    const t = (i / 8) * 2 - 1;
    const cx = foot.x + t * 92 + rng.range(-10, 10);
    const cy = foot.y + 2 + Math.abs(t) * 8 + rng.range(-5, 5);
    const r = 34 - Math.abs(t) * 18 + rng.range(-4, 6);
    yield* p.parts.lift(blob(cx, cy, r, r * 0.42, rng, { irregularity: 0.35, points: 14 }), { rng, amount: rng.range(0.75, 0.95), deform: 0.3, spread: 0.3, layers: 5, sharpness: 0.05, edge: 0 });
    yield;
  }
  // mist rising off the foam into the base of the sheet
  yield* p.parts.lift({ cx: foot.x, cy: foot.y - 26, rx: 80, ry: 30 }, { rng, amount: 0.45, deform: 0.3, spread: 0.4, layers: 5, sharpness: 0.05 });
  yield;
}
