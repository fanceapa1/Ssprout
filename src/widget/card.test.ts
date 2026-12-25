import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIBRES } from '../ui/paper';

/** Contrast on each state's colour, read from the stylesheets themselves. */
const read = (path: string) => readFileSync(resolve(import.meta.dirname, path), 'utf8');
const tokens = read('../ui/theme/tokens.css');
const css = read('card.css');

const lin = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const token = (tone: string, name: string) => {
  const block = new RegExp(`\\[data-tone='${tone}'\\] \\{([^}]*)\\}`).exec(tokens)![1]!;
  return new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(block)![1]!;
};
/** `color-mix(in srgb, a share%, b)` */
const mix = (a: string, share: number, b: string) =>
  `#${[1, 3, 5].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (100 - share)) / 100).toString(16).padStart(2, '0')).join('')}`;
/** the ground's and the text's colour of `.ss-timer` in a mode (focus: the card's own paper) */
const colours = (tone: string, mode: string) => {
  const rule = mode === 'focus' ? /\n\.ss-card \{([^}]*)\}/ : new RegExp(`\\[data-mode='${mode}'\\] \\.ss-timer \\{([^}]*)\\}`);
  const body = rule.exec(css)![1]!;
  // the colour is the last layer, under the paper's fibres
  const layer = (/--ground: ([^;]+);/.exec(body) ?? /background: ([^;]+);/.exec(body))![1]!;
  const mixed = /color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, var\(--([\w-]+)\)\)$/.exec(layer);
  const ground = mixed ? mix(token(tone, mixed[1]!), Number(mixed[2]), token(tone, mixed[3]!)) : token(tone, /var\(--([\w-]+)\)$/.exec(layer)![1]!);
  return [ground, token(tone, /[^-]color: var\(--([\w-]+)\)/.exec(body)![1]!)] as const;
};

describe('the floating timer’s colours', () => {
  it('each state has a colour of its own', () => {
    for (const tone of ['day', 'night']) expect(new Set(['focus', 'break', 'paused'].map((m) => colours(tone, m)[0])).size).toBe(3);
  });

  it.each(['day', 'night'].flatMap((tone) => ['focus', 'break', 'paused'].map((mode) => [tone, mode] as const)))('%s, %s: the words read at 4.5 : 1 or more', (tone, mode) => {
    const [ground, ink] = colours(tone, mode);
    expect(contrast(ground, ink)).toBeGreaterThanOrEqual(4.5);
  });

  it('a break still reads where the strongest fibre lies under the words', () => {
    for (const [fibre, opacity] of Object.values(FIBRES.night)) {
      const [ground, ink] = colours('day', 'break');
      expect(contrast(mix(fibre, opacity * 100, ground), ink), fibre).toBeGreaterThanOrEqual(fibre === FIBRES.night.fleck[0] ? 3 : 4.5);
    }
  });

  it('names no typeface and no colour of its own', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect([...css.matchAll(/font-family: ([^;]+);/g)].every((m) => m[1]!.startsWith('var(--font-'))).toBe(true);
  });
});
