import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authApp, bearer } from '../auth/test-app.ts';
import { seededRandom, type FakeClock } from '../auth/testing.ts';
import type { Db } from '../db.ts';
import { inviteTokenHash } from '../friends/codes.ts';
import { assignFriendCode, deleteExpiredInvites, friendTx } from '../friends/store.ts';
import { openTestDb } from '../test/helpers.ts';
import { FRIEND_CODE } from '../words.ts';
import { befriend, friendsKit, list, request, seedAccounts, seedFriends, type Person } from './friends-kit.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NO_PLANTS = { gardens: 0, plants: 0, mostPlanted: null };
const NO_ID = '00000000-0000-4000-8000-000000000000';

let db: Db;
let app: FastifyInstance;
let clock: FakeClock;
let kit: ReturnType<typeof friendsKit>;

beforeAll(async () => {
  db = await openTestDb();
  ({ app, clock } = await authApp(db, 'friends'));
  kit = friendsKit(app, 'fr');
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

const err = (res: { statusCode: number; json(): { error: string } }) => [res.statusCode, res.json().error];

describe('who may use friends', () => {
  it('answers 401 without a device and 409 not_named to an unnamed account, on every route', async () => {
    const u = await kit.unnamed();
    const routes: Array<['GET' | 'POST' | 'PATCH' | 'DELETE', string, object?]> = [
      ['GET', '/v1/friends'],
      ['GET', `/v1/friends/${NO_ID}/garden`],
      ['PATCH', '/v1/friends/me', { displayName: 'Mika' }],
      ['POST', '/v1/friends/requests', { code: 'plum-wren-moss-73' }],
      ['POST', `/v1/friends/requests/${NO_ID}/accept`],
      ['DELETE', `/v1/friends/requests/${NO_ID}`],
      ['POST', '/v1/friends/invites'],
      ['DELETE', `/v1/friends/invites/${NO_ID}`],
      ['POST', '/v1/friends/invites/accept', { token: 'a'.repeat(22) }],
      ['DELETE', `/v1/friends/${NO_ID}`],
      ['POST', '/v1/friends/blocks', { accountId: NO_ID }],
      ['DELETE', `/v1/friends/blocks/${NO_ID}`],
      ['POST', '/v1/friends/reports', { accountId: NO_ID }],
    ];
    for (const [method, url, payload] of routes) {
      expect(err(await u.call(method, url, payload)), `${method} ${url}`).toEqual([409, 'not_named']);
      expect((await app.inject({ method, url, ...(payload ? { payload } : {}) })).statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it('asks for a display name before any friend-making action', async () => {
    const p = await kit.person(null);
    const other = await kit.person();
    expect(err(await request(p, other))).toEqual([409, 'no_display_name']);
    expect(err(await p.call('POST', '/v1/friends/invites'))).toEqual([409, 'no_display_name']);
    expect(err(await p.call('POST', '/v1/friends/invites/accept', { token: 'a'.repeat(22) }))).toEqual([409, 'no_display_name']);
    expect(err(await p.call('PATCH', '/v1/friends/me', { newFriendCode: true }))).toEqual([409, 'no_display_name']);
    expect((await list(p)).me).toEqual({ displayName: null, friendCode: null, visibility: 'friends' });
  });
});

describe('PATCH /v1/friends/me', () => {
  it('sets the display name, gives a code from the word list with it, and keeps the code on a rename', async () => {
    const p = await kit.person(null);
    const res = await p.call('PATCH', '/v1/friends/me', { displayName: '  Mika   Rose ' });
    expect(res.statusCode).toBe(200);
    const me = res.json();
    expect(me).toEqual({ displayName: 'Mika Rose', friendCode: expect.stringMatching(FRIEND_CODE), visibility: 'friends' });
    const renamed = (await p.call('PATCH', '/v1/friends/me', { displayName: 'Mika' })).json();
    expect(renamed.friendCode).toBe(me.friendCode);
    expect(renamed.displayName).toBe('Mika');
  });

  it('answers 422 bad_display_name with the reason, and 400 to bad shapes', async () => {
    const p = await kit.person();
    for (const [name, words] of [
      ['', 'Choose'],
      ['x'.repeat(25), '24'],
      ['Mika​', 'letters'],
      ['123', 'one letter'],
      ['Mіka', 'one alphabet'],
      ['fuck', 'another'],
    ] as const) {
      const res = await p.call('PATCH', '/v1/friends/me', { displayName: name });
      if (name === '') {
        expect(res.statusCode).toBe(400);
        continue;
      }
      expect(err(res)).toEqual([422, 'bad_display_name']);
      expect(res.json().message).toContain(words);
    }
    expect((await p.call('PATCH', '/v1/friends/me', {})).statusCode).toBe(400);
    expect((await p.call('PATCH', '/v1/friends/me', { visibility: 'public' })).statusCode).toBe(400);
    expect((await p.call('PATCH', '/v1/friends/me', { displayName: 7 })).statusCode).toBe(400);
    expect((await p.call('PATCH', '/v1/friends/me', { username: 'x' })).statusCode).toBe(400);
    expect((await list(p)).me.displayName).toBe('Mika');
  });

  it('stores the visibility: friends by default, private ("only me") on request, never public', async () => {
    const p = await kit.person();
    expect((await list(p)).me.visibility).toBe('friends');
    expect((await p.call('PATCH', '/v1/friends/me', { visibility: 'private' })).json().visibility).toBe('private');
    expect((await db.query('SELECT visibility FROM accounts WHERE id = $1', [p.accountId])).rows[0]).toEqual({ visibility: 'private' });
    expect((await p.call('PATCH', '/v1/friends/me', { visibility: 'friends' })).json().visibility).toBe('friends');
  });

  it('replaces the code on request: the old one stops working at once, the new one works', async () => {
    const owner = await kit.person('Owner');
    const asker = await kit.person('Asker');
    const old = owner.code as string;
    const fresh = (await owner.call('PATCH', '/v1/friends/me', { newFriendCode: true })).json().friendCode;
    expect(fresh).toMatch(FRIEND_CODE);
    expect(fresh).not.toBe(old);
    expect(err(await asker.call('POST', '/v1/friends/requests', { code: old }))).toEqual([404, 'no_such_code']);
    expect((await asker.call('POST', '/v1/friends/requests', { code: fresh })).statusCode).toBe(201);
  });

  it('draws again when a fresh code is taken, and the database refuses a duplicate', async () => {
    const [x, y] = await seedAccounts(db, 2, 'dup');
    const taken = await assignFriendCode(db, x as string, seededRandom('dup'));
    const other = await assignFriendCode(db, y as string, seededRandom('dup'));
    expect(other).toMatch(FRIEND_CODE);
    expect(other).not.toBe(taken);
    await expect(db.query('UPDATE accounts SET friend_code = $2 WHERE id = $1', [y, taken])).rejects.toMatchObject({ code: '23505' });
    await expect(db.query("UPDATE accounts SET friend_code = 'Plum-wren-moss-73' WHERE id = $1", [y])).rejects.toMatchObject({ code: '23514' });
  });

  it('limits name changes and new codes to 10 an hour per account', async () => {
    const p = await kit.person();
    for (let i = 0; i < 9; i++) expect((await p.call('PATCH', '/v1/friends/me', i % 2 ? { newFriendCode: true } : { displayName: `Mika ${i}` })).statusCode).toBe(200);
    const res = await p.call('PATCH', '/v1/friends/me', { displayName: 'Again' });
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect((await p.call('PATCH', '/v1/friends/me', { visibility: 'private' })).statusCode).toBe(200);
    clock.advance(HOUR);
    expect((await p.call('PATCH', '/v1/friends/me', { displayName: 'Again' })).statusCode).toBe(200);
  });
});

describe('requests by code', () => {
  it('sends a request: the receiver sees only the name, the sender only that it waits', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bea');
    const sent = await request(a, b);
    expect(sent.statusCode).toBe(201);
    const { id, sentAt } = sent.json().request;
    expect(sent.json()).toEqual({ status: 'requested', request: { id, sentAt: new Date(clock.now()).toISOString() } });
    expect((await list(a)).outgoing).toEqual([{ id, sentAt }]);
    expect((await list(b)).incoming).toEqual([{ id, accountId: a.accountId, displayName: 'Aki', sentAt }]);
    expect(JSON.stringify(await list(a))).not.toContain('Bea');
    expect(JSON.stringify(await list(a))).not.toContain(b.accountId);
  });

  it('reads the code loosely: case, spaces, width', async () => {
    const a = await kit.person();
    const b = await kit.person();
    const loose = ` ${(b.code as string).toUpperCase().replace(/-/g, '  ')} `;
    expect((await a.call('POST', '/v1/friends/requests', { code: loose })).statusCode).toBe(201);
  });

  it('answers 404 no_such_code, 409 own_code, already_requested and already_friends', async () => {
    const a = await kit.person();
    const b = await kit.person();
    const c = await kit.person();
    expect(err(await a.call('POST', '/v1/friends/requests', { code: 'plum-wren-moss-7' }))).toEqual([404, 'no_such_code']);
    expect(err(await a.call('POST', '/v1/friends/requests', { code: 'zzzz-wren-moss-73' }))).toEqual([404, 'no_such_code']);
    expect(err(await request(a, a))).toEqual([409, 'own_code']);
    await request(a, b);
    expect(err(await request(a, b))).toEqual([409, 'already_requested']);
    await befriend(a, c);
    expect(err(await request(a, c))).toEqual([409, 'already_friends']);
    expect(err(await request(c, a))).toEqual([409, 'already_friends']);
    expect((await a.call('POST', '/v1/friends/requests', {})).statusCode).toBe(400);
  });

  it('makes friends at once when the other already asked (and only once)', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bea');
    await request(a, b);
    const back = await request(b, a);
    expect(back.statusCode).toBe(201);
    expect(back.json()).toEqual({ status: 'friends', friend: { id: a.accountId, displayName: 'Aki', since: expect.any(String), garden: NO_PLANTS } });
    const la = await list(a);
    expect(la.friends).toEqual([{ id: b.accountId, displayName: 'Bea', since: back.json().friend.since, garden: NO_PLANTS }]);
    expect(la.outgoing).toEqual([]);
    expect((await list(b)).incoming).toEqual([]);
  });

  it('accepts: both see each other, the request is gone', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bea');
    const id = (await request(a, b)).json().request.id;
    const res = await b.call('POST', `/v1/friends/requests/${id}/accept`);
    expect(res.statusCode).toBe(200);
    expect(res.json().friend).toEqual({ id: a.accountId, displayName: 'Aki', since: new Date(clock.now()).toISOString(), garden: NO_PLANTS });
    expect((await list(a)).friends.map((f: { displayName: string }) => f.displayName)).toEqual(['Bea']);
    expect((await list(b)).friends.map((f: { displayName: string }) => f.displayName)).toEqual(['Aki']);
    expect((await list(a)).outgoing).toEqual([]);
    expect(err(await b.call('POST', `/v1/friends/requests/${id}/accept`))).toEqual([404, 'no_such_request']);
  });

  it('only the receiver accepts; the sender cannot accept its own request', async () => {
    const a = await kit.person();
    const b = await kit.person();
    const c = await kit.person();
    const id = (await request(a, b)).json().request.id;
    expect(err(await a.call('POST', `/v1/friends/requests/${id}/accept`))).toEqual([404, 'no_such_request']);
    expect(err(await c.call('POST', `/v1/friends/requests/${id}/accept`))).toEqual([404, 'no_such_request']);
    expect(err(await b.call('POST', '/v1/friends/requests/not-a-uuid/accept'))).toEqual([404, 'no_such_request']);
  });

  it('declines silently: the receiver no longer sees it, the sender still sees it waiting', async () => {
    const a = await kit.person();
    const b = await kit.person();
    const id = (await request(a, b)).json().request.id;
    const before = await list(a);
    expect((await b.call('DELETE', `/v1/friends/requests/${id}`)).statusCode).toBe(204);
    expect((await list(b)).incoming).toEqual([]);
    expect(await list(a)).toEqual(before);
    expect(err(await request(a, b))).toEqual([409, 'already_requested']);
    expect(err(await b.call('POST', `/v1/friends/requests/${id}/accept`))).toEqual([404, 'no_such_request']);
    expect(err(await b.call('DELETE', `/v1/friends/requests/${id}`))).toEqual([404, 'no_such_request']);
    // The one who declined can still change their mind with the other's code.
    expect((await request(b, a)).json().status).toBe('friends');
  });

  it('withdraws: the sender cancels, the receiver no longer sees it, and may ask again', async () => {
    const a = await kit.person();
    const b = await kit.person();
    const id = (await request(a, b)).json().request.id;
    expect((await a.call('DELETE', `/v1/friends/requests/${id}`)).statusCode).toBe(204);
    expect((await list(a)).outgoing).toEqual([]);
    expect((await list(b)).incoming).toEqual([]);
    expect(err(await a.call('DELETE', `/v1/friends/requests/${id}`))).toEqual([404, 'no_such_request']);
    expect((await request(a, b)).statusCode).toBe(201);
  });

  it('keeps at most 20 outgoing requests (422 request_limit), declined ones included', async () => {
    const a = await kit.person();
    const targets: Person[] = [];
    for (let i = 0; i < 21; i++) targets.push(await kit.person());
    for (let i = 0; i < 20; i++) expect((await request(a, targets[i] as Person)).statusCode).toBe(201);
    clock.advance(HOUR);
    expect(err(await request(a, targets[20] as Person))).toEqual([422, 'request_limit']);
    const first = (await list(a)).outgoing[0].id;
    await (targets[0] as Person).call('DELETE', `/v1/friends/requests/${first}`);
    expect(err(await request(a, targets[20] as Person))).toEqual([422, 'request_limit']);
    await a.call('DELETE', `/v1/friends/requests/${first}`);
    expect((await request(a, targets[20] as Person)).statusCode).toBe(201);
  }, 60_000);

  it('limits code lookups to 30 an hour per account, found or not, with Retry-After', async () => {
    const a = await kit.person();
    const b = await kit.person();
    for (let i = 0; i < 30; i++) expect((await a.call('POST', '/v1/friends/requests', { code: `plum-wren-moss-${String(i).padStart(2, '0')}` })).statusCode).toBe(404);
    const over = await request(a, b);
    expect(err(over)).toEqual([429, 'too_many_requests']);
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    clock.advance(HOUR);
    expect((await request(a, b)).statusCode).toBe(201);
  });

  it('limits code lookups to 300 an hour per address across accounts', async () => {
    const people: Person[] = [];
    for (let i = 0; i < 11; i++) people.push(await kit.person());
    const shared = '10.200.200.200';
    const look = (p: Person) => app.inject({ method: 'POST', url: '/v1/friends/requests', headers: bearer(p.token), remoteAddress: shared, payload: { code: 'plum-wren-moss-00' } });
    for (let i = 0; i < 300; i++) expect((await look(people[Math.floor(i / 30)] as Person)).statusCode).toBe(404);
    expect((await look(people[10] as Person)).statusCode).toBe(429);
    expect((await (people[10] as Person).call('POST', '/v1/friends/requests', { code: 'plum-wren-moss-00' })).statusCode).toBe(404);
    clock.advance(HOUR);
  }, 60_000);
});

describe('invites', () => {
  it('creates a single-use invite (token shown once, only its hash kept), lists it, redeems it', async () => {
    const a = await kit.person('Aki');
    const c = await kit.person('Cleo');
    const res = await a.call('POST', '/v1/friends/invites');
    expect(res.statusCode).toBe(201);
    const { id, token, expiresAt } = res.json();
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(expiresAt).toBe(new Date(clock.now() + 7 * DAY).toISOString());
    const stored = await db.query<{ token_hash: string }>('SELECT token_hash FROM invites WHERE id = $1', [id]);
    expect(stored.rows[0]?.token_hash).toBe(inviteTokenHash(token));
    expect(JSON.stringify((await db.query('SELECT * FROM invites')).rows)).not.toContain(token);
    expect((await list(a)).invites).toEqual([{ id, createdAt: new Date(clock.now()).toISOString(), expiresAt }]);
    const redeemed = await c.call('POST', '/v1/friends/invites/accept', { token });
    expect(redeemed.statusCode).toBe(200);
    expect(redeemed.json().friend).toEqual({ id: a.accountId, displayName: 'Aki', since: expect.any(String), garden: NO_PLANTS });
    expect((await list(a)).friends.map((f: { displayName: string }) => f.displayName)).toEqual(['Cleo']);
    expect((await list(a)).invites).toEqual([]);
    const d = await kit.person();
    expect(err(await d.call('POST', '/v1/friends/invites/accept', { token }))).toEqual([410, 'invite_gone']);
  });

  it('gives one answer for unknown, malformed, withdrawn and expired invites', async () => {
    const a = await kit.person();
    const c = await kit.person();
    const withdrawn = (await a.call('POST', '/v1/friends/invites')).json();
    expect((await a.call('DELETE', `/v1/friends/invites/${withdrawn.id}`)).statusCode).toBe(204);
    expect(err(await a.call('DELETE', `/v1/friends/invites/${withdrawn.id}`))).toEqual([404, 'no_such_invite']);
    const expiring = (await a.call('POST', '/v1/friends/invites')).json();
    clock.advance(7 * DAY - 1);
    const live = (await a.call('POST', '/v1/friends/invites')).json();
    clock.advance(1);
    const answers = [];
    for (const token of [withdrawn.token, expiring.token, 'A'.repeat(22), 'short', 'x'.repeat(200)]) {
      const res = await c.call('POST', '/v1/friends/invites/accept', { token });
      answers.push([res.statusCode, res.body]);
    }
    expect(new Set(answers.map((x) => JSON.stringify(x))).size).toBe(1);
    expect(answers[0]?.[0]).toBe(410);
    expect((await list(a)).invites.map((i: { id: string }) => i.id)).toEqual([live.id]);
    expect((await c.call('POST', '/v1/friends/invites/accept', { token: live.token })).statusCode).toBe(200);
  });

  it('answers own_invite and already_friends without using the invite up', async () => {
    const a = await kit.person();
    const b = await kit.person();
    const inv = (await a.call('POST', '/v1/friends/invites')).json();
    expect(err(await a.call('POST', '/v1/friends/invites/accept', { token: inv.token }))).toEqual([409, 'own_invite']);
    await befriend(a, b);
    expect(err(await b.call('POST', '/v1/friends/invites/accept', { token: inv.token }))).toEqual([409, 'already_friends']);
    expect((await list(a)).invites).toHaveLength(1);
    const c = await kit.person();
    expect((await c.call('POST', '/v1/friends/invites/accept', { token: inv.token })).statusCode).toBe(200);
  });

  it('only the inviter withdraws an invite', async () => {
    const a = await kit.person();
    const b = await kit.person();
    const inv = (await a.call('POST', '/v1/friends/invites')).json();
    expect(err(await b.call('DELETE', `/v1/friends/invites/${inv.id}`))).toEqual([404, 'no_such_invite']);
    expect(err(await b.call('DELETE', '/v1/friends/invites/nope'))).toEqual([404, 'no_such_invite']);
    expect((await list(a)).invites).toHaveLength(1);
  });

  it('keeps 10 waiting invites at most and makes 10 a day at most', async () => {
    const a = await kit.person();
    const made = [];
    for (let i = 0; i < 10; i++) made.push((await a.call('POST', '/v1/friends/invites')).json());
    clock.advance(DAY);
    expect(err(await a.call('POST', '/v1/friends/invites'))).toEqual([422, 'invite_limit']);
    await a.call('DELETE', `/v1/friends/invites/${made[0].id}`);
    expect((await a.call('POST', '/v1/friends/invites')).statusCode).toBe(201);
    clock.advance(7 * DAY);
    for (let i = 0; i < 10; i++) expect((await a.call('POST', '/v1/friends/invites')).statusCode).toBe(201);
    expect(err(await a.call('POST', '/v1/friends/invites'))).toEqual([429, 'too_many_requests']);
  });

  it('removes expired invites in the nightly job', async () => {
    const a = await kit.person();
    await a.call('POST', '/v1/friends/invites');
    clock.advance(7 * DAY);
    expect(await deleteExpiredInvites(db, clock.now())).toBeGreaterThanOrEqual(1);
    expect((await db.query('SELECT 1 FROM invites WHERE account_id = $1', [a.accountId])).rows).toEqual([]);
    expect((await db.query<{ invite_count: number }>('SELECT invite_count FROM accounts WHERE id = $1', [a.accountId])).rows[0]?.invite_count).toBe(0);
  });
});

describe('the 50-friend limit', () => {
  it('refuses the 51st friend on either side, by request, by acceptance and by invite', async () => {
    const full = await kit.person('Full');
    const others = await seedAccounts(db, 50, 'limit');
    await seedFriends(db, full.accountId, others);
    const x = await kit.person('X');
    expect((await request(x, full)).statusCode).toBe(201);
    const incoming = (await list(full)).incoming;
    expect(incoming).toHaveLength(1);
    expect(err(await full.call('POST', `/v1/friends/requests/${incoming[0].id}/accept`))).toEqual([422, 'friend_limit']);
    expect(err(await request(full, x))).toEqual([422, 'friend_limit']);
    expect((await list(full)).incoming).toHaveLength(1);
    const inv = (await x.call('POST', '/v1/friends/invites')).json();
    expect(err(await full.call('POST', '/v1/friends/invites/accept', { token: inv.token }))).toEqual([422, 'friend_limit']);
    const mine = (await full.call('POST', '/v1/friends/invites')).json();
    expect(err(await x.call('POST', '/v1/friends/invites/accept', { token: mine.token }))).toEqual([422, 'friend_limit']);
    expect((await list(full)).friends).toHaveLength(50);
    await full.call('DELETE', `/v1/friends/${others[0]}`);
    expect((await x.call('POST', '/v1/friends/invites/accept', { token: mine.token })).statusCode).toBe(200);
    expect((await list(full)).friends).toHaveLength(50);
  });

  it('runs a transaction again after a deadlock (twice at most) and answers a limit as 422', async () => {
    let tries = 0;
    const flaky = () => friendTx(db, async () => {
      tries += 1;
      throw Object.assign(new Error('deadlock'), { code: '40P01' });
    });
    await expect(flaky()).rejects.toMatchObject({ code: '40P01' });
    expect(tries).toBe(3);
    tries = 0;
    expect(await friendTx(db, async () => (++tries < 2 ? Promise.reject(Object.assign(new Error('x'), { code: '40001' })) : 'done'))).toBe('done');
    await expect(friendTx(db, () => Promise.reject(Object.assign(new Error('x'), { code: '23514', constraint: 'accounts_friend_limit' })))).rejects.toMatchObject({ status: 422, code: 'friend_limit' });
  });

  it('holds in the database itself: a 51st row is refused by the CHECK the trigger feeds', async () => {
    const [hub, ...rest] = await seedAccounts(db, 52, 'check');
    await seedFriends(db, hub as string, rest.slice(0, 50));
    await expect(seedFriends(db, hub as string, rest.slice(50))).rejects.toMatchObject({ code: '23514', constraint: 'accounts_friend_limit' });
    expect((await db.query<{ friend_count: number }>('SELECT friend_count FROM accounts WHERE id = $1', [hub])).rows[0]?.friend_count).toBe(50);
  });
});

describe('remove, block, unblock', () => {
  it('removes silently: both lose each other, 404 for strangers', async () => {
    const a = await kit.person();
    const b = await kit.person();
    await befriend(a, b);
    expect((await a.call('DELETE', `/v1/friends/${b.accountId}`)).statusCode).toBe(204);
    expect((await list(a)).friends).toEqual([]);
    expect((await list(b)).friends).toEqual([]);
    expect(err(await a.call('DELETE', `/v1/friends/${b.accountId}`))).toEqual([404, 'no_such_friend']);
    expect(err(await a.call('DELETE', '/v1/friends/abc'))).toEqual([404, 'no_such_friend']);
  });

  it('blocks a friend: the friendship goes, the blocker lists them with the name they saw', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bea');
    await befriend(a, b);
    expect((await a.call('POST', '/v1/friends/blocks', { accountId: b.accountId })).statusCode).toBe(204);
    expect((await a.call('POST', '/v1/friends/blocks', { accountId: b.accountId })).statusCode).toBe(204);
    await b.call('PATCH', '/v1/friends/me', { displayName: 'Renamed' });
    const la = await list(a);
    expect(la.friends).toEqual([]);
    expect(la.blocked).toEqual([{ id: b.accountId, displayName: 'Bea', since: expect.any(String) }]);
    expect((await list(b)).friends).toEqual([]);
    expect((await list(b)).blocked).toEqual([]);
  });

  it('blocks the sender of a waiting request: it vanishes for the blocker and still waits for the sender', async () => {
    const a = await kit.person();
    const b = await kit.person();
    await request(a, b);
    const before = await list(a);
    expect((await b.call('POST', '/v1/friends/blocks', { accountId: a.accountId })).statusCode).toBe(204);
    expect((await list(b)).incoming).toEqual([]);
    expect(await list(a)).toEqual(before);
  });

  it('only blocks someone the blocker can see: one 404 for strangers, unknown ids and oneself', async () => {
    const a = await kit.person();
    const stranger = await kit.person();
    for (const accountId of [stranger.accountId, NO_ID, a.accountId, 'nope']) {
      expect(err(await a.call('POST', '/v1/friends/blocks', { accountId }))).toEqual([404, 'no_such_person']);
    }
  });

  it('unblocks: the block goes and nothing comes back by itself', async () => {
    const a = await kit.person();
    const b = await kit.person();
    await befriend(a, b);
    await a.call('POST', '/v1/friends/blocks', { accountId: b.accountId });
    expect((await a.call('DELETE', `/v1/friends/blocks/${b.accountId}`)).statusCode).toBe(204);
    expect(err(await a.call('DELETE', `/v1/friends/blocks/${b.accountId}`))).toEqual([404, 'no_such_block']);
    const la = await list(a);
    expect([la.friends, la.blocked, la.incoming, la.outgoing]).toEqual([[], [], [], []]);
    expect((await list(b)).friends).toEqual([]);
  });
});

describe('reports', () => {
  it('stores the name as it was, hides it from the reporter at once, and only from them', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Rude Name');
    const c = await kit.person('Cleo');
    await befriend(a, b);
    await befriend(c, b);
    expect((await a.call('POST', '/v1/friends/reports', { accountId: b.accountId })).statusCode).toBe(204);
    expect((await a.call('POST', '/v1/friends/reports', { accountId: b.accountId })).statusCode).toBe(204);
    await b.call('PATCH', '/v1/friends/me', { displayName: 'Other Name' });
    const { rows } = await db.query('SELECT reporter_id, reported_id, kind, reported_name, resolved_at FROM reports WHERE reported_id = $1', [b.accountId]);
    expect(rows).toEqual([{ reporter_id: a.accountId, reported_id: b.accountId, kind: 'name', reported_name: 'Rude Name', resolved_at: null }]);
    expect((await list(a)).friends).toEqual([{ id: b.accountId, displayName: null, since: expect.any(String), garden: NO_PLANTS }]);
    expect((await list(c)).friends[0].displayName).toBe('Other Name');
    await db.query('UPDATE reports SET resolved_at = now() WHERE reported_id = $1', [b.accountId]);
    expect((await list(a)).friends[0].displayName).toBe('Other Name');
  });

  it("the owner's reset (docs/systems/friends.md): friends see no name, and the person names themself again before making friends", async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bad Name');
    const c = await kit.person('Cleo');
    await befriend(a, b);
    const waiting = (await request(c, b)).json().request.id;
    await a.call('POST', '/v1/friends/reports', { accountId: b.accountId });
    await db.query('UPDATE accounts SET display_name = NULL WHERE id = $1', [b.accountId]);
    await db.query('UPDATE reports SET resolved_at = now() WHERE reported_id = $1 AND resolved_at IS NULL', [b.accountId]);
    expect((await list(a)).friends[0].displayName).toBeNull();
    expect((await list(b)).me).toEqual({ displayName: null, friendCode: b.code, visibility: 'friends' });
    expect(err(await b.call('POST', `/v1/friends/requests/${waiting}/accept`))).toEqual([409, 'no_display_name']);
    await b.call('PATCH', '/v1/friends/me', { displayName: 'Better' });
    expect((await b.call('POST', `/v1/friends/requests/${waiting}/accept`)).statusCode).toBe(200);
    expect((await list(a)).friends[0].displayName).toBe('Better');
  });

  it('reports the sender of a waiting request, and refuses strangers with one 404', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Pushy');
    await request(b, a);
    expect((await a.call('POST', '/v1/friends/reports', { accountId: b.accountId })).statusCode).toBe(204);
    expect((await list(a)).incoming[0].displayName).toBeNull();
    const s = await kit.person();
    for (const accountId of [s.accountId, NO_ID, a.accountId]) expect(err(await a.call('POST', '/v1/friends/reports', { accountId }))).toEqual([404, 'no_such_person']);
    expect(err(await b.call('POST', '/v1/friends/reports', { accountId: a.accountId }))).toEqual([404, 'no_such_person']);
  });
});

describe('the export', () => {
  it("holds the person's own friends data and nothing more about others", async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bea');
    const c = await kit.person('Cleo');
    const d = await kit.person('Dot');
    await befriend(a, b);
    await request(c, a);
    const out = (await request(a, d)).json().request;
    const inv = (await a.call('POST', '/v1/friends/invites')).json();
    await a.call('POST', '/v1/friends/reports', { accountId: c.accountId });
    await a.call('POST', '/v1/friends/blocks', { accountId: c.accountId });
    const res = await a.call('GET', '/v1/me/export');
    const friends = res.json().friends;
    expect(friends).toEqual({
      displayName: 'Aki',
      friendCode: a.code,
      visibility: 'friends',
      friends: [{ id: b.accountId, displayName: 'Bea', since: expect.any(String) }],
      incoming: [],
      outgoing: [{ id: out.id, sentAt: out.sentAt }],
      invites: [{ id: inv.id, createdAt: expect.any(String), expiresAt: inv.expiresAt }],
      blocked: [{ id: c.accountId, displayName: null, since: expect.any(String) }],
      reportsMade: [{ id: expect.any(String), accountId: c.accountId, reportedName: 'Cleo', createdAt: expect.any(String), resolvedAt: null }],
    });
    expect(res.body).not.toContain('Dot');
    expect(res.body).not.toContain(d.accountId);
    expect(res.body).not.toContain(b.code as string);
    expect(res.body).not.toContain(inv.token);
  });
});
