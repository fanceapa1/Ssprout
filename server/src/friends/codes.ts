import { createHash } from 'node:crypto';
import type { RandomBytes } from '../auth/hash.ts';
import { randomIndex } from '../auth/secrets.ts';
import { FRIEND_CODE_WORDS, WORDS } from '../words.ts';

/** Three garden words and two digits: 1,024³ × 100 ≈ 1.07 × 10¹¹ codes (36.6 bits). */
export function newFriendCode(random: RandomBytes): string {
  const words = Array.from({ length: FRIEND_CODE_WORDS }, () => WORDS[randomIndex(random, WORDS.length)]);
  return [...words, String(randomIndex(random, 100)).padStart(2, '0')].join('-');
}

export const INVITE_TOKEN_BYTES = 16;
const INVITE_TOKEN = /^[A-Za-z0-9_-]{22}$/;

/** An invite token: 128 random bits, base64url (22 characters). Shown once; only its hash is kept. */
export function newInviteToken(random: RandomBytes): string {
  return random(INVITE_TOKEN_BYTES).toString('base64url');
}

export function isInviteToken(raw: string): boolean {
  return INVITE_TOKEN.test(raw);
}

export function inviteTokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
