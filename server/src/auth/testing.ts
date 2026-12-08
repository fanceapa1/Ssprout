import { createHash } from 'node:crypto';
import type { HashCost, RandomBytes } from './hash.ts';

/** Test only: far below the OWASP floor, so tests run fast. Production refuses it. */
export const TEST_COST: HashCost = { memoryKiB: 64, passes: 1, parallelism: 1 };

/** A deterministic byte source: SHA-256 of (seed, counter) blocks. */
export function seededRandom(seed: string): RandomBytes {
  let counter = 0;
  return (size) => {
    const out = Buffer.alloc(size);
    for (let i = 0; i < size; i += 32) createHash('sha256').update(`${seed}:${counter++}`).digest().copy(out, i);
    return out;
  };
}

export interface FakeClock {
  now(): number;
  advance(ms: number): void;
  set(ms: number): void;
}

export function fakeClock(start = Date.UTC(2026, 11, 8, 9, 0, 0)): FakeClock {
  let t = start;
  return { now: () => t, advance: (ms) => void (t += ms), set: (ms) => void (t = ms) };
}
