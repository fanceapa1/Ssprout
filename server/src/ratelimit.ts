import { ApiError } from './errors.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface RateRule {
  limit: number;
  windowMs: number;
}

/** The plan's table (§5.7), plus the rules ADR 0407 adds. */
export const DEFAULT_RULES = {
  createAccount: { limit: 60, windowMs: HOUR },
  signInPerIp: { limit: 30, windowMs: 15 * MINUTE },
  signInPerName: { limit: 10, windowMs: 15 * MINUTE },
  claimPerAccount: { limit: 10, windowMs: HOUR },
  credentialsPerAccount: { limit: 10, windowMs: 15 * MINUTE },
  perDevice: { limit: 300, windowMs: MINUTE },
  unknownTokenPerIp: { limit: 60, windowMs: MINUTE },
} satisfies Record<string, RateRule>;

export type RuleName = keyof typeof DEFAULT_RULES;
export type Rules = Record<RuleName, RateRule>;

export interface Window {
  count: number;
  resetAt: number;
}

/** Counts hits per key in fixed windows. In memory today; a database store can take its place. */
export interface RateLimitStore {
  hit(key: string, windowMs: number, now: number): Promise<Window>;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly windows = new Map<string, Window>();
  constructor(private readonly maxKeys = 100_000) {}

  get size(): number {
    return this.windows.size;
  }

  hit(key: string, windowMs: number, now: number): Promise<Window> {
    let w = this.windows.get(key);
    if (w === undefined || now >= w.resetAt) {
      this.windows.delete(key);
      if (this.windows.size >= this.maxKeys) this.prune(now);
      w = { count: 0, resetAt: now + windowMs };
      this.windows.set(key, w);
    }
    w.count += 1;
    return Promise.resolve({ ...w });
  }

  /** Drops ended windows; if still full, the oldest windows (Map order is the order they began). */
  private prune(now: number): void {
    for (const [key, w] of this.windows) if (now >= w.resetAt) this.windows.delete(key);
    for (const key of this.windows.keys()) {
      if (this.windows.size < this.maxKeys) break;
      this.windows.delete(key);
    }
  }
}

export class RateLimitedError extends ApiError {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(429, 'too_many_requests', 'Too many tries. Try again in a few minutes.');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Counts one hit on every (rule, key) and throws 429 if any is over its limit. */
export async function enforce(store: RateLimitStore, now: number, hits: Array<[name: string, rule: RateRule, key: string]>): Promise<void> {
  let retryAfterMs = 0;
  for (const [name, rule, key] of hits) {
    const w = await store.hit(`${name}:${key}`, rule.windowMs, now);
    if (w.count > rule.limit) retryAfterMs = Math.max(retryAfterMs, w.resetAt - now);
  }
  if (retryAfterMs > 0) throw new RateLimitedError(Math.max(1, Math.ceil(retryAfterMs / 1000)));
}
