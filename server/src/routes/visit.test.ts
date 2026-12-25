import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fixture from '../../../src/core/fixtures/garden-v4-export.json';
import { createDefaultState, STATE_VERSION, type GardenState, type PlantInstance } from '../../../src/core/state.ts';
import { readSnapshot, visitSnapshot, visitSummary, type VisitSnapshot } from '../../../src/core/visit.ts';
import { makePlant, makePressed, makeSession, T0 } from '../../../src/core/testing.ts';
import { authApp, bearer } from '../auth/test-app.ts';
import type { Db } from '../db.ts';
import { gardenSnapshot, SEEDS_ARE_RANDOM_FROM } from '../garden-snapshot.ts';
import { openTestDb } from '../test/helpers.ts';
import { befriend, friendsKit, list, type Person } from './friends-kit.ts';

const NO_ID = '00000000-0000-4000-8000-000000000000';

let db: Db;
let app: FastifyInstance;
let kit: ReturnType<typeof friendsKit>;

beforeAll(async () => {
  db = await openTestDb();
  ({ app } = await authApp(db, 'visit'));
  kit = friendsKit(app, 'visit');
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

const plants = (n: number): PlantInstance[] => Array.from({ length: n }, (_, i) => makePlant({ id: `p${i}`, slotId: `meadow-${i}`, sceneryId: i === 0 ? 'waterfall' : 'oasis', taskName: `Secret task ${i}` }));
const garden = (n: number): GardenState => ({ ...createDefaultState(T0), plants: plants(n) });
const save = async (p: Person, ifMatch: string, doc: unknown): Promise<void> => {
  const res = await app.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(p.token), 'if-match': ifMatch }, payload: { schemaVersion: STATE_VERSION, doc }, remoteAddress: p.addr });
  if (res.statusCode !== 200) throw new Error(`save: ${res.statusCode} ${res.body}`);
};
const visit = (from: Person, id: string) => from.call('GET', `/v1/friends/${id}/garden`);
const storedSnapshot = async (p: Person): Promise<unknown> => (await db.query<{ snapshot: unknown }>('SELECT snapshot FROM gardens WHERE account_id = $1', [p.accountId])).rows[0]?.snapshot;
const saltOf = async (p: Person): Promise<string> => (await db.query<{ visit_salt: string }>('SELECT visit_salt FROM gardens WHERE account_id = $1', [p.accountId])).rows[0]!.visit_salt;
/** What a visitor of `p` gets when `p` has `garden(n)`. */
const shown = async (p: Person, n: number) => gardenSnapshot(garden(n), await saltOf(p));
const card = async (viewer: Person, owner: Person): Promise<unknown> => (await list(viewer)).friends.find((f: { id: string }) => f.id === owner.accountId)?.garden;
const isResting = (res: LightMyRequestResponse) => expect([res.statusCode, res.json()]).toEqual([403, { error: 'resting', message: expect.any(String) }]);

/** Two garden friends; `a` is the one who visits `b`. */
async function friends(): Promise<{ a: Person; b: Person }> {
  const a = await kit.person('Aki');
  const b = await kit.person('Bea');
  await befriend(a, b);
  return { a, b };
}

describe('visiting a friend', () => {
  it('serves the snapshot and the display name, follows each save, and says the same on the card', async () => {
    const { a, b } = await friends();
    await save(b, '*', garden(3));
    const res = await visit(a, b.accountId);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({ displayName: 'Bea', snapshot: await shown(b, 3) });
    expect(readSnapshot(res.json().snapshot)).toEqual(await shown(b, 3));
    expect(await card(a, b)).toEqual({ gardens: 2, plants: 3, mostPlanted: 'oasis' });
    await save(b, '1', garden(5));
    expect((await visit(a, b.accountId)).json().snapshot).toEqual(await shown(b, 5));
    expect(await card(a, b)).toEqual({ gardens: 2, plants: 5, mostPlanted: 'oasis' });
  });

  it('sends nothing of the document but the snapshot', async () => {
    const { a, b } = await friends();
    const doc: GardenState = {
      ...garden(2),
      createdAt: 1_111_111_111_111,
      pressed: [makePressed({ taskName: 'Secret pressed', speciesId: 'secret-pressed' })],
      session: makeSession({ taskName: 'Secret session', slotId: 'secret-slot' }),
      faunaSeen: ['secret-creature'],
      tips: { 'secret-tip': 'seen' },
    };
    await save(b, '*', doc);
    for (const res of [await visit(a, b.accountId), await a.call('GET', '/v1/friends')]) {
      expect(res.statusCode).toBe(200);
      expect(res.body.toLowerCase()).not.toContain('secret');
      for (const text of [String(T0), '1111111111111', b.username, b.deviceId, b.code!, 'revision', 'updatedAt']) expect(res.body, text).not.toContain(text);
    }
  });

  it('shows an open garden that was never saved as empty', async () => {
    const { a, b } = await friends();
    expect((await visit(a, b.accountId)).json()).toEqual({ displayName: 'Bea', snapshot: { v: 1, gardens: [] } });
    expect(await card(a, b)).toEqual({ gardens: 0, plants: 0, mostPlanted: null });
  });

  it('hides a name the visitor reported, not the garden', async () => {
    const { a, b } = await friends();
    await save(b, '*', garden(1));
    await a.call('POST', '/v1/friends/reports', { accountId: b.accountId });
    expect((await visit(a, b.accountId)).json()).toMatchObject({ displayName: null, snapshot: { gardens: [{ sceneryId: 'waterfall' }] } });
  });
});

describe('seeds that came from a clock (ADR 0422)', () => {
  const seeds = async (from: Person, owner: Person): Promise<number[]> =>
    ((await visit(from, owner.accountId)).json().snapshot as VisitSnapshot).gardens.flatMap((g) => g.plants.map((p) => p.seed));

  it('are never sent; the visitor gets others, the same on every visit and after every save', async () => {
    const { a, b } = await friends();
    const own = garden(3).plants.map((p) => p.seed);
    await save(b, '*', garden(3));
    const first = await seeds(a, b);
    for (const s of first) {
      expect(own).not.toContain(s);
      expect(Number.isInteger(s) && s >= 0 && s < 2 ** 32).toBe(true);
    }
    await save(b, '1', { ...garden(3), createdAt: T0 + 1 });
    expect(await seeds(a, b)).toEqual(first);
    expect(((await b.call('GET', '/v1/garden')).json().doc as GardenState).plants.map((p) => p.seed)).toEqual(own);
  });

  it('cannot be worked out from another garden: each has a secret salt that no answer carries', async () => {
    const { a, b } = await friends();
    const c = await kit.person('Cleo');
    await befriend(a, c);
    await save(b, '*', garden(3));
    await save(c, '*', garden(3));
    expect(await seeds(a, b)).not.toEqual(await seeds(a, c));
    const salt = await saltOf(b);
    for (const url of ['/v1/garden', '/v1/friends', '/v1/me/export']) expect((await b.call('GET', url)).body, url).not.toContain(salt);
    expect((await visit(a, b.accountId)).body).not.toContain(salt);
  });

  it('are left alone in plants from after the change, which look the same to a friend', () => {
    const later = garden(2);
    later.plants = later.plants.map((p) => ({ ...p, plantedAt: SEEDS_ARE_RANDOM_FROM }));
    expect(gardenSnapshot(later, 'salt')).toEqual(visitSnapshot(later));
  });
});

describe('a garden that is not open', () => {
  it('needs a device and a named account', async () => {
    const { b } = await friends();
    expect((await app.inject({ method: 'GET', url: `/v1/friends/${b.accountId}/garden` })).statusCode).toBe(401);
    const res = await visit(await kit.unnamed(), b.accountId);
    expect([res.statusCode, res.json().error]).toEqual([409, 'not_named']);
  });

  it('gives one identical answer for only me, a stranger, a block either way, a removal, a waiting request, oneself, and ids that exist nowhere', async () => {
    const a = await kit.person('Aki');
    const people: Record<string, Person> = {};
    for (const name of ['private', 'stranger', 'blockedMe', 'iBlocked', 'removed', 'asked', 'deleted']) {
      people[name] = await kit.person('Someone');
      await save(people[name], '*', garden(2));
    }
    const p = people as Record<'private' | 'stranger' | 'blockedMe' | 'iBlocked' | 'removed' | 'asked' | 'deleted', Person>;
    for (const f of [p.private, p.blockedMe, p.iBlocked, p.removed, p.deleted]) await befriend(a, f);
    await p.private.call('PATCH', '/v1/friends/me', { visibility: 'private' });
    await p.blockedMe.call('POST', '/v1/friends/blocks', { accountId: a.accountId });
    await a.call('POST', '/v1/friends/blocks', { accountId: p.iBlocked.accountId });
    await a.call('DELETE', `/v1/friends/${p.removed.accountId}`);
    await p.asked.call('POST', '/v1/friends/requests', { code: a.code });
    expect((await app.inject({ method: 'DELETE', url: '/v1/me', headers: bearer(p.deleted.token), payload: { password: 'quiet moss under stones' }, remoteAddress: p.deleted.addr })).statusCode).toBe(204);

    const answers = new Map<string, string>();
    for (const [name, id] of [...Object.entries(people).map(([n, x]) => [n, x.accountId] as const), ['self', a.accountId], ['unknown', NO_ID], ['malformed', 'not-an-id'], ['upper', p.stranger.accountId.toUpperCase()]] as const) {
      const res = await visit(a, id);
      isResting(res);
      const { date: _, ...headers } = res.headers;
      answers.set(name, JSON.stringify([res.statusCode, headers, res.body]));
    }
    expect(new Set(answers.values()).size, JSON.stringify([...answers])).toBe(1);
  }, 60_000);

  it('closes and opens with the setting: the card rests, the friendship and the name stay', async () => {
    const { a, b } = await friends();
    await save(b, '*', garden(3));
    await b.call('PATCH', '/v1/friends/me', { visibility: 'private' });
    isResting(await visit(a, b.accountId));
    expect((await list(a)).friends).toEqual([{ id: b.accountId, displayName: 'Bea', since: expect.any(String), garden: null }]);
    expect((await visit(b, a.accountId)).statusCode).toBe(200);
    await b.call('PATCH', '/v1/friends/me', { visibility: 'friends' });
    expect((await visit(a, b.accountId)).statusCode).toBe(200);
  });
});

describe('gardens saved before snapshots', () => {
  const insertOld = (p: Person, schemaVersion: number, doc: unknown, snapshot: unknown = null) =>
    db.query('INSERT INTO gardens (account_id, revision, schema_version, doc, snapshot, size_bytes, updated_at) VALUES ($1, 4, $2, $3::jsonb, $4::jsonb, 10, now())', [
      p.accountId,
      schemaVersion,
      JSON.stringify(doc),
      snapshot === null ? null : JSON.stringify(snapshot),
    ]);

  it('derives the snapshot once, on the first visit or list, and stores it without touching the revision', async () => {
    for (const first of [(a: Person, b: Person) => visit(a, b.accountId), (a: Person) => list(a)]) {
      const { a, b } = await friends();
      await insertOld(b, 5, garden(3));
      expect(await storedSnapshot(b)).toBeNull();
      await first(a, b);
      expect(await storedSnapshot(b)).toEqual(await shown(b, 3));
      expect((await db.query('SELECT revision FROM gardens WHERE account_id = $1', [b.accountId])).rows).toEqual([{ revision: 4 }]);
      expect((await visit(a, b.accountId)).json().snapshot).toEqual(await shown(b, 3));
    }
  });

  it('migrates an older document first, and derives again over an older kind of snapshot', async () => {
    const { a, b } = await friends();
    await insertOld(b, 4, fixture.state, { v: 0, gardens: [] });
    const { snapshot } = (await visit(a, b.accountId)).json();
    expect(visitSummary(snapshot).plants).toBe(fixture.state.plants.length);
    expect(snapshot.gardens.length).toBeGreaterThan(0);
    expect(await storedSnapshot(b)).toEqual(snapshot);
  });

  it('does not derive for a visitor it refuses, and shows a document it cannot read as empty', async () => {
    const { a, b } = await friends();
    await insertOld(b, 5, { version: 5, plants: 'broken' });
    isResting(await visit(await kit.person('Stranger'), b.accountId));
    expect((await visit(a, b.accountId)).json().snapshot).toEqual({ v: 1, gardens: [] });
    expect(await storedSnapshot(b)).toBeNull();
  });
});

describe('the bytes a visit sends out', () => {
  it('count against the visitor, for a visit and for the friends list, and a garden that rests costs nothing', async () => {
    const { app: tight } = await authApp(db, 'visit-bytes', { rules: { trafficPerAccountHour: { limit: 9000, windowMs: 3_600_000 } } });
    const own = friendsKit(tight, 'vbytes');
    const [a, b] = [await own.person('Aki'), await own.person('Bea')];
    await befriend(a, b);
    const doc = garden(30);
    expect((await tight.inject({ method: 'PUT', url: '/v1/garden', headers: { ...bearer(b.token), 'if-match': '*' }, payload: { schemaVersion: STATE_VERSION, doc }, remoteAddress: b.addr })).statusCode).toBe(200);
    for (let i = 0; i < 30; i++) isResting(await visit(b, NO_ID));
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) seen.push((await visit(a, b.accountId)).statusCode);
    expect(seen[0]).toBe(200);
    expect(seen.at(-1)).toBe(429);
    for (let i = 0; i < 6 && seen.at(-1) !== 200; i++) seen.push((await a.call('GET', '/v1/friends')).statusCode);
    expect(seen.at(-1)).toBe(429);
    expect((await list(b)).friends).toHaveLength(1);
    await tight.close();
  });
});
