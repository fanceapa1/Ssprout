import { describe, expect, it } from 'vitest';
import { composeView, framePose, reachRect } from '../render/camera';
import { createViewport, WORLD_H, WORLD_W, type Rect } from '../render/viewport';
import { plantWorldBounds } from '../plants/bounds';
import { getSpecies } from '../plants/registry';
import { SCENERY_IDS } from '../scenery/ids';
import { getScenery } from '../scenery/registry';
import { focusFrame } from './focus-frame';

/** the painting's size on each screen (mount.css) */
const MOUNTS: Array<[string, number, number]> = [
  ['desk 1440', 1396, 732],
  ['desk 1280', 1132, 552],
  ['tablet', 776, 776],
  ['phone', 366, 399],
  ['small phone', 296, 250],
  ['rail', 506, 362],
];

function framed(box: Rect, w: number, h: number) {
  const base = createViewport(w, h);
  const view = composeView(base, framePose(base, box, focusFrame({ w, h }, box)));
  const at = view.worldToScreen(box);
  const plant = { x: at.x, y: at.y, w: box.w * view.scale, h: box.h * view.scale };
  const span = (from: number, len: number, to: number) => Math.max(0, Math.min(from + len, to) - Math.max(from, 0)) / len;
  const all = reachRect(base, view.scale / base.scale);
  const [a, b] = [view.worldToScreen(all), view.worldToScreen({ x: all.x + all.w, y: all.y + all.h })];
  return { plant, seen: span(plant.x, plant.w, w) * span(plant.y, plant.h, h), paper: Math.max(a.x, a.y, w - b.x, h - b.y) };
}

describe('focusFrame', () => {
  const slots = getScenery('japanese-garden').geometry.slots;
  // a spot in the middle of the garden, away from the painting's edges
  const slot = slots.find((s) => s.x > 600 && s.x < 1000 && s.y > 480 && s.y < 700)!;

  it.each(MOUNTS)('%s: a violet stands large in the middle of the painting', (_name, w, h) => {
    const { plant, seen } = framed(plantWorldBounds(getSpecies('violet')!, slot), w, h);
    expect(seen).toBeCloseTo(1);
    expect(Math.abs(plant.x + plant.w / 2 - w / 2) / w).toBeLessThanOrEqual(0.06);
    expect(Math.abs(plant.y + plant.h / 2 - h / 2) / h).toBeLessThanOrEqual(0.12);
    expect(plant.h / h).toBeGreaterThan(0.2);
  });

  it.each(MOUNTS)('%s: at every spot of every garden the plant is seen and no bare paper is', (name, w, h) => {
    const size = { small: 86, medium: 160, large: 220, tree: 460 };
    for (const id of SCENERY_IDS) {
      for (const s of getScenery(id).geometry.slots) {
        const tall = size[s.maxSize];
        const box = plantWorldBounds({ size: { w: tall * 0.85, h: tall }, anchor: { x: 0.5, y: 0.92 } }, s);
        // a tree at the painting's edge is cut there
        const x = Math.max(0, box.x);
        const y = Math.max(0, box.y);
        const part = { x, y, w: Math.min(WORLD_W, box.x + box.w) - x, h: Math.min(WORLD_H, box.y + box.h) - y };
        const { paper, seen } = framed(part, w, h);
        expect(paper, `${name}: ${id} ${s.id}, bare paper`).toBeLessThanOrEqual(1);
        expect(seen, `${name}: ${id} ${s.id}, in the painting`).toBeGreaterThanOrEqual(0.8);
      }
    }
  });
});
