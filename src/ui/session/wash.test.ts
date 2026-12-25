import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WASH_DENSE, WASH_FADE, washAt, washDown, washMask, washReach } from './wash';

/** The rule that keeps the timer readable over any painting (docs/research/ui-revamp.md §9.1). */
const MODES = ['desk', 'phone', 'rail'] as const;
const css = readFileSync(resolve(import.meta.dirname, 'timer.css'), 'utf8');
const tokens = readFileSync(resolve(import.meta.dirname, '../theme/tokens.css'), 'utf8');

/** the least opacity under text below 24 px, and under the large digits */
const UNDER_TEXT = 0.82;
const UNDER_DIGITS = 0.7;

type Rgb = readonly number[];
const token = (tone: 'day' | 'night', name: string): Rgb => {
  const block = new RegExp(`\\[data-tone='${tone}'\\] \\{([^}]*)\\}`).exec(tokens)![1]!;
  const value = new RegExp(`--${name}: ([^;]+);`).exec(block)![1]!;
  return value.startsWith('#') ? [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) : value.split(' ').map(Number);
};
const over = (top: Rgb, under: Rgb, opacity: number): Rgb => top.map((c, i) => c * opacity + under[i]! * (1 - opacity));
const luminance = (c: Rgb): number => {
  const [r, g, b] = c.map((x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

describe('the wash behind the timer', () => {
  it('is dense enough for the text at the worst painting there could be', () => {
    for (const under of [BLACK, WHITE]) {
      expect(contrast(token('day', 'ink'), over(token('day', 'wash'), under, UNDER_TEXT))).toBeGreaterThan(6.5);
      expect(contrast(token('night', 'ink'), over(token('night', 'wash'), under, UNDER_TEXT))).toBeGreaterThan(6.5);
      expect(contrast(token('day', 'on-break'), over(token('day', 'break'), under, UNDER_TEXT))).toBeGreaterThan(4.5);
      // large text: 3 : 1
      expect(contrast(token('day', 'on-break'), over(token('day', 'break'), under, UNDER_DIGITS))).toBeGreaterThan(3);
    }
  });

  it('has that density under all of the text, in every layout and look, and is gone at its end', () => {
    for (const mode of MODES) {
      for (const look of ['plain', 'paused', 'break']) {
        const reach = washReach(mode, look);
        expect(washAt(reach, 0, 0)).toBeGreaterThanOrEqual(UNDER_TEXT);
        expect(washAt(reach, -200, -50)).toBe(WASH_DENSE);
        expect(washAt(reach, 0, reach.y)).toBe(0);
        if (mode !== 'phone') expect(washAt(reach, reach.x, 0)).toBe(0);
        expect(washAt(reach, 0, reach.y * washDown(0.15))).toBeCloseTo(0.15, 6);
      }
    }
  });

  it('is drawn with the shape the camera keeps the plant out of', () => {
    for (const mode of MODES) {
      const reach = washReach(mode);
      const edges = washMask(reach).split(', linear-gradient(').map((edge) => [...edge.matchAll(/rgb\(0 0 0 \/ ([\d.]+)\) ([\d.]+)px/g)].map((m) => [Number(m[2]), Number(m[1])] as const));
      const [across, up] = mode === 'phone' ? [null, edges[0]!] : [edges[0]!, edges[1]!];
      for (const [i, [share]] of [...WASH_FADE].reverse().entries()) {
        // the two masks multiply: beside the text the one across counts, above it the one upwards
        expect(up[i]![0]).toBeCloseTo((1 - share) * reach.y, 0);
        expect(up[i]![1] * WASH_DENSE ** 0.5).toBeCloseTo(washAt(reach, 0, share * reach.y), 3);
        if (across) expect(across[i]![1] * WASH_DENSE ** 0.5).toBeCloseTo(washAt(reach, share * reach.x, 0), 3);
      }
    }
    expect(css).toMatch(/\.timer-wash \{[^}]*mask-image: var\(--wash-mask\);\s*mask-composite: intersect;/);
    expect(css).toMatch(/\.timer-wash \{[^}]*var\(--text-w, var\(--timer-w\)\) \+ var\(--reach-x, 0px\)\)/);
    expect(css).toMatch(/\.timer-wash \{[^}]*height: calc\(100% \+ [^;]*var\(--reach-y, 0px\)\)/);
    expect(css).toMatch(/\[data-layout='phone'\] \.timer-wash \{\s*top: calc\(-1 \* var\(--reach-y, 0px\)\)/);
  });

  it('carries the one text colour that was measured, never the secondary one', () => {
    expect(css).not.toContain('--ink-2');
  });
});
