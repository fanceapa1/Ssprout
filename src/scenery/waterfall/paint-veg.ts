/**
 * The waterfall's distance (S8): the far ridge, a nearer one and a tree line on it. On white in world
 * units, in parts (ADR 0226, 0238). docs/systems/scenery.md › Waterfall › Painting.
 */
import type { Rng } from '../../core/rng';
import { PIGMENTS, createSimplex2D, mix, smoothPath, type Painter } from '../../paint';
import type { Pt } from '../../render/viewport';
import { atmos, type Strokes } from '../../scene/paint-land';
import { FAR_RIDGE } from './layout';

/** The far ridge in cool blue-grey, a nearer ridge under it, and a far tree line on that. */
export function* paintFarRidge(p: Painter, rng: Rng): Strokes {
  yield* p.parts.wash(FAR_RIDGE, atmos(mix(PIGMENTS.bellflower, PIGMENTS.stoneDark, 0.45), 0.45), {
    rng,
    deform: 0.03,
    spread: 0.05,
    opacity: 0.42,
    edge: 0.3,
    edgeWidth: 2.5,
    sharpness: 0.6,
    centreLift: 0.1,
    granulation: 0.12,
    flow: 0.5,
    flowScale: 160,
    fade: { angle: Math.PI / 2, start: 0.2, amount: 1, ragged: 0.5 },
  });
  yield;
  const near = smoothPath(
    [
      { x: 990, y: 414 },
      { x: 1110, y: 398 },
      { x: 1250, y: 408 },
      { x: 1390, y: 394 },
      { x: 1540, y: 404 },
      { x: 1700, y: 396 },
    ],
    20,
  );
  yield* p.parts.wash([...near, { x: 1700, y: 480 }, { x: 990, y: 480 }], atmos(mix(PIGMENTS.sage, PIGMENTS.celadonDeep, 0.45), 0.6), {
    rng,
    deform: 0.04,
    spread: 0.06,
    opacity: 0.34,
    edge: 0.28,
    edgeWidth: 2,
    sharpness: 0.55,
    granulation: 0.1,
    flow: 0.5,
    flowScale: 140,
    fade: { angle: Math.PI / 2, start: 0.3, amount: 0.9, ragged: 0.5 },
  });
  yield;
  // a scalloped far tree line along the nearer ridge, broken into stands
  const noise = createSimplex2D(rng.fork('treeline'));
  const top: Pt[] = [];
  for (let x = 1000; x <= 1700; x += 6) {
    const stand = Math.max(0, noise(x / 90, 1.7) + 0.25);
    const canopy = 0.5 + 0.5 * noise(x / 22, 0.5) + 0.35 * Math.abs(noise(x / 8, 3.1));
    top.push({ x, y: 412 - stand * (4 + canopy * 14) });
  }
  yield* p.parts.wash([...top, { x: 1700, y: 432 }, { x: 1000, y: 432 }], atmos(mix(PIGMENTS.olive, PIGMENTS.celadonDeep, 0.4), 0.45), {
    rng,
    deform: 0.02,
    spread: 0.04,
    opacity: 0.32,
    edge: 0.32,
    edgeWidth: 1.5,
    sharpness: 0.65,
    flow: 0.5,
    flowScale: 40,
    fade: { angle: Math.PI / 2, start: 0.4, amount: 0.9 },
  });
}
