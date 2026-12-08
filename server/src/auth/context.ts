import { randomBytes } from 'node:crypto';
import type { Config } from '../config.ts';
import { DEFAULT_RULES, MemoryRateLimitStore, type RateLimitStore, type Rules } from '../ratelimit.ts';
import { assertArgon2Available, createHasher, meetsFloor, type HashCost, type Hasher, type RandomBytes } from './hash.ts';

/** What buildApp may inject: tests pass a fake clock, a seeded source and a weak test-only cost. */
export interface AuthOptions {
  now?: () => number;
  randomBytes?: RandomBytes;
  cost?: HashCost;
  rateStore?: RateLimitStore;
  rules?: Partial<Rules>;
}

export interface Auth {
  now(): number;
  random: RandomBytes;
  hasher: Hasher;
  rates: RateLimitStore;
  rules: Rules;
}

export function createAuth(config: Config, options: AuthOptions = {}): Auth {
  assertArgon2Available();
  const cost = options.cost ?? config.argon2;
  if (config.production && !meetsFloor(cost)) throw new Error('Argon2id cost below the OWASP floor is refused in production');
  const random = options.randomBytes ?? randomBytes;
  return {
    now: options.now ?? Date.now,
    random,
    hasher: createHasher(cost, random),
    rates: options.rateStore ?? new MemoryRateLimitStore(),
    rules: { ...DEFAULT_RULES, ...options.rules },
  };
}
