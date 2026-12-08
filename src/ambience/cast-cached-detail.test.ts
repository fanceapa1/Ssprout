/**
 * A detail plate over a light plate from the paint cache (ADR 0398): such a plate comes without its
 * grade wash, and the first close view of a repeat visit built the wash and its field in one call
 * (57 ms in Chrome on the coast, devlog 246). With a budget it now builds them in parts, and paints
 * what it painted at once. docs/TESTING.md › GO5d.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { PaintCache, PaintCacheStats } from '../paint/persist';
import { WORLD_H, WORLD_W } from '../render/viewport';
import { PaintRecorder } from '../scene/paint-record';
import type { SceneGeometry } from '../scene/geometry';
import { COAST } from '../scenery/coast';
import { CAST_SCALE, castPrint, createCastLight, lightPlateKey, LIGHT_PLATE_KIND, type LightArt } from './cast';
import { only, pinnedState } from './daylight';

beforeAll(() => COAST.painters.load());

/**
 * Recording hashes of the runs below painted at once by the code before ADR 0398, from a fresh process in this order (the
 * engine's pooled canvases make a recording depend on the ones before it). Re-take with
 * CACHED_DETAIL_WHOLE=1.
 */
const PINS = { fieldAndWash: '8b8e6ba3', washOnly: '6ab9ea94' };
const BUDGET = process.env.CACHED_DETAIL_WHOLE ? undefined : 0;

/** A paint cache that has the coast's light plates (a repeat visit). */
function warmCache(art: LightArt, seed: string, scene: SceneGeometry): PaintCache {
  const w = Math.ceil(WORLD_W * CAST_SCALE);
  const h = Math.ceil(WORLD_H * CAST_SCALE);
  const keys = new Set((['sunrise', 'midday', 'sunset', 'night'] as const).map((p) => lightPlateKey('coast', seed, p, w, h, castPrint(scene, art))));
  return {
    version: 'test',
    get: async (kind, key) => (kind === LIGHT_PLATE_KIND && keys.has(key) ? ({ width: w, height: h, close() {} } as unknown as ImageBitmap) : null),
    put: () => Promise.resolve(true),
    clear: async () => {},
    settle: async () => {},
    stats: async () => ({}) as PaintCacheStats,
  };
}

const VISIBLE = { x: 620, y: 260, w: 560, h: 300 };

/** A coast light at midday with `cache` (default: a warm one), its detail painted with `budget`: hash and steps. */
async function coastDetail(seed: string, budget: number | undefined, cache?: PaintCache | null): Promise<{ hash: string; steps: number }> {
  const scene = COAST.geometry;
  const rec = new PaintRecorder();
  const off = rec.install();
  try {
    const light = createCastLight(scene, COAST.light, seed, { cache: cache === undefined ? warmCache(COAST.light, seed, scene) : cache, scenery: 'coast' });
    light.update(pinnedState(only('midday')), true);
    await light.settled();
    expect(light.has('midday')).toBe(true);
    if (cache === undefined) expect(light.stats().painted).toBe(0);
    light.setDetail(VISIBLE, 2);
    let steps = 1;
    while (light.paintDetailStep(budget)) steps++;
    expect(light.detail()).not.toBeNull();
    return { hash: rec.hash, steps };
  } finally {
    off();
  }
}

describe('a detail plate over a plate from the paint cache (ADR 0398)', () => {
  it('builds its wash field and grade wash in parts, and paints what it painted at once (recording hash pins)', async () => {
    // a seed's first detail also builds the wash field (kept per scene and seed), the next only the wash
    const fieldAndWash = await coastDetail('warm', BUDGET);
    const washOnly = await coastDetail('warm', BUDGET);
    const hashes = { fieldAndWash: fieldAndWash.hash, washOnly: washOnly.hash };
    if (process.env.CACHED_DETAIL_WHOLE) console.log('CACHED_DETAIL_PINS', JSON.stringify(hashes));
    expect(hashes).toEqual(PINS);
    if (BUDGET === 0) {
      // a plate painted here keeps its wash: its detail is the marks alone
      const marksOnly = await coastDetail('warm', 0, null);
      expect(washOnly.steps - marksOnly.steps).toBeGreaterThanOrEqual(6);
      expect(fieldAndWash.steps - washOnly.steps).toBeGreaterThanOrEqual(6);
    }
  });
});
