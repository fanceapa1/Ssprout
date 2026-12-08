import { argon2Sync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createHasher, decodePhc, encodePhc, isBelow, meetsFloor, OWASP_FLOOR } from './hash.ts';
import { seededRandom, TEST_COST } from './testing.ts';

describe('built-in Argon2id', () => {
  it('matches the RFC 9106 test vector (section 5.3)', () => {
    const tag = argon2Sync('argon2id', {
      message: Buffer.alloc(32, 1),
      nonce: Buffer.alloc(16, 2),
      secret: Buffer.alloc(8, 3),
      associatedData: Buffer.alloc(12, 4),
      parallelism: 4,
      tagLength: 32,
      memory: 32,
      passes: 3,
    });
    expect(tag.toString('hex')).toBe('0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659');
  });
});

describe('PHC strings', () => {
  it('round-trips the cost, salt and hash', () => {
    const decoded = { cost: { memoryKiB: 19_456, passes: 2, parallelism: 1 }, salt: Buffer.alloc(16, 7), hash: Buffer.alloc(32, 9) };
    const phc = encodePhc(decoded);
    expect(phc).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(decodePhc(phc)).toEqual(decoded);
  });

  it.each([
    ['another variant', '$argon2i$v=19$m=64,t=1,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['another version', '$argon2id$v=16$m=64,t=1,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['zero passes', '$argon2id$v=19$m=64,t=0,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['too little memory', '$argon2id$v=19$m=4,t=1,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['garbage', 'not a hash'],
  ])('refuses %s', (_label, phc) => {
    expect(decodePhc(phc)).toBeNull();
  });
});

describe('cost', () => {
  it('knows the OWASP floor (19 MiB, 2 passes, 1 lane)', () => {
    expect(OWASP_FLOOR).toEqual({ memoryKiB: 19_456, passes: 2, parallelism: 1 });
    expect(meetsFloor(OWASP_FLOOR)).toBe(true);
    expect(meetsFloor({ ...OWASP_FLOOR, memoryKiB: 19_455 })).toBe(false);
    expect(meetsFloor({ ...OWASP_FLOOR, passes: 1 })).toBe(false);
    expect(meetsFloor(TEST_COST)).toBe(false);
  });

  it('calls a hash below when any parameter is lower', () => {
    expect(isBelow(TEST_COST, OWASP_FLOOR)).toBe(true);
    expect(isBelow(OWASP_FLOOR, OWASP_FLOOR)).toBe(false);
    expect(isBelow({ ...OWASP_FLOOR, memoryKiB: 65_536 }, OWASP_FLOOR)).toBe(false);
  });
});

describe('hasher', () => {
  const hasher = createHasher(TEST_COST, seededRandom('hash'));

  it('hashes with a fresh salt and verifies only the same secret', async () => {
    const a = await hasher.hash('three quiet words');
    const b = await hasher.hash('three quiet words');
    expect(a).not.toBe(b);
    expect(decodePhc(a)?.cost).toEqual(TEST_COST);
    expect(decodePhc(a)?.salt).toHaveLength(16);
    expect(decodePhc(a)?.hash).toHaveLength(32);
    expect(await hasher.verify(a, 'three quiet words')).toEqual({ ok: true, rehash: false });
    expect(await hasher.verify(a, 'three quiet word')).toEqual({ ok: false, rehash: false });
  });

  it('verifies a missing or broken hash against a dummy and fails', async () => {
    expect(await hasher.verify(null, 'anything at all')).toEqual({ ok: false, rehash: false });
    expect(await hasher.verify('$argon2id$garbage', 'anything at all')).toEqual({ ok: false, rehash: false });
  });

  it('asks for a rehash when the stored cost is below the current one, and only on success', async () => {
    const weak = createHasher({ memoryKiB: 32, passes: 1, parallelism: 1 }, seededRandom('weak'));
    const old = await weak.hash('moss and stone');
    expect(await hasher.verify(old, 'moss and stone')).toEqual({ ok: true, rehash: true });
    expect(await hasher.verify(old, 'moss and stones')).toEqual({ ok: false, rehash: false });
  });

  it('runs at the OWASP floor', async () => {
    const real = createHasher(OWASP_FLOOR, seededRandom('floor'));
    const phc = await real.hash('a long and quiet password');
    expect(phc.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect((await real.verify(phc, 'a long and quiet password')).ok).toBe(true);
  });
});
