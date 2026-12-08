import { describe, expect, it } from 'vitest';
import { seededRandom } from '../auth/testing.ts';
import { canonicalFriendCode, FRIEND_CODE, WORDS } from '../words.ts';
import { inviteTokenHash, isInviteToken, newFriendCode, newInviteToken } from './codes.ts';

describe('friend codes', () => {
  it('are three listed words and two digits, from the injected source', () => {
    const random = seededRandom('codes');
    const codes = Array.from({ length: 5000 }, () => newFriendCode(random));
    for (const code of codes) {
      expect(code).toMatch(FRIEND_CODE);
      for (const w of code.split('-').slice(0, 3)) expect(WORDS).toContain(w);
      expect(canonicalFriendCode(code)).toBe(code);
    }
    expect(new Set(codes.map((c) => c.slice(-2))).size).toBe(100);
    expect(new Set(codes).size).toBe(codes.length);
    expect(newFriendCode(seededRandom('same'))).toBe(newFriendCode(seededRandom('same')));
  });

  it('span about 1.07 × 10¹¹ codes', () => {
    expect(WORDS.length ** 3 * 100).toBe(107_374_182_400);
  });

  it.each([
    ['plum-wren-moss-73', 'plum-wren-moss-73'],
    ['PLUM WREN MOSS 73', 'plum-wren-moss-73'],
    ['  plum_wren_moss_73 ', 'plum-wren-moss-73'],
    ['ｐｌｕｍ－ｗｒｅｎ－ｍｏｓｓ－７３', 'plum-wren-moss-73'],
    ['plum-wren-moss73', 'plum-wren-moss-73'],
    ['plum-wren-moss-7', null],
    ['plum-wren-moss-073', null],
    ['plum-wren-73', null],
    ['plum-wren-moss-wren-73', null],
    ['plum-wren-xyzzy-73', null],
    ['plumwrenmoss73', null],
    ['plüm-wren-moss-73', null],
    ['', null],
    [`plum-wren-moss-73${' '.repeat(100)}`, null],
  ])('reads %j as %j', (raw, code) => {
    expect(canonicalFriendCode(raw)).toBe(code);
  });
});

describe('invite tokens', () => {
  it('are 128 random bits in 22 base64url characters, kept as SHA-256', () => {
    const token = newInviteToken(seededRandom('invite'));
    expect(isInviteToken(token)).toBe(true);
    expect(inviteTokenHash(token)).toMatch(/^[0-9a-f]{64}$/);
    for (const bad of ['', 'a'.repeat(21), 'a'.repeat(23), `${'a'.repeat(21)}=`, `${'a'.repeat(21)}/`]) expect(isInviteToken(bad)).toBe(false);
  });
});
