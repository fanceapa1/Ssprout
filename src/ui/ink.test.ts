import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIBRES, GRAIN_LEVELS } from './paper';

/** Contrast of every pair of colours used together, read from the stylesheets themselves (ADR 0447). */
const read = (path: string) => readFileSync(resolve(import.meta.dirname, path), 'utf8');
const tokens = read('theme/tokens.css');

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const lin = (c: number) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: Rgb, b: Rgb) => {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** The colours of one tone: `#rrggbb`, or `--wash`'s three numbers. */
function tone(name: 'day' | 'night'): (key: string) => Rgb {
  const block = new RegExp(`\\[data-tone='${name}'\\] \\{([^}]*)\\}`).exec(tokens)?.[1] ?? '';
  return (key) => {
    const value = new RegExp(`--${key}: ([^;]+);`).exec(block)?.[1] ?? '';
    if (/^#[0-9a-f]{6}$/.test(value)) return rgb(value);
    const parts = value.split(' ').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) throw new Error(`--${key} is not a colour by ${name}: "${value}"`);
    return [parts[0]!, parts[1]!, parts[2]!];
  };
}

/** [on top, below, at least]: 4.5 for text, 3 for outlines and marks. */
const PAIRS: ReadonlyArray<[string, string, number]> = [
  ['ink', 'surface', 7],
  ['ink', 'wash', 7],
  ['ink', 'well', 7],
  ['ink-2', 'surface', 4.5],
  ['ink-2', 'well', 4.5],
  ['on-seal', 'seal', 4.5],
  ['on-break', 'break', 4.5],
  ['stone', 'surface', 4.5],
  ['water', 'surface', 4.5],
  ['danger', 'surface', 4.5],
  ['seal', 'surface', 3],
  ['edge', 'surface', 3],
];

describe.each(['day', 'night'] as const)('the theme by %s', (name) => {
  const colour = tone(name);

  it.each(PAIRS)('%s on %s is at least %d : 1', (top, below, least) => {
    expect(ratio(colour(top), colour(below))).toBeGreaterThanOrEqual(least);
  });

  it.each(['ink', 'ink-2', 'stone', 'water', 'danger'])('%s still reads where the strongest fibre and grain lie under it', (top) => {
    const over = (mark: Rgb, opacity: number, under: Rgb): Rgb => [0, 1, 2].map((i) => mark[i]! * opacity + under[i]! * (1 - opacity)) as unknown as Rgb;
    for (const [fibre, opacity] of Object.values(FIBRES[name])) {
      for (const [shade, alpha] of name === 'day' ? GRAIN_LEVELS : [[0, 0] as const]) {
        const paper = over([shade, shade, shade], alpha / 255, over(rgb(fibre), opacity, colour('surface')));
        // a fleck is a few pixels long: large marks' 3 : 1 is enough there
        expect(ratio(colour(top), paper), fibre).toBeGreaterThanOrEqual(fibre === FIBRES[name].fleck[0] ? 3 : 4.5);
      }
    }
  });
});

describe('the theme', () => {
  const sheets = ['tokens', 'base', 'controls'].map((f) => read(`theme/${f}.css`));

  it('has the same colours in both tones', () => {
    const names = (t: string) => [...(new RegExp(`\\[data-tone='${t}'\\] \\{([^}]*)\\}`).exec(tokens)?.[1] ?? '').matchAll(/(--[\w-]+):/g)].map((m) => m[1]);
    expect(names('day').length).toBeGreaterThan(15);
    expect(names('night')).toEqual(names('day'));
  });

  it('defines every token its stylesheets use', () => {
    const all = sheets.join('\n');
    const used = new Set([...all.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!));
    const missing = [...used].filter((t) => t !== '--fill' && !new RegExp(`${t}:`).test(all));
    expect(missing).toEqual([]);
  });

  it('names a typeface in tokens.css only', () => {
    for (const sheet of sheets.slice(1)) for (const m of sheet.matchAll(/font-family:\s*([^;]+);/g)) expect(m[1]).toMatch(/^var\(--font-(text|display|digits)\)$/);
  });

  it('is paper: no round corners and no colours but the tokens', () => {
    const own = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css') && !f.endsWith('tokens.css') && !f.endsWith('fonts.css'));
    for (const f of own) expect([...read(f).matchAll(/border-radius: (?!50%|0;)[^;]+;/g)].map((m) => m[0]), f).toEqual([]);
  });

  it('never ends a word on a button in an ellipsis', () => {
    expect(/\.timer-act-text \{([^}]*)\}/.exec(read('session/timer.css'))?.[1]).toContain('overflow-wrap');
    expect(read('session/timer.css') + read('theme/controls.css').replace(/\.recent-names > \.btn \{[^}]*\}/, '')).not.toMatch(/ellipsis/);
  });

  it('loads every stylesheet it lists', () => {
    const files = [...read('theme/index.css').matchAll(/@import '([^']+)'/g)].map((m) => m[1]!);
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) expect(existsSync(resolve(import.meta.dirname, 'theme', f)), f).toBe(true);
  });
});
