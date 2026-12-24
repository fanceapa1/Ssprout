import type { Pt } from '../render/viewport';

/** How fast a finger was going when it lifted (docs/systems/camera.md › Fingers). */
export interface Flick {
  reset(): void;
  add(t: number, p: Pt): void;
  /** CSS px/s at time `t` (ms) */
  speed(t: number): Pt;
}

/** ms of movement that count, and how long a finger may rest before it lifts and still flick */
const WINDOW = 90;
const RESTED = 60;

export function createFlick(): Flick {
  let seen: Array<Pt & { t: number }> = [];
  return {
    reset() {
      seen = [];
    },
    add(t, p) {
      seen = [...seen.filter((s) => t - s.t <= WINDOW), { t, x: p.x, y: p.y }];
    },
    speed(t) {
      const last = seen.at(-1);
      const first = seen.find((s) => t - s.t <= WINDOW + RESTED);
      if (!last || !first || t - last.t > RESTED || last.t - first.t < 8) return { x: 0, y: 0 };
      const k = 1000 / (last.t - first.t);
      return { x: (last.x - first.x) * k, y: (last.y - first.y) * k };
    },
  };
}
