import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Contrast of every pair of colours used together, read from the stylesheets themselves (ADRs 0136, 0440). */
const read = (path: string) => readFileSync(resolve(import.meta.dirname, path), 'utf8');
const css = read('ui.css');
const tokens = read('theme/tokens.css');

function token(name: string): string {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css);
  if (!m) throw new Error(`token ${name} is not a #rrggbb colour in ui.css`);
  return m[1]!;
}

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
export const contrast = (a: string, b: string) => ratio(rgb(a), rgb(b));

describe('ink on paper (the old look, until ui.css goes)', () => {
  const paper = token('--ui-paper');
  const deep = token('--ui-paper-deep');

  it.each(['--ui-ink', '--ui-ink-soft', '--ui-ink-mute', '--ui-vermilion-ink'])('%s reads at ≥ 4.5:1 on the paper', (name) => {
    expect(contrast(token(name), paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(name), deep)).toBeGreaterThanOrEqual(4.5);
  });

  it('body ink is strong (≥ 9:1) and secondary ink is clearly lighter than it', () => {
    expect(contrast(token('--ui-ink'), paper)).toBeGreaterThanOrEqual(9);
    expect(contrast(token('--ui-ink-soft'), paper)).toBeLessThan(contrast(token('--ui-ink'), paper));
  });

  it('the seal label reads on the vermilion', () => {
    expect(contrast('#f7f0e1', token('--ui-vermilion'))).toBeGreaterThanOrEqual(4.5);
  });

  it('faint and ghost inks are only used for lines, never for text colour', () => {
    const all = readdirSync(import.meta.dirname).filter((f) => f.endsWith('.css')).map(read).join('\n');
    const textRules = [...all.matchAll(/(^|[\s;{])color:\s*var\((--ui-ink-(?:faint|ghost))\)/g)].map((m) => m[2]);
    expect(textRules).toEqual([]);
  });

  it('the base size is at least 20 px', () => {
    const m = /\.ui-root \{[^}]*font-size:\s*(\d+(?:\.\d+)?)px/.exec(css);
    expect(Number(m?.[1])).toBeGreaterThanOrEqual(20);
  });
});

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
  ['ink', 'leaf-soft', 7],
  ['ink-2', 'surface', 4.5],
  ['ink-2', 'well', 4.5],
  ['ink-2', 'leaf-soft', 4.5],
  ['on-leaf', 'leaf', 4.5],
  ['on-break', 'break', 4.5],
  ['stone', 'wash', 4.5],
  ['stone', 'surface', 4.5],
  ['danger', 'surface', 4.5],
  ['leaf', 'surface', 4.5],
  ['leaf', 'wash', 3],
  ['leaf', 'leaf-soft', 3],
  ['leaf', 'well', 3],
  ['water', 'surface', 3],
  ['water', 'wash', 3],
  ['water', 'leaf-soft', 3],
  ['edge', 'surface', 3],
];

describe.each(['day', 'night'] as const)('the theme by %s', (name) => {
  const colour = tone(name);

  it.each(PAIRS)('%s on %s is at least %d : 1', (top, below, least) => {
    expect(ratio(colour(top), colour(below))).toBeGreaterThanOrEqual(least);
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

  it('loads every stylesheet it lists', () => {
    const files = [...read('theme/index.css').matchAll(/@import '([^']+)'/g)].map((m) => m[1]!);
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) expect(existsSync(resolve(import.meta.dirname, 'theme', f)), f).toBe(true);
  });
});
