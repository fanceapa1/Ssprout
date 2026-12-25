import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface RateRule {
  limit: number;
  windowMs: number;
}

/** The plan's table (§5.7), plus the rules ADRs 0407 and 0422 add. */
export const DEFAULT_RULES = {
  createAccount: { limit: 60, windowMs: HOUR },
  signInPerIp: { limit: 30, windowMs: 15 * MINUTE },
  signInPerNameAndIp: { limit: 10, windowMs: 15 * MINUTE },
  signInPerName: { limit: 50, windowMs: 15 * MINUTE },
  claimPerAccount: { limit: 10, windowMs: HOUR },
  credentialsPerAccount: { limit: 10, windowMs: 15 * MINUTE },
  perDevice: { limit: 300, windowMs: MINUTE },
  unknownTokenPerIp: { limit: 60, windowMs: MINUTE },
  perIp: { limit: 1200, windowMs: MINUTE },
  gardenWrite: { limit: 60, windowMs: MINUTE },
  /** Bytes by which gardens may grow, from one address. */
  gardenGrowthPerIp: { limit: 64 * 1024 * 1024, windowMs: 24 * HOUR },
} satisfies Record<string, RateRule>;

export type RuleName = keyof typeof DEFAULT_RULES;
export type Rules = Record<RuleName, RateRule>;

export interface Window {
  count: number;
  resetAt: number;
}

/** Counts hits per key in fixed windows. */
export interface RateLimitStore {
  hit(key: string, windowMs: number, now: number, amount?: number): Promise<Window>;
}

/** What one client is counted under: an IPv4 address, or the /64 an IPv6 client picks its addresses from. */
export function clientKey(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1] as string;
  if (!isIPv6(ip)) return ip;
  const [head = '', tail] = ip.toLowerCase().replace(/%.*$/, '').split('::');
  const groups = (part: string): string[] => (part === '' ? [] : part.split(':'));
  const left = groups(head);
  const right = groups(tail ?? '');
  const all = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly windows = new Map<string, Window>();
  constructor(private readonly maxKeys = 100_000) {}

  get size(): number {
    return this.windows.size;
  }

  hit(key: string, windowMs: number, now: number, amount = 1): Promise<Window> {
    let w = this.windows.get(key);
    if (w === undefined || now >= w.resetAt) {
      this.windows.delete(key);
      if (this.windows.size >= this.maxKeys) this.prune(now);
      w = { count: 0, resetAt: now + windowMs };
      this.windows.set(key, w);
    }
    w.count += amount;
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

/** Windows in Postgres, so several copies and restarts share them. Keys are HMACs under `secret`. */
export class DbRateLimitStore implements RateLimitStore {
  constructor(
    private readonly db: Db,
    private readonly secret: string,
  ) {}

  async hit(key: string, windowMs: number, now: number, amount = 1): Promise<Window> {
    const { rows } = await this.db.query<{ count: number | bigint; reset_at: Date }>(
      `INSERT INTO rate_windows AS w (key, count, reset_at) VALUES ($1, $4, $2)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN w.reset_at <= $3 THEN excluded.count ELSE w.count + excluded.count END,
         reset_at = CASE WHEN w.reset_at <= $3 THEN excluded.reset_at ELSE w.reset_at END
       RETURNING count, reset_at`,
      [createHmac('sha256', this.secret).update(key).digest('hex'), new Date(now + windowMs).toISOString(), new Date(now).toISOString(), amount],
    );
    const w = rows[0] as { count: number | bigint; reset_at: Date };
    return { count: Number(w.count), resetAt: w.reset_at.getTime() };
  }
}

/** Rules counted in memory, per copy: they shed load on every request. All others guard a secret or an account. */
const IN_MEMORY = new Set(['device', 'unknown-token-ip', 'ip', 'garden-write']);

/** Sends each rule to its store by the name in front of the key. */
export class SplitRateLimitStore implements RateLimitStore {
  constructor(
    private readonly memory: RateLimitStore,
    private readonly shared: RateLimitStore,
  ) {}

  hit(key: string, windowMs: number, now: number, amount?: number): Promise<Window> {
    return (IN_MEMORY.has(key.slice(0, key.indexOf(':'))) ? this.memory : this.shared).hit(key, windowMs, now, amount);
  }
}

export async function deleteEndedWindows(db: Db, now: number): Promise<number> {
  return (await db.query('DELETE FROM rate_windows WHERE reset_at <= $1 RETURNING key', [new Date(now).toISOString()])).rows.length;
}

export class RateLimitedError extends ApiError {
  constructor(retryAfterSeconds: number) {
    super(429, 'too_many_requests', 'Too many tries. Try again in a few minutes.', retryAfterSeconds);
  }
}

/** Counts one hit on every (rule, key) and throws 429 if any is over its limit. */
export async function enforce(store: RateLimitStore, now: number, hits: Array<[name: string, rule: RateRule, key: string, amount?: number]>): Promise<void> {
  let retryAfterMs = 0;
  for (const [name, rule, key, amount] of hits) {
    const w = await store.hit(`${name}:${key}`, rule.windowMs, now, amount);
    if (w.count > rule.limit) retryAfterMs = Math.max(retryAfterMs, w.resetAt - now);
  }
  if (retryAfterMs > 0) throw new RateLimitedError(Math.max(1, Math.ceil(retryAfterMs / 1000)));
}
