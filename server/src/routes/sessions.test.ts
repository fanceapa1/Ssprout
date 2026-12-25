import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { decodePhc } from '../auth/hash.ts';
import { authApp, bearer, namedAccount, newAccount } from '../auth/test-app.ts';
import type { FakeClock } from '../auth/testing.ts';
import type { Db } from '../db.ts';
import { openTestDb } from '../test/helpers.ts';

const PW = 'lanterns over the pond';
const QUARTER = 15 * 60_000;

let db: Db;
let app: FastifyInstance;
let clock: FakeClock;
let ipCounter = 0;
const freshIp = () => `192.0.2.${++ipCounter}`;

beforeAll(async () => {
  db = await openTestDb();
  ({ app, clock } = await authApp(db, 'sessions'));
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

const signIn = (payload: object, remoteAddress = freshIp()) => app.inject({ method: 'POST', url: '/v1/sessions', payload: { deviceName: 'Safari on iPhone', ...payload }, remoteAddress });
const recover = (payload: object, remoteAddress = freshIp()) =>
  app.inject({ method: 'POST', url: '/v1/sessions/recover', payload: { deviceName: 'Edge on Windows', ...payload }, remoteAddress });
const me = (token: string) => app.inject({ method: 'GET', url: '/v1/me', headers: bearer(token) });
const devices = (token: string) => app.inject({ method: 'GET', url: '/v1/devices', headers: bearer(token) });

/** What a caller can observe of an answer, apart from the per-request id. */
const seen = (res: LightMyRequestResponse) => {
  const { date: _d, 'x-request-id': _r, ...headers } = res.headers;
  return { status: res.statusCode, body: res.body, headers };
};

describe('POST /v1/sessions', () => {
  it('signs a new device in with the name and password, whatever the name case', async () => {
    const d = await namedAccount(app, 'river.stone', PW);
    clock.advance(1000);
    const res = await signIn({ username: 'River.Stone', password: PW });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(body).toEqual({ accountId: d.accountId, username: 'river.stone', deviceId: expect.any(String), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    expect((await me(body.token)).json()).toMatchObject({ accountId: d.accountId, named: true });
    const list = (await devices(body.token)).json().devices;
    expect(list.map((x: { name: string; current: boolean }) => [x.name, x.current])).toEqual([
      ['Firefox on Linux', false],
      ['Safari on iPhone', true],
    ]);
  });

  it('signs in with the garden key instead, typed loosely', async () => {
    const d = await namedAccount(app, 'key.holder', PW);
    const res = await signIn({ username: 'key.holder', gardenKey: ` ${d.gardenKey.toUpperCase().replaceAll(' ', '-')} ` });
    expect(res.statusCode).toBe(201);
  });

  it.each([
    ['neither secret', { username: 'river.stone' }],
    ['both secrets', { username: 'river.stone', password: PW, gardenKey: 'a b c d e f' }],
    ['no name', { password: PW }],
    ['an unknown field', { username: 'river.stone', password: PW, remember: true }],
  ])('answers 400 to %s', async (_l, payload) => {
    expect((await signIn(payload)).statusCode).toBe(400);
  });

  it('answers a wrong password, an unknown name and an impossible name alike', async () => {
    await namedAccount(app, 'known.name', PW);
    const verify = vi.spyOn(app.auth.hasher, 'verify');
    const answers = [];
    for (const username of ['known.name', 'unknown.name', 'not a valid name!']) {
      verify.mockClear();
      answers.push(seen(await signIn({ username, password: 'some wrong password' })));
      expect(verify).toHaveBeenCalledTimes(1);
    }
    verify.mockRestore();
    expect(answers[0]?.status).toBe(401);
    expect(JSON.parse(answers[0]?.body as string)).toEqual({ error: 'bad_credentials', message: "That name and password don't open a garden." });
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('locks a name for one address after 10 tries in 15 minutes, the same way whether it exists or not', async () => {
    await namedAccount(app, 'locked.out', PW);
    const run = async (username: string, ip: string) => {
      const out = [];
      for (let i = 0; i < 10; i++) out.push(seen(await signIn({ username, password: `wrong ${i} attempt` }, ip)));
      out.push(seen(await signIn({ username, password: PW }, ip)));
      return out;
    };
    const real = await run('locked.out', '198.51.100.40');
    const ghost = await run('ghost.name', '198.51.100.41');
    expect(real.slice(0, 10).every((a) => a.status === 401)).toBe(true);
    expect(real[10]?.status).toBe(429);
    expect(real[10]?.headers['retry-after']).toBe('900');
    expect(ghost).toEqual(real);
    expect((await signIn({ username: 'locked.out', password: PW })).statusCode).toBe(201);
    clock.advance(QUARTER);
    expect((await signIn({ username: 'locked.out', password: PW }, '198.51.100.40')).statusCode).toBe(201);
  });

  it('stops guesses from many addresses at 50, and the garden key still opens the garden', async () => {
    const d = await namedAccount(app, 'mobbed.name', PW);
    for (let i = 0; i < 50; i++) expect((await signIn({ username: 'mobbed.name', password: `wrong ${i} attempt` })).statusCode).toBe(401);
    expect((await signIn({ username: 'mobbed.name', password: PW })).statusCode).toBe(429);
    expect((await signIn({ username: 'mobbed.name', gardenKey: d.gardenKey })).statusCode).toBe(201);
    expect((await recover({ username: 'mobbed.name', gardenKey: d.gardenKey, newPassword: 'back in my garden' })).statusCode).toBe(201);
  });

  it('counts an IPv6 client by its /64', async () => {
    for (let i = 0; i < 30; i++) await signIn({ username: `six.${i}`, password: PW }, `2001:db8:7:7::${i + 1}`);
    expect((await signIn({ username: 'six.x', password: PW }, '2001:db8:7:7:abcd::1')).statusCode).toBe(429);
    expect((await signIn({ username: 'six.x', password: PW }, '2001:db8:7:8::1')).statusCode).toBe(401);
  });

  it('lets no old password in once it has been changed, however the two requests interleave', async () => {
    const d = await namedAccount(app, 'raced.name', PW);
    const real = app.auth.hasher.verify.bind(app.auth.hasher);
    const verify = vi.spyOn(app.auth.hasher, 'verify').mockImplementationOnce(async (stored, secret) => {
      const answer = await real(stored, secret);
      const res = await app.inject({ method: 'PUT', url: '/v1/me/password', headers: bearer(d.token), payload: { current: PW, next: 'changed in between' } });
      expect(res.statusCode).toBe(200);
      return answer;
    });
    const late = await signIn({ username: 'raced.name', password: PW });
    verify.mockRestore();
    expect(late.statusCode).toBe(401);
    expect((await devices(d.token)).json().devices).toHaveLength(1);
  });

  it('uses a garden key once when two recoveries race', async () => {
    const d = await namedAccount(app, 'raced.key', PW);
    const both = await Promise.all(['first new password', 'second new password'].map((newPassword) => recover({ username: 'raced.key', gardenKey: d.gardenKey, newPassword })));
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 401]);
  });

  it('limits one address to 30 tries in 15 minutes across names', async () => {
    const ip = '198.51.100.30';
    for (let i = 0; i < 30; i++) expect((await signIn({ username: `name.${i}`, password: PW }, ip)).statusCode).toBe(401);
    expect((await signIn({ username: 'name.x', password: PW }, ip)).statusCode).toBe(429);
    expect((await signIn({ username: 'name.x', password: PW }, '198.51.100.31')).statusCode).toBe(401);
    clock.advance(QUARTER);
    expect((await signIn({ username: 'name.x', password: PW }, ip)).statusCode).toBe(401);
  });

  it('upgrades a hash made at a lower cost on the next sign-in', async () => {
    const d = await namedAccount(app, 'old.hash', PW);
    const before = (await db.query<{ password_hash: string; key_hash: string }>('SELECT password_hash, key_hash FROM accounts WHERE id = $1', [d.accountId])).rows[0]!;
    const higher = { memoryKiB: 128, passes: 2, parallelism: 1 };
    const { app: upgraded } = await authApp(db, 'upgraded', { cost: higher });
    const res = await upgraded.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'old.hash', password: PW, deviceName: 'New' } });
    expect(res.statusCode).toBe(201);
    const after = (await db.query<{ password_hash: string; key_hash: string }>('SELECT password_hash, key_hash FROM accounts WHERE id = $1', [d.accountId])).rows[0]!;
    expect(decodePhc(after.password_hash)?.cost).toEqual(higher);
    expect(after.key_hash).toBe(before.key_hash);
    const again = await upgraded.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'old.hash', gardenKey: d.gardenKey, deviceName: 'New' } });
    expect(again.statusCode).toBe(201);
    expect(decodePhc((await db.query<{ key_hash: string }>('SELECT key_hash FROM accounts WHERE id = $1', [d.accountId])).rows[0]!.key_hash)?.cost).toEqual(higher);
    expect((await signIn({ username: 'old.hash', password: PW })).statusCode).toBe(201);
    await upgraded.close();
  });
});

describe('POST /v1/sessions/recover', () => {
  it('opens the garden with the key, sets the password, gives a new key and signs every other device out', async () => {
    const d = await namedAccount(app, 'forgetful', PW);
    const res = await recover({ username: 'forgetful', gardenKey: d.gardenKey, newPassword: 'remembered at last' });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toEqual({ accountId: d.accountId, username: 'forgetful', deviceId: expect.any(String), token: expect.any(String), gardenKey: expect.any(String) });
    expect(body.gardenKey).not.toBe(d.gardenKey);
    expect((await me(d.token)).json().error).toBe('unknown_device');
    expect((await devices(body.token)).json().devices).toHaveLength(1);
    expect((await signIn({ username: 'forgetful', password: PW })).statusCode).toBe(401);
    expect((await signIn({ username: 'forgetful', password: 'remembered at last' })).statusCode).toBe(201);
    expect((await recover({ username: 'forgetful', gardenKey: d.gardenKey, newPassword: 'another fine password' })).statusCode).toBe(401);
    expect((await recover({ username: 'forgetful', gardenKey: body.gardenKey, newPassword: 'another fine password' })).statusCode).toBe(201);
  });

  it('answers a wrong key and an unknown name alike', async () => {
    await namedAccount(app, 'has.a.key', PW);
    const a = seen(await recover({ username: 'has.a.key', gardenKey: 'moss wren plum stone kite river', newPassword: 'a fresh password' }));
    const b = seen(await recover({ username: 'has.no.key', gardenKey: 'moss wren plum stone kite river', newPassword: 'a fresh password' }));
    expect(a.status).toBe(401);
    expect(JSON.parse(a.body)).toEqual({ error: 'bad_credentials', message: "That name and garden key don't open a garden." });
    expect(b).toEqual(a);
  });

  it('answers 422 weak_password before looking at the key', async () => {
    const res = await recover({ username: 'anyone', gardenKey: 'moss wren plum stone kite river', newPassword: 'password1' });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('weak_password');
  });

  it('shares the address limit with sign-in', async () => {
    const ip = '198.51.100.50';
    for (let i = 0; i < 30; i++) await signIn({ username: `shared.${i}`, password: PW }, ip);
    expect((await recover({ username: 'shared.limit', gardenKey: 'moss wren plum stone kite river', newPassword: 'a fresh password' }, ip)).statusCode).toBe(429);
  });
});

describe('devices', () => {
  it('signs this device out at once, and drops an unnamed account with no device left', async () => {
    const named = await namedAccount(app, 'signing.out', PW);
    expect((await app.inject({ method: 'DELETE', url: '/v1/sessions/current', headers: bearer(named.token) })).statusCode).toBe(204);
    expect((await me(named.token)).json().error).toBe('unknown_device');
    expect((await db.query('SELECT 1 FROM accounts WHERE id = $1', [named.accountId])).rows).toHaveLength(1);
    const unnamed = await newAccount(app);
    expect((await app.inject({ method: 'DELETE', url: '/v1/sessions/current', headers: bearer(unnamed.token) })).statusCode).toBe(204);
    expect((await db.query('SELECT 1 FROM accounts WHERE id = $1', [unnamed.accountId])).rows).toHaveLength(0);
  });

  it('signs another device out; its token stops working at once', async () => {
    const d = await namedAccount(app, 'two.devices', PW);
    const other = (await signIn({ username: 'two.devices', password: PW })).json();
    expect((await me(other.token)).statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url: `/v1/devices/${other.deviceId}`, headers: bearer(d.token) })).statusCode).toBe(204);
    expect((await me(other.token)).json().error).toBe('unknown_device');
    expect((await devices(d.token)).json().devices).toHaveLength(1);
  });

  it("answers 404 no_such_device for an unknown id, a malformed id and another account's device", async () => {
    const d = await namedAccount(app, 'not.yours', PW);
    const stranger = await newAccount(app);
    for (const id of ['00000000-0000-4000-8000-000000000000', 'nope', stranger.deviceId]) {
      const res = await app.inject({ method: 'DELETE', url: `/v1/devices/${id}`, headers: bearer(d.token) });
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toBe('no_such_device');
    }
    expect((await me(stranger.token)).statusCode).toBe(200);
  });

  it('signs every other device out', async () => {
    const d = await namedAccount(app, 'many.devices', PW);
    const others = [(await signIn({ username: 'many.devices', password: PW })).json(), (await signIn({ username: 'many.devices', password: PW })).json()];
    const res = await app.inject({ method: 'DELETE', url: '/v1/devices/others', headers: bearer(d.token) });
    expect(res.json()).toEqual({ signedOut: 2 });
    for (const o of others) expect((await me(o.token)).json().error).toBe('unknown_device');
    expect((await me(d.token)).statusCode).toBe(200);
  });

  it('lists devices with their times and no tokens', async () => {
    const d = await namedAccount(app, 'listed', PW);
    const res = await devices(d.token);
    expect(res.json()).toEqual({
      devices: [{ id: d.deviceId, name: 'Firefox on Linux', createdAt: new Date(clock.now()).toISOString(), lastSeenAt: new Date(clock.now()).toISOString(), current: true }],
    });
  });
});
