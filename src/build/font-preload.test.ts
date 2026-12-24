import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIRST_VIEW_FONTS, fontPreloadHrefs, type AssetLike } from './font-preload.ts';

const BASE = '/Ssprout/';
const SRC = '/repo/src/ui/fonts';

/** Assets shaped like Rolldown's: hashed file names, the source's base name in `names`. */
const assets: AssetLike[] = [
  { fileName: 'assets/main-C3.css', names: ['main.css'], originalFileNames: [] },
  {
    fileName: 'assets/zen-kaku-gothic-new-latin-700-normal-Y14P.woff2',
    names: ['zen-kaku-gothic-new-latin-700-normal.woff2'],
    originalFileNames: [`${SRC}/zen-kaku-gothic-new-latin-700-normal.woff2`],
  },
  { fileName: 'assets/zen-kaku-gothic-new-latin-500-normal-BsRW.woff2', names: ['zen-kaku-gothic-new-latin-500-normal.woff2'] },
  { fileName: 'assets/zen-antique-latin-ext-400-normal-CH1k.woff2', names: ['zen-antique-latin-ext-400-normal.woff2'] },
  { fileName: 'assets/zen-antique-latin-400-normal-XI1O.woff2', names: ['zen-antique-latin-400-normal.woff2'] },
  { fileName: 'assets/zen-kaku-gothic-new-latin-300-normal-Co1r.woff2', names: ['zen-kaku-gothic-new-latin-300-normal.woff2'] },
];

describe('font preloads', () => {
  it('names the three first-view faces: Zen Antique 400, Zen Kaku Gothic New 500 and 700', () => {
    expect(FIRST_VIEW_FONTS).toEqual([
      'zen-antique-latin-400-normal.woff2',
      'zen-kaku-gothic-new-latin-500-normal.woff2',
      'zen-kaku-gothic-new-latin-700-normal.woff2',
    ]);
  });

  it('finds each hashed file by its source name, in order, under the base', () => {
    expect(fontPreloadHrefs(assets, BASE)).toEqual([
      '/Ssprout/assets/zen-antique-latin-400-normal-XI1O.woff2',
      '/Ssprout/assets/zen-kaku-gothic-new-latin-500-normal-BsRW.woff2',
      '/Ssprout/assets/zen-kaku-gothic-new-latin-700-normal-Y14P.woff2',
    ]);
  });

  it('never matches the latin-ext file or another weight of the same face', () => {
    const hrefs = fontPreloadHrefs(assets, BASE);
    expect(hrefs.filter((h) => /latin-ext|-300-/.test(h))).toEqual([]);
  });

  it('falls back to the original file path when the asset has no names', () => {
    const bare = [{ fileName: 'assets/x-1.woff2', originalFileNames: [`${SRC}/zen-antique-latin-400-normal.woff2`] }];
    expect(fontPreloadHrefs(bare, '/', ['zen-antique-latin-400-normal.woff2'])).toEqual(['/assets/x-1.woff2']);
  });

  it('fails the build when a face is missing from the bundle', () => {
    const withoutDigits = assets.filter((a) => !a.fileName.includes('zen-antique-latin-400'));
    expect(() => fontPreloadHrefs(withoutDigits, BASE)).toThrow(/zen-antique-latin-400-normal\.woff2/);
  });
});

describe('the font files (ADR 0442)', () => {
  const ui = resolve(import.meta.dirname, '../ui');

  it('are three latin files that exist, are declared in fonts.css and fit the 76 kB budget', () => {
    const css = readFileSync(resolve(ui, 'fonts.css'), 'utf8');
    for (const font of FIRST_VIEW_FONTS) expect(css).toContain(`url('./fonts/${font}')`);
    const total = FIRST_VIEW_FONTS.reduce((sum, font) => sum + statSync(resolve(ui, 'fonts', font)).size, 0);
    expect(total).toBeGreaterThan(20_000);
    expect(total).toBeLessThanOrEqual(76_000);
  });

  it('keeps each licence beside the fonts', () => {
    for (const name of ['zen-antique', 'zen-kaku-gothic-new']) {
      expect(readFileSync(resolve(ui, `fonts/OFL-${name}.txt`), 'utf8')).toMatch(/^Copyright[\s\S]*SIL OPEN FONT LICENSE Version 1\.1/);
    }
  });
});
