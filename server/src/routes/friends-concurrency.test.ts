import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authApp } from '../auth/test-app.ts';
import type { Db } from '../db.ts';
import { openTestDb } from '../test/helpers.ts';
import { friendsKit, list, request, seedAccounts, seedFriends, type Person } from './friends-kit.ts';

const ROUNDS = 6;

let db: Db;
let app: FastifyInstance;
let kit: ReturnType<typeof friendsKit>;

beforeAll(async () => {
  db = await openTestDb();
  ({ app } = await authApp(db, 'friends-race'));
  kit = friendsKit(app, 'race');
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

/** Rows between the two, as the database holds them. */
async function between(x: Person, y: Person) {
  const [a, b] = x.accountId < y.accountId ? [x.accountId, y.accountId] : [y.accountId, x.accountId];
  const friendships = (await db.query('SELECT 1 FROM friendships WHERE a_id = $1 AND b_id = $2', [a, b])).rows.length;
  const requests = (await db.query('SELECT 1 FROM friend_requests WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', [a, b])).rows.length;
  const blocks = (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [a, b])).rows.length;
  return { friendships, requests, blocks };
}

/** The stored counters agree with the rows they count. */
async function countersHold(): Promise<void> {
  const { rows } = await db.query(
    `SELECT a.id FROM accounts a
      WHERE a.friend_count <> (SELECT count(*) FROM friendships f WHERE f.a_id = a.id OR f.b_id = a.id)
         OR a.outgoing_count <> (SELECT count(*) FROM friend_requests q WHERE q.from_id = a.id)
         OR a.invite_count <> (SELECT count(*) FROM invites i WHERE i.account_id = a.id)`,
  );
  expect(rows).toEqual([]);
}

const statuses = (results: Array<{ statusCode: number }>) => results.map((r) => r.statusCode).sort();

describe('races resolve to one consistent outcome', () => {
  it('two people asking each other at once end as friends exactly once', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const a = await kit.person('Aki');
      const b = await kit.person('Bea');
      const [ab, ba] = await Promise.all([request(a, b), request(b, a)]);
      expect(statuses([ab, ba])).toEqual([201, 201]);
      expect([ab.json().status, ba.json().status].sort()).toEqual(['friends', 'requested']);
      expect(await between(a, b)).toEqual({ friendships: 1, requests: 0, blocks: 0 });
      expect((await list(a)).friends).toHaveLength(1);
      expect((await list(b)).friends).toHaveLength(1);
    }
    await countersHold();
  }, 60_000);

  it('an acceptance racing a withdrawal: either friends or nothing, never both', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const a = await kit.person();
      const b = await kit.person();
      const id = (await request(a, b)).json().request.id;
      const go = () => b.call('POST', `/v1/friends/requests/${id}/accept`);
      const stop = () => a.call('DELETE', `/v1/friends/requests/${id}`);
      const [accept, cancel] = round % 2 ? await Promise.all([go(), stop()]) : (await Promise.all([stop(), go()])).reverse();
      const rows = await between(a, b);
      if (accept?.statusCode === 200) {
        expect(cancel?.statusCode).toBe(404);
        expect(rows).toEqual({ friendships: 1, requests: 0, blocks: 0 });
      } else {
        expect([accept?.statusCode, cancel?.statusCode]).toEqual([404, 204]);
        expect(rows).toEqual({ friendships: 0, requests: 0, blocks: 0 });
      }
    }
    await countersHold();
  }, 60_000);

  it('a block racing an acceptance: never friends across a block', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const a = await kit.person();
      const b = await kit.person();
      const b2 = await kit.secondDevice(b);
      const id = (await request(a, b)).json().request.id;
      const [accept, block] = await Promise.all([b.call('POST', `/v1/friends/requests/${id}/accept`), b2.call('POST', '/v1/friends/blocks', { accountId: a.accountId })]);
      expect(block.statusCode).toBe(204);
      expect([200, 404]).toContain(accept.statusCode);
      expect(await between(a, b)).toMatchObject({ friendships: 0, blocks: 1 });
      expect((await list(b)).friends).toEqual([]);
    }
    await countersHold();
  }, 60_000);

  it('two acceptances of one request (two devices): one friendship, one 404', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const a = await kit.person();
      const b = await kit.person();
      const b2 = await kit.secondDevice(b);
      const id = (await request(a, b)).json().request.id;
      const results = await Promise.all([b.call('POST', `/v1/friends/requests/${id}/accept`), b2.call('POST', `/v1/friends/requests/${id}/accept`)]);
      expect(statuses(results)).toEqual([200, 404]);
      expect(await between(a, b)).toEqual({ friendships: 1, requests: 0, blocks: 0 });
    }
    await countersHold();
  }, 60_000);

  it('one invite redeemed by two people at once: one friend, one 410', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const a = await kit.person();
      const c = await kit.person();
      const d = await kit.person();
      const { token } = (await a.call('POST', '/v1/friends/invites')).json();
      const results = await Promise.all([c.call('POST', '/v1/friends/invites/accept', { token }), d.call('POST', '/v1/friends/invites/accept', { token })]);
      expect(statuses(results)).toEqual([200, 410]);
      expect((await list(a)).friends).toHaveLength(1);
      expect((await db.query('SELECT 1 FROM invites WHERE account_id = $1', [a.accountId])).rows).toEqual([]);
    }
    await countersHold();
  }, 60_000);

  it('the 51st friend cannot slip in through two acceptances or two redemptions at once', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const hub = await kit.person('Hub');
      await seedFriends(db, hub.accountId, await seedAccounts(db, 49, `hub${round}`));
      const b = await kit.person();
      const c = await kit.person();
      const ids = [(await request(b, hub)).json().request.id, (await request(c, hub)).json().request.id];
      const accepts = await Promise.all(ids.map((id) => hub.call('POST', `/v1/friends/requests/${id}/accept`)));
      expect(statuses(accepts)).toEqual([200, 422]);
      expect(accepts.find((r) => r.statusCode === 422)?.json().error).toBe('friend_limit');
      expect((await list(hub)).friends).toHaveLength(50);
      const accepted = accepts[0]?.statusCode === 200 ? b : c;
      expect((await hub.call('DELETE', `/v1/friends/${accepted.accountId}`)).statusCode).toBe(204);
      const { token: t1 } = (await hub.call('POST', '/v1/friends/invites')).json();
      const { token: t2 } = (await hub.call('POST', '/v1/friends/invites')).json();
      const [d, e] = [await kit.person(), await kit.person()];
      const redeems = await Promise.all([d.call('POST', '/v1/friends/invites/accept', { token: t1 }), e.call('POST', '/v1/friends/invites/accept', { token: t2 })]);
      expect(statuses(redeems)).toEqual([200, 422]);
      expect((await list(hub)).friends).toHaveLength(50);
      expect((await list(hub)).invites).toHaveLength(1);
    }
    await countersHold();
  }, 60_000);

  it('the 21st outgoing request cannot slip in through two sends at once', async () => {
    for (let round = 0; round < 3; round++) {
      const a = await kit.person();
      const targets: Person[] = [];
      for (let i = 0; i < 21; i++) targets.push(await kit.person());
      for (let i = 0; i < 19; i++) await request(a, targets[i] as Person);
      const results = await Promise.all([request(a, targets[19] as Person), request(a, targets[20] as Person)]);
      expect(statuses(results)).toEqual([201, 422]);
      expect((await list(a)).outgoing).toHaveLength(20);
    }
    await countersHold();
  }, 60_000);

  it('a name change and a new code at once both land, and the code stays unique', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const a = await kit.person('Before');
      const a2 = await kit.secondDevice(a);
      const [renamed, recoded] = await Promise.all([a.call('PATCH', '/v1/friends/me', { displayName: 'After' }), a2.call('PATCH', '/v1/friends/me', { newFriendCode: true })]);
      expect(statuses([renamed, recoded])).toEqual([200, 200]);
      const me = (await list(a)).me;
      expect(me.displayName).toBe('After');
      expect(me.friendCode).toBe(recoded.json().friendCode);
    }
    const dupes = await db.query('SELECT friend_code FROM accounts WHERE friend_code IS NOT NULL GROUP BY friend_code HAVING count(*) > 1');
    expect(dupes.rows).toEqual([]);
  }, 60_000);
});
