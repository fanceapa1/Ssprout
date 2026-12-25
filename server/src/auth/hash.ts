import * as crypto from 'node:crypto';
import type { Gate } from './gate.ts';

export interface HashCost {
  memoryKiB: number;
  passes: number;
  parallelism: number;
}

/** OWASP Password Storage Cheat Sheet, Argon2id minimum (checked 2026-12-08). */
export const OWASP_FLOOR: Readonly<HashCost> = { memoryKiB: 19_456, passes: 2, parallelism: 1 };

export const SALT_BYTES = 16;
export const TAG_BYTES = 32;

export type RandomBytes = (size: number) => Buffer;

export function meetsFloor(cost: HashCost): boolean {
  return cost.memoryKiB >= OWASP_FLOOR.memoryKiB && cost.passes >= OWASP_FLOOR.passes && cost.parallelism >= OWASP_FLOOR.parallelism;
}

export function isBelow(stored: HashCost, current: HashCost): boolean {
  return stored.memoryKiB < current.memoryKiB || stored.passes < current.passes || stored.parallelism < current.parallelism;
}

/** Throws when this Node has no built-in Argon2 (added in 24.7.0). */
export function assertArgon2Available(): void {
  if (typeof crypto.argon2 !== 'function') throw new Error('This Node has no crypto.argon2: Node 24.7 or later is required');
}

function derive(secret: string, salt: Buffer, cost: HashCost, tagLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.argon2(
      'argon2id',
      { message: secret, nonce: salt, memory: cost.memoryKiB, passes: cost.passes, parallelism: cost.parallelism, tagLength },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

const b64 = (bytes: Buffer): string => bytes.toString('base64').replace(/=+$/, '');
const PHC = /^\$argon2id\$v=19\$m=(\d{1,10}),t=(\d{1,10}),p=(\d{1,8})\$([A-Za-z0-9+/]{11,})\$([A-Za-z0-9+/]{6,})$/;

export interface Decoded {
  cost: HashCost;
  salt: Buffer;
  hash: Buffer;
}

export function encodePhc({ cost, salt, hash }: Decoded): string {
  return `$argon2id$v=19$m=${cost.memoryKiB},t=${cost.passes},p=${cost.parallelism}$${b64(salt)}$${b64(hash)}`;
}

export function decodePhc(phc: string): Decoded | null {
  const m = PHC.exec(phc);
  if (!m) return null;
  const cost = { memoryKiB: Number(m[1]), passes: Number(m[2]), parallelism: Number(m[3]) };
  const salt = Buffer.from(m[4] as string, 'base64');
  const hash = Buffer.from(m[5] as string, 'base64');
  if (cost.passes < 1 || cost.parallelism < 1 || cost.memoryKiB < 8 * cost.parallelism || salt.length < 8 || hash.length < 4) return null;
  return { cost, salt, hash };
}

export interface Verified {
  ok: boolean;
  /** The stored hash was made with a lower cost than the current one: store a new hash. */
  rehash: boolean;
}

export interface Hasher {
  readonly cost: HashCost;
  hash(secret: string): Promise<string>;
  /** `stored` null verifies against a dummy of the same cost, so a missing account takes as long. */
  verify(stored: string | null, secret: string): Promise<Verified>;
}

export function createHasher(cost: HashCost, randomBytes: RandomBytes, gate: Gate = (work) => work()): Hasher {
  const dummy: Decoded = { cost, salt: randomBytes(SALT_BYTES), hash: randomBytes(TAG_BYTES) };
  const hash = async (secret: string): Promise<string> => {
    const salt = randomBytes(SALT_BYTES);
    return encodePhc({ cost, salt, hash: await gate(() => derive(secret, salt, cost, TAG_BYTES)) });
  };
  const check = async (decoded: Decoded, secret: string): Promise<boolean> => {
    const derived = await gate(() => derive(secret, decoded.salt, decoded.cost, decoded.hash.length));
    return crypto.timingSafeEqual(derived, decoded.hash);
  };
  return {
    cost,
    hash,
    async verify(stored, secret) {
      const decoded = stored === null ? null : decodePhc(stored);
      if (decoded === null) {
        await check(dummy, secret);
        return { ok: false, rehash: false };
      }
      const ok = await check(decoded, secret);
      return { ok, rehash: ok && isBelow(decoded.cost, cost) };
    },
  };
}
