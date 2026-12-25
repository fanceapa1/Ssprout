import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authApp, namedAccount } from './auth/test-app.ts';
import type { Db } from './db.ts';
import { clientKey, DbRateLimitStore, DEFAULT_RULES, deleteEndedWindows, enforce, enforcePerAddress, MemoryRateLimitStore, perAddress, RateLimitedError, take, WIDE, wideKey, type RateLimitStore } from './ratelimit.ts';
import { openTestDb } from './test/helpers.ts';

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

/** A budget of 10: what does not fit is refused and costs nothing, on every key that was asked. */
async function takesBack(store: RateLimitStore): Promise<void> {
  const rule = { limit: 10, windowMs: 60_000 };
  const spend = (n: number) => take(store, 0, [['mine', rule, 'a', n], ['ours', { ...rule, limit: 12 }, 'b', n]]);
  await spend(6);
  await expect(spend(5)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 60 });
  const undo = await spend(4);
  await expect(spend(1)).rejects.toBeInstanceOf(RateLimitedError);
  await undo();
  await spend(3);
  await expect(take(store, 0, [['mine', rule, 'other', 4], ['ours', { ...rule, limit: 12 }, 'b', 4]])).rejects.toBeInstanceOf(RateLimitedError);
  await take(store, 0, [['mine', rule, 'other', 10]]);
}

describe('take', () => {
  it('spends only what fits, so asking again and again does not use up a budget', () => takesBack(new MemoryRateLimitStore()));
});

describe('one address and the network around it', () => {
  const rule = { limit: 2, windowMs: 60_000 };

  it('names the /48 of an IPv6 client, and nothing for IPv4', () => {
    expect(wideKey('2001:db8:1:2::9')).toBe('2001:db8:1::/48');
    expect(wideKey('2001:DB8:0001:ffff::9')).toBe('2001:db8:1::/48');
    expect(wideKey('203.0.113.9')).toBeNull();
    expect(wideKey('::ffff:203.0.113.9')).toBeNull();
    expect(perAddress('x', rule, '2001:db8:1:2::9', 7)).toEqual([['x', rule, '2001:db8:1:2::/64', 7], ['x', { limit: 2 * WIDE, windowMs: 60_000 }, '2001:db8:1::/48', 7]]);
  });

  it('a /48 cannot have a fresh budget for each of its 65,536 networks', async () => {
    const store = new MemoryRateLimitStore();
    let through = 0;
    for (let i = 0; i < 200; i++) await enforcePerAddress(store, 0, 'x', rule, `2001:db8:1:${i.toString(16)}::1`).then(() => (through += 1), () => undefined);
    expect(through).toBe(2 * WIDE);
    await enforcePerAddress(store, 0, 'x', rule, '2001:db8:2:1::1');
  });

  it('one network over its own limit does not use up the others’', async () => {
    const store = new MemoryRateLimitStore();
    for (let i = 0; i < 5 * WIDE; i++) await enforcePerAddress(store, 0, 'x', rule, '2001:db8:1:1::1').catch(() => undefined);
    await enforcePerAddress(store, 0, 'x', rule, '2001:db8:1:2::1');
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
    expect(DEFAULT_RULES.signInPerName).toEqual({ limit: 50, windowMs: 900_000 });
    expect(DEFAULT_RULES.signInPerNameAndIp).toEqual({ limit: 10, windowMs: 900_000 });
    expect(DEFAULT_RULES.signInPerIp).toEqual({ limit: 30, windowMs: 900_000 });
    expect(DEFAULT_RULES.perDevice).toEqual({ limit: 300, windowMs: 60_000 });
  });
});

describe('database store', () => {
  let db: Db;
  beforeAll(async () => {
    db = await openTestDb();
  }, 60_000);
  afterAll(async () => {
    await db.close();
  });

  it('counts like the memory store, and across two copies of the server', async () => {
    const [a, b] = [new DbRateLimitStore(db, 's'), new DbRateLimitStore(db, 's')];
    expect(await a.hit('k', 1000, 0)).toEqual({ count: 1, resetAt: 1000 });
    expect(await b.hit('k', 1000, 999)).toEqual({ count: 2, resetAt: 1000 });
    expect(await a.hit('k', 1000, 1000)).toEqual({ count: 1, resetAt: 2000 });
    expect(await b.hit('other', 1000, 1000)).toEqual({ count: 1, resetAt: 2000 });
  });

  it('takes back what was refused, and never below nothing or in a later window', async () => {
    const store = new DbRateLimitStore(db, 's');
    await takesBack(store);
    await store.hit('back', 1000, 0, 5);
    await store.giveBack('back', 50, 10);
    expect((await store.hit('back', 1000, 20, 5)).count).toBe(5);
    await store.giveBack('back', 5, 3500); // that window has ended
    expect((await store.hit('back', 9000, 30, 1)).count).toBe(6);
    await db.query('DELETE FROM rate_windows');
  });

  it('loses no hit when many arrive at once', async () => {
    const store = new DbRateLimitStore(db, 's');
    const counts = (await Promise.all(Array.from({ length: 20 }, () => store.hit('burst', 1000, 0)))).map((w) => w.count);
    expect(counts.sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('keeps no address, name or id, and forgets ended windows', async () => {
    const store = new DbRateLimitStore(db, 'one secret');
    await store.hit('sign-in-ip:203.0.113.9', 1000, 5000);
    const rows = async () => (await db.query<{ key: string }>('SELECT key FROM rate_windows')).rows.map((r) => r.key);
    const before = await rows();
    expect(before.every((k) => /^[0-9a-f]{64}$/.test(k))).toBe(true);
    await new DbRateLimitStore(db, 'another secret').hit('sign-in-ip:203.0.113.9', 1000, 5000);
    expect(await rows()).toHaveLength(before.length + 1);
    await deleteEndedWindows(db, 6000);
    expect(await rows()).toEqual([]);
  });

  it('holds sign-in, creation and lookup limits over a restart and across copies', async () => {
    const one = await authApp(db, 'copy-one', { copyOf: 'one server' });
    const two = await authApp(db, 'copy-two', { copyOf: 'one server' });
    await namedAccount(one.app, 'two.copies', 'lanterns over the pond');
    const tryOn = (app: typeof one.app, i: number) =>
      app.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'two.copies', password: `wrong ${i} attempt`, deviceName: 'x' }, remoteAddress: '192.0.2.7' });
    for (let i = 0; i < 10; i++) expect((await tryOn(i % 2 ? one.app : two.app, i)).statusCode).toBe(401);
    await one.app.close();
    const restarted = await authApp(db, 'copy-three', { copyOf: 'one server' });
    expect((await tryOn(restarted.app, 11)).statusCode).toBe(429);
    expect((await tryOn(two.app, 12)).statusCode).toBe(429);
    await two.app.close();
    await restarted.app.close();
  });
});

describe('clientKey', () => {
  it.each([
    ['203.0.113.9', '203.0.113.9'],
    ['::ffff:203.0.113.9', '203.0.113.9'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:DB8:1:2::ffff', '2001:db8:1:2::/64'],
    ['2001:0db8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%en0', 'fe80:0:0:0::/64'],
  ])('counts %s as %s', (ip, key) => {
    expect(clientKey(ip)).toBe(key);
  });
});
