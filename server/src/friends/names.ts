export const DISPLAY_NAME_MAX = 24;
const RAW_MAX = 400;

export type DisplayNameProblem = 'empty' | 'long' | 'characters' | 'letter' | 'marks' | 'scripts' | 'blocked';
export type DisplayNameCheck = { ok: true; name: string } | { ok: false; problem: DisplayNameProblem };

// Letters, combining marks, decimal digits, the space and ' - . (plan §3.1). Nothing invisible.
const ALLOWED = /^[\p{L}\p{M}\p{Nd} '.-]+$/u;

const SCRIPTS = [
  'Latin', 'Greek', 'Cyrillic', 'Armenian', 'Hebrew', 'Arabic', 'Syriac', 'Thaana', 'Devanagari', 'Bengali', 'Gurmukhi',
  'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Tibetan', 'Myanmar',
  'Georgian', 'Hangul', 'Ethiopic', 'Khmer', 'Mongolian', 'Hiragana', 'Katakana', 'Han', 'Bopomofo',
].map((name) => ({ name, re: new RegExp(`^\\p{Script=${name}}$`, 'u') }));

// UTS #39 "highly restrictive": one script, or Latin with the CJK sets below.
const ALLOWED_MIXES: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['Latin', 'Han', 'Hiragana', 'Katakana']),
  new Set(['Latin', 'Han', 'Bopomofo']),
  new Set(['Latin', 'Han', 'Hangul']),
];

function scriptOf(ch: string): string {
  if (/^[\p{Script=Common}\p{Script=Inherited}]$/u.test(ch)) return '';
  return SCRIPTS.find((s) => s.re.test(ch))?.name ?? 'Other';
}

function singleScript(name: string): boolean {
  const scripts = new Set<string>();
  for (const ch of name) if (/\p{L}/u.test(ch)) scripts.add(scriptOf(ch));
  scripts.delete('');
  if (scripts.size <= 1) return true;
  return ALLOWED_MIXES.some((mix) => [...scripts].every((s) => mix.has(s)));
}

// A speed bump, not moderation (ADR 0416): whole words, and a few strings that are never part of a kind name.
const BLOCKED_WORDS = new Set(
  'ass arse arsehole asshole bitch bitches boob boobs butthole cock cocks cum dick dicks dildo fag fags kys nazi nazis penis porn rape raped rapist retard retarded sex sexy slut sluts tits titty twat whore whores admin administrator moderator mod mods official staff support sprout studysprout'.split(' '),
);
const BLOCKED_PARTS = ['fuck', 'shit', 'cunt', 'nigger', 'nigga', 'faggot', 'fagot', 'whore', 'hitler', 'wank', 'pedo', 'studysprout', 'porn', 'dildo'];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g' };

/** Folded words for the blocklist: no marks, lower case, digits read as letters, separators dropped. */
export function blocklistWords(name: string): string[] {
  const folded = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[0-9]/g, (d) => LEET[d] ?? d)
    .replace(/[^a-z]+/g, ' ')
    .trim();
  return folded === '' ? [] : folded.split(' ');
}

function isBlocked(name: string): boolean {
  const words = blocklistWords(name);
  const collapse = (s: string) => s.replace(/(.)\1+/g, '$1');
  if (words.some((w) => BLOCKED_WORDS.has(w) || BLOCKED_WORDS.has(collapse(w)))) return true;
  const joined = words.join('');
  return BLOCKED_PARTS.some((p) => joined.includes(p) || collapse(joined).includes(collapse(p)));
}

/**
 * The display name as kept: NFKC, typographic apostrophes and dashes made plain, white space
 * collapsed and trimmed; 1 to 24 code points under the rules of ADR 0416.
 */
export function checkDisplayName(raw: string): DisplayNameCheck {
  if (raw.length > RAW_MAX) return { ok: false, problem: 'long' };
  const name = raw
    .normalize('NFKC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[‐‑–−]/g, '-')
    .replace(/\s+/gu, ' ')
    .trim();
  if (name === '') return { ok: false, problem: 'empty' };
  if ([...name].length > DISPLAY_NAME_MAX) return { ok: false, problem: 'long' };
  if (!ALLOWED.test(name) || /^\p{M}|[ '.-]\p{M}/u.test(name)) return { ok: false, problem: 'characters' };
  if (!/\p{L}/u.test(name)) return { ok: false, problem: 'letter' };
  if (/\p{M}{3,}/u.test(name)) return { ok: false, problem: 'marks' };
  if (!singleScript(name)) return { ok: false, problem: 'scripts' };
  if (isBlocked(name)) return { ok: false, problem: 'blocked' };
  return { ok: true, name };
}
