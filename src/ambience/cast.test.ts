import { describe, expect, it } from 'vitest';
import { gardenScene } from '../scene/geometry';
import { GARDEN_SKY_LAYOUT } from '../scenery/japanese-garden/sky';
import { WATERFALL } from '../scenery/waterfall';
import { only, pinnedState } from './daylight';
import { rockShadow } from './cast';
import { castShadow, type SunSide } from './sky-layout';

const state = (p: Parameters<typeof only>[0]) => pinnedState(only(p));
const sided = (s: 1 | -1) => ({ ...GARDEN_SKY_LAYOUT, sunSide: { sunrise: s, sunset: s } satisfies SunSide });
const LOW = ['sunrise', 'sunset'] as const;
const ROCKS = [...gardenScene.rocks, ...WATERFALL.geometry.rocks];
const ALTITUDES = [-4, 0, 3, 9, 20];

/** Where a shadow lies: its box, and its lowest point on each side of the boulder. */
const reachOf = (shape: readonly { x: number; y: number }[]) => ({
  x0: Math.min(...shape.map((q) => q.x)),
  x1: Math.max(...shape.map((q) => q.x)),
  y0: Math.min(...shape.map((q) => q.y)),
  y1: Math.max(...shape.map((q) => q.y)),
});

describe('boulder shadows (S10c)', () => {
  it('with the sun on the other side, a boulder casts the exact mirror of its shadow', () => {
    for (const p of LOW) {
      for (const alt of ALTITUDES) {
        const s = { ...state(p), sunAltitude: alt };
        // sun side +1 (sun on the right) throws the shadow left; −1 throws it right
        const left = castShadow(s, sided(1));
        const right = castShadow(s, sided(-1));
        expect(left.dx).toBe(-right.dx);
        for (const r of ROCKS) {
          const l = rockShadow(r, left);
          const g = rockShadow(r, right);
          l.shape.forEach((q, i) => {
            expect(q.x - r.x).toBeCloseTo(-(g.shape[i]!.x - r.x), 9);
            expect(q.y).toBe(g.shape[i]!.y);
          });
          expect(l.fade).toBe(Math.PI - g.fade!);
        }
      }
    }
  });

  it('starts under the stone and reaches away from a low sun, almost flat', () => {
    for (const p of LOW) {
      for (const sh of [castShadow(state(p), sided(1)), castShadow(state(p), sided(-1))]) {
        for (const r of ROCKS) {
          const { x0, x1, y0, y1 } = reachOf(rockShadow(r, sh).shape);
          const [away, behind] = sh.dx > 0 ? [x1 - r.x, r.x - x0] : [r.x - x0, x1 - r.x];
          expect(away).toBeGreaterThan(r.w / 2);
          expect(behind).toBeGreaterThan(r.w * 0.4);
          expect(behind).toBeLessThan(r.w / 2);
          expect(y1 - y0).toBeLessThan(r.h * 0.5);
        }
      }
    }
  });

  // it was an ellipse beside the stone, lying loose on the lawn (AJ5)
  it('a short shadow (midday, night) is a pool under the stone with no fade', () => {
    for (const p of ['midday', 'night'] as const) {
      const sh = castShadow(state(p));
      for (const r of ROCKS) {
        const o = rockShadow(r, sh);
        expect(o.fade).toBeNull();
        const { x0, x1, y0, y1 } = reachOf(o.shape);
        expect(x0).toBeGreaterThan(r.x - r.w * 0.72);
        expect(x1).toBeLessThan(r.x + r.w * 0.58);
        expect(y0).toBeLessThan(r.y);
        expect(y1).toBeLessThan(r.y + r.h * 0.3);
      }
    }
  });

  it("at midday no boulder's shadow reaches the engawa's front post", () => {
    const post = gardenScene.structure!.x + 28;
    for (const r of gardenScene.rocks) expect(reachOf(rockShadow(r, castShadow(state('midday'))).shape).x1, r.id).toBeLessThan(post);
  });
});
