/**
 * The land: sky, distant hills, the waterfall's stepping stones, the unpainted-paper margins. Painted
 * on white in world units (the painter's transform maps world → bitmap); the paper is multiplied last.
 */
import type { Rng } from '../core/rng';
import { PIGMENTS, createSimplex2D, lighten, mix, smoothPath, type Painter, type Pigment } from '../paint';
import { WORLD_H, WORLD_W, type Pt } from '../render/viewport';
import type { Stone } from './geometry';
import { HILLS } from './layout';

/**
 * A paint step's marks, painted lazily: the generator yields after each mark (or batch of marks)
 * so the cooperative painter can hand the main thread back between them (ADR 0226). Draining it
 * paints exactly what one uninterrupted call would: the marks, their order and the rng draws
 * behind them are the same however often it pauses.
 */
export type Strokes = Generator<void, void, undefined>;

/** Aerial perspective: far things are paler and cooler (toward a blue-grey haze). */
export function atmos(p: Pigment, distance: number): Pigment {
  if (distance <= 0) return p;
  return lighten(mix(p, '#b9c4c6', distance * 0.35), distance * 0.32);
}

/** A barely-there sky: a cool wash high up dying into paper, a warm haze at the horizon. */
export function* paintSky(p: Painter, rng: Rng): Strokes {
  const top: Pt[] = [
    { x: -60, y: -60 },
    { x: WORLD_W + 60, y: -60 },
    { x: WORLD_W + 60, y: 250 },
    { x: 1100, y: 230 },
    { x: 500, y: 260 },
    { x: -60, y: 240 },
  ];
  yield* p.parts.wetInWet(top, lighten(mix(PIGMENTS.bellflower, PIGMENTS.celadon, 0.55), 0.42), PIGMENTS.washiDeep, {
    rng,
    angle: Math.PI / 2,
    split: 0.35,
    softness: 0.6,
    deform: 0.05,
    opacity: 0.16,
    edge: 0.08,
    centreLift: 0.1,
    granulation: 0.05,
    flow: 0.6,
    flowScale: 260,
    fade: { angle: Math.PI / 2, start: 0.35, amount: 1, ragged: 0.5 },
  });
  yield;
  // a warm haze low in the sky
  yield* p.parts.glaze({ cx: 860, cy: 300, rx: 760, ry: 70 }, lighten(PIGMENTS.gold, 0.25), {
    rng,
    opacity: 0.07,
    fade: { angle: -Math.PI / 2, start: 0.3, amount: 1 },
  });
}

/** Ridge polygon: smooth top through `ridge`, closed down to `baseY`. */
function ridgePolygon(ridge: Pt[], baseY: number): Pt[] {
  const top = smoothPath(ridge, 24);
  return [...top, { x: top[top.length - 1]!.x, y: baseY }, { x: top[0]!.x, y: baseY }];
}

/** Two pale ridges of distant hills, cool and soft, dissolving downward into the far bank. */
export function* paintHills(p: Painter, rng: Rng): Strokes {
  for (const h of HILLS) {
    const pig = h.distance >= 1 ? mix(PIGMENTS.bellflower, PIGMENTS.sageLight, 0.55) : mix(PIGMENTS.sage, PIGMENTS.celadon, 0.5);
    yield* p.parts.wash(ridgePolygon(h.ridge, 470), atmos(pig, h.distance * 0.9), {
      rng,
      deform: 0.04,
      spread: 0.06,
      opacity: h.distance >= 1 ? 0.2 : 0.24,
      edge: 0.28,
      edgeWidth: 3,
      sharpness: 0.55,
      centreLift: 0.1,
      granulation: 0.1,
      flow: 0.5,
      flowScale: 160,
      fade: { angle: Math.PI / 2, start: 0.25, amount: 1, ragged: 0.5 },
    });
    yield;
  }
  // a far tree line on the second ridge: one soft wash with a scalloped (canopy) top
  const noise = createSimplex2D(rng.fork('treeline'));
  const top: Pt[] = [];
  for (let x = 470; x <= 1180; x += 7) {
    const env = Math.sin(((x - 470) / 710) * Math.PI) ** 0.6; // swells in the middle, dies at the ends
    const canopy = 0.5 + 0.5 * noise(x / 26, 0.5) + 0.35 * Math.abs(noise(x / 9, 3.1));
    top.push({ x, y: 398 - env * (6 + canopy * 16) });
  }
  const band = [...top, { x: 1180, y: 420 }, { x: 470, y: 420 }];
  yield* p.parts.wash(band, atmos(mix(PIGMENTS.sage, PIGMENTS.celadon, 0.3), 0.7), {
    rng,
    deform: 0.02,
    spread: 0.05,
    opacity: 0.2,
    edge: 0.3,
    edgeWidth: 2,
    sharpness: 0.6,
    centreLift: 0.05,
    flow: 0.5,
    flowScale: 40,
    fade: { angle: Math.PI / 2, start: 0.35, amount: 0.9 },
  });
}

/**
 * The stepping stones themselves — painted after the paper margins so the near stones stay
 * crisp where the grass around them dissolves (the eye follows them in from the bottom edge).
 */
export function* paintStones(p: Painter, rng: Rng, stones: readonly Stone[]): Strokes {
  for (const s of stones) {
    const k = Math.max(0, Math.min(1, (s.y - 700) / 300)); // 0 far .. 1 near
    // the shallow hollow the stone is bedded in: cool, offset down-right (light from upper left)
    yield* p.parts.glaze({ cx: s.x + s.rx * 0.04, cy: s.y + s.ry * 0.3, rx: s.rx * 1.04, ry: s.ry * 0.7 }, mix(PIGMENTS.stoneDark, PIGMENTS.sage, 0.4), {
      rng,
      opacity: 0.2 + 0.05 * k,
    });
    yield;
    yield* p.parts.stone(
      { cx: s.x, cy: s.y, rx: s.rx, ry: s.ry, rotation: rng.range(-0.06, 0.06) },
      {
        rng,
        pigment: mix(PIGMENTS.stone, PIGMENTS.stoneWarm, 0.35),
        warm: 0.4,
        moss: k > 0.4 ? 0.14 : 0.05,
        granulation: 0.5,
        ink: 0.22 + 0.14 * k,
        groundShadow: false,
        patches: rng.int(1, 3),
      },
    );
    yield;
  }
}

/**
 * Unpainted-paper margins: lift everything back toward bare paper near the edges of the sheet (a
 * real painting stops before the edge). One continuous field, not nested bands (ADR 0185): the
 * lift grows smoothly toward each edge (deepest at the bottom corners, lightest along the pale
 * sky), and its front wanders with world-anchored noise, so it reads as a soft ragged dissolve at
 * any zoom and the overview and a detail painting compute the same value for the same place.
 * A picture that shows the world from over its top (`above`, ADR 0434) goes on that far and keeps its top.
 */
export function* paintMargins(p: Painter, rng: Rng, above = 0): Strokes {
  const sheet = { x: -10, y: -10, w: WORLD_W + 20, h: WORLD_H + 20 };
  let L = p.layer(sheet);
  if (L.empty) {
    yield* L.dryParts(MARGIN_DRY);
    return;
  }
  let inv = L.ctx.getTransform().inverse();
  const over = above > 0 && inv.f < -0.5;
  if (over) {
    yield* L.dryParts(MARGIN_DRY);
    L = p.layer({ ...sheet, y: sheet.y - above, h: sheet.h + above }, sheet);
    inv = L.ctx.getTransform().inverse();
  }
  const field = marginField(createSimplex2D(rng.fork('margin')), !over);
  const c = L.ctx;
  const W = c.canvas.width;
  const H = c.canvas.height;
  // the field is smooth at the scale of a few buffer pixels: sample it every STEP px and
  // interpolate (a sixteenth of the noise evaluations)
  const STEP = 4;
  const gw = Math.ceil(W / STEP) + 1;
  const gh = Math.ceil(H / STEP) + 1;
  const grid = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const px = gx * STEP + 0.5;
      const py = gy * STEP + 0.5;
      grid[gy * gw + gx] = field(inv.a * px + inv.c * py + inv.e, inv.b * px + inv.d * py + inv.f);
    }
  }
  yield;
  const img = c.createImageData(W, H);
  const d = img.data;
  const [pr, pg, pb] = [255, 253, 248];
  for (let gy = 0; gy < gh - 1; gy++) {
    for (let gx = 0; gx < gw - 1; gx++) {
      const a00 = grid[gy * gw + gx]!;
      const a10 = grid[gy * gw + gx + 1]!;
      const a01 = grid[(gy + 1) * gw + gx]!;
      const a11 = grid[(gy + 1) * gw + gx + 1]!;
      if (a00 <= 0.002 && a10 <= 0.002 && a01 <= 0.002 && a11 <= 0.002) continue;
      for (let y = gy * STEP, ye = Math.min(H, y + STEP); y < ye; y++) {
        const v = (y - gy * STEP) / STEP;
        const l = a00 + (a01 - a00) * v;
        const r = a10 + (a11 - a10) * v;
        for (let x = gx * STEP, xe = Math.min(W, x + STEP); x < xe; x++) {
          const a = l + (r - l) * ((x - gx * STEP) / STEP);
          if (a <= 0.002) continue;
          const i = (y * W + x) * 4;
          d[i] = pr;
          d[i + 1] = pg;
          d[i + 2] = pb;
          d[i + 3] = a * 255;
        }
      }
    }
  }
  c.putImageData(img, 0, 0);
  yield;
  yield* L.dryParts(MARGIN_DRY);
}

const MARGIN_DRY = { opacity: 1, edge: 0.04, edgeWidth: 6, sharpness: 0.15, centreLift: 0, granulation: 0.05, flow: 0.6, flowScale: 120, blend: 'source-over' as const };

/** Margin widths (world units): the sides (deeper toward the bottom), the top (the sky is pale already) and the bottom. */
export const MARGIN = { side: 200, sideBottom: 1.6, top: 77, bottom: 166, maxLift: 0.87 } as const;

/**
 * The margins' lift (0..1) at a world point. Each edge contributes a ramp from 1 at the sheet's
 * edge to 0 at its width (plus a little), its front perturbed by two octaves of noise; the edges
 * (all but the top without `top`) combine as a soft maximum so the corners cut deeper, and the lift eases in without a kink.
 */
export function marginField(noise: (x: number, y: number) => number, top = true): (x: number, y: number) => number {
  const reach = MARGIN.side * MARGIN.sideBottom + 40;
  return (x, y) => {
    const dl = x;
    const dr = WORLD_W - x;
    const dt = y;
    const db = WORLD_H - y;
    const yb = Math.max(0, Math.min(1, (y - WORLD_H / 2) / (WORLD_H / 2)));
    const ws = MARGIN.side * (1 + (MARGIN.sideBottom - 1) * yb);
    // far from every edge: nothing to lift (most of the sheet)
    if (Math.min(dl, dr) > ws + 40 && dt > MARGIN.top + 40 && db > MARGIN.bottom + 40 && Math.min(dl, dr) > reach) return 0;
    // the wandering front: low-frequency drift plus a finer raggedness, in world units
    const nd = 26 * noise(x / 120, y / 120) + 9 * noise(x / 34 + 17.3, y / 34 - 4.1);
    const ramp = (dist: number, width: number) => {
      const t = (width + 10 - (dist + nd * (width / MARGIN.side) ** 0.5)) / (width + 10);
      return t <= 0 ? 0 : t >= 1 ? 1 : t;
    };
    const m = 2.6;
    const s = ramp(dl, ws) ** m + ramp(dr, ws) ** m + (top ? ramp(dt, MARGIN.top) ** m : 0) + ramp(db, MARGIN.bottom) ** m;
    if (s <= 0) return 0;
    const c = Math.min(1, s ** (1 / m));
    // nine stacked 20 % lifts became this curve: 1 − 0.8^(9c), eased in at c = 0
    const e = c * c * (2 - c);
    return Math.min(MARGIN.maxLift, 1 - 0.8 ** (9 * e));
  };
}
