/**
 * The waterfall garden's stream (PV2): shallow water running over its cobbles, darker down the
 * channel, drawn out along the flow, white where it breaks on a stone; and its banks. On white, in
 * parts. docs/systems/scenery.md › Waterfall › Painting › Water.
 */
import type { Rng } from '../../core/rng';
import { PAPER_WHITE, PIGMENTS, blob, bounds, createSimplex2D, insetPolygon, mix, padRect, type Painter } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { mirrorInto, rockOutline, sliver, spanAt } from '../../scene/paint-pond';
import { POOL, ROCKS, STREAM_LINE } from './geometry';
import { DEEPS, LIFT, paintShore } from './paint-pool';
import { WET_ROCK } from './paint-rocks';
import { box } from './rock-marks';
import { POOL_EDGE, STREAM_EDGE, STREAM_SEDGE, STREAM_SHORE, STREAM_STONES, gravelAt, smooth, streamAt } from './water-form';

const LAST = STREAM_LINE.length - 1;
const IN_STREAM = ROCKS.filter((r) => ['rock-stream', 'rock-stream-bank', 'rock-outflow'].includes(r.id));

/** Water drawn out along the flow from `s0` to `s1`: `w` units at its widest, pointed at both ends. */
function thread(s0: number, s1: number, side: number, w: number, sway: number): Pt[] {
  const l: Pt[] = [];
  const r: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const q = streamAt(s0 + (s1 - s0) * t, side + sway * Math.sin(t * 5));
    const h = (w / 2) * Math.sin(Math.PI * t) ** 0.8;
    l.push({ x: q.x - h * 0.5, y: q.y - h });
    r.push({ x: q.x + h * 0.5, y: q.y + h });
  }
  return [...l, ...r.reverse()];
}

function ribbon(half: number, mid: (s: number) => number): Pt[] {
  const l: Pt[] = [];
  const r: Pt[] = [];
  for (let s = 0; s <= LAST; s += 0.25) {
    l.push(streamAt(s, mid(s) - half));
    r.push(streamAt(s, mid(s) + half));
  }
  return [...l, ...r.reverse()];
}

export function* paintStream(p: Painter, rng: Rng): Strokes {
  // the banks' washes come off, but not the pool the stream runs out of
  const { ctx } = p;
  ctx.save();
  ctx.beginPath();
  ctx.rect(-1e4, -1e4, 2e4, 2e4);
  POOL_EDGE.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
  ctx.closePath();
  ctx.clip('evenodd');
  yield* p.parts.lift(STREAM_EDGE, { rng, amount: 0.97, deform: 0.004, spread: 0.01, layers: 10, sharpness: 0.6, edge: 0 });
  ctx.restore();
  yield;
  const area = padRect(bounds(STREAM_EDGE), 6);
  const wander = createSimplex2D(rng.fork('wander'));
  const L = p.layer(area);
  L.ctx.save();
  L.clip(STREAM_EDGE);
  L.fill(box(area.x, area.y, area.x + area.w, area.y + area.h), mix(DEEPS.pale, DEEPS.bed, 0.3), 0.5);
  // the current cuts toward the outside of each bend and is deepest there
  const outside = (s: number) => 0.34 * Math.sin((s - 1.2) * 0.95) * -1;
  for (let k = 0; k < 11; k++) L.fill(ribbon(0.8 - k * 0.062, (s) => outside(s) + 0.1 * wander(s * 1.4, k * 0.4)), k < 6 ? DEEPS.green : DEEPS.deep, 0.075);
  L.flush();
  yield;
  // shade under the far bank, and the warm bed where it is shallow
  for (const q of STREAM_SHORE) {
    if (q.ny > 0.25) continue;
    for (const [d, a] of [[13, 0.05], [8, 0.08], [4.5, 0.13]] as const) L.fill(blob(q.x - q.nx * d * 0.5, q.y - q.ny * d * 0.5 + 2, 7, d * 0.62, rng, { points: 9, irregularity: 0.2 }), DEEPS.dark, a);
  }
  for (let k = 0; k < 6; k++) for (const side of [-1, 1]) L.fill(ribbon(0.16 + k * 0.045, (s) => side * (0.95 + 0.12 * wander(s * 2, side * 3 + k))), DEEPS.bed, 0.06);
  // the mouth: the stream's first water is the pool's
  for (let k = 0; k < 8; k++) L.lift(insetPolygon(POOL_EDGE, -6 + k * 3.4), 0.26);
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.94, edge: 0.12, edgeWidth: 2.4, sharpness: 0.16, centreLift: 0.03, granulation: 0.36, granules: 0.05, flow: 0.36, flowScale: 50 });
  yield;
  yield* bed(p, rng.fork('bed'));
  yield* current(p, rng.fork('current'));
}

/** Cobbles seen through the water, the standing stones' reflections, and dark threads of the current. */
function* bed(p: Painter, rng: Rng): Strokes {
  const L = p.layer(padRect(bounds(STREAM_EDGE), 6));
  L.ctx.save();
  L.clip(STREAM_EDGE);
  for (let i = 0; i < 520; i++) {
    const [s, side] = [rng.range(0.1, LAST), rng.range(-1, 1)];
    const q = streamAt(s, side);
    const shallow = 0.35 + 0.65 * smooth(0.25, 0.85, Math.abs(side + 0.34 * Math.sin((s - 1.2) * 0.95)));
    const r = rng.range(1.2, 6.4) * (0.7 + 0.08 * s);
    const [pig, a] = [rng.pick([DEEPS.bedDark, DEEPS.bedDark, PIGMENTS.stoneDark, WET_ROCK, mix(PIGMENTS.stoneWarm, PIGMENTS.wood, 0.4)]), rng.range(0.16, 0.5) * shallow];
    L.fill(blob(q.x, q.y, r * 1.45, r * 0.56, rng, { points: 12, irregularity: 0.16 }), pig, a);
  }
  L.flush();
  yield;
  for (const r of IN_STREAM) {
    const outline = rockOutline(r, 11).map((q) => ({ x: 2 * r.x - q.x, y: q.y }));
    mirrorInto(L, rng, r.y - 8, r.y + r.h * 0.46, (y) => spanAt(outline, r.y - Math.max(r.h * 0.22, (y - r.y) / 0.6)), mix(WET_ROCK, DEEPS.deep, 0.35), 0.5);
  }
  for (let i = 0; i < 90; i++) {
    const s = rng.range(0, LAST - 0.3);
    L.fill(thread(s, s + rng.range(0.16, 0.6), rng.range(-0.75, 0.75), rng.range(0.8, 2.2) * (0.8 + 0.07 * s), rng.range(-0.05, 0.05)), DEEPS.deep, rng.range(0.16, 0.4));
  }
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ opacity: 0.8, edge: 0.2, edgeWidth: 1.1, sharpness: 0.38, centreLift: 0.04, granulation: 0.3, flow: 0.45, flowScale: 26 });
  yield;
}

/** Where the bed drops and the water breaks white across it: places along the stream. */
const RIFFLES = [1.25, 2.7, 4.7, 6.3] as const;

/** Light drawn out along the current, the riffles, and the white water round each stone. */
function* current(p: Painter, rng: Rng): Strokes {
  const L = p.layer(padRect(bounds([...STREAM_EDGE, ...POOL]), 6));
  L.ctx.save();
  L.clip(STREAM_EDGE);
  for (let i = 0; i < 120; i++) {
    const s = rng.range(-0.2, LAST - 0.2);
    L.fill(thread(s, s + rng.range(0.1, 0.5), rng.range(-0.86, 0.86), rng.range(0.7, 1.9) * (0.8 + 0.07 * s), rng.range(-0.05, 0.05)), PAPER_WHITE, rng.range(0.2, 0.62));
  }
  L.flush();
  yield;
  for (const at of RIFFLES) {
    for (let i = 0; i < 46; i++) {
      const side = rng.range(-0.92, 0.92);
      const drop = 0.1 * Math.cos(side * 2.2) + rng.gaussian(0, 0.5) * 0.16;
      const q = streamAt(at + drop, side);
      if (gravelAt(q.x, q.y) > 0.6) continue;
      const w = rng.range(3, 13) * (0.8 + 0.08 * at);
      L.fill(sliver(q.x - w / 2, q.x + w / 2, q.y, rng.range(0.9, 2.8), rng.range(-1.6, 1.8)), PAPER_WHITE, rng.range(0.35, 0.85) * (1 - Math.min(0.7, Math.abs(drop) * 2)));
    }
  }
  L.flush();
  yield;
  for (const r of IN_STREAM) {
    // a pale collar where the water piles up, then a wake trailing off below the stone
    for (let i = 0; i < 34; i++) {
      const u = rng.range(-1, 1);
      const w = rng.range(4, 15);
      L.fill(sliver(r.x + u * r.w * 0.56 - w / 2, r.x + u * r.w * 0.56 + w / 2, r.y - r.h * 0.12 * u * u + rng.range(0, 4.5), rng.range(0.8, 2.4), rng.range(-1, 1.6)), PAPER_WHITE, rng.range(0.4, 0.85));
    }
    for (const e of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const t = rng.next();
        const w = rng.range(5, 16) * (1 - 0.4 * t);
        const x = r.x + e * r.w * (0.48 - 0.14 * t) + rng.range(-3, 3);
        L.fill(sliver(x - w / 2, x + w / 2, r.y + 3 + t * r.h * 0.55, rng.range(0.7, 1.8), rng.range(-1, 1)), PAPER_WHITE, rng.range(0.25, 0.65) * (1 - t * 0.7));
      }
    }
  }
  L.ctx.restore();
  L.flush();
  yield;
  yield* L.dryParts({ ...LIFT, opacity: 0.76 });
  yield;
}

export const paintStreamShore = (p: Painter, rng: Rng): Strokes => paintShore(p, rng, { shore: STREAM_SHORE, stones: STREAM_STONES, sedge: STREAM_SEDGE });
