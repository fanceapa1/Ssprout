import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { authApp } from '../../server/src/auth/test-app';
import fixture from '../core/fixtures/garden-v4-export.json';
import { parseGarden } from '../core/persistence';
import type { FakeClock } from '../../server/src/auth/testing';
import type { Db } from '../../server/src/db';
import { openTestDb } from '../../server/src/test/helpers';
import { createAccountStore, type AccountStorage } from './account-store';
import { createApi, type Api, type ApiResult } from './api';
import { takeInviteParam } from './friend-invite';
import { createFriends, GARDEN_CACHE_MS, LISTS_OLD_MS, SENT_CODES_KEY, type Friends, type FriendsPhase } from './friends';
import { injectFetch, TEST_API, type SeenRequest } from './testing';

const PASSWORD = 'three quiet cranes';
const parsed = parseGarden(JSON.stringify(fixture.state), { now: Date.UTC(2026, 11, 8) });
if (!parsed.ok) throw new Error('fixture does not parse');
const GARDEN = parsed.value.state;
const HERE = { origin: 'https://example.test', pathname: '/Ssprout/' };

let db: Db;
let app: FastifyInstance;
let clock: FakeClock;
beforeAll(async () => {
  db = await openTestDb();
  ({ app, clock } = await authApp(db, 'friends-client'));
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

class MemoryStorage implements AccountStorage {
  readonly items = new Map<string, string>();
  getItem = (k: string): string | null => this.items.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.items.set(k, v);
  removeItem = (k: string): void => void this.items.delete(k);
}

function ok<T>(r: ApiResult<T> | null): T {
  if (r?.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/** One browser: its storage, account record, client and Friends store. */
function device(storage = new MemoryStorage(), invite: string | null = null) {
  const seen: SeenRequest[] = [];
  const net = { down: false, visible: true, hold: null as Promise<void> | null, garden: null as (() => Response) | null };
  const inject = injectFetch(app, seen);
  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (net.down) throw new TypeError('offline');
    if (net.garden && String(input).endsWith('/garden')) {
      seen.push({ method: 'GET', path: new URL(String(input)).pathname, headers: {} });
      return net.garden();
    }
    const res = await inject(input, init);
    // the answer can be held back after the server has made it
    if (net.hold) await net.hold;
    return res;
  };
  const accounts = createAccountStore(storage, { clock });
  const api: Api = createApi({ base: TEST_API, token: accounts.token, fetch });
  const friends = createFriends({ api, accounts, clock, storage, invite, location: HERE, released: false, visible: () => net.visible });
  const calls = (): string[] => seen.map((r) => `${r.method} ${r.path}`);
  return { storage, accounts, api, friends, net, seen, calls };
}
type Device = ReturnType<typeof device>;

let people = 0;
async function unnamed(d: Device = device()): Promise<Device> {
  const created = ok(await d.api.createAccount('Chrome on Mac'));
  d.accounts.set({ ...created, claimed: false });
  return d;
}
async function claim(d: Device): Promise<void> {
  const name = `friend.client.${++people}`;
  const claimed = ok(await d.api.claim(name, PASSWORD));
  d.accounts.update({ claimed: true, username: claimed.username });
  await d.friends.whenIdle();
}
/** A named account with a display name and its lists loaded. */
async function person(displayName: string): Promise<Device> {
  const d = await unnamed();
  await claim(d);
  ok(await d.friends.setName(displayName));
  return d;
}
const load = async (d: Device) => d.friends.refresh();
const names = (list: { displayName: string | null }[]) => list.map((x) => x.displayName);
const phases = (friends: Friends): FriendsPhase[] => {
  const seen: FriendsPhase[] = [];
  friends.subscribe((s) => void (seen.at(-1) !== s.phase && seen.push(s.phase)));
  return seen;
};
async function befriend(a: Device, b: Device): Promise<void> {
  ok(await a.friends.sendRequest((await load(b)).me!.friendCode!));
  ok(await b.friends.accept((await load(b)).incoming[0]!.id));
  await b.friends.whenIdle();
  await load(a);
}

describe('friends store', () => {
  it('signed out or unnamed sends nothing; naming the garden loads an empty section', async () => {
    const d = device();
    expect(d.friends.state()).toMatchObject({ phase: 'signed-out', pending: 0, loaded: false });
    await load(d);
    await unnamed(d);
    await load(d);
    expect(d.friends.state().phase).toBe('signed-out');
    expect(d.calls().filter((c) => c.includes('/friends'))).toEqual([]);

    const seen = phases(d.friends);
    await claim(d);
    expect(seen).toEqual(['idle', 'loading', 'empty']);
    expect(d.friends.state().me).toEqual({ displayName: null, friendCode: null, visibility: 'friends' });
    expect(await d.friends.createInvite()).toMatchObject({ kind: 'error', code: 'no_display_name' });
    expect(ok(await d.friends.setName('  Mika ')).displayName).toBe('Mika');
    const code = d.friends.state().me!.friendCode!;
    expect(code).toMatch(/^[a-z]+-[a-z]+-[a-z]+-\d\d$/);
    expect(ok(await d.friends.newCode()).friendCode).not.toBe(code);
    ok(await d.friends.setVisibility('private'));
    expect((await load(d)).me).toMatchObject({ displayName: 'Mika', visibility: 'private' });
    expect(await d.friends.setName('!')).toMatchObject({ kind: 'error', code: 'bad_display_name' });
    expect(d.friends.state().phase).toBe('empty');
  }, 60_000);

  it('three accounts: codes, the badge, accept, decline and withdraw', async () => {
    const [a, b, c] = [await person('Ash'), await person('Bea'), await person('Cai')];
    const code = a.friends.state().me!.friendCode!;
    ok(await b.friends.sendRequest(` ${code.toUpperCase()} `));
    ok(await c.friends.sendRequest(code));
    expect(b.friends.state().outgoing).toMatchObject([{ code }]);
    expect(b.friends.state().phase).toBe('ready');
    expect((await load(b)).outgoing).toMatchObject([{ code }]);

    await load(a);
    expect(a.friends.state().pending).toBe(2);
    const [fromB, fromC] = a.friends.state().incoming;
    const accepting = a.friends.accept(fromB!.id);
    expect(a.friends.state()).toMatchObject({ pending: 1, friends: [{ displayName: 'Bea' }] });
    ok(await accepting);
    const declining = a.friends.decline(fromC!.id);
    expect(a.friends.state().pending).toBe(0);
    ok(await declining);
    expect(names((await load(a)).friends)).toEqual(['Bea']);

    expect(await load(b)).toMatchObject({ outgoing: [], friends: [{ displayName: 'Ash' }] });
    expect(b.storage.items.has(SENT_CODES_KEY)).toBe(false);
    await load(c);
    ok(await c.friends.withdraw(c.friends.state().outgoing[0]!.id));
    expect(await load(c)).toMatchObject({ outgoing: [], phase: 'empty' });
    expect(await c.friends.sendRequest('not a code')).toMatchObject({ code: 'no_such_code' });
  }, 60_000);

  it('asking someone who asked you makes friends at once', async () => {
    const [a, b] = [await person('Dee'), await person('Eli')];
    ok(await a.friends.sendRequest(b.friends.state().me!.friendCode!));
    await load(b);
    expect(ok(await b.friends.sendRequest(a.friends.state().me!.friendCode!)).status).toBe('friends');
    await b.friends.whenIdle();
    expect(b.friends.state()).toMatchObject({ pending: 0, incoming: [], outgoing: [], friends: [{ displayName: 'Dee' }] });
  }, 60_000);

  it('remove, block, unblock and report show at once and match the server', async () => {
    const [a, b, c] = [await person('Fen'), await person('Gil'), await person('Hana')];
    await befriend(a, b);
    await befriend(a, c);
    // both friendships share a time, so their order is the server's ids
    const [gil, hana] = ['Gil', 'Hana'].map((n) => a.friends.state().friends.find((f) => f.displayName === n)!);
    const sorted = () => names(a.friends.state().friends).map(String).sort();

    const reporting = a.friends.report(gil!.id);
    expect(sorted()).toEqual(['Hana', 'null']);
    ok(await reporting);
    const removing = a.friends.remove(gil!.id);
    expect(sorted()).toEqual(['Hana']);
    ok(await removing);
    const blocking = a.friends.block(hana!.id);
    expect(a.friends.state()).toMatchObject({ friends: [], blocked: [{ displayName: 'Hana' }], phase: 'empty' });
    ok(await blocking);
    expect(await load(a)).toMatchObject({ friends: [], blocked: [{ id: hana!.id }] });
    expect((await load(c)).friends).toEqual([]);
    ok(await a.friends.unblock(hana!.id));
    expect((await load(a)).blocked).toEqual([]);
  }, 60_000);

  it('rolls back what did not reach the server or was refused', async () => {
    const [a, b] = [await person('Ivo'), await person('Jun')];
    await befriend(a, b);
    const friend = a.friends.state().friends[0]!;

    a.net.down = true;
    const removing = a.friends.remove(friend.id);
    const hiding = a.friends.setVisibility('private');
    expect(a.friends.state()).toMatchObject({ friends: [], me: { visibility: 'private' } });
    expect(await removing).toMatchObject({ kind: 'unreachable' });
    await hiding;
    expect(a.friends.state()).toMatchObject({ friends: [{ id: friend.id }], me: { visibility: 'friends' } });

    expect(await load(a)).toMatchObject({ phase: 'offline', loaded: true, friends: [{ id: friend.id }] });
    a.net.down = false;
    expect(await load(a)).toMatchObject({ phase: 'ready', error: null });

    ok(await b.friends.remove((await load(b)).friends[0]!.id));
    expect(await a.friends.remove(friend.id)).toMatchObject({ code: 'no_such_friend' });
    expect((await a.friends.whenIdle()).friends).toEqual([]);
  }, 60_000);

  it('offline before anything loaded, and an error answer', async () => {
    const a = await person('Kit');
    const b = device(a.storage);
    b.net.down = true;
    expect(await load(b)).toMatchObject({ phase: 'offline', loaded: false, friends: [] });
    b.net.down = false;
    expect(await load(b)).toMatchObject({ phase: 'empty' });
    ok(await a.api.signOut());
    expect(await load(b)).toMatchObject({ phase: 'error', error: { code: 'unknown_device' }, loaded: true });
  }, 60_000);

  it('a read that was answered before a change is read again', async () => {
    const [a, b] = [await person('Lou'), await person('Max')];
    await befriend(a, b);
    let release = (): void => {};
    a.net.hold = new Promise<void>((resolve) => (release = resolve));
    const reading = load(a);
    const removing = a.friends.remove(a.friends.state().friends[0]!.id);
    a.net.hold = null;
    ok(await removing);
    release();
    expect((await reading).friends).toEqual([]);
  }, 60_000);

  it('loads on becoming visible, never while hidden, and again only once the lists are old', async () => {
    const a = await unnamed();
    a.net.visible = false;
    await claim(a);
    a.friends.onVisible();
    expect(a.calls().filter((c) => c.includes('/friends'))).toEqual([]);
    expect(a.friends.state().phase).toBe('idle');
    a.net.visible = true;
    a.friends.onVisible();
    a.friends.onVisible();
    await a.friends.whenIdle();
    const reads = () => a.calls().filter((c) => c === 'GET /v1/friends').length;
    expect(reads()).toBe(1);
    clock.advance(LISTS_OLD_MS - 1);
    a.friends.onVisible();
    expect(reads()).toBe(1);
    await load(a); // opening the panel always reads
    expect(reads()).toBe(2);
    clock.advance(LISTS_OLD_MS);
    a.friends.onVisible();
    await a.friends.whenIdle();
    expect(reads()).toBe(3);
    a.net.down = true;
    await load(a);
    a.net.down = false;
    a.friends.onVisible(); // a failed read is tried again at once
    expect((await a.friends.whenIdle()).phase).toBe('empty');
  }, 60_000);

  it('logging out forgets the lists, the codes and a waiting invite; an answer in flight is dropped', async () => {
    const storage = new MemoryStorage();
    const a = device(storage, 'x'.repeat(22));
    await unnamed(a);
    await claim(a);
    ok(await a.friends.setName('Noa'));
    const b = await person('Oz');
    await befriend(a, b);
    ok(await a.friends.sendRequest((await person('Pim')).friends.state().me!.friendCode!));
    expect(a.friends.state().invite).toBe(true);
    const reading = load(a);
    a.accounts.clear();
    expect(a.friends.state()).toMatchObject({ phase: 'signed-out', friends: [], outgoing: [], pending: 0, me: null, invite: false });
    await reading;
    expect(a.friends.state().friends).toEqual([]);
    expect([...a.storage.items.keys()]).toEqual([]);
  }, 60_000);
});

describe('invite links', () => {
  it('takes the token out of the address bar and leaves the rest as typed', () => {
    const replaced: string[] = [];
    const history = { state: null, replaceState: (_s: unknown, _t: string, url?: string | URL | null) => void replaced.push(String(url)) };
    const at = (search: string, hash = '') => takeInviteParam({ pathname: '/Ssprout/', search, hash }, history);
    expect(at('?accounts&friend=abc_-1')).toBe('abc_-1');
    expect(at('?friend=abc&dev', '#x')).toBe('abc');
    expect(at('?friend=')).toBeNull();
    expect(at(`?friend=${'a'.repeat(201)}`)).toBeNull();
    expect(replaced).toEqual(['/Ssprout/?accounts', '/Ssprout/?dev#x', '/Ssprout/', '/Ssprout/']);
    expect(at('?dev&accounts')).toBeNull();
    expect(replaced).toHaveLength(4);
  });

  it('is kept across a sign-up and redeemed; the link is for this build', async () => {
    const a = await person('Quin');
    const invite = ok(await a.friends.createInvite());
    expect(invite.url).toBe(`https://example.test/Ssprout/?accounts&friend=${invite.token}`);
    expect(a.friends.state().invites).toMatchObject([{ id: invite.id, expiresAt: invite.expiresAt }]);

    const b = device(new MemoryStorage(), invite.token);
    await unnamed(b);
    expect(await b.friends.redeemInvite()).toMatchObject({ kind: 'error', code: 'not_named' });
    await claim(b);
    expect(await b.friends.redeemInvite()).toMatchObject({ code: 'no_display_name' });
    expect(b.friends.state().invite).toBe(true);
    ok(await b.friends.setName('Rue'));
    expect(ok(await b.friends.redeemInvite()).friend.displayName).toBe('Quin');
    await b.friends.whenIdle();
    expect(b.friends.state()).toMatchObject({ invite: false, friends: [{ displayName: 'Quin' }] });
    expect(await b.friends.redeemInvite()).toBeNull();
    expect((await load(a)).invites).toEqual([]);
    expect([...b.storage.items.keys()]).toEqual(['studysprout:account']);
  }, 60_000);

  it('is kept across a log-in, dropped once it can never work, and can be dismissed or withdrawn', async () => {
    const [a, b] = [await person('Sam'), await person('Tao')];
    const gone = ok(await a.friends.createInvite());
    ok(await a.friends.withdrawInvite(gone.id));
    expect(a.friends.state().invites).toEqual([]);

    const logIn = async (d: Device): Promise<void> => {
      const record = JSON.parse(b.storage.items.get('studysprout:account')!) as { accountId: string; deviceId: string; token: string };
      d.accounts.set({ ...record, claimed: true });
      await d.friends.whenIdle();
    };
    const c = device(new MemoryStorage(), gone.token);
    await logIn(c);
    expect(c.friends.state().invite).toBe(true);
    expect(await c.friends.redeemInvite()).toMatchObject({ code: 'invite_gone' });
    expect(c.friends.state().invite).toBe(false);

    const own = device(a.storage, ok(await a.friends.createInvite()).token);
    expect(await own.friends.redeemInvite()).toMatchObject({ code: 'own_invite' });
    expect(own.friends.state().invite).toBe(false);

    const d = device(new MemoryStorage(), 'y'.repeat(22));
    await logIn(d);
    d.net.down = true;
    expect(await d.friends.redeemInvite()).toMatchObject({ kind: 'unreachable' });
    expect(d.friends.state().invite).toBe(true);
    d.friends.dismissInvite();
    expect(d.friends.state().invite).toBe(false);
  }, 60_000);
});

describe('a friend’s garden', () => {
  const fetched = (d: Device) => d.calls().filter((c) => c.endsWith('/garden') && c.includes('/friends/')).length;

  it('is kept for 10 minutes, shared while in flight, and dropped with the friendship', async () => {
    const [a, b] = [await person('Uma'), await person('Val')];
    ok(await b.api.putGarden('*', GARDEN));
    await befriend(a, b);
    const friend = a.friends.state().friends[0]!;
    expect(friend.garden).toMatchObject({ plants: GARDEN.plants.length });

    const [one, two] = await Promise.all([a.friends.getFriendGarden(friend.id), a.friends.getFriendGarden(friend.id)]);
    const { displayName, snapshot } = ok(one);
    expect(displayName).toBe('Val');
    expect(snapshot.gardens.flatMap((g) => g.plants)).toHaveLength(GARDEN.plants.length);
    expect(two).toBe(one);
    expect(fetched(a)).toBe(1);

    ok(await b.friends.setVisibility('private'));
    clock.advance(GARDEN_CACHE_MS - 1);
    ok(await a.friends.getFriendGarden(friend.id));
    expect(fetched(a)).toBe(1);
    clock.advance(1);
    expect(await a.friends.getFriendGarden(friend.id)).toMatchObject({ kind: 'error', code: 'resting' });
    expect((await load(a)).friends[0]!.garden).toBeNull();

    ok(await b.friends.setVisibility('friends'));
    ok(await a.friends.getFriendGarden(friend.id));
    ok(await a.friends.remove(friend.id));
    expect(await a.friends.getFriendGarden(friend.id)).toMatchObject({ code: 'resting' });
    expect(fetched(a)).toBe(4);
  }, 60_000);

  it('an answer of another shape is unreachable', async () => {
    const a = await person('Wren');
    a.net.garden = () => new Response('{"displayName":"X","snapshot":{}}', { status: 200 });
    expect(await a.friends.getFriendGarden('someone')).toMatchObject({ kind: 'unreachable', reason: 'bad-answer' });
  }, 60_000);
});
