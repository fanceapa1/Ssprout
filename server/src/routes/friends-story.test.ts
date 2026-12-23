import { Writable } from 'node:stream';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { authApp } from '../auth/test-app.ts';
import { fakeClock, seededRandom, TEST_COST, type FakeClock } from '../auth/testing.ts';
import type { Db } from '../db.ts';
import { openTestDb, testConfig } from '../test/helpers.ts';
import { befriend, friendsKit, list, request } from './friends-kit.ts';

const DAY = 86_400_000;

let db: Db;
let app: FastifyInstance;
let clock: FakeClock;
let kit: ReturnType<typeof friendsKit>;

beforeAll(async () => {
  db = await openTestDb();
  ({ app, clock } = await authApp(db, 'friends-story'));
  kit = friendsKit(app, 'story');
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

/** An answer with ids and times blanked, to compare what two callers could tell apart. */
function shape(res: LightMyRequestResponse): string {
  const headers = { ...res.headers };
  delete headers.date;
  delete headers['content-length'];
  const body = res.body.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>');
  return JSON.stringify({ status: res.statusCode, headers, body });
}

describe('three gardeners', () => {
  it('A adds B by code, invites C by link, C blocks A, A learns nothing, C unblocks, and only new consent brings them back', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bea');
    const c = await kit.person('Cleo');

    // 1. A sends a request with B's code; B sees only A's name, and accepts.
    const sent = await request(a, b);
    expect(sent.json().status).toBe('requested');
    expect((await list(b)).incoming.map((r: { displayName: string }) => r.displayName)).toEqual(['Aki']);
    expect((await b.call('POST', `/v1/friends/requests/${sent.json().request.id}/accept`)).statusCode).toBe(200);
    expect((await list(a)).friends.map((f: { displayName: string }) => f.displayName)).toEqual(['Bea']);

    clock.advance(60_000);
    // 2. A makes an invite link; C opens it and they are friends at once.
    const invite = (await a.call('POST', '/v1/friends/invites')).json();
    expect((await c.call('POST', '/v1/friends/invites/accept', { token: invite.token })).json().friend.displayName).toBe('Aki');
    expect((await list(a)).friends.map((f: { displayName: string }) => f.displayName)).toEqual(['Bea', 'Cleo']);

    // 3. C blocks A. A's view is exactly what a silent removal would leave: C's entry gone, nothing else.
    const beforeBlock = await list(a);
    expect((await c.call('POST', '/v1/friends/blocks', { accountId: a.accountId })).statusCode).toBe(204);
    const afterBlock = await list(a);
    expect(afterBlock).toEqual({ ...beforeBlock, friends: beforeBlock.friends.filter((f: { id: string }) => f.id !== c.accountId) });
    expect(JSON.stringify(afterBlock)).not.toContain('Cleo');
    expect((await list(c)).blocked).toEqual([{ id: a.accountId, displayName: 'Aki', since: expect.any(String) }]);

    // 4. A asks C again by code: the answer looks like any sent request; C sees nothing.
    const z = await kit.person('Z');
    const again = await request(a, c);
    expect(shape(again)).toBe(shape(await request(a, z)));
    expect(shape(await request(a, c))).toBe(shape(await request(a, z)));
    expect((await list(a)).outgoing).toHaveLength(2);
    expect((await list(c)).incoming).toEqual([]);

    // 5. C's old invites and new ones cannot be used by A either: the answer is the expired one.
    const cInvite = (await c.call('POST', '/v1/friends/invites')).json();
    const gone = await a.call('POST', '/v1/friends/invites/accept', { token: cInvite.token });
    const expired = await a.call('POST', '/v1/friends/invites/accept', { token: 'A'.repeat(22) });
    expect(shape(gone)).toBe(shape(expired));
    expect((await list(c)).invites).toHaveLength(1);

    // 6. C takes a new code: A's block-time request is still hidden; a lookup of the new code behaves the same.
    const fresh = (await c.call('PATCH', '/v1/friends/me', { newFriendCode: true })).json().friendCode;
    expect((await a.call('POST', '/v1/friends/requests', { code: fresh })).json().error).toBe('already_requested');

    // 7. C unblocks: nothing comes back by itself.
    expect((await c.call('DELETE', `/v1/friends/blocks/${a.accountId}`)).statusCode).toBe(204);
    const cv = await list(c);
    expect([cv.friends.length, cv.incoming.length, cv.blocked.length]).toEqual([0, 0, 0]);
    expect((await list(a)).friends.map((f: { displayName: string }) => f.displayName)).toEqual(['Bea']);

    clock.advance(60_000);
    // 8. A's old request stays hidden; A withdraws it and asks again, and now C sees it and accepts.
    const ghost = (await list(a)).outgoing.find((r: { id: string }) => r.id === again.json().request.id);
    expect(ghost).toBeDefined();
    expect((await a.call('DELETE', `/v1/friends/requests/${ghost.id}`)).statusCode).toBe(204);
    const asked = (await a.call('POST', '/v1/friends/requests', { code: fresh })).json();
    expect(asked.status).toBe('requested');
    expect((await list(c)).incoming.map((r: { displayName: string }) => r.displayName)).toEqual(['Aki']);
    expect((await c.call('POST', `/v1/friends/requests/${asked.request.id}/accept`)).statusCode).toBe(200);
    expect((await list(a)).friends.map((f: { displayName: string }) => f.displayName)).toEqual(['Bea', 'Cleo']);
  }, 60_000);
});

describe('no enumeration and no probing', () => {
  it('a code of someone who blocked you answers like the code of someone who did not, again and again', async () => {
    const prober = await kit.person('Probe');
    const blocker = await kit.person('Blocker');
    const open = await kit.person('Open');
    await request(prober, blocker);
    await blocker.call('POST', '/v1/friends/blocks', { accountId: prober.accountId });
    await prober.call('DELETE', `/v1/friends/requests/${(await list(prober)).outgoing[0].id}`);
    expect(shape(await request(prober, blocker))).toBe(shape(await request(prober, open)));
    expect(shape(await request(prober, blocker))).toBe(shape(await request(prober, open)));
    expect((await list(blocker)).incoming).toEqual([]);
    expect((await list(open)).incoming).toHaveLength(1);
  });

  it('a blocker typing the code of someone they blocked gets the same answer too', async () => {
    const blocker = await kit.person();
    const blocked = await kit.person();
    const open = await kit.person();
    await befriend(blocker, blocked);
    await blocker.call('POST', '/v1/friends/blocks', { accountId: blocked.accountId });
    expect(shape(await request(blocker, blocked))).toBe(shape(await request(blocker, open)));
    expect((await list(blocked)).incoming).toEqual([]);
  });

  it('answers unknown codes, impossible codes and retired codes alike', async () => {
    const p = await kit.person();
    const q = await kit.person();
    const retired = q.code as string;
    await q.call('PATCH', '/v1/friends/me', { newFriendCode: true });
    const answers = new Set<string>();
    for (const code of [retired, 'plum-wren-moss-00', 'not a code', '1234', 'plum-wren-moss-wren-00']) answers.add(shape(await p.call('POST', '/v1/friends/requests', { code })));
    expect(answers.size).toBe(1);
    expect([...answers][0]).toContain('no_such_code');
  });

  it('declining and blocking leave the sender the same view as a request still waiting', async () => {
    const sender = await kit.person();
    const [x, y, z] = [await kit.person(), await kit.person(), await kit.person()];
    for (const to of [x, y, z]) await request(sender, to);
    const before = await list(sender);
    await x.call('DELETE', `/v1/friends/requests/${(await list(x)).incoming[0].id}`);
    await y.call('POST', '/v1/friends/blocks', { accountId: sender.accountId });
    clock.advance(DAY);
    expect(await list(sender)).toEqual(before);
  });

  it('blocking, unblocking or reporting by a stranger id gives one 404 whether the account exists or not', async () => {
    const p = await kit.person();
    const stranger = await kit.person();
    const answers = new Set<string>();
    for (const accountId of [stranger.accountId, '00000000-0000-4000-8000-000000000000']) {
      answers.add(shape(await p.call('POST', '/v1/friends/blocks', { accountId })));
      answers.add(shape(await p.call('POST', '/v1/friends/reports', { accountId })));
    }
    expect(answers.size).toBe(1);
    expect([...answers][0]).toContain('no_such_person');
    const unblock = new Set<string>();
    for (const id of [stranger.accountId, '00000000-0000-4000-8000-000000000000']) unblock.add(shape(await p.call('DELETE', `/v1/friends/blocks/${id}`)));
    expect(unblock.size).toBe(1);
  });
});

describe('visibility', () => {
  it('"only me" keeps the friendship and the name, and is served to the owner only', async () => {
    const a = await kit.person('Aki');
    const b = await kit.person('Bea');
    await befriend(a, b);
    await a.call('PATCH', '/v1/friends/me', { visibility: 'private' });
    expect((await list(b)).friends).toEqual([{ id: a.accountId, displayName: 'Aki', since: expect.any(String), garden: null }]);
    expect((await list(a)).me.visibility).toBe('private');
    expect(JSON.stringify(await list(b))).not.toContain('private');
  });
});

describe('logs', () => {
  it('never carry display names, friend codes or invite tokens', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const logged = buildApp({ db, config: testConfig({ LOG_LEVEL: 'trace' }), logStream: stream, auth: { now: fakeClock().now, randomBytes: seededRandom('friends-logs'), cost: TEST_COST } });
    await logged.ready();
    const lk = friendsKit(logged, 'logs');
    const a = await lk.person('Secretname Aki');
    const b = await lk.person('Secretname Bea');
    await request(a, b);
    await request(a, b);
    await a.call('POST', '/v1/friends/requests', { code: 'plum-wren-moss-00' });
    const { token } = (await a.call('POST', '/v1/friends/invites')).json();
    await b.call('POST', '/v1/friends/invites/accept', { token });
    await b.call('POST', '/v1/friends/invites/accept', { token });
    await a.call('PATCH', '/v1/friends/me', { displayName: 'fuck' });
    await logged.close();
    const text = lines.join('');
    expect(lines.length).toBeGreaterThan(10);
    for (const secret of ['Secretname', 'fuck', a.code as string, b.code as string, 'plum-wren-moss-00', token]) expect(text).not.toContain(secret);
  }, 60_000);
});
