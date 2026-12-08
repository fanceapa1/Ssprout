/**
 * The wash field and the grade wash in parts (ADR 0398): the same values and the same plate, and
 * what only the lights read is built only for a grade that has them. docs/TESTING.md › GO5d.
 */
import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { createSimplex2D, noiseGrid, noiseGridParts } from '../paint/noise';
import { PaintRecorder } from '../scene/paint-record';
import { gardenScene, type SceneGeometry } from '../scene/geometry';
import { COAST } from '../scenery/coast';
import { CAST_SCALE } from './cast';
import { gradePlate, gradePlateParts, pondMask, washField, washFieldParts } from './lighting';
import { PHASE_GRADES } from './timeofday';

const count = (parts: Generator<void, unknown, undefined>) => {
  let n = 0;
  while (!parts.next().done) n++;
  return n;
};

describe('the grade wash in parts (ADR 0398)', () => {
  it('a noise grid built in parts holds the same values', () => {
    const noise = createSimplex2D(createRng('grid'));
    const whole = noiseGrid(noise, 640, 400, 2, 96, { octaves: 3 });
    const parts = noiseGridParts(noise, 640, 400, 2, 96, { octaves: 3 }, 20);
    let n = 0;
    let r = parts.next();
    for (; !r.done; r = parts.next()) n++;
    expect(n).toBe(Math.ceil(whole.rows / 20) - 1);
    expect(r.value.data).toEqual(whole.data);
  });

  it('a field built in parts samples like one built at once, and builds the lights’ parts only when asked', () => {
    const scene: SceneGeometry = { ...gardenScene };
    const parts = washFieldParts(scene, 'f', CAST_SCALE);
    let n = 0;
    let r = parts.next();
    for (; !r.done; r = parts.next()) n++;
    expect(n).toBeGreaterThan(5);
    const f = r.value;
    const once = washField({ ...gardenScene }, 'f', CAST_SCALE);
    for (const [x, y] of [[3, 7], [320.5, 200.25], [639, 399]] as const) {
      expect(f.mottle(x, y)).toBe(once.mottle(x, y));
      expect(f.bloom(x, y)).toBe(once.bloom(x, y));
    }
    // the garden's lantern: its edge noise and the pond mask come in parts too
    expect(count(f.lightParts!())).toBeGreaterThan(5);
    expect(count(f.lightParts!())).toBe(0);
    expect(f.edge(123.5, 77.25)).toBe(once.edge(123.5, 77.25));
    expect(f.pond).toEqual(pondMask(gardenScene.pond, f.w, f.h, CAST_SCALE));
    // the coast has no lights: nothing to build for them
    expect(count(washField({ ...COAST.geometry }, 'c', CAST_SCALE).lightParts!())).toBe(0);
  });

  it('paints the same grade plate in parts as at once, for a grade with and without lantern', () => {
    for (const phase of ['midday', 'night'] as const) {
      const field = washField({ ...gardenScene }, `g-${phase}`, CAST_SCALE);
      const a = new PaintRecorder({ exact: true });
      let off = a.install();
      gradePlate(PHASE_GRADES[phase], field);
      off();
      const b = new PaintRecorder({ exact: true });
      off = b.install();
      const n = count(gradePlateParts(PHASE_GRADES[phase], field));
      off();
      expect(b.hash).toBe(a.hash);
      expect(n).toBeGreaterThan(5);
    }
  });
});
