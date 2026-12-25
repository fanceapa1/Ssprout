import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDefaultState } from '../../../src/core/state.ts';
import { buildApp } from '../app.ts';
import type { Db } from '../db.ts';
import { befriend, friendsKit, PW, request } from '../routes/friends-kit.ts';
import { openTestDb, testConfig } from '../test/helpers.ts';
import { runUpkeep } from '../upkeep.ts';
import { deleteIdleUnnamedAccounts } from './cleanup.ts';
import { authApp, bearer, namedAccount, newAccount } from './test-app.ts';
import { fakeClock, seededRandom, TEST_COST } from './testing.ts';

const DAY = 86_400_000;

let db: Db;

beforeAll(async () => {
  db = await openTestDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

/** Every row of every table, as text, that mentions `id`. */
async function rowsMentioning(id: string): Promise<string[]> {
  const { rows: tables } = await db.query<{ name: string }>(
    "SELECT quote_ident(table_name) AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'",
  );
  expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['accounts', 'devices']));
  const found: string[] = [];
  for (const { name } of tables) {
    const { rows } = await db.query<{ row: string }>(`SELECT row_to_json(t)::text AS row FROM ${name} t WHERE row_to_json(t)::text LIKE $1`, [`%${id}%`]);
    found.push(...rows.map((r) => `${name}: ${r.row}`));
  }
  return found;
}

describe('the account lifecycle', () => {
  it('runs from a silent account to deletion, and leaves nothing behind', async () => {
    const { app, clock } = await authApp(db, 'story');
    const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token?: string, payload?: object) =>
      app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });

    // 1. The first finished session creates the account silently.
    const laptop = (await call('POST', '/v1/accounts', undefined, { deviceName: 'Firefox on Linux' })).json();
    expect((await call('GET', '/v1/me', laptop.token)).json().named).toBe(false);

    // 2. Naming the garden.
    const claimed = (await call('POST', '/v1/accounts/claim', laptop.token, { username: 'Juniper', password: 'first quiet password' })).json();
    expect(claimed.username).toBe('juniper');

    // 3. A second and a third device sign in.
    clock.advance(DAY);
    const phone = (await call('POST', '/v1/sessions', undefined, { username: 'juniper', password: 'first quiet password', deviceName: 'Safari on iPhone' })).json();
    clock.advance(60_000);
    const tablet = (await call('POST', '/v1/sessions', undefined, { username: 'JUNIPER', password: 'first quiet password', deviceName: 'Chrome on Android' })).json();
    expect(phone.accountId).toBe(laptop.accountId);

    // 4. The phone lists the devices and signs the tablet out.
    const list = (await call('GET', '/v1/devices', phone.token)).json().devices;
    expect(list.map((d: { name: string }) => d.name)).toEqual(['Firefox on Linux', 'Safari on iPhone', 'Chrome on Android']);
    expect((await call('DELETE', `/v1/devices/${tablet.deviceId}`, phone.token)).statusCode).toBe(204);
    expect((await call('GET', '/v1/me', tablet.token)).statusCode).toBe(401);

    // 5. The phone changes the password (it signed in today): the laptop is signed out.
    expect((await call('PUT', '/v1/me/password', phone.token, { current: 'first quiet password', next: 'second quiet password' })).json()).toEqual({ signedOut: 1 });
    expect((await call('GET', '/v1/me', laptop.token)).json().error).toBe('unknown_device');

    // 6. Later the password is forgotten: the garden key opens the garden on the laptop again.
    clock.advance(30 * DAY);
    const back = await call('POST', '/v1/sessions/recover', undefined, {
      username: 'juniper',
      gardenKey: claimed.gardenKey,
      newPassword: 'third quiet password',
      deviceName: 'Firefox on Linux',
    });
    expect(back.statusCode).toBe(201);
    const laptop2 = back.json();
    expect((await call('GET', '/v1/me', phone.token)).statusCode).toBe(401);

    // 7. The account saves its garden, then is deleted with the new key: every token stops and no row is left.
    const saved = await app.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(laptop2.token), 'if-match': '*' }, payload: { schemaVersion: 5, doc: createDefaultState(clock.now()) } });
    expect(saved.statusCode).toBe(200);
    expect((await rowsMentioning(laptop.accountId)).some((r) => r.startsWith('gardens: '))).toBe(true);
    expect((await call('DELETE', '/v1/me', laptop2.token, { gardenKey: laptop2.gardenKey })).statusCode).toBe(204);
    for (const token of [laptop.token, phone.token, tablet.token, laptop2.token]) expect((await call('GET', '/v1/me', token)).json().error).toBe('unknown_device');
    expect((await call('POST', '/v1/sessions', undefined, { username: 'juniper', password: 'third quiet password', deviceName: 'x' })).statusCode).toBe(401);
    expect(await rowsMentioning(laptop.accountId)).toEqual([]);
    for (const d of [laptop, phone, tablet, laptop2]) expect(await rowsMentioning(d.deviceId)).toEqual([]);

    // 8. The name is free again.
    const again = await newAccount(app);
    expect((await call('POST', '/v1/accounts/claim', again.token, { username: 'juniper', password: 'a brand new start' })).statusCode).toBe(200);
    await app.close();
  });
});

describe('deleting an account with friends', () => {
  it('removes its friendships, requests, invites, blocks both ways, reports about it and its name everywhere; keeps the reports it made, without its id', async () => {
    const { app } = await authApp(db, 'friends-delete');
    const kit = friendsKit(app, 'del');
    const j = await kit.person('Juniperleaf');
    const [fern, asked, asker, pest, blocker, reporter] = [await kit.person('Fern'), await kit.person(), await kit.person(), await kit.person(), await kit.person(), await kit.person()];
    await befriend(j, fern);
    await befriend(j, blocker);
    await befriend(j, reporter);
    await request(j, asked);
    await request(asker, j);
    await request(pest, j);
    await j.call('POST', '/v1/friends/invites');
    await j.call('POST', '/v1/friends/blocks', { accountId: pest.accountId });
    await blocker.call('POST', '/v1/friends/blocks', { accountId: j.accountId });
    await reporter.call('POST', '/v1/friends/reports', { accountId: j.accountId });
    await j.call('POST', '/v1/friends/reports', { accountId: fern.accountId });
    const tables = (await rowsMentioning(j.accountId)).map((r) => r.split(':')[0]);
    expect(new Set(tables)).toEqual(new Set(['accounts', 'devices', 'friendships', 'friend_requests', 'invites', 'blocks', 'reports']));

    expect((await j.call('DELETE', '/v1/me', { password: PW })).statusCode).toBe(204);
    expect(await rowsMentioning(j.accountId)).toEqual([]);
    expect(await rowsMentioning('Juniperleaf')).toEqual([]);
    const kept = await db.query('SELECT reporter_id, reported_id, reported_name FROM reports WHERE reported_id = $1', [fern.accountId]);
    expect(kept.rows).toEqual([{ reporter_id: null, reported_id: fern.accountId, reported_name: 'Fern' }]);
    for (const p of [fern, asked, asker, pest, blocker, reporter]) {
      const view = (await p.call('GET', '/v1/friends')).json();
      expect([view.friends, view.incoming, view.outgoing, view.blocked]).toEqual([[], [], [], []]);
    }
    const counts = await db.query<{ friend_count: number; outgoing_count: number }>('SELECT friend_count, outgoing_count FROM accounts WHERE id = ANY($1::uuid[])', [
      [fern, asker, blocker, reporter].map((p) => p.accountId),
    ]);
    expect(counts.rows).toEqual(Array(4).fill({ friend_count: 0, outgoing_count: 0 }));
    await app.close();
  }, 60_000);
});

describe('logs', () => {
  it('never carry passwords, garden keys, tokens, bodies, headers or addresses', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const clock = fakeClock();
    const app = buildApp({ db, config: testConfig({ LOG_LEVEL: 'trace' }), logStream: stream, auth: { now: clock.now, randomBytes: seededRandom('logs'), cost: TEST_COST } });
    app.get('/boom/sql', () => {
      throw Object.assign(new Error('duplicate key'), { params: ['param secret value'], detail: 'Key (x)=(detail secret value)', where: 'JSON data, line 1: where secret value' });
    });
    await app.ready();
    const secrets: string[] = ['param secret value', 'detail secret value', 'where secret value', 'log secret password', 'log second password', 'log third password', 'broken body password'];
    const d = await namedAccount(app, 'logged', 'log secret password');
    secrets.push(d.token, d.gardenKey);
    const s = (await app.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'logged', password: 'log secret password', deviceName: 'Phone' } })).json();
    secrets.push(s.token);
    await app.inject({ method: 'PUT', url: '/v1/me/password', headers: bearer(s.token), payload: { current: 'log secret password', next: 'log second password' } });
    const r = (await app.inject({ method: 'POST', url: '/v1/sessions/recover', payload: { username: 'logged', gardenKey: d.gardenKey, newPassword: 'log third password', deviceName: 'Laptop' } })).json();
    secrets.push(r.token, r.gardenKey);
    await app.inject({ method: 'POST', url: '/v1/sessions', headers: { 'content-type': 'application/json' }, payload: '{"username":"logged","password":"broken body password' });
    await app.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'logged', password: 'log secret password', deviceName: 'x'.repeat(9000) } });
    await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(r.token) });
    expect((await app.inject({ method: 'GET', url: '/boom/sql' })).statusCode).toBe(500);
    await app.inject({ method: 'DELETE', url: '/v1/me', headers: bearer(r.token), payload: { password: 'log third password' } });
    await app.close();
    const log = lines.join('');
    expect(lines.length).toBeGreaterThan(10);
    expect(log).toContain('"url":"/v1/sessions/recover"');
    expect(log).toContain('duplicate key');
    for (const secret of secrets) expect(log).not.toContain(secret);
    for (const word of ['authorization', 'remoteAddress', 'Bearer', 'gardenKey', 'newPassword']) expect(log).not.toContain(word);
  });
});

describe('idle unnamed accounts', () => {
  it('removes only unnamed accounts not seen for 13 calendar months', async () => {
    const { app, clock } = await authApp(db, 'idle');
    const start = Date.UTC(2025, 0, 15, 12);
    clock.set(start);
    const idle = await newAccount(app);
    const named = await namedAccount(app, 'sleepy.named', 'dozing in the shade');
    const touched = await newAccount(app);
    clock.set(Date.UTC(2025, 6, 1));
    await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(touched.token) });
    clock.set(Date.UTC(2025, 11, 1));
    const recent = await newAccount(app);
    await app.close();

    const exactly13 = Date.UTC(2026, 1, 15, 12);
    expect(await deleteIdleUnnamedAccounts(db, exactly13)).toBe(0);
    expect(await deleteIdleUnnamedAccounts(db, exactly13 + 1, 1)).toBe(1);
    const left = (await db.query<{ id: string }>('SELECT id FROM accounts WHERE id = ANY($1::uuid[])', [[idle.accountId, named.accountId, touched.accountId, recent.accountId]])).rows;
    expect(left.map((r) => r.id).sort()).toEqual([named.accountId, touched.accountId, recent.accountId].sort());
    expect(await rowsMentioning(idle.accountId)).toEqual([]);
    expect(await deleteIdleUnnamedAccounts(db, Date.UTC(2030, 0, 1), 1)).toBe(2);
    expect((await db.query('SELECT 1 FROM accounts WHERE id = $1', [named.accountId])).rows).toHaveLength(1);
  });
});

describe('the upkeep', () => {
  it('signs out devices of named accounts after 13 months, and drops ended invites and windows', async () => {
    const { app, clock } = await authApp(db, 'upkeep');
    clock.set(Date.UTC(2025, 0, 15, 12));
    const d = await namedAccount(app, 'upkeep.named', 'dozing in the shade');
    clock.set(Date.UTC(2025, 11, 1));
    const phone = (await app.inject({ method: 'POST', url: '/v1/sessions', payload: { username: 'upkeep.named', password: 'dozing in the shade', deviceName: 'Phone' } })).json();
    await app.inject({ method: 'PATCH', url: '/v1/friends/me', headers: bearer(phone.token), payload: { displayName: 'Una' } });
    expect((await app.inject({ method: 'POST', url: '/v1/friends/invites', headers: bearer(phone.token) })).statusCode).toBe(201);
    const later = Date.UTC(2026, 1, 16);
    const deleted = await runUpkeep(db, later);
    expect(deleted.invites).toBe(1);
    expect(deleted.devices).toBeGreaterThanOrEqual(1);
    clock.set(later);
    expect((await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(d.token) })).json().error).toBe('unknown_device');
    expect((await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(phone.token) })).statusCode).toBe(200);
    expect((await db.query('SELECT 1 FROM rate_windows WHERE reset_at <= $1', [new Date(later).toISOString()])).rows).toEqual([]);
    expect(await runUpkeep(db, later)).toEqual({ accounts: 0, devices: 0, invites: 0, windows: 0 });
    await app.close();
  });
});

describe('configuration', () => {
  it('refuses a cost below the OWASP floor in production', () => {
    const config = testConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://u@db/app', ALLOWED_ORIGINS: 'https://a.github.io' });
    expect(() => buildApp({ db, config, auth: { cost: TEST_COST } })).toThrow('OWASP floor');
    expect(() => buildApp({ db, config })).not.toThrow();
  });

  it('counts per-address limits by the socket address unless a proxy is trusted', async () => {
    const rules = { createAccount: { limit: 1, windowMs: 3_600_000 } };
    const post = (a: FastifyInstance, forwarded: string) =>
      a.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'x' }, remoteAddress: '10.0.0.1', headers: { 'x-forwarded-for': forwarded } });
    const { app: direct } = await authApp(db, 'direct', { rules });
    expect((await post(direct, '1.1.1.1')).statusCode).toBe(201);
    expect((await post(direct, '2.2.2.2')).statusCode).toBe(429);
    await direct.close();
    const { app: proxied } = await authApp(db, 'proxied', { rules, env: { TRUST_PROXY: '1' } });
    expect((await post(proxied, '1.1.1.1')).statusCode).toBe(201);
    expect((await post(proxied, '2.2.2.2')).statusCode).toBe(201);
    expect((await post(proxied, '9.9.9.9, 1.1.1.1')).statusCode).toBe(429);
    await proxied.close();
  });
});
