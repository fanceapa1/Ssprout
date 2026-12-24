import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { partCrop, visiblePart } from './draw';
import { FakeCanvas, installFakeOffscreenCanvas } from './test-canvas';
import { FRAME_MARGIN, frameInk, GROWTH_STEPS, keepInside, MAX_GROWTH_ZOOM, MAX_SPECIES_ZOOM, plantLayout, quantiseGrowth, renderPlantView, SEED_BED_END, SEED_BED_START, seedBedAlpha, setPlantViewSpecies } from './view';
import type { SpeciesDef } from './types';
import { placeholderSprout } from '../dev/placeholder-sprout';

let restore: () => void;
beforeAll(() => {
  restore = installFakeOffscreenCanvas();
  setPlantViewSpecies((id) => (id === placeholderSprout.id ? placeholderSprout : undefined));
});
afterAll(() => {
  setPlantViewSpecies(null);
  restore();
});

const target = (w = 200, h = 160) => new FakeCanvas(w, h);
const asCanvas = (c: FakeCanvas) => c as unknown as HTMLCanvasElement;

describe('plant view', () => {
  it('quantises growth to cacheable steps', () => {
    expect(GROWTH_STEPS).toBe(24);
    expect(quantiseGrowth(0)).toBe(0);
    expect(quantiseGrowth(1)).toBe(1);
    expect(quantiseGrowth(0.5)).toBe(0.5);
    expect(quantiseGrowth(0.5 + 0.2 / GROWTH_STEPS)).toBe(0.5);
    expect(quantiseGrowth(2)).toBe(1);
    expect(quantiseGrowth(Number.NaN)).toBe(0);
  });

  it('contains the species with its base at the bottom centre', () => {
    const L = plantLayout({ size: { w: 40, h: 50 }, anchor: { x: 0.5, y: 0.95 } }, 200, 160);
    expect(L.h).toBeLessThanOrEqual(160);
    expect(L.w).toBeLessThanOrEqual(200);
    expect(L.x + 0.5 * L.w).toBeCloseTo(100, 0);
    expect(L.y + 0.95 * L.h).toBeCloseTo(160 * 0.97, 0);
  });

  it('returns false for unknown species', () => {
    expect(renderPlantView(asCanvas(target()), { speciesId: 'nope', seed: 1, growth: 0.5, watering: null })).toBe(false);
  });

  it('clears and draws a known species (ground wash + plant)', () => {
    const c = target();
    expect(renderPlantView(asCanvas(c), { speciesId: 'placeholder-sprout', seed: 1, growth: 0.5, watering: null })).toBe(true);
    expect(c.ctx.count('clearRect')).toBeGreaterThanOrEqual(1);
    expect(c.ctx.count('drawImage')).toBeGreaterThanOrEqual(2);
  });

  it('adds the watering can, droplets and damp soil mid-animation', () => {
    const plain = target();
    renderPlantView(asCanvas(plain), { speciesId: 'placeholder-sprout', seed: 1, growth: 0.5, watering: null });
    const watering = target();
    renderPlantView(asCanvas(watering), { speciesId: 'placeholder-sprout', seed: 1, growth: 0.5, watering: 0.55 });
    // can + soil + a stream of droplets: many more images than the plain view
    expect(watering.ctx.count('drawImage')).toBeGreaterThan(plain.ctx.count('drawImage') + 10);
    const rotations = watering.ctx.calls.filter((k) => k.name === 'rotate').length;
    expect(rotations).toBeGreaterThan(5);
  });

  it('draws a wilting plant drooped (bent) rather than upright', () => {
    const c = target();
    renderPlantView(asCanvas(c), { speciesId: 'placeholder-sprout', seed: 2, growth: 0.5, watering: null, wilt: 0.5 });
    expect(c.ctx.count('clip')).toBeGreaterThan(1); // bend slices
  });

  it('composes only the part that can show, and a wilting plant once (ADR 0427)', () => {
    const made: FakeCanvas[] = [];
    const Fake = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = class extends (Fake as unknown as typeof FakeCanvas) {
      constructor(w: number, h: number) {
        super(w, h);
        made.push(this);
      }
    } as unknown as typeof OffscreenCanvas;
    try {
      const view = { speciesId: 'placeholder-sprout', seed: 5, growth: 0.51, watering: null, framing: 'growth' as const };
      for (const wilt of [0.2, 0.3, 0.4]) renderPlantView(asCanvas(target()), { ...view, wilt });
      const twins = made.filter((c) => c.ctx.count('putImageData') > 0);
      expect(twins.length).toBeLessThanOrEqual(1);
    } finally {
      globalThis.OffscreenCanvas = Fake;
    }
  });

  it('finds the part of an enlarged picture that can show', () => {
    // a seedling at the foot of a picture 8 times the view: a corner of it is painted
    const part = visiblePart(4000, 3000, { left: 0.45, top: 0.9, right: 0.55, bottom: 0.94 }, { x: 0.5, y: 0.92 }, { x: 1500, y: 2400, w: 1000, h: 800 });
    expect(part).toEqual({ x: 1748, y: 2683, w: 504, h: 154, of: { w: 4000, h: 3000 } });
    // it is laid back where it was cut from
    expect(partCrop({ x: 10, y: 20, w: 2000, h: 1500 }, part)).toEqual({ src: { x: 0, y: 0, w: 504, h: 154 }, dst: { x: 884, y: 1361.5, w: 252, h: 77 } });
    // a grown plant is cut to the view
    const cut = visiblePart(400, 300, { left: 0, top: 0, right: 1, bottom: 1 }, { x: 0.5, y: 0.9 }, { x: -50, y: 100, w: 300, h: 100 });
    expect(cut).toMatchObject({ x: 0, y: 100, w: 250, h: 100 });
  });

  it('resolves extra species (dev fixtures) through setPlantViewSpecies', () => {
    const extra = { id: 'fx-test', size: { w: 40, h: 40 }, anchor: { x: 0.5, y: 0.95 }, draw() {} } as unknown as SpeciesDef;
    expect(renderPlantView(asCanvas(target()), { speciesId: 'fx-test', seed: 1, growth: 1, watering: null })).toBe(false);
    setPlantViewSpecies((id) => (id === 'fx-test' ? extra : undefined));
    expect(renderPlantView(asCanvas(target()), { speciesId: 'fx-test', seed: 1, growth: 1, watering: null })).toBe(true);
    setPlantViewSpecies(null);
  });
});

describe('growth framing (thumbnails)', () => {
  const def = { size: { w: 100, h: 120 }, anchor: { x: 0.5, y: 0.9 } };
  const placed = (L: ReturnType<typeof frameInk>, ink: { left: number; top: number; right: number; bottom: number }) => ({
    left: L.x + ink.left * L.w,
    right: L.x + ink.right * L.w,
    top: L.y + ink.top * L.h,
    bottom: L.y + ink.bottom * L.h,
  });

  it('puts what is painted whole in the middle of the frame, wherever it stands in its box', () => {
    // a low, wide plant that reaches under its base; one off to a side; one that fills its box
    for (const ink of [{ left: 0.2, top: 0.8, right: 0.8, bottom: 1 }, { left: 0.5, top: 0.3, right: 1, bottom: 0.9 }, { left: 0, top: 0, right: 1, bottom: 1 }]) {
      for (const [W, H] of [[96, 84], [88, 88], [184, 300]] as const) {
        const at = placed(frameInk(def, ink, W, H, MAX_SPECIES_ZOOM), ink);
        expect(at.left).toBeGreaterThanOrEqual(W * FRAME_MARGIN - 1);
        expect(at.top).toBeGreaterThanOrEqual(H * FRAME_MARGIN - 1);
        expect(at.left).toBeCloseTo(W - at.right, 5);
        expect(at.top).toBeCloseTo(H - at.bottom, 5);
      }
    }
  });

  it('enlarges a small seedling up to the cap', () => {
    const ink = { left: 0.45, top: 0.86, right: 0.55, bottom: 0.92 };
    expect(frameInk(def, ink, 100, 100, MAX_GROWTH_ZOOM).scale).toBeCloseTo(plantLayout(def, 100, 100).scale * MAX_GROWTH_ZOOM, 5);
    expect(frameInk(def, ink, 100, 100, MAX_SPECIES_ZOOM).scale).toBeCloseTo(plantLayout(def, 100, 100).scale * MAX_SPECIES_ZOOM, 5);
  });

  it('moves a picture that reaches over the edge back in, and leaves one that is inside alone', () => {
    const L = plantLayout(def, 100, 100);
    const low = { left: 0.1, top: 0.5, right: 0.9, bottom: 1 };
    const at = placed(keepInside(L, low, 100, 100), low);
    expect(at.bottom).toBeLessThanOrEqual(100 - 3);
    const inside = { left: 0.3, top: 0.3, right: 0.7, bottom: 0.8 };
    expect(keepInside(L, inside, 100, 100)).toEqual(L);
    // wider than the frame: smaller, about its base
    const wide = keepInside({ ...L, w: 300, h: 360, x: -100, y: -200, baseX: 50, baseY: 124 }, low, 100, 100);
    expect(placed(wide, low).right - placed(wide, low).left).toBeLessThanOrEqual(94);
  });

  it('zooms about the base: the plant stands on the same ground line', () => {
    const a = plantLayout(def, 64, 64);
    const b = plantLayout(def, 64, 64, 3);
    expect(b.baseY).toBe(a.baseY);
    expect(b.baseX).toBe(a.baseX);
    expect(b.h).toBeGreaterThan(a.h * 2.9);
  });

  it('renders with growth framing', () => {
    setPlantViewSpecies((id) => (id === placeholderSprout.id ? placeholderSprout : undefined));
    const c = target(64, 64);
    expect(renderPlantView(asCanvas(c), { speciesId: placeholderSprout.id, seed: 3, growth: 0.1, watering: null, framing: 'growth' })).toBe(true);
    // a just-planted seed (its bed and all)
    expect(renderPlantView(asCanvas(target(64, 64)), { speciesId: placeholderSprout.id, seed: 3, growth: 0, watering: null, framing: 'growth' })).toBe(true);
  });

  it('a seed lies on its bed until its first leaves, then the bed eases away', () => {
    expect(seedBedAlpha(0)).toBe(1);
    expect(seedBedAlpha(SEED_BED_START)).toBe(1);
    expect(seedBedAlpha(SEED_BED_END)).toBe(0);
    expect(seedBedAlpha(1)).toBe(0);
    let prev = 1;
    for (let g = SEED_BED_START; g <= SEED_BED_END; g += 0.01) {
      const a = seedBedAlpha(g);
      expect(a).toBeLessThanOrEqual(prev + 1e-9);
      prev = a;
    }
    expect(seedBedAlpha(Number.NaN)).toBe(1);
  });

  it('can enlarge a seed far enough to read in a 64 px thumbnail', () => {
    expect(MAX_GROWTH_ZOOM).toBeGreaterThanOrEqual(8);
  });
});
