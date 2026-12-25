import { Writable } from 'node:stream';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fixture from '../../../src/core/fixtures/garden-v4-export.json';
import { parseGarden } from '../../../src/core/persistence.ts';
import { createRng } from '../../../src/core/rng.ts';
import type { GardenState, PressedFlower } from '../../../src/core/state.ts';
import { buildHistory, withHistory } from '../../../src/dev/fill-history.ts';
import { buildApp } from '../app.ts';
import { authApp, bearer, namedAccount, newAccount, type NewDevice } from '../auth/test-app.ts';
import { fakeClock, seededRandom, TEST_COST } from '../auth/testing.ts';
import type { Db } from '../db.ts';
import { GARDEN_PACKED_MAX, GARDEN_RAW_MAX } from '../garden.ts';
import { DEFAULT_RULES } from '../ratelimit.ts';
import { gardenTraffic } from '../traffic.ts';
import { gardenSnapshot } from '../garden-snapshot.ts';
import { openTestDb, testConfig } from '../test/helpers.ts';

const NOW = Date.UTC(2026, 11, 8, 9, 0, 0);

const parsed = parseGarden(JSON.stringify(fixture.state), { now: NOW });
if (!parsed.ok) throw new Error('fixture does not parse');
const V5: GardenState = parsed.value.state;
const V4 = fixture.state as Record<string, unknown>;

let db: Db;
let app: FastifyInstance;

beforeAll(async () => {
  db = await openTestDb();
  ({ app } = await authApp(db, 'garden'));
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

const put = (d: NewDevice, ifMatch: string | undefined, payload: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(d.token), ...(ifMatch === undefined ? {} : { 'if-match': ifMatch }), ...headers }, payload: payload as object });
const get = (d: NewDevice, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: '/v1/garden', headers: { ...bearer(d.token), ...headers } });
const body = (doc: unknown, schemaVersion = 5) => ({ schemaVersion, doc });
const stored = async (d: NewDevice) =>
  (await db.query<{ revision: number | bigint; schema_version: number; doc: GardenState; snapshot: unknown; size_bytes: number; visit_salt: string }>('SELECT * FROM gardens WHERE account_id = $1', [d.accountId])).rows;
const withCreatedAt = (createdAt: number): GardenState => ({ ...V5, createdAt });

describe('the first write and reading back', () => {
  it('stores the document as revision 1 and serves it with its revision as a strong ETag', async () => {
    const d = await newAccount(app);
    const saved = await put(d, '*', body(V5));
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ revision: 1, schemaVersion: 5 });
    expect(saved.headers.etag).toBe('"1"');
    expect(saved.headers['cache-control']).toBe('no-store');
    const read = await get(d);
    expect(read.statusCode).toBe(200);
    expect(read.headers.etag).toBe('"1"');
    expect(read.json()).toEqual({ revision: 1, schemaVersion: 5, doc: V5 });
    const [row] = await stored(d);
    expect(row).toMatchObject({ revision: 1, schema_version: 5, snapshot: gardenSnapshot(V5, row!.visit_salt) });
    expect(row?.size_bytes).toBe(Buffer.byteLength(JSON.stringify(V5)));
  });

  it('answers 404 no_garden before the first write', async () => {
    const res = await get(await newAccount(app));
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'no_garden', message: expect.any(String) });
  });

  it('keeps what the client sent when it is already normal, and drops unknown keys', async () => {
    const d = await newAccount(app);
    await put(d, '*', body({ ...V5, junk: 'x'.repeat(100) }));
    expect((await get(d)).json().doc).toEqual(V5);
  });

  it('bumps the revision on each write over the right one', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(V5));
    const second = await put(d, '"1"', body(withCreatedAt(1)));
    expect(second.json()).toEqual({ revision: 2, schemaVersion: 5 });
    expect((await put(d, '2', body(withCreatedAt(2)))).json().revision).toBe(3);
    expect((await get(d)).json()).toMatchObject({ revision: 3, doc: { createdAt: 2 } });
  });
});

describe('If-None-Match', () => {
  it('answers 304 with no body when the revision matches', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(V5));
    for (const header of ['"1"', '1', 'W/"1"', '"0", "1"', '*']) {
      const res = await get(d, { 'if-none-match': header });
      expect(res.statusCode, header).toBe(304);
      expect(res.body).toBe('');
      expect(res.headers.etag).toBe('"1"');
    }
    expect((await get(d, { 'if-none-match': '"7"' })).statusCode).toBe(200);
    expect((await get(d, { 'if-none-match': 'garbage' })).statusCode).toBe(200);
    await put(d, '"1"', body(withCreatedAt(5)));
    expect((await get(d, { 'if-none-match': '"1"' })).json().revision).toBe(2);
  });
});

describe('PUT preconditions', () => {
  it('answers 428 without If-Match, and 400 when it cannot be read', async () => {
    const d = await newAccount(app);
    const missing = await put(d, undefined, body(V5));
    expect(missing.statusCode).toBe(428);
    expect(missing.json().error).toBe('precondition_required');
    for (const bad of ['abc', 'W/"1"', '"1", "2"', '-1']) expect((await put(d, bad, body(V5))).statusCode, bad).toBe(400);
    expect(await stored(d)).toEqual([]);
  });

  it('answers 412 with the current document for a stale revision, and writes nothing', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(V5));
    await put(d, '1', body(withCreatedAt(11)));
    const stale = await put(d, '1', body(withCreatedAt(22)));
    expect(stale.statusCode).toBe(412);
    expect(stale.headers.etag).toBe('"2"');
    expect(stale.json()).toEqual({ error: 'precondition_failed', message: expect.any(String), revision: 2, schemaVersion: 5, doc: withCreatedAt(11) });
    const rows = await stored(d);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ revision: 2, doc: { createdAt: 11 } });
    expect((await put(d, '99', body(V5))).statusCode).toBe(412);
  });

  it('treats * as "the first write": it is refused when a garden exists', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(withCreatedAt(1)));
    const again = await put(d, '*', body(withCreatedAt(2)));
    expect(again.statusCode).toBe(412);
    expect(again.json()).toMatchObject({ revision: 1, doc: { createdAt: 1 } });
    expect((await stored(d))[0]?.doc.createdAt).toBe(1);
  });

  it('answers 412 with nulls when a revision is named but there is no garden', async () => {
    const d = await newAccount(app);
    const res = await put(d, '3', body(V5));
    expect(res.statusCode).toBe(412);
    expect(res.json()).toMatchObject({ revision: null, schemaVersion: null, doc: null });
    expect(await stored(d)).toEqual([]);
  });
});

describe('compare-and-swap under concurrency', () => {
  it('lets exactly one of several writers over the same revision win, every time', async () => {
    for (let round = 0; round < 6; round++) {
      const d = await newAccount(app);
      await put(d, '*', body(V5));
      const writers = [1, 2, 3, 4, 5].map((n) => put(d, '1', body(withCreatedAt(100 * round + n))));
      const results = await Promise.all(writers);
      const codes = results.map((r) => r.statusCode).sort();
      expect(codes, `round ${round}`).toEqual([200, 412, 412, 412, 412]);
      const winner = results.findIndex((r) => r.statusCode === 200);
      const [row] = await stored(d);
      expect(row).toMatchObject({ revision: 2, doc: { createdAt: 100 * round + winner + 1 } });
      for (const lost of results.filter((r) => r.statusCode === 412)) expect(lost.json()).toMatchObject({ revision: 2, doc: { createdAt: 100 * round + winner + 1 } });
    }
  }, 60_000);

  it('lets exactly one of several first writes (If-Match: *) win', async () => {
    for (let round = 0; round < 4; round++) {
      const d = await newAccount(app);
      const results = await Promise.all([1, 2, 3].map((n) => put(d, '*', body(withCreatedAt(n)))));
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 412, 412]);
      expect(await stored(d)).toHaveLength(1);
    }
  }, 60_000);
});

describe('authentication and ownership', () => {
  it('answers 401 without a device, before anything about the body', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/garden' })).statusCode).toBe(401);
    const put401 = await app.inject({ method: 'PUT', url: '/v1/garden', payload: body(V5) });
    expect(put401.statusCode).toBe(401);
    expect(put401.json().error).toBe('unauthorized');
    const unknown = await app.inject({ method: 'PUT', url: '/v1/garden', headers: { authorization: `Bearer ${'a'.repeat(43)}`, 'if-match': '*' }, payload: body(V5) });
    expect(unknown.json().error).toBe('unknown_device');
    const noTokenGzipBomb = await app.inject({ method: 'PUT', url: '/v1/garden', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }, payload: gzipSync(Buffer.alloc(10_000_000)) });
    expect(noTokenGzipBomb.statusCode).toBe(401);
  });

  it("never lets another account's token read or write this garden", async () => {
    const [a, b] = [await newAccount(app), await newAccount(app)];
    await put(a, '*', body(withCreatedAt(1)));
    expect((await get(b)).statusCode).toBe(404);
    const stolen = await put(b, '1', body(withCreatedAt(2)));
    expect(stolen.statusCode).toBe(412);
    expect(stolen.json()).toMatchObject({ revision: null, doc: null });
    expect(await stored(b)).toEqual([]);
    expect((await stored(a))[0]).toMatchObject({ revision: 1, doc: { createdAt: 1 } });
    expect((await get(a, { 'if-none-match': '"1"' })).statusCode).toBe(304);
    expect((await put(b, '*', body(withCreatedAt(3)))).statusCode).toBe(200);
    expect((await get(a)).json().doc.createdAt).toBe(1);
  });

  it('shares the garden between the devices of one account', async () => {
    const laptop = await namedAccount(app, 'two.devices', 'quiet moss under stones');
    await put(laptop, '*', body(V5));
    const second = await app.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'two.devices', password: 'quiet moss under stones', deviceName: 'Phone' } });
    const phone = second.json() as NewDevice;
    expect(phone.deviceId).not.toBe(laptop.deviceId);
    expect((await get(phone)).json()).toMatchObject({ revision: 1, doc: V5 });
    expect((await put(phone, '1', body(withCreatedAt(9)))).json().revision).toBe(2);
    expect((await get(laptop, { 'if-none-match': '"1"' })).json().revision).toBe(2);
  });
});

describe('invalid documents', () => {
  const plant = V5.plants[0]!;
  const broken: Array<[string, unknown, string]> = [
    ['a duplicate plant id', { ...V5, plants: [plant, { ...plant, slotId: 'meadow-9' }] }, 'plants[1].id'],
    ['two plants in one spot', { ...V5, plants: [plant, { ...plant, id: 'another-id' }] }, 'plants[1].slotId'],
    ['a plant without a seed', { ...V5, plants: [{ ...plant, seed: 'x' }] }, 'plants[0].seed'],
    ['a version that is not the declared one', { ...V5, version: 4 }, 'version'],
    ['a version that is not a number', { ...V5, version: 'five' }, 'version'],
    ['a negative minutes total', { ...V5, stats: { ...V5.stats, totalMinutes: -1 } }, 'stats.totalMinutes'],
    ['an array instead of a document', [1, 2], '$'],
    ['a string instead of a document', 'garden', '$'],
    ['a null character in a string', { ...V5, plants: [{ ...plant, id: 'bad\u0000id' }] }, '$'],
  ];

  it.each(broken)('answers 422 with the path for %s, and writes nothing', async (_label, doc, path) => {
    const d = await newAccount(app);
    const res = await put(d, '*', body(doc));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'invalid', message: expect.any(String), path });
    expect(await stored(d)).toEqual([]);
  });

  it('writes nothing over an existing garden either', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(withCreatedAt(7)));
    expect((await put(d, '1', body({ ...V5, plants: [plant, { ...plant }] }))).statusCode).toBe(422);
    expect((await stored(d))[0]).toMatchObject({ revision: 1, doc: { createdAt: 7 } });
  });

  it.each([
    ['no body', undefined],
    ['no doc', { schemaVersion: 5 }],
    ['no schemaVersion', { doc: V5 }],
    ['a schemaVersion of 0', { schemaVersion: 0, doc: V5 }],
    ['a fractional schemaVersion', { schemaVersion: 5.5, doc: V5 }],
    ['a textual schemaVersion', { schemaVersion: '5', doc: V5 }],
    ['an unknown field', { schemaVersion: 5, doc: V5, extra: 1 }],
  ])('answers 400 to %s', async (_label, payload) => {
    const d = await newAccount(app);
    const res = await put(d, '*', payload, { 'content-type': 'application/json' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('bad_request');
  });

  it('is not upset by nesting a million deep or by prototype keys', async () => {
    const d = await newAccount(app);
    const headers = { 'content-type': 'application/json' };
    const deep = '['.repeat(1_000_000) + ']'.repeat(1_000_000);
    expect((await put(d, '*', `{"schemaVersion":5,"doc":${deep}}`, headers)).statusCode).toBe(422);
    expect((await put(d, '*', `{"schemaVersion":5,"doc":{"version":5,"__proto__":{"plants":[]}}}`, headers)).statusCode).toBe(400);
    expect(await stored(d)).toEqual([]);
    expect((await put(d, '*', `{"schemaVersion":5,"doc":{"version":5,"extra":${deep}}}`, headers)).statusCode).toBe(200);
    expect((await stored(d))[0]?.doc).not.toHaveProperty('extra');
  });

  it('answers 415 to a body that is not JSON', async () => {
    const d = await newAccount(app);
    expect((await put(d, '*', 'x', { 'content-type': 'text/plain' })).statusCode).toBe(415);
  });
});

describe('sizes and gzip', () => {
  const gz = (value: unknown) => gzipSync(JSON.stringify(value));
  const GZ = { 'content-type': 'application/json', 'content-encoding': 'gzip' };

  it('refuses a document over 4 MB raw with 413, plain or gzipped, and writes nothing', async () => {
    const d = await newAccount(app);
    const huge = JSON.stringify({ schemaVersion: 5, doc: { ...V5, tips: ['x'.repeat(GARDEN_RAW_MAX)] } });
    const plain = await put(d, '*', huge, { 'content-type': 'application/json' });
    expect(plain.statusCode).toBe(413);
    expect(plain.json().error).toBe('payload_too_large');
    const zipped = await put(d, '*', gzipSync(huge), GZ);
    expect(zipped.statusCode).toBe(413);
    expect(await stored(d)).toEqual([]);
  });

  it('refuses a gzip bomb: a small body that inflates past the cap', async () => {
    const d = await newAccount(app);
    const bomb = gzipSync(Buffer.alloc(200 * 1024 * 1024, 0x20));
    expect(bomb.length).toBeLessThan(400_000);
    const res = await put(d, '*', bomb, GZ);
    expect(res.statusCode).toBe(413);
    expect(await stored(d)).toEqual([]);
  }, 60_000);

  it('accepts a gzipped request, and answers a gzip-accepting client with gzip', async () => {
    const d = await newAccount(app);
    const saved = await put(d, '*', gz(body(V5)), GZ);
    expect(saved.statusCode).toBe(200);
    const read = await get(d, { 'accept-encoding': 'gzip, deflate' });
    expect(read.headers['content-encoding']).toBe('gzip');
    expect(read.headers.vary).toContain('Accept-Encoding');
    expect(JSON.parse(gunzipSync(read.rawPayload).toString())).toEqual({ revision: 1, schemaVersion: 5, doc: V5 });
    const plain = await get(d, { 'accept-encoding': 'identity' });
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.json().doc).toEqual(V5);
    const refused = await get(d, { 'accept-encoding': 'gzip;q=0' });
    expect(refused.headers['content-encoding']).toBeUndefined();
    const stale = await put(d, '9', body(V5), { 'accept-encoding': 'gzip' });
    expect(stale.statusCode).toBe(412);
    expect(JSON.parse(gunzipSync(stale.rawPayload).toString()).doc).toEqual(V5);
  });

  it('answers 400 to a body that is not gzip, and 415 to another encoding', async () => {
    const d = await newAccount(app);
    expect((await put(d, '*', Buffer.from('not gzip at all'), GZ)).statusCode).toBe(400);
    expect((await put(d, '*', gz(body(V5)), { 'content-type': 'application/json', 'content-encoding': 'br' })).statusCode).toBe(415);
    expect((await put(d, '*', JSON.stringify(body(V5)), { 'content-type': 'application/json', 'content-encoding': 'identity' })).statusCode).toBe(200);
  });
});

describe('schema versions', () => {
  it('refuses a document newer than the server with 409 server_outdated, and writes nothing', async () => {
    const d = await newAccount(app);
    const res = await put(d, '*', body({ ...V5, version: 6 }, 6));
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('server_outdated');
    expect(await stored(d)).toEqual([]);
  });

  it('accepts an older document that is valid for its own version, and stores it migrated', async () => {
    const d = await newAccount(app);
    const res = await put(d, '*', body(V4, 4));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ revision: 1, schemaVersion: 5 });
    const read = (await get(d)).json();
    expect(read.schemaVersion).toBe(5);
    expect(read.doc.version).toBe(5);
    expect(read.doc.pressed.every((f: PressedFlower) => typeof f.id === 'string' && f.id !== '')).toBe(true);
  });

  it('refuses an older document that is not valid for its own version with 422', async () => {
    const d = await newAccount(app);
    const res = await put(d, '*', body({ ...V4, plants: [{ id: 'x' }] }, 4));
    expect(res.statusCode).toBe(422);
    expect(res.json().path).toBe('plants[0].plantedAt');
    expect((await put(d, '*', body({ ...V4, version: 0 }, 0))).statusCode).toBe(400);
    expect((await put(d, '*', body({ ...V4, version: 2, plants: 'x' }, 2))).statusCode).toBe(422);
  });

  it('tells a client older than the stored document client_outdated, and writes nothing', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(withCreatedAt(1)));
    const res = await put(d, '1', body(V4, 4));
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('client_outdated');
    expect(res.json().doc).toBeUndefined();
    expect((await stored(d))[0]).toMatchObject({ revision: 1, doc: { createdAt: 1 } });
    const staleToo = await put(d, '7', body(V4, 4));
    expect(staleToo.json().error).toBe('client_outdated');
    const first = await put(d, '*', body(V4, 4));
    expect(first.json().error).toBe('client_outdated');
  });

  it('accepts a newer client over a document stored at an older version', async () => {
    const d = await newAccount(app);
    await db.query('INSERT INTO gardens (account_id, revision, schema_version, doc, size_bytes, updated_at) VALUES ($1, 4, 4, $2::jsonb, 10, now())', [d.accountId, JSON.stringify(V4)]);
    expect((await get(d)).json()).toMatchObject({ revision: 4, schemaVersion: 4 });
    const res = await put(d, '4', body(V5));
    expect(res.json()).toEqual({ revision: 5, schemaVersion: 5 });
    expect((await stored(d))[0]?.schema_version).toBe(5);
    await db.query('UPDATE gardens SET schema_version = 4 WHERE account_id = $1', [d.accountId]);
    expect((await put(d, '5', body(V4, 4))).json()).toEqual({ revision: 6, schemaVersion: 5 });
  });
});

describe('the visit snapshot column', () => {
  it('is derived again on every write, for unnamed accounts too, and not by a write that loses', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(V5));
    const bare = { ...V5, plants: V5.plants.slice(0, 1) };
    await put(d, '1', body(bare));
    expect((await stored(d))[0]?.snapshot).toEqual(gardenSnapshot(bare, (await stored(d))[0]!.visit_salt));
    await put(d, '1', body(V5));
    expect((await stored(d))[0]?.snapshot).toEqual(gardenSnapshot(bare, (await stored(d))[0]!.visit_salt));
  });
});

describe('export and deletion', () => {
  it('puts the garden in the account export, null before the first write', async () => {
    const d = await newAccount(app);
    const exported = () => app.inject({ method: 'GET', url: '/v1/me/export', headers: bearer(d.token) }).then((r) => r.json());
    expect((await exported()).garden).toBeNull();
    await put(d, '*', body(V5));
    expect((await exported()).garden).toEqual({ revision: 1, schemaVersion: 5, updatedAt: expect.any(String), doc: V5 });
  });

  it('deletes the garden with the account', async () => {
    const d = await newAccount(app);
    await put(d, '*', body(V5));
    expect(await stored(d)).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: '/v1/me', headers: bearer(d.token) })).statusCode).toBe(204);
    expect(await stored(d)).toEqual([]);
  });
});

describe('rate limit', () => {
  it('counts garden requests against the per-device limit, with Retry-After', async () => {
    const { app: limited } = await authApp(db, 'garden-rate', { rules: { perDevice: { limit: 4, windowMs: 60_000 } } });
    const d = (await limited.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'Phone' } })).json() as NewDevice;
    const call = () => limited.inject({ method: 'GET', url: '/v1/garden', headers: bearer(d.token) });
    for (let i = 0; i < 4; i++) expect((await call()).statusCode).toBe(404);
    const over = await call();
    expect(over.statusCode).toBe(429);
    expect(over.headers['retry-after']).toBe('60');
    await limited.close();
  });
});

describe('a small database', () => {
  const save = (a: FastifyInstance, d: NewDevice, ifMatch: string, doc: unknown, remoteAddress = '192.0.2.1') =>
    a.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(d.token), 'if-match': ifMatch }, payload: body(doc) as object, remoteAddress });
  const bytes = Buffer.byteLength(JSON.stringify(V5));

  const DAY = 86_400_000;
  const none = { limit: 0, windowMs: DAY };
  /** V5 with `kb` more kilobytes of creatures seen, which compress to nothing. */
  const grown = (kb: number): GardenState => ({ ...V5, faunaSeen: Array.from({ length: kb }, (_, i) => `${i}-`.padEnd(1021, 'x')) });

  it('counts what gardens grow by per address, not what they hold, and forgets it after a day', async () => {
    const { app: tight, clock } = await authApp(db, 'growth', { rules: { smallGrowth: none, gardenGrowthPerIp: { limit: Math.floor(bytes * 1.5), windowMs: DAY } } });
    const [a, b] = [await newAccount(tight), await newAccount(tight)];
    expect((await save(tight, a, '*', V5)).statusCode).toBe(200);
    for (let i = 1; i <= 5; i++) expect((await save(tight, a, String(i), V5)).statusCode).toBe(200);
    const over = await save(tight, b, '*', V5);
    expect([over.statusCode, over.headers['retry-after']]).toEqual([429, '86400']);
    expect(await stored(b)).toEqual([]);
    expect((await save(tight, b, '*', V5, '192.0.2.2')).statusCode).toBe(200);
    clock.advance(86_400_000);
    expect((await save(tight, await newAccount(tight), '*', V5)).statusCode).toBe(200);
    await tight.close();
  });

  it('lets everyone’s small growth through when one person has used up a shared address', async () => {
    const { app: school } = await authApp(db, 'school', { rules: { gardenGrowthPerAccount: { limit: 1e9, windowMs: DAY }, gardenGrowthPerIp: { limit: 400 * 1024, windowMs: DAY } } });
    const [greedy, pupil, late] = [await newAccount(school), await newAccount(school), await newAccount(school)];
    expect((await save(school, pupil, '*', V5)).statusCode).toBe(200);
    expect((await save(school, greedy, '*', grown(390))).statusCode).toBe(200);
    expect((await save(school, late, '*', grown(100))).statusCode).toBe(429);
    for (let i = 1; i <= 20; i++) expect((await save(school, pupil, String(i), grown(2 * i))).statusCode, `save ${i}`).toBe(200);
    expect((await save(school, late, '*', V5)).statusCode).toBe(200);
    await school.close();
  });

  it('counts a person’s own growth first, so growing and shrinking a garden costs the others nothing', async () => {
    const { app: shared } = await authApp(db, 'grow-shrink', { rules: { gardenGrowthPerAccount: { limit: 250 * 1024, windowMs: DAY }, gardenGrowthPerIp: { limit: 420 * 1024, windowMs: DAY } } });
    const [restless, other] = [await newAccount(shared), await newAccount(shared)];
    const codes: number[] = [(await save(shared, restless, '*', V5)).statusCode];
    for (let i = 0, revision = 1; i < 12; i++) {
      const res = await save(shared, restless, String(revision), i % 2 ? V5 : grown(100));
      codes.push(res.statusCode);
      if (res.statusCode === 200) revision += 1;
    }
    expect(codes.filter((c) => c === 429).length).toBeGreaterThan(0);
    expect((await save(shared, other, '*', grown(180))).statusCode).toBe(200);
    await shared.close();
  });

  it('a save that lost the race, or was refused, has not grown anything', async () => {
    const { app: tight } = await authApp(db, 'growth-back', { rules: { gardenGrowthPerAccount: { limit: 250 * 1024, windowMs: DAY } } });
    const d = await newAccount(tight);
    await save(tight, d, '*', V5);
    for (let i = 0; i < 4; i++) expect((await save(tight, d, '9', grown(150))).statusCode).toBe(412);
    for (let i = 0; i < 4; i++) expect((await save(tight, d, '1', grown(300))).statusCode).toBe(429);
    expect((await save(tight, d, '1', grown(150))).statusCode).toBe(200);
    await tight.close();
  });

  it('limits writes per account', async () => {
    const { app: tight } = await authApp(db, 'writes', { rules: { gardenWrite: { limit: 2, windowMs: 60_000 } } });
    const d = await newAccount(tight);
    expect((await save(tight, d, '*', V5)).statusCode).toBe(200);
    expect((await save(tight, d, '1', V5)).statusCode).toBe(200);
    expect((await save(tight, d, '2', V5)).statusCode).toBe(429);
    await tight.close();
  });

  it('refuses new accounts and gardens when it is over its limit, and keeps the gardens it has in step', async () => {
    const d = await newAccount(app);
    const e = await newAccount(app);
    await put(d, '*', body(V5));
    const { app: full } = await authApp(db, 'full', { env: { DATABASE_MAX_MB: '0' } });
    const create = await full.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'Phone' } });
    expect([create.statusCode, create.json().error, create.headers['retry-after']]).toEqual([503, 'storage_full', '3600']);
    expect((await save(full, e, '*', V5)).json().error).toBe('storage_full');
    expect((await save(full, d, '1', withCreatedAt(5))).statusCode).toBe(200);
    expect((await full.inject({ method: 'GET', url: '/v1/garden', headers: bearer(d.token) })).statusCode).toBe(200);
    await full.close();
  });
});

describe('the bytes that reads send out', () => {
  const HOUR = 3_600_000;
  const size = Buffer.byteLength(JSON.stringify(V5));
  const cost = gardenTraffic(size, true);
  const read = (a: FastifyInstance, d: NewDevice, headers: Record<string, string> = {}, remoteAddress = '192.0.2.1') =>
    a.inject({ method: 'GET', url: '/v1/garden', headers: { ...bearer(d.token), 'accept-encoding': 'gzip', ...headers }, remoteAddress });
  const saved = async (a: FastifyInstance): Promise<NewDevice> => {
    const d = await newAccount(a);
    expect((await a.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(d.token), 'if-match': '*' }, payload: body(V5) as object })).statusCode).toBe(200);
    return d;
  };
  const codes = async (n: number, one: () => Promise<{ statusCode: number }>): Promise<number[]> => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push((await one()).statusCode);
    return out;
  };

  it('stops an account that reads its garden over and over, says when to come back, and leaves 304 alone', async () => {
    const { app: a, clock } = await authApp(db, 'reads', { rules: { trafficPerAccountHour: { limit: 3 * cost, windowMs: HOUR } } });
    const [d, other] = [await saved(a), await saved(a)];
    expect(await codes(200, () => read(a, d, { 'if-none-match': '"1"' }))).toEqual(Array(200).fill(304));
    expect(await codes(5, () => read(a, d))).toEqual([200, 200, 200, 429, 429]);
    expect((await read(a, d)).headers['retry-after']).toBe('3600');
    expect((await read(a, d, { 'if-none-match': '"1"' })).statusCode).toBe(304);
    expect((await read(a, other)).statusCode).toBe(200);
    clock.advance(HOUR);
    expect((await read(a, d)).statusCode).toBe(200);
    await a.close();
  });

  it('counts a day as well as an hour', async () => {
    const { app: a, clock } = await authApp(db, 'reads-day', { rules: { trafficPerAccountDay: { limit: 3 * cost, windowMs: 24 * HOUR } } });
    const d = await saved(a);
    await codes(3, () => read(a, d));
    clock.advance(2 * HOUR);
    expect((await read(a, d)).statusCode).toBe(429);
    clock.advance(22 * HOUR);
    expect((await read(a, d)).statusCode).toBe(200);
    await a.close();
  });

  it('counts an address over its accounts, and another address apart', async () => {
    const { app: a } = await authApp(db, 'reads-ip', { rules: { trafficPerIpDay: { limit: 4 * cost, windowMs: 24 * HOUR } } });
    const people = [await saved(a), await saved(a), await saved(a)];
    const seen: number[] = [];
    for (const d of people) seen.push(...(await codes(2, () => read(a, d))));
    expect(seen).toEqual([200, 200, 200, 200, 429, 429]);
    expect((await read(a, people[2]!, {}, '198.51.100.7')).statusCode).toBe(200);
    await a.close();
  });

  it('keeps a day’s share of the month whoever asks, and still answers 304 and takes saves', async () => {
    const mb = 1024 * 1024;
    const { app: a, clock } = await authApp(db, 'reads-all', { env: { TRAFFIC_DAY_MB: '1' } });
    const d = await saved(a);
    const fit = Math.floor(mb / cost);
    expect((await codes(fit, () => read(a, d))).every((c) => c === 200)).toBe(true);
    expect((await read(a, await saved(a), {}, '198.51.100.8')).statusCode).toBe(429);
    expect((await read(a, d, { 'if-none-match': '"1"' })).statusCode).toBe(304);
    expect((await a.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(d.token), 'if-match': '1' }, payload: body(withCreatedAt(3)) as object })).statusCode).toBe(200);
    clock.advance(24 * HOUR);
    expect((await read(a, d)).statusCode).toBe(200);
    await a.close();
  });

  it('counts the garden in a lost race and in the export too', async () => {
    const { app: a } = await authApp(db, 'reads-other', { rules: { trafficPerAccountHour: { limit: 3 * cost, windowMs: HOUR } } });
    const lose = (d: NewDevice) => a.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(d.token), 'if-match': '7', 'accept-encoding': 'gzip' }, payload: body(V5) as object });
    const d = await saved(a);
    expect(await codes(4, () => lose(d))).toEqual([412, 412, 412, 429]);
    const e = await saved(a);
    const out = await codes(4, () => a.inject({ method: 'GET', url: '/v1/me/export', headers: { ...bearer(e.token), 'accept-encoding': 'gzip' } }));
    expect([out[0], out[3]]).toEqual([200, 429]);
    await a.close();
  });

  it('refuses before the garden leaves the database', async () => {
    const asked: string[] = [];
    const watched: Db = { ...db, query: (sql, params) => (asked.push(sql), db.query(sql, params)) };
    const { app: a } = await authApp(watched, 'reads-early', { rules: { trafficPerAccountHour: { limit: 1, windowMs: HOUR } } });
    const d = await saved(a);
    asked.length = 0;
    expect((await read(a, d)).statusCode).toBe(429);
    expect(asked.filter((sql) => /\bdoc\b/.test(sql))).toEqual([]);
    await a.close();
  });

  it('leaves room for a day with a large garden on two devices', () => {
    const threeYears = 3 * 365 * 3 * 600; // three sessions every day, 600 bytes each
    expect(DEFAULT_RULES.trafficPerAccountDay.limit / gardenTraffic(threeYears, true)).toBeGreaterThan(12);
    expect(DEFAULT_RULES.trafficPerAccountHour.limit).toBeGreaterThan(gardenTraffic(GARDEN_RAW_MAX, true));
    expect(DEFAULT_RULES.trafficPerIpDay.limit).toBeGreaterThan(2 * DEFAULT_RULES.trafficPerAccountDay.limit);
  });
});

describe('logs', () => {
  it('never carry the document', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const logged = buildApp({ db, config: testConfig({ LOG_LEVEL: 'trace' }), logStream: stream, auth: { now: fakeClock().now, randomBytes: seededRandom('garden-logs'), cost: TEST_COST } });
    await logged.ready();
    const d = (await logged.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'Phone' } })).json() as NewDevice;
    const doc = { ...V5, log: [{ ...V5.log[0]!, taskName: 'marker-task-name-91' }], tips: ['marker-tip-92'] };
    const headers = { ...bearer(d.token), 'if-match': '*' };
    await logged.inject({ method: 'PUT', url: '/v1/garden', headers, payload: body(doc) });
    await logged.inject({ method: 'PUT', url: '/v1/garden', headers, payload: body({ ...doc, plants: [{ marker: 'marker-plant-93' }] }) });
    await logged.inject({ method: 'PUT', url: '/v1/garden', headers: { ...headers, 'content-type': 'application/json' }, payload: '{"doc": "marker-broken-94' });
    await logged.inject({ method: 'GET', url: '/v1/garden', headers: bearer(d.token) });
    await logged.close();
    const text = lines.join('');
    expect(text).toContain('/v1/garden');
    for (const marker of ['marker-task-name-91', 'marker-tip-92', 'marker-plant-93', 'marker-broken-94']) expect(text).not.toContain(marker);
  });
});

describe('a realistic heavy garden', () => {
  it('stays far under the 512 KB gzipped line and round-trips', async () => {
    const rng = createRng('heavy-garden');
    const species = ['violet', 'sakura', 'iris', 'maple', 'lotus', 'bamboo', 'fern'].map((id, i) => ({ id, tier: ((i % 3) + 1) as 1 | 2 | 3 }));
    const history = buildHistory(rng, species, { now: NOW, days: 1700, slotIds: ['meadow-1', 'meadow-2', 'meadow-3'] }).slice(-2000);
    expect(history.length).toBe(2000);
    const pressed: PressedFlower[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `pressed-sakura-${i}`,
      speciesId: 'sakura',
      sceneryId: 'japanese-garden',
      seed: i * 7919,
      plantedAt: NOW - (i + 2) * 86_400_000,
      removedAt: NOW - (i + 1) * 86_400_000,
      taskName: 'Organic chemistry',
    }));
    const heavy = { ...withHistory({ ...V5, pressed }, history) };
    const raw = JSON.stringify(heavy);
    const gzipped = gzipSync(raw);
    expect(gzipped.length).toBeLessThan(512 * 1024);
    expect(raw.length).toBeLessThan(GARDEN_RAW_MAX);
    const d = await newAccount(app);
    const saved = await put(d, '*', gzipSync(JSON.stringify(body(heavy))), { 'content-type': 'application/json', 'content-encoding': 'gzip' });
    expect(saved.statusCode).toBe(200);
    const read = await get(d, { 'accept-encoding': 'gzip' });
    expect(JSON.parse(gunzipSync(read.rawPayload).toString()).doc).toEqual(heavy);
    expect((await stored(d))[0]?.size_bytes).toBe(raw.length);
  }, 60_000);

  it('takes six years of three sessions a day, and refuses what does not compress like a garden', async () => {
    const d = await newAccount(app);
    const zip = (doc: unknown): Buffer => gzipSync(JSON.stringify(body(doc)));
    const headers = { 'content-type': 'application/json', 'content-encoding': 'gzip' };
    const random = seededRandom('noise');
    const hex = (bytes: number): string => Buffer.from(random(bytes)).toString('hex');
    const log = Array.from({ length: 6 * 365 * 3 }, (_, i) => ({ ...V5.log[0]!, id: hex(16), seed: i * 7919, startedAt: NOW - (i + 1) * 7_200_000, endedAt: NOW - (i + 1) * 7_200_000 + 1_500_000 })).reverse();
    const noise = { ...V5, faunaSeen: Array.from({ length: 1300 }, () => hex(1000)) };
    expect(JSON.stringify(noise).length).toBeLessThan(GARDEN_RAW_MAX);
    expect(gzipSync(JSON.stringify(noise)).length).toBeGreaterThan(GARDEN_PACKED_MAX);
    const refused = await put(d, '*', zip(noise), headers);
    expect([refused.statusCode, refused.json().error]).toEqual([413, 'payload_too_large']);
    expect((await put(d, '*', JSON.stringify(body(noise)), { 'content-type': 'application/json' })).statusCode).toBe(413);
    expect(await stored(d)).toEqual([]);
    expect((await put(d, '*', zip({ ...V5, log }), headers)).statusCode).toBe(200);
  }, 60_000);
});
