import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authApp } from '../../server/src/auth/test-app';
import type { FakeClock } from '../../server/src/auth/testing';
import type { Db } from '../../server/src/db';
import { openTestDb } from '../../server/src/test/helpers';
import fixture from '../core/fixtures/garden-v4-export.json';
import { parseGarden } from '../core/persistence';
import type { GardenState } from '../core/state';
import { createAccountStore, type AccountStorage } from './account-store';
import { createApi, type Api, type ApiResult } from './api';
import { injectFetch, TEST_API, type SeenRequest } from './testing';

const NOW = Date.UTC(2026, 11, 8, 9, 0, 0);
const parsed = parseGarden(JSON.stringify(fixture.state), { now: NOW });
if (!parsed.ok) throw new Error('fixture does not parse');
const V5: GardenState = parsed.value.state;
const V4 = fixture.state as unknown as GardenState;
const PASSWORD = 'three quiet cranes';

let db: Db;
beforeAll(async () => {
  db = await openTestDb();
}, 60_000);
afterAll(async () => {
  await db.close();
});

class MemoryStorage implements AccountStorage {
  readonly items = new Map<string, string>();
  getItem = (k: string): string | null => this.items.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.items.set(k, v);
  removeItem = (k: string): void => void this.items.delete(k);
}

interface Device {
  api: Api;
  store: ReturnType<typeof createAccountStore>;
}

async function world(seed: string) {
  const { app, clock } = await authApp(db, seed);
  const seen: SeenRequest[] = [];
  const fetch = injectFetch(app, seen);
  const device = (): Device => {
    const store = createAccountStore(new MemoryStorage(), { clock: { now: () => NOW } });
    return { store, api: createApi({ base: TEST_API, token: store.token, fetch }) };
  };
  return { app, clock, seen, fetch, device };
}

function ok<T>(r: ApiResult<T>): T {
  if (r.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

describe('the whole story', () => {
  let app: FastifyInstance;
  afterAll(() => app.close());

  it('create, claim, sign in on a second device, pull and push with a 412, sign out', async () => {
    const w = await world('story');
    app = w.app;
    const a = w.device();
    const b = w.device();

    const created = ok(await a.api.createAccount('Chrome on Mac'));
    a.store.set({ accountId: created.accountId, deviceId: created.deviceId, token: created.token, claimed: false });
    expect(a.store.status()).toMatchObject({ signedIn: true, claimed: false, username: null });
    expect(ok(await a.api.me())).toMatchObject({ accountId: created.accountId, named: false, username: null });

    const claimed = ok(await a.api.claim('Tudor.Sprout', PASSWORD));
    expect(claimed.username).toBe('tudor.sprout');
    expect(claimed.gardenKey.split(/\s+/).length).toBe(6);
    a.store.update({ claimed: true, username: claimed.username });

    const signedIn = ok(await b.api.signIn('tudor.sprout', { password: PASSWORD }, 'Firefox on Linux'));
    expect(signedIn.accountId).toBe(created.accountId);
    expect(signedIn.deviceId).not.toBe(created.deviceId);
    b.store.set({ accountId: signedIn.accountId, deviceId: signedIn.deviceId, token: signedIn.token, claimed: true, username: signedIn.username });
    const list = ok(await b.api.devices());
    expect(list.map((d) => d.name).sort()).toEqual(['Chrome on Mac', 'Firefox on Linux']);
    expect(list.find((d) => d.current)?.name).toBe('Firefox on Linux');

    const none = await a.api.getGarden();
    expect(none).toMatchObject({ kind: 'error', code: 'no_garden', status: 404 });

    const first = ok(await a.api.putGarden('*', V5));
    expect(first).toEqual({ revision: 1, schemaVersion: 5, clientOutdated: false });
    const pulled = ok(await b.api.getGarden());
    expect(pulled).toEqual({ changed: true, revision: 1, schemaVersion: 5, doc: V5 });
    expect(ok(await b.api.getGarden(1))).toEqual({ changed: false, revision: 1 });

    const second = ok(await b.api.putGarden(1, { ...V5, createdAt: V5.createdAt + 1 }));
    expect(second.revision).toBe(2);
    const lost = await a.api.putGarden(1, { ...V5, createdAt: V5.createdAt + 2 });
    expect(lost).toMatchObject({ kind: 'error', code: 'precondition_failed', status: 412 });
    if (lost.kind !== 'error' || lost.code !== 'precondition_failed') throw new Error('unreachable');
    expect(lost.current).toEqual({ revision: 2, schemaVersion: 5, doc: { ...V5, createdAt: V5.createdAt + 1 } });
    expect(ok(await a.api.putGarden(2, { ...V5, createdAt: V5.createdAt + 3 })).revision).toBe(3);

    expect(ok(await b.api.signOut())).toBeUndefined();
    b.store.clear();
    expect(await b.api.me()).toMatchObject({ kind: 'error', code: 'unauthorized' });
    expect(await a.api.me()).toMatchObject({ kind: 'ok' });
    const stale = await a.api.removeDevice(signedIn.deviceId);
    expect(stale).toMatchObject({ kind: 'error', code: 'no_such_device' });
  }, 60_000);

  it('sends the garden gzipped and the token only in the Authorization header', async () => {
    const w = await world('gzip');
    const a = w.device();
    const created = ok(await a.api.createAccount('Safari on iPad'));
    a.store.set({ ...created, claimed: false });
    ok(await a.api.putGarden('*', V5));
    const put = w.seen.find((r) => r.method === 'PUT');
    expect(put?.headers['content-encoding']).toBe('gzip');
    expect(put?.headers['if-match']).toBe('*');
    expect(put?.headers.authorization).toBe(`Bearer ${created.token}`);
    for (const r of w.seen) expect(JSON.stringify({ ...r.headers, authorization: '' })).not.toContain(created.token);
    expect(w.seen.find((r) => r.method === 'POST')?.headers.authorization).toBeUndefined();
    await w.app.close();
  }, 60_000);

  it('signed out: the call is not sent and answers unauthorized', async () => {
    const w = await world('signed-out');
    const before = w.seen.length;
    expect(await w.device().api.me()).toMatchObject({ kind: 'error', code: 'unauthorized', status: 0 });
    expect(w.seen.length).toBe(before);
    await w.app.close();
  }, 60_000);
});

describe('errors, by code', () => {
  let w: Awaited<ReturnType<typeof world>>;
  let a: Device;
  let clock: FakeClock;
  beforeAll(async () => {
    w = await world('errors');
    clock = w.clock;
    a = w.device();
    const created = ok(await a.api.createAccount('Edge on Windows'));
    a.store.set({ ...created, claimed: false });
  }, 60_000);
  afterAll(() => w.app.close());

  it('a wrong password and an unknown name are the same result', async () => {
    ok(await a.api.claim('errors.owner', PASSWORD));
    const wrong = await a.api.signIn('errors.owner', { password: 'not the password' }, 'Chrome on Mac');
    const unknown = await a.api.signIn('nobody.here', { password: 'not the password' }, 'Chrome on Mac');
    const impossible = await a.api.signIn('!!', { password: 'not the password' }, 'Chrome on Mac');
    expect(wrong).toMatchObject({ kind: 'error', code: 'bad_credentials', status: 401 });
    expect(unknown).toEqual(wrong);
    expect(impossible).toEqual(wrong);
  }, 60_000);

  it('the four 401s are told apart by code', async () => {
    const none = createApi({ base: TEST_API, token: () => null, fetch: w.fetch });
    const garbage = createApi({ base: TEST_API, token: () => 'not-a-token', fetch: w.fetch });
    const gone = createApi({ base: TEST_API, token: () => 'x'.repeat(43), fetch: w.fetch });
    expect(await none.me()).toMatchObject({ code: 'unauthorized' });
    expect(await garbage.me()).toMatchObject({ code: 'unauthorized', status: 401 });
    expect(await gone.me()).toMatchObject({ code: 'unknown_device', status: 401 });
    expect(await a.api.signIn('errors.owner', { password: 'nope nope nope' }, 'X')).toMatchObject({ code: 'bad_credentials', status: 401 });
    clock.advance(25 * 3600_000);
    expect(await a.api.changePassword({ next: 'a brand new password' })).toMatchObject({ code: 'current_password_required', status: 401 });
    expect(ok(await a.api.changePassword({ current: PASSWORD, next: PASSWORD, signOutOthers: false })).signedOut).toBe(0);
  }, 60_000);

  it('maps the rule and state errors', async () => {
    const other = w.device();
    other.store.set({ ...ok(await other.api.createAccount('Chrome on Android')), claimed: false });
    expect(await other.api.changePassword({ next: 'a brand new password' })).toMatchObject({ code: 'not_named' });
    expect(await other.api.claim('Errors.Owner', PASSWORD)).toMatchObject({ code: 'username_taken', status: 409 });
    expect(await other.api.claim('!', PASSWORD)).toMatchObject({ code: 'bad_username', status: 422 });
    expect(await other.api.claim('someone.new', 'short')).toMatchObject({ code: 'weak_password', status: 422 });
    expect(await a.api.claim('another.name', PASSWORD)).toMatchObject({ code: 'already_named', status: 409 });
    expect(await a.api.removeDevice('00000000-0000-4000-8000-000000000000')).toMatchObject({ code: 'no_such_device', status: 404 });
    expect(await other.api.getGarden()).toMatchObject({ code: 'no_garden', status: 404 });
  }, 60_000);

  it('a document the core refuses is invalid, with the path', async () => {
    const result = await a.api.putGarden('*', { ...V5, version: 4 } as unknown as GardenState);
    expect(result).toMatchObject({ kind: 'error', code: 'invalid', status: 422, path: 'version' });
  }, 60_000);

  it('a rate limit carries the wait', async () => {
    let last: ApiResult<unknown> | null = null;
    for (let i = 0; i < 11; i++) last = await a.api.signIn('ratelimited.name', { password: 'whatever it is' }, 'X');
    expect(last).toMatchObject({ kind: 'error', code: 'too_many_requests', status: 429 });
    const wait = last?.kind === 'error' && last.code === 'too_many_requests' ? last.retryAfterSeconds : null;
    expect(wait).toBeGreaterThan(0);
  }, 60_000);

  it('outdated, on either side, and an answer that names a newer schema', async () => {
    const mine = w.device();
    mine.store.set({ ...ok(await mine.api.createAccount('Chrome on Mac')), claimed: false });
    expect(await mine.api.putGarden('*', { ...V5, version: 6 as 5 }, 6)).toMatchObject({ kind: 'outdated', side: 'server' });
    expect(ok(await mine.api.putGarden('*', V5)).revision).toBe(1);
    expect(await mine.api.putGarden(1, V4, 4)).toMatchObject({ kind: 'outdated', side: 'client' });

    const older = w.device();
    older.store.set({ ...ok(await older.api.createAccount('Chrome on Mac')), claimed: false });
    expect(ok(await older.api.putGarden('*', V4, 4))).toEqual({ revision: 1, schemaVersion: 5, clientOutdated: true });
  }, 60_000);

  it('an unknown device after sign-out is unknown_device', async () => {
    const x = w.device();
    x.store.set({ ...ok(await x.api.createAccount('Chrome on Mac')), claimed: false });
    ok(await x.api.signOut());
    expect(await x.api.me()).toMatchObject({ code: 'unknown_device' });
  }, 60_000);
});

describe('when the server cannot be reached', () => {
  const answer = (status: number, body: string, headers: Record<string, string> = {}) => async () => new Response(body, { status, headers });
  const api = (fetch: typeof globalThis.fetch, timeoutMs?: number) => createApi({ base: TEST_API, token: () => 'tok', fetch, ...(timeoutMs ? { timeoutMs } : {}) });

  it('offline, DNS and a refused connection are one result', async () => {
    const r = await api(async () => Promise.reject(new TypeError('Failed to fetch'))).me();
    expect(r).toEqual({ kind: 'unreachable', reason: 'network' });
  });

  it('a 5xx is unreachable, whatever the body says', async () => {
    expect(await api(answer(503, '<html>maintenance</html>')).me()).toEqual({ kind: 'unreachable', reason: 'server', status: 503 });
    expect(await api(answer(500, '{"error":"internal","message":"Something went wrong."}')).me()).toMatchObject({ kind: 'unreachable', reason: 'server' });
    expect(await api(answer(502, '')).getGarden()).toMatchObject({ kind: 'unreachable', reason: 'server' });
  });

  it('a timeout aborts the request', async () => {
    let aborted = false;
    const hang: typeof fetch = (_url, init) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('aborted', 'AbortError'));
        }),
      );
    expect(await api(hang, 30).me()).toEqual({ kind: 'unreachable', reason: 'timeout' });
    expect(aborted).toBe(true);
  });

  it('a body that stalls after the headers also times out', async () => {
    const stall: typeof fetch = async (_url, init) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
        },
      });
      return new Response(stream, { status: 200 });
    };
    expect(await api(stall, 30).me()).toEqual({ kind: 'unreachable', reason: 'timeout' });
  });

  it('an answer that is not the documented shape is unreachable, not a crash', async () => {
    expect(await api(answer(200, '<html>captive portal</html>')).me()).toEqual({ kind: 'unreachable', reason: 'bad-answer', status: 200 });
    expect(await api(answer(200, '{"accountId":1}')).me()).toMatchObject({ kind: 'unreachable', reason: 'bad-answer' });
    expect(await api(answer(200, '{"revision":"x"}')).getGarden()).toMatchObject({ kind: 'unreachable', reason: 'bad-answer' });
  });

  it('a code this client does not know is `unknown`, with the status and message', async () => {
    expect(await api(answer(418, '{"error":"teapot","message":"short and stout"}')).me()).toEqual({ kind: 'error', status: 418, code: 'unknown', message: 'short and stout' });
    expect(await api(answer(404, 'not json')).me()).toMatchObject({ kind: 'error', status: 404, code: 'unknown', message: '' });
  });

  it('a 429 without the header has no wait', async () => {
    const r = await api(answer(429, '{"error":"too_many_requests","message":"Too many tries."}')).me();
    expect(r).toMatchObject({ code: 'too_many_requests', retryAfterSeconds: null });
  });

  it('never leaves the token in a result or a message', async () => {
    const secret = 'S3CRET-TOKEN-VALUE-0123456789abcdefghijklm';
    const leaky = createApi({ base: TEST_API, token: () => secret, fetch: async () => Promise.reject(new TypeError(`bad ${secret}`)) });
    expect(JSON.stringify(await leaky.me())).not.toContain(secret);
    const echo = createApi({ base: TEST_API, token: () => secret, fetch: answer(400, '{"error":"bad_request","message":"fine"}') });
    expect(JSON.stringify(await echo.me())).not.toContain(secret);
  });
});
