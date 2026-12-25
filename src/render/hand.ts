/** Fingers on the painting (docs/systems/camera.md › Fingers, ADR 0444). Pure; time enters only as `step(dt)`. */
import { centreRange, type CameraPose, type Inset } from './camera';
import type { Pt, Viewport } from './viewport';

/** How a fling slows down: the time constant (s) of iOS's normal scrolling, 0.998 per ms. */
export const FLING_TAU = 0.5;
/** The spring back to the limits, critically damped (rad/s). */
export const SPRING = 14;
/** The furthest a drag can pull the painting past an edge, as a share of the stage: there is only paper beside it. */
export const EDGE_GIVE = 0.15;
/** The furthest a pinch can pull past the zoom limits (natural log of the factor). */
export const ZOOM_GIVE = { out: 0.06, in: 0.3 };
/** The share of a pull that is followed right past a limit (iOS's 0.55). */
const FIRST = 0.55;
/** Slower than this (CSS px/s) the view stands still; a faster fling than the second is held to it. */
const STILL = 12;
const FASTEST = 6000;
/** The fastest it may run into an edge, so that the spring gives way by 55 px at most. */
const AT_EDGE = 2000;
/** An exponential of a logarithm is a hair off the limit it came from. */
const HAIR = 1e-9;
/** An axis with less room than this (CSS px) gives way less, and with none not at all. */
const ROOM = 80;

/** What is followed of a pull `over` past a limit, never more than `most`. */
export const give = (over: number, most: number): number => (over <= 0 || most <= 0 ? 0 : most * (1 - 1 / ((over * FIRST) / most + 1)));
/** The pull that `give` shows as `shown`. */
export const pulled = (shown: number, most: number): number => (shown <= 0 || most <= 0 ? 0 : (most / FIRST) * (1 / (1 - Math.min(shown / most, 0.99)) - 1));

export interface PullOptions {
  base: Viewport;
  pose: CameraPose;
  inset: Inset;
  limits: { min: number; max: number };
  /** reduced motion: stops at the limits and where it is let go */
  firm: boolean;
}

export interface Pull {
  drag(from: Pt, to: Pt, factor: number): CameraPose;
  release(speed: Pt): void;
  /** a card opened or closed: other limits from here on, nothing moves by it */
  reach(inset: Inset): void;
  /** the fingers are off and the view still moves */
  free(): boolean;
  step(dt: number): CameraPose;
}

type Axis = 'x' | 'y';

export function createPull({ base, pose: start, inset: covered, limits, firm }: PullOptions): Pull {
  let inset = covered;
  const stage = { x: base.cssW, y: base.cssH };
  const lnMin = Math.log(limits.min);
  const lnMax = Math.log(limits.max);

  const range = (zoom: number, a: Axis): [lo: number, hi: number] => {
    const r = centreRange(base, zoom, inset);
    return a === 'x' ? [r.x0, r.x1] : [r.y0, r.y1];
  };
  /** the most an axis gives way, in world units */
  const most = (zoom: number, a: Axis): number => {
    if (firm) return 0;
    const px = base.scale * zoom;
    const [lo, hi] = range(zoom, a);
    return (stage[a] * EDGE_GIVE * Math.min(1, ((hi - lo) * px) / ROOM)) / px;
  };
  const soft = (zoom: number, a: Axis, v: number): number => {
    const [lo, hi] = range(zoom, a);
    const m = most(zoom, a);
    return v < lo ? lo - give(lo - v, m) : v > hi ? hi + give(v - hi, m) : v;
  };
  const unsoft = (zoom: number, a: Axis, v: number): number => {
    const [lo, hi] = range(zoom, a);
    const m = most(zoom, a);
    return v < lo ? lo - pulled(lo - v, m) : v > hi ? hi + pulled(v - hi, m) : v;
  };
  const softZoom = (ln: number): number =>
    Math.exp(ln < lnMin ? lnMin - give(lnMin - ln, firm ? 0 : ZOOM_GIVE.out) : ln > lnMax ? lnMax + give(ln - lnMax, firm ? 0 : ZOOM_GIVE.in) : ln);
  const unsoftZoom = (zoom: number): number => {
    const ln = Math.log(zoom);
    return ln < lnMin ? lnMin - pulled(lnMin - ln, ZOOM_GIVE.out) : ln > lnMax ? lnMax + pulled(ln - lnMax, ZOOM_GIVE.in) : ln;
  };

  let shown = { ...start };
  /** where the fingers would have it without any limits: the centre, and the zoom's logarithm */
  const raw = { x: unsoft(start.zoom, 'x', start.x), y: unsoft(start.zoom, 'y', start.y), ln: unsoftZoom(start.zoom) };
  let last: Pt = { x: stage.x / 2, y: stage.y / 2 };
  let speed: Pt | null = null;
  let zoomSpeed = 0;

  /** move the centre so that the world point under `from` at one zoom is under `to` at another */
  const carry = (c: Pt, z0: number, from: Pt, z1: number, to: Pt): void => {
    for (const a of ['x', 'y'] as const) c[a] += (from[a] - stage[a] / 2) / (base.scale * z0) - (to[a] - stage[a] / 2) / (base.scale * z1);
  };

  /** one axis after `dt`: running on and slowing down inside the limits, springing back outside */
  function run(a: Axis, zoom: number, dt: number): void {
    const px = base.scale * zoom;
    const [lo, hi] = range(zoom, a);
    // the centre moves against the fingers
    let v = -speed![a] / px;
    let p = shown[a];
    const inside = p >= lo && p <= hi;
    if (hi - lo < 0.5 / px) {
      p = Math.min(hi, Math.max(lo, p));
      v = 0;
    } else if (inside) {
      const k = Math.exp(-dt / FLING_TAU);
      p += v * FLING_TAU * (1 - k);
      v *= k;
      const past = p < lo || p > hi;
      if (past) v = Math.sign(v) * Math.min(Math.abs(v), AT_EDGE / px) * Math.min(1, ((hi - lo) * px) / ROOM);
    } else {
      const edge = p < lo ? lo : hi;
      const from = p - edge;
      const k = Math.exp(-SPRING * dt);
      const c = v + SPRING * from;
      p = edge + (from + c * dt) * k;
      v = (v - SPRING * c * dt) * k;
      if (Math.abs(p - edge) * px < 0.3 && Math.abs(v) * px < STILL) [p, v] = [edge, 0];
    }
    if (Math.abs(v) * px < STILL && p >= lo && p <= hi) v = 0;
    shown = { ...shown, [a]: p };
    speed![a] = -v * px;
  }

  const rests = (): boolean => {
    const r = centreRange(base, shown.zoom, inset);
    const inside = shown.x >= r.x0 && shown.x <= r.x1 && shown.y >= r.y0 && shown.y <= r.y1;
    return inside && shown.zoom >= limits.min * (1 - HAIR) && shown.zoom <= limits.max * (1 + HAIR) && speed!.x === 0 && speed!.y === 0;
  };

  return {
    drag(from, to, factor) {
      speed = null;
      last = { ...to };
      raw.ln += Number.isFinite(factor) && factor > 0 ? Math.log(factor) : 0;
      if (firm) raw.ln = Math.min(lnMax, Math.max(lnMin, raw.ln));
      const zoom = softZoom(raw.ln);
      carry(raw, shown.zoom, from, zoom, to);
      shown = { zoom, x: soft(zoom, 'x', raw.x), y: soft(zoom, 'y', raw.y) };
      // nothing to pull back through first
      if (firm) Object.assign(raw, { x: shown.x, y: shown.y });
      return shown;
    },
    release(by) {
      const v = Math.hypot(by.x, by.y);
      const k = firm || !(v >= STILL) ? 0 : Math.min(1, FASTEST / v);
      speed = { x: by.x * k, y: by.y * k };
      zoomSpeed = 0;
      if (firm || rests()) speed = null;
    },
    reach(next) {
      inset = next;
      raw.x = unsoft(shown.zoom, 'x', shown.x);
      raw.y = unsoft(shown.zoom, 'y', shown.y);
    },
    free: () => speed !== null,
    step(dt) {
      if (!speed || !(dt > 0)) return shown;
      const ln = Math.log(shown.zoom);
      const edge = ln < lnMin - HAIR ? lnMin : ln > lnMax + HAIR ? lnMax : null;
      if (edge !== null) {
        const c = zoomSpeed + SPRING * (ln - edge);
        const k = Math.exp(-SPRING * dt);
        const off = (ln - edge + c * dt) * k;
        zoomSpeed = (zoomSpeed - SPRING * c * dt) * k;
        const zoom = Math.abs(off) > 0.0005 ? Math.exp(edge + off) : edge === lnMin ? limits.min : limits.max;
        const c1 = { x: shown.x, y: shown.y };
        carry(c1, shown.zoom, last, zoom, last);
        shown = { zoom, ...c1 };
      }
      run('x', shown.zoom, dt);
      run('y', shown.zoom, dt);
      if (rests()) speed = null;
      return shown;
    },
  };
}
