import { describe, expect, it } from 'vitest';
import { strays } from './stray';

describe('strays (ADR 0427)', () => {
  const judged = { x: 250, y: 0, w: 1100, h: 1000 };
  const view = { x: 0, y: 200, w: 500, h: 500 };

  it('finds what may show in the view but stands outside the judged part', () => {
    expect(strays([{ x: 100, y: 400 }], view, judged)).toBe(true);
    expect(strays([{ x: 100, y: 780 }], view, judged)).toBe(true); // its body reaches in
  });

  it('leaves out what is judged, and what is far from the view', () => {
    expect(strays([{ x: 400, y: 400 }], view, judged)).toBe(false);
    expect(strays([{ x: 1450, y: 400 }], view, judged)).toBe(false);
    expect(strays([], view, judged)).toBe(false);
  });
});
