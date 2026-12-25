// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { PlantFrame } from '../plants/view';
import { groundOf, guessFrame, heightOf, plantScale, shelfScale, standIn } from './shelf';

/** A plant `w` × `up` units, painted as large as a 264 × 232 canvas lets it. */
function plant(w: number, up: number, below = 0): PlantFrame {
  const scale = Math.min(227 / w, 200 / (up + below));
  const top = 116 - ((up + below) * scale) / 2;
  return { left: 132 - (w * scale) / 2, right: 132 + (w * scale) / 2, top, bottom: top + (up + below) * scale, baseY: top + up * scale, scale };
}

describe('plants on a shelf', () => {
  const tall = plant(60, 160);
  const low = plant(120, 40);

  it('share one scale that fits the tallest and the widest of them', () => {
    const s = shelfScale([tall, low], { w: 102, h: 92 });
    expect(heightOf(tall) * s).toBeCloseTo(92);
    expect(heightOf(low) * s).toBeCloseTo(23);
    expect(shelfScale([low], { w: 102, h: 92 }) * 120).toBeCloseTo(102);
  });

  it('are never drawn larger than they were painted, by more than a fifth', () => {
    expect(plantScale(tall, 10, 2)).toBeCloseTo((tall.scale / 2) * 1.2);
  });

  it('one too small to be seen beside a tree is drawn a little larger', () => {
    const tiny = plant(12, 14);
    const s = plantScale(tiny, 0.5, 2);
    expect(heightOf(tiny) * s).toBeCloseTo(40);
    expect(plantScale(tall, 0.5, 2)).toBe(0.5);
  });

  it('stand on the line with their base; only a little may hang below it', () => {
    expect(groundOf(plant(60, 100, 4))).toBeCloseTo(plant(60, 100, 4).baseY);
    const hanging = plant(60, 10, 90);
    expect(hanging.bottom - groundOf(hanging)).toBeCloseTo(0.08 * (hanging.bottom - hanging.top));
    expect(groundOf(hanging, 0)).toBe(hanging.bottom);
  });

  it('take the width they are painted at, whole and in the middle of their box', () => {
    const box = document.createElement('span');
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: 264, height: 232 });
    const f = { ...plant(60, 160), left: 20, right: 95 };
    const width = standIn(box, canvas, f, f.scale / 2);
    expect(width).toBe(38 + 20);
    const at = (v: number) => parseFloat(canvas.style.left) + v / 2;
    expect((at(f.left) + at(f.right)) / 2).toBeCloseTo(width / 2);
    // the ground is the box's lower edge
    expect(parseFloat(canvas.style.bottom) + (canvas.height - groundOf(f)) / 2).toBeCloseTo(0);
  });

  it('not painted yet, stand where the waiting plot is', () => {
    const f = guessFrame({ w: 120, h: 160 }, 264, 232);
    expect([f.bottom, f.baseY]).toEqual([232 * 0.97, 232 * 0.97]);
    expect(f.top).toBeGreaterThan(0);
    expect(heightOf(f)).toBeCloseTo(120);
  });
});
