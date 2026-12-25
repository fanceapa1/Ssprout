import { describe, expect, it } from 'vitest';
import { WORDS } from '../words.ts';
import { checkName, nameLimitKey } from './names.ts';
import { normalisePassword, passwordProblem } from './passwords.ts';
import { canonicalGardenKey, newGardenKey, newId, newToken, randomIndex, readBearer, tokenHash, UUID } from './secrets.ts';
import { seededRandom } from './testing.ts';

describe('sign-in names', () => {
  it.each([
    ['moss', 'moss'],
    ['Moss.Wren', 'moss.wren'],
    ['  kite_7 ', 'kite_7'],
    ['ｍｏｓｓ', 'moss'],
    ['a-b-c', 'a-b-c'],
    ['x'.repeat(32), 'x'.repeat(32)],
  ])('accepts %j as %j', (raw, name) => {
    expect(checkName(raw)).toEqual({ ok: true, name });
  });

  it.each([
    ['too short', 'ab'],
    ['too long', 'x'.repeat(33)],
    ['a space', 'moss wren'],
    ['two separators', 'moss..wren'],
    ['a leading separator', '.moss'],
    ['a trailing separator', 'moss-'],
    ['only digits (a phone number)', '07700900123'],
    ['Cyrillic letters', 'mоss'],
    ['accents', 'café'],
    ['an emoji', 'moss🌱'],
    ['an @', 'moss@example.com'],
  ])('refuses %s', (_label, raw) => {
    expect(checkName(raw)).toEqual({ ok: false, reason: 'shape' });
  });

  it.each(['admin', 'Ad.Min', 'administrator7', 'studysprout', 'study-sprout-fan', 'support_team', 'root', 'null', 'garden'])(
    'keeps %j for the service',
    (raw) => {
      expect(checkName(raw)).toEqual({ ok: false, reason: 'reserved' });
    },
  );

  it('counts attempts on the canonical name, valid or not', () => {
    expect(nameLimitKey('Moss')).toBe(nameLimitKey(' moss '));
    expect(nameLimitKey('no such name!')).toBe('~no such name!');
  });
});

describe('passwords', () => {
  it.each([
    ['short', 'seven77'],
    ['long', 'x'.repeat(129)],
    ['common', 'password'],
    ['common', 'Password123!'],
    ['common', 'iloveyou2'],
    ['common', '12345678'],
    ['common', '87654321'],
    ['common', 'qwertyuiop'],
    ['common', 'aaaaaaaaaa'],
    ['common', 'abcdefgh'],
    ['common', 'studysprout1'],
  ] as const)('calls %s: %j', (problem, pw) => {
    expect(passwordProblem(pw)).toBe(problem);
  });

  it('refuses a password that is the name, or little more', () => {
    expect(passwordProblem('mossywren', 'mossy.wren')).toBe('name');
    expect(passwordProblem('mossywren1', 'mossywren')).toBe('name');
    expect(passwordProblem('mossywren and the kite', 'mossywren')).toBeNull();
  });

  it('accepts eight characters of anything that is not common, without composition rules', () => {
    for (const pw of ['horse battery', 'kite river plum', 'ŝtono ĉielo', '密码很长的句子啊']) expect(passwordProblem(pw)).toBeNull();
    expect(passwordProblem('🌱'.repeat(8))).toBe('common');
  });

  it('counts characters, not UTF-16 units, and normalises with NFKC', () => {
    expect(passwordProblem('🌱🌼🍂🌧'.repeat(2))).toBeNull();
    expect(normalisePassword('ｆｕｌｌｗｉｄｔｈ')).toBe('fullwidth');
    expect(normalisePassword('é')).toBe('é');
  });
});

describe('common passwords in disguise', () => {
  it.each(['p@ssw0rd!', 'P4ssw0rd2024', '2024dragon', '!!sunsh1ne!!', '1loveyou', 'parola123', 'Bucuresti1', 'M0nk3y123'])('refuses %s', (password) => {
    expect(passwordProblem(password)).toBe('common');
  });
  it.each(['dragon under the pond', '7 herons at dusk', 'sunshinegrove', 'moss4stone'])('takes %s', (password) => {
    expect(passwordProblem(password)).toBeNull();
  });
});

describe('tokens and ids', () => {
  it('makes 256-bit base64url tokens and hashes them with SHA-256', () => {
    const token = newToken(seededRandom('t'));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(tokenHash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash(token)).not.toContain(token);
  });

  it('reads only a well-formed bearer header', () => {
    const token = newToken(seededRandom('b'));
    expect(readBearer(`Bearer ${token}`)).toBe(token);
    for (const h of [undefined, '', token, `bearer ${token}`, `Bearer ${token} `, `Bearer ${token}x`, 'Bearer abc', `Basic ${token}`]) expect(readBearer(h)).toBeNull();
  });

  it('makes version 4 UUIDs from the injected source', () => {
    const random = seededRandom('ids');
    const ids = Array.from({ length: 50 }, () => newId(random));
    for (const id of ids) expect(id).toMatch(UUID);
    for (const id of ids) expect(id[14]).toBe('4');
    expect(new Set(ids).size).toBe(50);
    expect(newId(seededRandom('ids'))).toBe(ids[0]);
  });
});

describe('garden keys', () => {
  it('are six words from the list (60 bits)', () => {
    const key = newGardenKey(seededRandom('k'));
    const words = key.split(' ');
    expect(words).toHaveLength(6);
    for (const w of words) expect(WORDS).toContain(w);
    expect(Math.log2(WORDS.length) * 6).toBe(60);
  });

  it('read back whatever the case, spacing or separators', () => {
    expect(canonicalGardenKey('  Moss-Wren,  PLUM\nstone kite\triver ')).toBe('moss wren plum stone kite river');
  });

  it('sample every index without bias by rejection', () => {
    let calls = 0;
    const values = [65_535, 65_534, 1000];
    const random = (size: number) => {
      calls += 1;
      const b = Buffer.alloc(size);
      b.writeUInt16BE(values.shift() ?? 0);
      return b;
    };
    expect(randomIndex(random, 1000)).toBe(0);
    expect(calls).toBe(3);
    const counts = new Array<number>(8).fill(0);
    const seeded = seededRandom('uniform');
    for (let i = 0; i < 8000; i++) counts[randomIndex(seeded, 8)]! += 1;
    for (const c of counts) expect(Math.abs(c - 1000)).toBeLessThan(150);
  });
});
