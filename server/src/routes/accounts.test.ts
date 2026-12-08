import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodePhc } from '../auth/hash.ts';
import { tokenHash } from '../auth/secrets.ts';
import { authApp, bearer, namedAccount, newAccount } from '../auth/test-app.ts';
import { TEST_COST, type FakeClock } from '../auth/testing.ts';
import type { Db } from '../db.ts';
import { openTestDb } from '../test/helpers.ts';
import { WORDS } from '../words.ts';

const HOUR = 3_600_000;
const PW = 'quiet moss under stones';

let db: Db;
let app: FastifyInstance;
let clock: FakeClock;

beforeAll(async () => {
  db = await openTestDb();
  ({ app, clock } = await authApp(db, 'accounts'));
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

const claim = (token: string, payload: unknown) => app.inject({ method: 'POST', url: '/v1/accounts/claim', headers: bearer(token), payload: payload as object });
const me = (token: string) => app.inject({ method: 'GET', url: '/v1/me', headers: bearer(token) });

describe('POST /v1/accounts', () => {
  it('creates an unnamed account with one device and shows the token once', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'Chrome on Mac' } });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(body).toEqual({ accountId: expect.stringMatching(/^[0-9a-f-]{36}$/), deviceId: expect.stringMatching(/^[0-9a-f-]{36}$/), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    const { rows } = await db.query<{ token_hash: string; name: string; signed_in_at: Date | null }>('SELECT token_hash, name, signed_in_at FROM devices WHERE id = $1', [body.deviceId]);
    expect(rows).toEqual([{ token_hash: tokenHash(body.token), name: 'Chrome on Mac', signed_in_at: null }]);
    const all = JSON.stringify((await db.query('SELECT * FROM devices')).rows) + JSON.stringify((await db.query('SELECT * FROM accounts')).rows);
    expect(all).not.toContain(body.token);
    expect((await me(body.token)).json()).toEqual({ accountId: body.accountId, named: false, username: null, createdAt: new Date(clock.now()).toISOString(), claimedAt: null });
  });

  it.each([
    ['no device name', {}],
    ['an empty device name', { deviceName: '' }],
    ['a device name with control characters', { deviceName: 'a\u0007b' }],
    ['an unknown field', { deviceName: 'Chrome', admin: true }],
  ])('answers 400 bad_request to %s', async (_label, payload) => {
    const res = await app.inject({ method: 'POST', url: '/v1/accounts', payload });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'bad_request', message: expect.any(String) });
  });

  it('refuses bodies that are not JSON, broken JSON and bodies over 4 KiB', async () => {
    const form = await app.inject({ method: 'POST', url: '/v1/accounts', headers: { 'content-type': 'text/plain' }, payload: 'deviceName=x' });
    expect(form.statusCode).toBe(415);
    const broken = await app.inject({ method: 'POST', url: '/v1/accounts', headers: { 'content-type': 'application/json' }, payload: '{"deviceName": "secret-ish' });
    expect(broken.statusCode).toBe(400);
    expect(broken.json().message).not.toContain('secret');
    const big = await app.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'x'.repeat(5000) } });
    expect(big.statusCode).toBe(413);
    expect(big.json().error).toBe('payload_too_large');
  });

  it('limits creation to 60 an hour per address, with Retry-After, and recovers', async () => {
    const ip = '203.0.113.60';
    for (let i = 0; i < 60; i++) await newAccount(app, 'Phone', ip);
    const over = await app.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'Phone' }, remoteAddress: ip });
    expect(over.statusCode).toBe(429);
    expect(over.json()).toEqual({ error: 'too_many_requests', message: 'Too many tries. Try again in a few minutes.' });
    expect(over.headers['retry-after']).toBe('3600');
    await newAccount(app, 'Phone', '203.0.113.61');
    clock.advance(HOUR);
    await newAccount(app, 'Phone', ip);
  });
});

describe('device tokens', () => {
  it('answers 401 unauthorized without a well-formed bearer token and 401 unknown_device for an unknown one', async () => {
    const none = await app.inject({ method: 'GET', url: '/v1/me' });
    expect(none.statusCode).toBe(401);
    expect(none.json().error).toBe('unauthorized');
    const odd = await app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: 'Bearer short' } });
    expect(odd.json().error).toBe('unauthorized');
    const unknown = await me('A'.repeat(43));
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json()).toEqual({ error: 'unknown_device', message: 'This device was signed out. Sign in to keep it in step.' });
  });

  it('refreshes last_seen_at at most once an hour, for the device and the account', async () => {
    const d = await newAccount(app);
    const seen = async () =>
      (
        await db.query<{ d: Date; a: Date }>('SELECT d.last_seen_at AS d, a.last_seen_at AS a FROM devices d JOIN accounts a ON a.id = d.account_id WHERE d.id = $1', [
          d.deviceId,
        ])
      ).rows[0];
    const start = clock.now();
    clock.advance(30 * 60_000);
    await me(d.token);
    expect(await seen()).toEqual({ d: new Date(start), a: new Date(start) });
    clock.advance(31 * 60_000);
    await me(d.token);
    expect(await seen()).toEqual({ d: new Date(clock.now()), a: new Date(clock.now()) });
  });

  it('limits each device to its per-minute budget', async () => {
    const { app: tight, clock: c } = await authApp(db, 'tight', { rules: { perDevice: { limit: 5, windowMs: 60_000 } } });
    const d = await newAccount(tight);
    for (let i = 0; i < 5; i++) expect((await tight.inject({ method: 'GET', url: '/v1/me', headers: bearer(d.token) })).statusCode).toBe(200);
    const over = await tight.inject({ method: 'GET', url: '/v1/me', headers: bearer(d.token) });
    expect(over.statusCode).toBe(429);
    expect(over.headers['retry-after']).toBe('60');
    c.advance(60_000);
    expect((await tight.inject({ method: 'GET', url: '/v1/me', headers: bearer(d.token) })).statusCode).toBe(200);
    await tight.close();
  });

  it('limits guesses with unknown tokens per address', async () => {
    const { app: tight } = await authApp(db, 'guess', { rules: { unknownTokenPerIp: { limit: 3, windowMs: 60_000 } } });
    for (let i = 0; i < 3; i++) expect((await tight.inject({ method: 'GET', url: '/v1/me', headers: bearer('B'.repeat(43)) })).statusCode).toBe(401);
    expect((await tight.inject({ method: 'GET', url: '/v1/me', headers: bearer('B'.repeat(43)) })).statusCode).toBe(429);
    await tight.close();
  });
});

describe('POST /v1/accounts/claim', () => {
  it('names the garden, keeps only Argon2id hashes and shows a six-word garden key once', async () => {
    const d = await newAccount(app);
    const res = await claim(d.token, { username: 'Fern.Hollow', password: PW });
    expect(res.statusCode).toBe(200);
    const { username, gardenKey } = res.json();
    expect(username).toBe('fern.hollow');
    expect(gardenKey.split(' ')).toHaveLength(6);
    for (const w of gardenKey.split(' ')) expect(WORDS).toContain(w);
    const { rows } = await db.query<{ password_hash: string; key_hash: string; claimed_at: Date }>('SELECT password_hash, key_hash, claimed_at FROM accounts WHERE id = $1', [d.accountId]);
    const row = rows[0]!;
    expect(decodePhc(row.password_hash)?.cost).toEqual(TEST_COST);
    expect(decodePhc(row.key_hash)?.cost).toEqual(TEST_COST);
    expect(JSON.stringify(row)).not.toContain(PW);
    expect(JSON.stringify(row)).not.toContain(gardenKey);
    expect((await me(d.token)).json()).toMatchObject({ named: true, username: 'fern.hollow', claimedAt: new Date(clock.now()).toISOString() });
  });

  it('answers 409 already_named to a second claim', async () => {
    const d = await namedAccount(app, 'second.claim', PW);
    const res = await claim(d.token, { username: 'other.name', password: PW });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('already_named');
  });

  it('answers 409 username_taken whatever the case or width', async () => {
    await namedAccount(app, 'taken.name', PW);
    for (const username of ['taken.name', 'TAKEN.NAME', 'ｔａｋｅｎ.ｎａｍｅ']) {
      const res = await claim((await newAccount(app)).token, { username, password: PW });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: 'username_taken', message: 'That name is already taken. Try another.' });
    }
  });

  it.each([
    ['bad_username', { username: 'a b', password: PW }],
    ['bad_username', { username: 'admin', password: PW }],
    ['weak_password', { username: 'weak.one', password: 'short' }],
    ['weak_password', { username: 'weak.two', password: 'password123' }],
    ['weak_password', { username: 'weak.three', password: 'weakthree' }],
  ])('answers 422 %s', async (code, payload) => {
    const res = await claim((await newAccount(app)).token, payload);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe(code);
  });

  it('answers 400 to missing fields and 401 without a device', async () => {
    const d = await newAccount(app);
    expect((await claim(d.token, { username: 'lone.name' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v1/accounts/claim', payload: { username: 'x.y.z', password: PW } })).statusCode).toBe(401);
  });

  it('limits name tries to 10 an hour per account', async () => {
    await namedAccount(app, 'popular', PW);
    const d = await newAccount(app, 'Tablet', '198.51.100.7');
    for (let i = 0; i < 10; i++) expect((await claim(d.token, { username: 'popular', password: PW })).statusCode).toBe(409);
    const over = await claim(d.token, { username: 'popular', password: PW });
    expect(over.statusCode).toBe(429);
    clock.advance(HOUR);
    expect((await claim(d.token, { username: 'unpopular', password: PW })).statusCode).toBe(200);
  });

  it('gives a name to exactly one of two claims at the same moment, by the unique index', async () => {
    const [a, b] = [await newAccount(app), await newAccount(app)];
    const results = await Promise.all([claim(a.token, { username: 'same.moment', password: PW }), claim(b.token, { username: 'same.moment', password: PW })]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 409)?.json().error).toBe('username_taken');
    const { rows } = await db.query<{ id: string }>("SELECT id FROM accounts WHERE username = 'same.moment'");
    expect(rows).toHaveLength(1);
    const loser = results[0]?.statusCode === 409 ? a : b;
    expect((await me(loser.token)).json().named).toBe(false);
    await expect(db.query("UPDATE accounts SET username = 'same.moment', password_hash = 'x', key_hash = 'x', claimed_at = now() WHERE id = $1", [loser.accountId])).rejects.toMatchObject({ code: '23505' });
  });
});

describe('PUT /v1/me/password', () => {
  const put = (token: string, payload: object) => app.inject({ method: 'PUT', url: '/v1/me/password', headers: bearer(token), payload });
  const signIn = (username: string, password: string) => app.inject({ method: 'POST', url: '/v1/sessions', payload: { username, password, deviceName: 'Other' } });

  it('needs no current password on a device that signed in within a day, and signs the others out', async () => {
    const d = await namedAccount(app, 'fresh.change', PW);
    const other = (await signIn('fresh.change', PW)).json();
    const res = await put(d.token, { next: 'a brand new password' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ signedOut: 1 });
    expect((await me(other.token)).json().error).toBe('unknown_device');
    expect((await me(d.token)).statusCode).toBe(200);
    expect((await signIn('fresh.change', PW)).statusCode).toBe(401);
    expect((await signIn('fresh.change', 'a brand new password')).statusCode).toBe(201);
  });

  it('needs the current password after a day, and checks it', async () => {
    const d = await namedAccount(app, 'stale.change', PW);
    clock.advance(25 * HOUR);
    const missing = await put(d.token, { next: 'another new password' });
    expect(missing.statusCode).toBe(401);
    expect(missing.json().error).toBe('current_password_required');
    const wrong = await put(d.token, { current: 'not the password', next: 'another new password' });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error).toBe('bad_credentials');
    expect((await put(d.token, { current: PW, next: 'another new password' })).statusCode).toBe(200);
  });

  it('keeps the other devices when asked', async () => {
    const d = await namedAccount(app, 'keep.others', PW);
    const other = (await signIn('keep.others', PW)).json();
    expect((await put(d.token, { current: PW, next: 'kept devices password', signOutOthers: false })).json()).toEqual({ signedOut: 0 });
    expect((await me(other.token)).statusCode).toBe(200);
  });

  it('answers 422 weak_password, 409 not_named and 400 for unknown fields', async () => {
    const d = await namedAccount(app, 'weak.change', PW);
    expect((await put(d.token, { next: 'qwertyuiop' })).json().error).toBe('weak_password');
    expect((await put((await newAccount(app)).token, { next: 'a fine password' })).json().error).toBe('not_named');
    expect((await put(d.token, { next: 'a fine password', old: PW })).statusCode).toBe(400);
  });
});

describe('POST /v1/me/garden-key', () => {
  it('replaces the key after checking the password', async () => {
    const d = await namedAccount(app, 'new.key', PW);
    const wrong = await app.inject({ method: 'POST', url: '/v1/me/garden-key', headers: bearer(d.token), payload: { password: 'not it at all' } });
    expect(wrong.statusCode).toBe(401);
    const res = await app.inject({ method: 'POST', url: '/v1/me/garden-key', headers: bearer(d.token), payload: { password: PW } });
    expect(res.statusCode).toBe(200);
    const { gardenKey } = res.json();
    expect(gardenKey).not.toBe(d.gardenKey);
    const withKey = (key: string) => app.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'new.key', gardenKey: key, deviceName: 'Laptop' } });
    expect((await withKey(d.gardenKey)).statusCode).toBe(401);
    expect((await withKey(gardenKey)).statusCode).toBe(201);
  });

  it('answers 409 not_named on an unnamed account', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/me/garden-key', headers: bearer((await newAccount(app)).token), payload: { password: PW } });
    expect(res.json().error).toBe('not_named');
  });
});

describe('DELETE /v1/me', () => {
  const del = (token: string, payload?: object) => app.inject({ method: 'DELETE', url: '/v1/me', headers: bearer(token), ...(payload ? { payload } : {}) });

  it('deletes an unnamed account with its token alone', async () => {
    const d = await newAccount(app);
    expect((await del(d.token)).statusCode).toBe(204);
    expect((await me(d.token)).json().error).toBe('unknown_device');
    expect((await db.query('SELECT 1 FROM accounts WHERE id = $1', [d.accountId])).rows).toEqual([]);
  });

  it('needs the password or the garden key for a named account', async () => {
    const d = await namedAccount(app, 'to.delete', PW);
    expect((await del(d.token)).json().error).toBe('current_password_required');
    expect((await del(d.token, { password: 'wrong password here' })).json().error).toBe('bad_credentials');
    expect((await del(d.token, { gardenKey: 'moss moss moss moss moss moss' })).json().error).toBe('bad_credentials');
    expect((await del(d.token, { password: PW, gardenKey: d.gardenKey })).statusCode).toBe(400);
    expect((await del(d.token, { gardenKey: d.gardenKey.toUpperCase() })).statusCode).toBe(204);
    expect((await me(d.token)).json().error).toBe('unknown_device');
  });

  it('limits password checks per account', async () => {
    const d = await namedAccount(app, 'guessed.at', PW);
    for (let i = 0; i < 10; i++) expect((await del(d.token, { password: `guess number ${i}` })).statusCode).toBe(401);
    expect((await del(d.token, { password: PW })).statusCode).toBe(429);
    clock.advance(15 * 60_000);
    expect((await del(d.token, { password: PW })).statusCode).toBe(204);
  });
});

describe('GET /v1/me/export', () => {
  it('lists what the server keeps, without any hash, plus the parts other areas add', async () => {
    const d = await namedAccount(app, 'export.me', PW);
    app.exportParts.set('extra', async (_db, accountId) => ({ accountId, note: 'from another area' }));
    const res = await app.inject({ method: 'GET', url: '/v1/me/export', headers: bearer(d.token) });
    app.exportParts.delete('extra');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toEqual({
      exportedAt: new Date(clock.now()).toISOString(),
      account: {
        id: d.accountId,
        createdAt: expect.any(String),
        lastSeenAt: expect.any(String),
        claimedAt: expect.any(String),
        username: 'export.me',
        password: 'kept only as an Argon2id hash',
        gardenKey: 'kept only as an Argon2id hash',
      },
      devices: [{ id: d.deviceId, name: 'Firefox on Linux', createdAt: expect.any(String), lastSeenAt: expect.any(String), signedInAt: expect.any(String), current: true }],
      garden: null,
      friends: { displayName: null, friendCode: null, visibility: 'friends', friends: [], incoming: [], outgoing: [], invites: [], blocked: [], reportsMade: [] },
      extra: { accountId: d.accountId, note: 'from another area' },
    });
    expect(res.body).not.toContain('$argon2id');
    expect(res.body).not.toContain(d.token);
  });
});
