/**
 * Creatures whose sprites are painted a piece at a time (GO5, ADR 0391) paint what they painted
 * at once. docs/TESTING.md › GO5.2.
 */
import { describe, expect, it } from 'vitest';
import { PaintRecorder } from '../../scene/paint-record';
import { paintCatParts } from './cat';
import { paintGreenLizardParts } from './green-lizard';

/**
 * Recording hashes from a fresh process, in this order (the engine's pooled canvases make a
 * recording depend on the ones before it), taken with the one-call painters before they paused.
 */
const PINS = { cat: '0c21e463', lizard: '59a04257' };

/** Drain `parts`, counting its pauses. */
function count(parts: Generator<void, unknown, undefined>): number {
  let n = 0;
  while (!parts.next().done) n++;
  return n;
}

function record(fn: () => number[]): { hash: string; pieces: number[] } {
  const rec = new PaintRecorder();
  const uninstall = rec.install();
  try {
    const pieces = fn();
    return { hash: rec.hash, pieces };
  } finally {
    uninstall();
  }
}

describe('creature sprites in pieces (GO5, ADR 0391)', () => {
  it('the cat pauses after each of its 25 sprites and inside their washes, and paints what the one call painted', () => {
    const r = record(() => (['tabby', 'ginger', 'black'] as const).map((coat) => count(paintCatParts(4, 3700, coat))));
    for (const n of r.pieces) expect(n).toBeGreaterThan(200);
    expect(r.hash).toBe(PINS.cat);
  });

  it('the green lizard pauses inside its bodies too and paints what the one call painted', () => {
    const r = record(() => [count(paintGreenLizardParts(4, 7310))]);
    expect(r.pieces[0]).toBeGreaterThan(60);
    expect(r.hash).toBe(PINS.lizard);
  });
});
