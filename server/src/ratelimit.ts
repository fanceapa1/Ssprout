import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MB = 1024 * 1024;

export interface RateRule {
  limit: number;
  windowMs: number;
}

/** The plan's table (§5.7), plus the rules ADRs 0407, 0422 and 0423 add. */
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
  /** Bytes by which one garden may grow in saves of at most this much, whatever its address has used. */
  smallGrowth: { limit: 64 * 1024, windowMs: 24 * HOUR },
  /** Bytes by which gardens may grow beyond that: one account, then one address. */
  gardenGrowthPerAccount: { limit: 8 * MB, windowMs: 24 * HOUR },
  gardenGrowthPerIp: { limit: 128 * MB, windowMs: 24 * HOUR },
  /** Bytes that reading gardens takes from the host's month (traffic.ts). */
  trafficPerAccountHour: { limit: 20 * MB, windowMs: HOUR },
  trafficPerAccountDay: { limit: 40 * MB, windowMs: 24 * HOUR },
  trafficPerIpHour: { limit: 60 * MB, windowMs: HOUR },
  trafficPerIpDay: { limit: 100 * MB, windowMs: 24 * HOUR },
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
  /** Takes `amount` off the window `key` is in, if it has not ended. */
  giveBack(key: string, amount: number, now: number): Promise<void>;
}

/** What one client is counted under: an IPv4 address, or the /64 an IPv6 client picks its addresses from. */
export function clientKey(ip: string): string {
  const mapped = MAPPED.exec(ip);
  if (mapped) return mapped[1] as string;
  return isIPv6(ip) ? `${firstGroups(ip, 4)}::/64` : ip;
}

/** The /48 around an IPv6 client: one customer can hold all of its 65,536 networks. Null for IPv4. */
export function wideKey(ip: string): string | null {
  return isIPv6(ip) && !MAPPED.test(ip) ? `${firstGroups(ip, 3)}::/48` : null;
}

const MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

function firstGroups(ip: string, count: number): string {
  const [head = '', tail] = ip.toLowerCase().replace(/%.*$/, '').split('::');
  const groups = (part: string): string[] => (part === '' ? [] : part.split(':'));
  const left = groups(head);
  const right = groups(tail ?? '');
  const all = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all.slice(0, count).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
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

  giveBack(key: string, amount: number, now: number): Promise<void> {
    const w = this.windows.get(key);
    if (w && now < w.resetAt) w.count = Math.max(0, w.count - amount);
    return Promise.resolve();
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
      [this.hashed(key), new Date(now + windowMs).toISOString(), new Date(now).toISOString(), amount],
    );
    const w = rows[0] as { count: number | bigint; reset_at: Date };
    return { count: Number(w.count), resetAt: w.reset_at.getTime() };
  }

  /** The table holds no row at 0, so one that comes to it goes. */
  async giveBack(key: string, amount: number, now: number): Promise<void> {
    await this.db.query(
      `WITH gone AS (DELETE FROM rate_windows WHERE key = $1 AND reset_at > $3 AND count <= $2::bigint)
       UPDATE rate_windows SET count = count - $2::bigint WHERE key = $1 AND reset_at > $3 AND count > $2::bigint`,
      [this.hashed(key), amount, new Date(now).toISOString()],
    );
  }

  private hashed(key: string): string {
    return createHmac('sha256', this.secret).update(key).digest('hex');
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
    return this.storeOf(key).hit(key, windowMs, now, amount);
  }

  giveBack(key: string, amount: number, now: number): Promise<void> {
    return this.storeOf(key).giveBack(key, amount, now);
  }

  private storeOf(key: string): RateLimitStore {
    return IN_MEMORY.has(key.slice(0, key.indexOf(':'))) ? this.memory : this.shared;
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

export type Hit = [name: string, rule: RateRule, key: string, amount?: number];

const secondsUntil = (at: number, now: number): number => Math.max(1, Math.ceil((at - now) / 1000));

/** How many /64 budgets a whole /48 has. */
export const WIDE = 16;

/** `rule` for a client's address, and for an IPv6 client also for the /48 around it. */
export function perAddress(name: string, rule: RateRule, ip: string, amount?: number): Hit[] {
  const wide = wideKey(ip);
  const own: Hit = [name, rule, clientKey(ip), amount];
  return wide === null ? [own] : [own, [name, { ...rule, limit: rule.limit * WIDE }, wide, amount]];
}

/** Counts a hit on the address first: one over its own limit does not use up its neighbours' /48. */
export async function enforcePerAddress(store: RateLimitStore, now: number, name: string, rule: RateRule, ip: string): Promise<void> {
  for (const hit of perAddress(name, rule, ip)) await enforce(store, now, [hit]);
}

/**
 * Spends from every budget in turn, or from none: the first that has too little left throws 429 and what
 * was spent is given back. Returns the way to give it all back later.
 */
export async function take(store: RateLimitStore, now: number, hits: Hit[]): Promise<() => Promise<void>> {
  const spent: Array<[key: string, amount: number]> = [];
  const undo = async (): Promise<void> => {
    for (const [key, amount] of spent.splice(0)) await store.giveBack(key, amount, now);
  };
  for (const [name, rule, id, amount = 1] of hits) {
    const key = `${name}:${id}`;
    const w = await store.hit(key, rule.windowMs, now, amount);
    spent.push([key, amount]);
    if (w.count <= rule.limit) continue;
    await undo();
    throw new RateLimitedError(secondsUntil(w.resetAt, now));
  }
  return undo;
}

/** Counts one hit on every (rule, key) and throws 429 if any is over its limit. */
export async function enforce(store: RateLimitStore, now: number, hits: Hit[]): Promise<void> {
  let until = 0;
  for (const [name, rule, key, amount] of hits) {
    const w = await store.hit(`${name}:${key}`, rule.windowMs, now, amount);
    if (w.count > rule.limit) until = Math.max(until, w.resetAt);
  }
  if (until > 0) throw new RateLimitedError(secondsUntil(until, now));
}
