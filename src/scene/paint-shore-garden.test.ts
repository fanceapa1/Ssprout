import { describe, expect, it } from 'vitest';
import { bounds, pointInPolygon } from '../paint/geometry';
import { POND, ROCKS, gardenScene } from './geometry';
import { EDGE_STONES, PEBBLE_BEACH, beachAt, lineAt, pondEdges, waterEdge } from './paint-pond';
import { SEDGE } from './paint-shore-garden';

const slots = gardenScene.slots;
const near = (x: number, y: number) => Math.min(...slots.map((s) => Math.hypot(s.x - x, (s.y - y) * 1.5)));

describe("the garden pond's shore", () => {
  it('splits the outline into a far and a near edge, both left to right', () => {
    const { back, front } = pondEdges(POND);
    const b = bounds(POND);
    for (const e of [back, front]) {
      expect(e[0]!.x).toBe(b.x);
      expect(e.at(-1)!.x).toBe(b.x + b.w);
      for (let i = 1; i < e.length; i++) expect(e[i]!.x).toBeGreaterThan(e[i - 1]!.x);
    }
    for (let x = b.x + 30; x < b.x + b.w - 30; x += 20) expect(lineAt(front, x) - lineAt(back, x)).toBeGreaterThan(40);
  });

  it('cuts the waterline by hand, but keeps it where creatures and the light expect it', () => {
    const { back, front } = pondEdges(POND);
    for (const q of waterEdge(POND)) {
      if (q.x < 520 || q.x > 1200) continue;
      expect(Math.min(Math.abs(q.y - lineAt(back, q.x)), Math.abs(q.y - lineAt(front, q.x)))).toBeLessThan(7);
    }
  });

  it('stands no stone or sedge on a planting slot, and sets the stones at the water between the boulders', () => {
    const outline = waterEdge(POND);
    for (const s of EDGE_STONES) {
      expect(near(s.x, s.y), `stone ${s.x}`).toBeGreaterThan(s.w / 2 + 6);
      expect(pointInPolygon({ x: s.x, y: s.y + 30 }, outline) || pointInPolygon({ x: s.x + (s.x < 860 ? 25 : -25), y: s.y }, outline), `stone ${s.x}`).toBe(true);
      for (const r of ROCKS) expect(Math.abs(r.x - s.x) > (r.w + s.w) / 2 - 8 || Math.abs(r.y - s.y) > 12, `stone ${s.x} in ${r.id}`).toBe(true);
    }
    for (const t of SEDGE) expect(near(t.x, t.y), `sedge ${t.x}`).toBeGreaterThan(9);
  });

  it('lays the pebble beach where the path arrives, thinning out at both ends', () => {
    expect(beachAt(PEBBLE_BEACH.x0)).toBe(0);
    expect(beachAt(PEBBLE_BEACH.x1)).toBe(0);
    expect(beachAt(gardenScene.path.at(-1)!.x + 40)).toBe(1);
  });
});
