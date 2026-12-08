import { createHash } from 'node:crypto';
import { WORDS } from '../words.ts';
import type { RandomBytes } from './hash.ts';

export const TOKEN_BYTES = 32;
export const GARDEN_KEY_WORDS = 6;

/** A device token: 256 random bits, base64url (43 characters). Shown once; only its hash is kept. */
export function newToken(random: RandomBytes): string {
  return random(TOKEN_BYTES).toString('base64url');
}

export function tokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

export function readBearer(header: string | undefined): string | null {
  return header === undefined ? null : (BEARER.exec(header)?.[1] ?? null);
}

/** A version 4 UUID from the injected random source. */
export function newId(random: RandomBytes): string {
  const b = Buffer.from(random(16));
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A uniform index below `n` (at most 65,536) by rejection sampling of two random bytes. */
export function randomIndex(random: RandomBytes, n: number): number {
  const limit = Math.floor(65_536 / n) * n;
  for (;;) {
    const v = random(2).readUInt16BE(0);
    if (v < limit) return v % n;
  }
}

/** Six words from the 1,024-word list: 60 bits. */
export function newGardenKey(random: RandomBytes): string {
  return Array.from({ length: GARDEN_KEY_WORDS }, () => WORDS[randomIndex(random, WORDS.length)]).join(' ');
}

/** Case, spacing and separators do not matter when a key is typed back. */
export function canonicalGardenKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w !== '')
    .join(' ');
}
