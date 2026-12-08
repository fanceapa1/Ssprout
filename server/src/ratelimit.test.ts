import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, enforce, MemoryRateLimitStore, RateLimitedError } from './ratelimit.ts';

describe('memory store', () => {
  it('counts hits in a fixed window and starts again after it', async () => {
    const store = new MemoryRateLimitStore();
    expect(await store.hit('k', 1000, 0)).toEqual({ count: 1, resetAt: 1000 });
    expect(await store.hit('k', 1000, 999)).toEqual({ count: 2, resetAt: 1000 });
    expect(await store.hit('k', 1000, 1000)).toEqual({ count: 1, resetAt: 2000 });
    expect(await store.hit('other', 1000, 1000)).toEqual({ count: 1, resetAt: 2000 });
  });

  it('stays within its key budget, dropping ended windows first and then the oldest', async () => {
    const store = new MemoryRateLimitStore(3);
    await store.hit('ended', 10, 0);
    await store.hit('a', 1000, 0);
    await store.hit('b', 1000, 0);
    await store.hit('c', 1000, 20);
    expect(store.size).toBe(3);
    expect((await store.hit('a', 1000, 30)).count).toBe(2);
    await store.hit('d', 1000, 40);
    expect(store.size).toBe(3);
    expect((await store.hit('a', 1000, 50)).count).toBe(1);
    expect(store.size).toBe(3);
  });
});

describe('enforce', () => {
  it('lets the limit through, refuses the next hit with Retry-After in seconds, then recovers', async () => {
    const store = new MemoryRateLimitStore();
    const rule = { limit: 3, windowMs: 60_000 };
    for (let i = 0; i < 3; i++) await enforce(store, 1000, [['r', rule, 'ip']]);
    const error = await enforce(store, 1500, [['r', rule, 'ip']]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect(error).toMatchObject({ status: 429, code: 'too_many_requests', retryAfterSeconds: 60 });
    await enforce(store, 61_000, [['r', rule, 'ip']]);
  });

  it('counts every rule and answers the longest wait', async () => {
    const store = new MemoryRateLimitStore();
    const short = { limit: 1, windowMs: 10_000 };
    const long = { limit: 1, windowMs: 900_000 };
    await enforce(store, 0, [['s', short, 'x'], ['l', long, 'y']]);
    await expect(enforce(store, 0, [['s', short, 'x'], ['l', long, 'y']])).rejects.toMatchObject({ retryAfterSeconds: 900 });
  });

  it('carries the plan table', () => {
    expect(DEFAULT_RULES.createAccount).toEqual({ limit: 60, windowMs: 3_600_000 });
    expect(DEFAULT_RULES.signInPerName).toEqual({ limit: 10, windowMs: 900_000 });
    expect(DEFAULT_RULES.signInPerIp).toEqual({ limit: 30, windowMs: 900_000 });
    expect(DEFAULT_RULES.perDevice).toEqual({ limit: 300, windowMs: 60_000 });
  });
});
