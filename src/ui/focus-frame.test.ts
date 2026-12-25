import { describe, expect, it } from 'vitest';
import { BELOW, composeView, framePose, FULL_REACH_ZOOM, reachRect } from '../render/camera';
import { createViewport, WORLD_H, type Rect } from '../render/viewport';
import { plantWorldBounds } from '../plants/bounds';
import { getSpecies } from '../plants/registry';
import { getScenery } from '../scenery/registry';
import { SCENERY_IDS } from '../scenery/ids';
import { CLEAR, DONE_ROOM, focusFrame, painted, washedFoot, washOver } from './focus-frame';
import { washDown, washReach } from './session/wash';
import type { LayoutMode } from './shell/layout';

/** window size, and the block with its text and its buttons shown, as the app has them: a short name and one of 40 letters */
const SCREENS: Array<[string, LayoutMode, number, number, short: Rect, long: Rect]> = [
  ['desk 1440', 'desk', 1440, 900, { x: 40, y: 730, w: 325, h: 134 }, { x: 40, y: 730, w: 389, h: 134 }],
  ['desk 1280', 'desk', 1280, 720, { x: 40, y: 558, w: 296, h: 126 }, { x: 40, y: 558, w: 389, h: 126 }],
  ['tablet', 'desk', 820, 1180, { x: 40, y: 1018, w: 296, h: 126 }, { x: 40, y: 1018, w: 389, h: 126 }],
  ['phone', 'phone', 390, 844, { x: 20, y: 604, w: 350, h: 110 }, { x: 20, y: 582, w: 350, h: 132 }],
  ['small phone', 'phone', 360, 640, { x: 20, y: 400, w: 320, h: 110 }, { x: 20, y: 378, w: 320, h: 132 }],
  ['rail', 'rail', 844, 390, { x: 28, y: 266, w: 232, h: 102 }, { x: 28, y: 266, w: 232, h: 102 }],
];
/** the timer once it says *Done* */
const doneRect = (mode: LayoutMode, t: Rect): Rect => ({ x: t.x, y: t.y - DONE_ROOM[mode].y, w: t.w + DONE_ROOM[mode].x, h: t.h + DONE_ROOM[mode].y });

function framed(box: Rect, mode: LayoutMode, w: number, h: number, timer: Rect) {
  const base = createViewport(w, h);
  const view = composeView(base, framePose(base, box, focusFrame({ w, h }, mode, timer, box)));
  const part = painted(box);
  const at = view.worldToScreen(part);
  const plant = { x: at.x, y: at.y, w: part.w * view.scale, h: part.h * view.scale };
  const span = (from: number, len: number, to: number) => Math.max(0, Math.min(from + len, to) - Math.max(from, 0)) / len;
  const seen = span(plant.x, plant.w, w) * span(plant.y, plant.h, h);
  // on a tall phone the painting runs on past the world, as far as the overview shows (ADR 0432)
  const all = reachRect(base, mode === 'phone' ? view.scale / base.scale : FULL_REACH_ZOOM);
  const [a, b] = [view.worldToScreen(all), view.worldToScreen({ x: all.x + all.w, y: all.y + all.h })];
  /** CSS px of bare paper at the side with the most */
  const under = mode === 'phone' ? BELOW.hidden + BELOW.seen * view.scale : 0;
  const paper = Math.max(a.x, a.y, w - b.x, Math.min(h - b.y, h - view.worldToScreen({ x: 0, y: WORLD_H }).y - under));
  const done = doneRect(mode, timer);
  return { plant, seen, paper, wash: washOver(mode, done, plant), foot: washedFoot(mode, done, plant) };
}

describe('focusFrame', () => {
  const slots = getScenery('japanese-garden').geometry.slots;
  // a spot in the middle of the garden, away from the painting's edges
  const slot = slots.find((s) => s.x > 600 && s.x < 1000 && s.y > 480 && s.y < 700)!;
  for (const [name, mode, w, h, timer] of SCREENS) {
    for (const species of name === 'small phone' ? ['violet'] : ['violet', 'weeping-cherry']) {
      it(`${name}: a ${species} stands in the middle of the free area, clear of the timer`, () => {
        const { plant, seen, wash } = framed(plantWorldBounds(getSpecies(species)!, slot), mode, w, h, timer);
        expect(wash).toBeLessThanOrEqual(CLEAR + 0.001);
        expect(seen).toBeGreaterThanOrEqual(0.97);
        if (species !== 'violet') return;
        const free = mode === 'phone' || h > w ? doneRect(mode, timer).y - washReach(mode).y * washDown(CLEAR) : h;
        if (mode !== 'rail') expect(Math.abs(plant.x + plant.w / 2 - w / 2) / w).toBeLessThanOrEqual(0.06);
        expect(Math.abs(plant.y + plant.h / 2 - free / 2) / free).toBeLessThanOrEqual(0.06);
      });
    }
  }

  it('at every spot of every garden, in focus and in Done, shows no bare paper and keeps the wash off the plant, or at most over its foot', () => {
    const size = { small: 86, medium: 160, large: 220, tree: 460 };
    const washed: Record<string, number> = {};
    for (const [name, mode, w, h, ...timers] of SCREENS) {
      washed[name] = 0;
      for (const id of SCENERY_IDS) {
        for (const s of getScenery(id).geometry.slots) {
          const tall = size[s.maxSize];
          const largest = { size: { w: tall * 0.85, h: tall }, anchor: { x: 0.5, y: 0.92 } };
          const plants = { violet: getSpecies('violet')!, [s.maxSize]: largest, ...(s.maxSize === 'tree' ? { 'weeping-cherry': getSpecies('weeping-cherry')! } : {}) };
          for (const [plant, def] of Object.entries(plants)) {
            const views = timers.map((timer) => framed(plantWorldBounds(def, s), mode, w, h, timer));
            for (const { paper, foot, seen } of views) {
              const what = `${name}: ${id} ${s.id} ${plant}`;
              expect(paper, `${what}, bare paper`).toBeLessThanOrEqual(1);
              expect(foot, `${what}, wash over the plant`).toBeLessThanOrEqual(0.5);
              expect(seen, `${what}, in the window`).toBeGreaterThanOrEqual(0.75);
            }
            if (views.some((v) => v.wash > CLEAR + 0.005)) washed[name]!++;
          }
        }
      }
    }
    // of 417 each; all of them stand at the painting's edges, or are larger than the free part of a small phone
    expect(washed).toEqual({ 'desk 1440': 3, 'desk 1280': 8, tablet: 8, phone: 21, 'small phone': 50, rail: 12 });
  });
});
