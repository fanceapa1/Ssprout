import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authApp, bearer } from '../../server/src/auth/test-app';
import { friendsKit, list, type Person } from '../../server/src/routes/friends-kit';
import type { Db } from '../../server/src/db';
import { openTestDb } from '../../server/src/test/helpers';
import fixture from '../core/fixtures/garden-v4-export.json';
import { parseGarden } from '../core/persistence';
import { API_ERROR_CODES, READERS, isApiErrorCode, readDeviceList, readErrorBody } from './wire';

const SERVER = join(import.meta.dirname, '../../server/src');

function serverSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'test' ? [] : serverSources(path);
    return e.name.endsWith('.ts') && !e.name.includes('.test.') ? [readFileSync(path, 'utf8')] : [];
  });
}

describe('error codes', () => {
  const sources = serverSources(SERVER).join('\n');
  const used = new Set([
    ...[...sources.matchAll(/ApiError\(\s*\d+,\s*'([a-z_]+)'/g)].map((m) => m[1]),
    ...[...sources.matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1]),
    ...[...sources.matchAll(/^\s+\d+: '([a-z_]+)',$/gm)].map((m) => m[1]),
  ]);

  it('the client knows every code the server can send', () => {
    expect([...used].filter((c) => !isApiErrorCode(c))).toEqual([]);
  });

  it('the client lists no code the server never sends', () => {
    expect(API_ERROR_CODES.filter((c) => !used.has(c))).toEqual([]);
  });

  it('reads an error body only when it has a string code', () => {
    expect(readErrorBody({ error: 'bad_request', message: 'x' })).toEqual({ code: 'bad_request', message: 'x' });
    expect(readErrorBody({ error: 5 })).toBeNull();
    expect(readErrorBody('x')).toBeNull();
  });
});

describe('answer shapes, against the real server', () => {
  let db: Db;
  let app: FastifyInstance;
  beforeAll(async () => {
    db = await openTestDb();
    ({ app } = await authApp(db, 'wire'));
  }, 60_000);
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  const keys = (v: unknown): string[] => Object.keys(v as object).sort();
  const same = (reader: keyof typeof READERS): string[] => [...READERS[reader].keys].sort();

  it('every reader reads, and names exactly the keys, of the answer it is for', async () => {
    const parsed = parseGarden(JSON.stringify(fixture.state), { now: Date.UTC(2026, 11, 8) });
    if (!parsed.ok) throw new Error('fixture does not parse');
    const send = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string | null, payload?: unknown, headers: Record<string, string> = {}) => {
      const res = await app.inject({ method, url, headers: { ...(token ? bearer(token) : {}), ...headers }, ...(payload === undefined ? {} : { payload: payload as object }) });
      return res.statusCode === 204 ? undefined : res.json();
    };

    const created = await send('POST', '/v1/accounts', null, { deviceName: 'Chrome on Mac' });
    expect(keys(created)).toEqual(same('created'));
    expect(READERS.created.read(created)).not.toBeNull();

    const me = await send('GET', '/v1/me', created.token);
    expect(keys(me)).toEqual(same('me'));
    expect(READERS.me.read(me)).not.toBeNull();

    const claimed = await send('POST', '/v1/accounts/claim', created.token, { username: 'wire.shapes', password: 'three quiet cranes' });
    expect(keys(claimed)).toEqual(same('claimed'));
    expect(READERS.claimed.read(claimed)).not.toBeNull();

    const named = await send('GET', '/v1/me', created.token);
    expect(READERS.me.read(named)).toMatchObject({ named: true, username: 'wire.shapes' });

    const signedIn = await send('POST', '/v1/sessions', null, { username: 'wire.shapes', password: 'three quiet cranes', deviceName: 'Firefox on Linux' });
    expect(keys(signedIn)).toEqual(same('signedIn'));
    expect(READERS.signedIn.read(signedIn)).not.toBeNull();

    const recovered = await send('POST', '/v1/sessions/recover', null, {
      username: 'wire.shapes',
      gardenKey: claimed.gardenKey,
      newPassword: 'five loud herons',
      deviceName: 'Safari on iPad',
    });
    expect(keys(recovered)).toEqual(same('recovered'));
    expect(READERS.recovered.read(recovered)).not.toBeNull();

    const list = await send('GET', '/v1/devices', recovered.token);
    expect(keys(list)).toEqual(['devices']);
    expect(keys(list.devices[0])).toEqual(same('device'));
    expect(readDeviceList(list)).toHaveLength(1);

    const key = await send('POST', '/v1/me/garden-key', recovered.token, { password: 'five loud herons' });
    expect(keys(key)).toEqual(same('newKey'));
    expect(READERS.newKey.read(key)).not.toBeNull();

    const others = await send('DELETE', '/v1/devices/others', recovered.token);
    expect(keys(others)).toEqual(same('count'));
    expect(READERS.count.read(others)).not.toBeNull();

    const saved = await send('PUT', '/v1/garden', recovered.token, { schemaVersion: 5, doc: parsed.value.state }, { 'if-match': '*' });
    expect(keys(saved)).toEqual(same('saved'));
    expect(READERS.saved.read(saved)).not.toBeNull();

    const garden = await send('GET', '/v1/garden', recovered.token);
    expect(keys(garden)).toEqual(same('garden'));
    expect(READERS.garden.read(garden)).not.toBeNull();

    const lost = await send('PUT', '/v1/garden', recovered.token, { schemaVersion: 5, doc: parsed.value.state }, { 'if-match': '*' });
    expect(keys(lost)).toEqual(['error', 'message', ...same('conflict')].sort());
    expect(READERS.conflict.read(lost)).not.toBeNull();

    const invalid = await send('PUT', '/v1/garden', recovered.token, { schemaVersion: 5, doc: { ...parsed.value.state, version: 4 } }, { 'if-match': '1' });
    expect(keys(invalid)).toEqual(['error', 'message', ...same('problem')].sort());
    expect(READERS.problem.read(invalid)).not.toBeNull();
  }, 60_000);

  it('the friends readers name exactly the keys of the friends answers', async () => {
    const { person } = friendsKit(app, 'wirefriends');
    const [a, b, c] = [await person('Mika'), await person('Noor'), await person('Sol')];
    const reads = (reader: keyof typeof READERS, value: unknown): void => {
      expect(keys(value), reader).toEqual(same(reader));
      expect(READERS[reader].read(value), reader).not.toBeNull();
    };
    const json = async (p: Person, method: 'POST' | 'PATCH', url: string, payload?: object) => (await p.call(method, url, payload)).json();

    reads('profile', await json(a, 'PATCH', '/v1/friends/me', { visibility: 'private' }));
    const asked = await json(a, 'POST', '/v1/friends/requests', { code: b.code });
    reads('requested', asked);
    reads('sentRequest', asked.request);
    reads('befriended', await json(b, 'POST', '/v1/friends/requests', { code: a.code }));
    const invite = await json(a, 'POST', '/v1/friends/invites');
    reads('newInvite', invite);
    reads('friendAnswer', await json(c, 'POST', '/v1/friends/invites/accept', { token: invite.token }));

    await json(a, 'POST', '/v1/friends/invites');
    const d = await person('Ori');
    await d.call('POST', '/v1/friends/requests', { code: a.code });
    await a.call('POST', '/v1/friends/requests', { code: (await person('Ren')).code });
    await a.call('POST', '/v1/friends/blocks', { accountId: c.accountId });

    const all = await list(a);
    reads('friendList', all);
    reads('profile', all.me);
    reads('friend', all.friends[0]);
    reads('gardenSummary', all.friends[0].garden);
    reads('incoming', all.incoming[0]);
    reads('sentRequest', all.outgoing[0]);
    reads('invite', all.invites[0]);
    reads('blockedPerson', all.blocked[0]);
  }, 60_000);
});
