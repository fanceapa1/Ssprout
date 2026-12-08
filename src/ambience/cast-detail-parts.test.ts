/**
 * A light plate's detail is painted in parts (ADR 0390): with a budget, `paintDetailStep` pauses
 * and carries on at the next call, and the plate it leaves is the one painted at once.
 * docs/TESTING.md › GO5.1.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { createPainter, makeCanvas } from '../paint';
import { PaintRecorder } from '../scene/paint-record';
import { COAST } from '../scenery/coast';
import { GARDEN_LIGHT_ART } from '../scenery/japanese-garden/art';
import { gardenScene, type SceneGeometry } from '../scene/geometry';
import { castPlateParts, createCastLight, type LightArt } from './cast';
import { only, pinnedState, type DayPhase } from './daylight';

beforeAll(() => Promise.all([COAST.painters.load(), GARDEN_LIGHT_ART.painters?.load()]));

/**
 * Recording hashes of the detail plates painted at once (`paintDetailStep()` with no budget),
 * from a fresh process in this order (the engine's pooled canvases make a recording depend on
 * the ones before it). Re-take with CAST_DETAIL_WHOLE=1, which paints them at once (the coast's sunset re-taken after devlog 233 moved the village's warm light).
 */
const PINS = { coastSunset: 'bfe3ba57', coastMidday: '920efb94', gardenSunrise: '99dfea5e' };
const BUDGET = process.env.CAST_DETAIL_WHOLE ? undefined : 0;
const VISIBLE = { x: 620, y: 260, w: 560, h: 300 };

/** Paint the detail plate of `phase` for VISIBLE, `budget` ms per step: its recording hash and the steps it took. */
function detail(scene: SceneGeometry, art: LightArt, phase: DayPhase, budget?: number): { hash: string; steps: number } {
  const rec = new PaintRecorder();
  const uninstall = rec.install();
  try {
    const light = createCastLight(scene, art, 'cast', { cache: null });
    light.update(pinnedState(only(phase)), true);
    light.setDetail(VISIBLE, 2);
    let steps = 1;
    // a budget of 0 ms paints one part per step
    while (light.paintDetailStep(budget)) steps++;
    expect(light.detail()).not.toBeNull();
    return { hash: rec.hash, steps };
  } finally {
    uninstall();
  }
}

describe('light plate detail in parts (GO5, ADR 0390)', () => {
  it('paints the same detail plates one part per step as at once (recording hash pins)', () => {
    const runs = {
      coastSunset: detail(COAST.geometry, COAST.light, 'sunset', BUDGET),
      coastMidday: detail(COAST.geometry, COAST.light, 'midday', BUDGET),
      gardenSunrise: detail(gardenScene, GARDEN_LIGHT_ART, 'sunrise', BUDGET),
    };
    const hashes = Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, r.hash]));
    if (process.env.CAST_DETAIL_WHOLE) console.log('CAST_DETAIL_PINS', JSON.stringify(hashes));
    expect(hashes).toEqual(PINS);
    if (BUDGET === 0) {
      expect(runs.coastSunset.steps).toBeGreaterThan(40);
      expect(runs.coastMidday.steps).toBeGreaterThan(20);
      expect(runs.gardenSunrise.steps).toBeGreaterThan(20);
    }
  });

  it('pauses inside the coast shadows', () => {
    const uninstall = new PaintRecorder({ hash: false }).install();
    try {
      const p = createPainter(makeCanvas(640, 400), { seed: 'cast:sunset' });
      p.ctx.setTransform(0.4, 0, 0, 0.4, 0, 0);
      let n = 0;
      for (const _ of castPlateParts(p, createRng('cast:sunset'), 'sunset', COAST.geometry, COAST.light)) n++;
      expect(n).toBeGreaterThan(40);
    } finally {
      uninstall();
    }
  });
});
