import { describe, expect, it } from 'vitest';
import { checkDisplayName, DISPLAY_NAME_MAX, type DisplayNameProblem } from './names.ts';

const ACCEPTED: Array<[input: string, kept: string, why: string]> = [
  ['Mika', 'Mika', 'plain'],
  ['  Mika   Rose  ', 'Mika Rose', 'spaces collapsed and trimmed'],
  ['Mika\nRose\t', 'Mika Rose', 'line breaks and tabs become one space'],
  ['Mika Rose', 'Mika Rose', 'no-break space'],
  ['Mika　Rose', 'Mika Rose', 'ideographic space'],
  ['Ｍｉｋａ', 'Mika', 'full-width letters fold (NFKC)'],
  ['𝓜𝓲𝓴𝓪', 'Mika', 'mathematical script letters fold (NFKC)'],
  ['ﬁona', 'fiona', 'ligature folds'],
  ['O’Brien', "O'Brien", 'typographic apostrophe made plain'],
  ['Jean‐Luc', 'Jean-Luc', 'Unicode hyphen made plain'],
  ['Zoë', 'Zoë', 'decomposed accent composed'],
  ['Ngọc Anh', 'Ngọc Anh', 'Vietnamese'],
  ['Владимир', 'Владимир', 'Cyrillic alone'],
  ['Αλέξης', 'Αλέξης', 'Greek alone'],
  ['محمد', 'محمد', 'Arabic'],
  ['יעל', 'יעל', 'Hebrew'],
  ['प्रिया', 'प्रिया', 'Devanagari with its signs'],
  ['さくら', 'さくら', 'Hiragana'],
  ['山田さくら', '山田さくら', 'Han with Hiragana (Japanese)'],
  ['Yuki 雪', 'Yuki 雪', 'Latin with Han (UTS #39 highly restrictive)'],
  ['김민준', '김민준', 'Hangul'],
  ['Mika 2', 'Mika 2', 'digits'],
  ['Dr. Mika-Rose', 'Dr. Mika-Rose', "' - . allowed"],
  ['x'.repeat(DISPLAY_NAME_MAX), 'x'.repeat(DISPLAY_NAME_MAX), '24 code points'],
  ['花'.repeat(DISPLAY_NAME_MAX), '花'.repeat(DISPLAY_NAME_MAX), '24 Han characters'],
  ['Cassandra', 'Cassandra', 'not a blocklist hit inside a word'],
  ['Dickens', 'Dickens', 'whole-word terms only match whole words'],
  ['Nazira', 'Nazira', 'a real name sharing letters'],
  ['Sussex Grape', 'Sussex Grape', 'more near misses'],
  ['Hancock', 'Hancock', 'near miss'],
];

const REFUSED: Array<[input: string, problem: DisplayNameProblem, why: string]> = [
  ['', 'empty', 'empty'],
  ['   \n ', 'empty', 'only white space'],
  ['x'.repeat(DISPLAY_NAME_MAX + 1), 'long', '25 code points'],
  ['x'.repeat(401), 'long', 'refused before any work'],
  ['Mika​', 'characters', 'zero-width space'],
  ['Mi‍ka', 'characters', 'zero-width joiner'],
  ['Mi‌ka', 'characters', 'zero-width non-joiner'],
  ['‮akiM', 'characters', 'right-to-left override'],
  ['Mika⁦', 'characters', 'bidi isolate'],
  ['Mika­', 'characters', 'soft hyphen'],
  ['Mika\u0000', 'characters', 'null'],
  ['Mika\u0007', 'characters', 'control'],
  ['Mika', 'characters', 'private use'],
  ['Mika 🌸', 'characters', 'emoji'],
  ['Mika!', 'characters', 'other punctuation'],
  ['<b>Mika</b>', 'characters', 'markup'],
  ['Mika_Rose', 'characters', 'underscore'],
  ['́Mika', 'characters', 'a leading combining mark'],
  ["Mika '́", 'characters', 'a mark on punctuation'],
  ['1234', 'letter', 'digits only'],
  ["'.-", 'letter', 'punctuation only'],
  ['Mi̶̶̶ka', 'marks', 'three marks on one letter (zalgo)'],
  ['Mіka', 'scripts', 'Cyrillic і inside Latin'],
  ['Pаypal', 'scripts', 'Cyrillic а inside Latin'],
  ['Mika Ωmega', 'scripts', 'Latin and Greek'],
  ['Мика Rose', 'scripts', 'Cyrillic and Latin words'],
  ['김 さくら', 'scripts', 'Hangul with Hiragana'],
  ['fuck', 'blocked', 'plain'],
  ['F u c k', 'blocked', 'spaced out'],
  ['Fuuuuck', 'blocked', 'letters repeated'],
  ['sh1t', 'blocked', 'a digit for a letter'],
  ['ＦＵＣＫ', 'blocked', 'full width'],
  ['fück', 'blocked', 'an accent added'],
  ['Admin', 'blocked', 'impersonating the service'],
  ['Study Sprout', 'blocked', 'impersonating the app'],
  ['Mika the ass', 'blocked', 'a whole word'],
];

describe('display names', () => {
  it.each(ACCEPTED)('keeps %j as %j (%s)', (input, kept) => {
    expect(checkDisplayName(input)).toEqual({ ok: true, name: kept });
  });

  it.each(REFUSED)('refuses %j as %s (%s)', (input, problem) => {
    expect(checkDisplayName(input)).toEqual({ ok: false, problem });
  });

  it('gives back a name that passes again unchanged (idempotent)', () => {
    for (const [, kept] of ACCEPTED) expect(checkDisplayName(kept)).toEqual({ ok: true, name: kept });
  });
});
