import type { GardenState } from '../../src/core/state';
import { openDev } from './fixtures';
import { apiUrl, expect, ok, summarise, test, type Device, type User } from './accounts-helpers';

/**
 * The account harness (docs/TESTING.md › Account specs) and the pieces that exist today: the
 * `sprout.account` debug hook against the real API. Devices are separate browser contexts; every
 * user, address and seed derives from the test, so nothing needs resetting between tests.
 * Most tests run a device `manual` (its sync engine held off) so only their own pull and push
 * reach the server; `pullAndAdopt` stands in for the merge. One test runs the engine itself.
 */

/** Device A: a silent account, one studied session, a name, and the garden on the server (revision 1). */
async function gardenOf(a: Device, user: User) {
  ok(await a.create());
  const logId = await a.study();
  const claimed = ok(await a.claim(user));
  expect(claimed.username).toBe(user.name);
  const saved = ok(await a.push());
  expect(saved.revision).toBe(1);
  return logId;
}

test.describe('account harness', () => {
  test.describe.configure({ timeout: 30_000 });

  test('the accounts build has sprout.account only under ?accounts, signed out at first', async ({ device }) => {
    const a = await device({ manual: true });
    const status = await a.status();
    expect(status).toMatchObject({ hasToken: false, claimed: false, apiBase: apiUrl() });

    const loaded = (page: Device['page']) => page.evaluate(() => performance.getEntriesByType('resource').some((e) => /\/assets\/account-/.test(e.name)));
    expect(await loaded(a.page), 'the account chunk loads under ?accounts').toBe(true);

    const plain = await a.context.newPage();
    await openDev(plain, 'fixtures');
    expect(await plain.evaluate(() => window.sprout!.account)).toBeUndefined();
    expect(await loaded(plain), 'and not without it').toBe(false);
  });

  test('a second device signs in with the name and password and holds the same garden; each side sees the other', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device({ manual: true });
    const s1 = await gardenOf(a, user);
    const fromA = await a.garden();
    expect(fromA.logIds).toEqual([s1]);
    expect(fromA.plantIds).toHaveLength(1);

    const b = await device({ manual: true });
    expect(ok(await b.signIn(user)).username).toBe(user.name);
    expect(await b.garden(), 'B starts with its own empty garden').toMatchObject({ logIds: [], plantIds: [] });
    const pulled = ok(await b.pull());
    expect(pulled.changed && summarise(pulled.doc as GardenState)).toEqual(fromA);
    await b.pullAndAdopt();
    expect(await b.garden()).toEqual(fromA);

    const s2 = await b.study();
    expect(ok(await b.push()).revision).toBe(2);

    const seen = ok(await a.pull());
    if (!seen.changed) throw new Error("A should see B's session");
    expect(seen.revision).toBe(2);
    const merged = summarise(seen.doc as GardenState);
    expect(merged.logIds).toEqual([s1, s2]);
    expect(merged.plantIds).toHaveLength(2);
    expect(merged.focusedMinutes).toBe(2 * fromA.focusedMinutes);
  });

  test('the sync engine, run on request, puts a claimed device\'s garden on the server', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device();
    ok(await a.create());
    const s1 = await a.study();
    ok(await a.claim(user));
    expect(await a.sync()).toMatchObject({ state: 'idle', leader: true, unsynced: false });

    const b = await device({ manual: true });
    ok(await b.signIn(user));
    const pulled = ok(await b.pull());
    expect(pulled.changed && summarise(pulled.doc as GardenState).logIds).toEqual([s1]);
    expect(await b.syncStatus(), 'the held-off engine never became leader').toMatchObject({ leader: false });
  });

  test('a stale push is refused with the current garden, and nothing is lost', async ({ device, newUser }) => {
    const user = newUser();
    const a = await device({ manual: true });
    const s1 = await gardenOf(a, user);
    const b = await device({ manual: true });
    ok(await b.signIn(user));
    await b.pullAndAdopt();
    const s2 = await b.study();
    expect(ok(await b.push()).revision).toBe(2);

    const s3 = await a.study();
    const refused = await a.push();
    if (refused.kind !== 'error' || refused.code !== 'precondition_failed') throw new Error(`expected a refused push, got ${JSON.stringify(refused)}`);
    expect(refused.current?.revision).toBe(2);
    expect(summarise(refused.current!.doc as GardenState).logIds).toEqual([s1, s2]);

    const onServer = ok(await a.pull());
    if (!onServer.changed) throw new Error('the garden should have come back');
    expect(onServer.revision).toBe(2);
    expect(summarise(onServer.doc as GardenState).logIds, "the server still holds B's session and not A's refused one").toEqual([s1, s2]);
    expect((await a.garden()).logIds, 'A keeps its own session locally').toEqual([s1, s3]);
  });

  test('another user cannot read this garden, and no token reads nothing', async ({ device, newUser, request }) => {
    const owner = newUser();
    const a = await device({ manual: true });
    const s1 = await gardenOf(a, owner);

    const c = await device({ manual: true });
    ok(await c.create());
    expect(await c.pull()).toMatchObject({ kind: 'error', code: 'no_garden' });
    const other = newUser();
    expect(ok(await c.claim(other)).username).toBe(other.name);
    const s2 = await c.study();
    expect(ok(await c.push()).revision).toBe(1);
    const own = ok(await c.pull());
    expect(own.changed && summarise(own.doc as GardenState).logIds).toEqual([s2]);

    expect(await c.signIn({ name: owner.name, password: other.password })).toMatchObject({ kind: 'error', code: 'bad_credentials' });
    const mine = ok(await a.pull());
    expect(mine.changed && summarise(mine.doc as GardenState).logIds).toEqual([s1]);

    const bare = await request.get(`${apiUrl()}/v1/garden`);
    expect(bare.status()).toBe(401);
  });

  test('signing out on a device stops its calls, and only its own', async ({ device, newUser, request }) => {
    const user = newUser();
    const a = await device({ manual: true });
    await gardenOf(a, user);
    const b = await device({ manual: true });
    ok(await b.signIn(user));
    expect(ok(await b.me()).username).toBe(user.name);
    const token = await b.token();
    expect(token).not.toBeNull();

    ok(await b.signOut());
    expect(await b.status()).toMatchObject({ hasToken: false });
    expect(await b.pull()).toMatchObject({ kind: 'error', code: 'unauthorized' });

    const stale = await request.get(`${apiUrl()}/v1/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(stale.status()).toBe(401);
    expect(await stale.json()).toMatchObject({ error: 'unknown_device' });

    expect(ok(await a.me()).username).toBe(user.name);
    expect(ok(await a.pull()).changed).toBe(true);
  });

  test('every device has its own rate-limit budget: one running out of tries does not stop another', async ({ device, newUser }) => {
    const x = await device({ manual: true });
    const y = await device({ manual: true });
    const base = newUser().name;
    const codes = await x.page.evaluate(async (prefix) => {
      const seen: string[] = [];
      for (let i = 0; i < 31; i++) {
        const r = await window.sprout!.account!.signIn(`${prefix}${i}`, 'not the password');
        seen.push(r.kind === 'error' ? r.code : r.kind);
      }
      return seen;
    }, base.slice(0, 20));
    expect(codes.slice(0, 30)).toEqual(Array<string>(30).fill('bad_credentials'));
    expect(codes[30]).toBe('too_many_requests');

    expect(await y.signIn({ name: base, password: 'not the password' })).toMatchObject({ kind: 'error', code: 'bad_credentials' });
  });
});
