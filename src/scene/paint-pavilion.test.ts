import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { PHASES } from '../ambience/daylight';
import { pointInPolygon, type Painter } from '../paint';
import { WORLD_W, type Pt } from '../render/viewport';
import { PAVILION } from './geometry';
import { pavilionFrame, pavilionSolids, shojiPanes } from './paint-pavilion';
import { paintSkyPlate } from './paint-sky';

const f = pavilionFrame(PAVILION);
const solids = pavilionSolids(PAVILION);
const covered = (x: number, y: number) => solids.some((s) => pointInPolygon({ x, y }, s));

describe('the engawa against the sky', () => {
  it('covers the roof, the posts, the wall and the lantern', () => {
    const inside: Record<string, Pt> = {
      roof: { x: 1450, y: 205 },
      ridge: { x: 1500, y: 172 },
      beam: { x: 1420, y: f.eaveAt(1420) + 26 },
      post: { x: f.post.x, y: 400 },
      'inner post': { x: f.inner.x, y: 400 },
      wall: { x: 1550, y: 300 },
      shoji: { x: 1545, y: 420 },
      lantern: f.lantern,
    };
    for (const [name, q] of Object.entries(inside)) expect(covered(q.x, q.y), name).toBe(true);
    // to the edge of the sheet, all the way down the wall
    for (let y = 230; y < f.deckY - 14; y += 10) expect(covered(WORLD_W - 1, y), `wall at ${y}`).toBe(true);
  });

  it('leaves the bay between the posts and the sky round the roof open', () => {
    for (const [x, y] of [[1400, 330], [1470, 300], [1335, 420], [1400, 480], [1300, 200], [1300, 300], [1450, 160]] as const) expect(covered(x, y), `${x},${y}`).toBe(false);
  });

  it('is left as bare paper in every phase’s sky plate, after everything painted there', () => {
    const at = (q: { x: number; y: number }) => `${q.x},${q.y}`;
    for (const phase of PHASES) {
      const log: string[] = [];
      let style = '';
      let path: string[] = [];
      const calls: Record<string, (...a: never[]) => unknown> = {
        createRadialGradient: () => ({ addColorStop() {} }),
        beginPath: () => void (path = []),
        moveTo: (x: number, y: number) => void path.push(at({ x, y })),
        lineTo: (x: number, y: number) => void path.push(at({ x, y })),
        fill: () => void log.push(`${style} ${path.join(' ')}`),
      };
      const ctx = new Proxy({}, { get: (_, k) => calls[String(k)] ?? (() => undefined), set: (_, k, v) => (k === 'fillStyle' && (style = String(v)), true) });
      const mark = () => void log.push('paint');
      const p = new Proxy({ ctx }, { get: (t, k) => (k === 'ctx' ? t.ctx : mark) }) as unknown as Painter;
      paintSkyPlate(p, createRng('sky'), phase);
      const after = log.slice(log.lastIndexOf('paint') + 1);
      for (const part of solids) expect(after, phase).toContain(`#ffffff ${part.map(at).join(' ')}`);
    }
  });
});

describe('the shoji', () => {
  it('has panes taller than wide, in the wall right of the inner post, above the deck', () => {
    const panes = shojiPanes(f);
    expect(panes.length).toBeGreaterThan(1);
    for (const q of panes) {
      const xs = q.map((c) => c.x);
      const ys = q.map((c) => c.y);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan((Math.max(...xs) - Math.min(...xs)) * 1.4);
      expect(Math.min(...xs)).toBeGreaterThan(f.inner.x);
      expect(Math.max(...ys)).toBeLessThan(f.deckY - 60);
      expect(Math.min(...ys)).toBeGreaterThan(f.eaveAt(Math.min(...xs)) + 60);
    }
  });
});
