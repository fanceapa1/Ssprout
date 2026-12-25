import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDefaultState } from '../../src/core/state.ts';
import { buildApp } from './app.ts';
import { bearer } from './auth/test-app.ts';
import { TEST_COST } from './auth/testing.ts';
import type { Db } from './db.ts';
import { calmDb } from './db-down.ts';
import { adapter } from './dev/serve-function.ts';
import { clientAddress, createHandler, lazily, NO_ADDRESS, parseClientAddress, TRIGGER_HEADER, UPKEEP_PATH, type FetchHandler } from './function.ts';
import { GARDEN_WIRE_MAX } from './garden.ts';
import { openTestDb, testConfig } from './test/helpers.ts';

const SITE = 'https://garden.example';
const API = 'https://api.garden.example';

let db: Db;
let handle: FetchHandler;
let upkeeps = 0;
const closing: Array<() => Promise<unknown>> = [];

function handlerOn(on: Db, options: Partial<Parameters<typeof createHandler>[1]> = {}): FetchHandler {
  const app = buildApp({ db: on, config: testConfig({ ALLOWED_ORIGINS: SITE }), auth: { cost: TEST_COST } });
  closing.push(() => app.close());
  return createHandler(app, { clientAddress: 'x-forwarded-for', ...options });
}

beforeAll(async () => {
  db = await openTestDb();
  handle = handlerOn(db, { upkeep: async () => void (upkeeps += 1) });
}, 60_000);

afterAll(async () => {
  for (const close of closing) await close();
  await db.close();
});

const call = (path: string, init: RequestInit = {}): Promise<Response> => handle(new Request(`${API}${path}`, init));
const device = async (): Promise<string> => {
  const res = await call('/v1/accounts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"deviceName":"Phone"}' });
  expect(res.status).toBe(201);
  return ((await res.json()) as { token: string }).token;
};

describe('requests and answers through the function', () => {
  it('keeps headers both ways: origin, exposed headers, no connection headers', async () => {
    const res = await call('/v1/health?x=1', { headers: { origin: SITE } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
    expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(res.headers.get('access-control-expose-headers')).toContain('ETag');
    for (const name of ['connection', 'transfer-encoding', 'content-length', 'keep-alive']) expect(res.headers.has(name)).toBe(false);
    expect((await call('/v1/health', { headers: { origin: 'https://other.example' } })).status).toBe(403);
  });

  it('answers a preflight, an unchanged garden and a deletion without a body', async () => {
    const asked = await call('/v1/garden', { method: 'OPTIONS', headers: { origin: SITE, 'access-control-request-method': 'PUT' } });
    expect([asked.status, asked.body]).toEqual([204, null]);
    const token = await device();
    const json = { ...bearer(token), 'content-type': 'application/json' };
    const doc = createDefaultState(0);
    const saved = await call('/v1/garden', { method: 'PUT', headers: { ...json, 'if-match': '*' }, body: JSON.stringify({ schemaVersion: doc.version, doc }) });
    expect([saved.status, saved.headers.get('etag')]).toEqual([200, '"1"']);
    const same = await call('/v1/garden', { headers: { ...bearer(token), 'if-none-match': '"1"' } });
    expect([same.status, same.body, same.headers.get('etag')]).toEqual([304, null, '"1"']);
    const gone = await call('/v1/me', { method: 'DELETE', headers: bearer(token) });
    expect([gone.status, gone.body]).toEqual([204, null]);
  });

  it('passes gzip through untouched in both directions', async () => {
    const token = await device();
    const doc = { ...createDefaultState(0), tips: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`tip-${i}`, 'seen'])) };
    const body = gzipSync(JSON.stringify({ schemaVersion: doc.version, doc }));
    const saved = await call('/v1/garden', { method: 'PUT', headers: { ...bearer(token), 'content-type': 'application/json', 'content-encoding': 'gzip', 'if-match': '*' }, body });
    expect(saved.status).toBe(200);
    const read = await call('/v1/garden', { headers: { ...bearer(token), 'accept-encoding': 'gzip' } });
    expect(read.headers.get('content-encoding')).toBe('gzip');
    expect(JSON.parse(gunzipSync(await read.arrayBuffer()).toString()).doc).toEqual(doc);
  });

  it('stops reading a body over the limit and answers 413 like the server does', async () => {
    const token = await device();
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        sent += 65_536;
        c.enqueue(new Uint8Array(65_536));
      },
    });
    const init = { method: 'PUT', headers: { ...bearer(token), origin: SITE, 'content-type': 'application/json', 'if-match': '*' }, body: endless, duplex: 'half' };
    const res = await call('/v1/garden', init as RequestInit);
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: 'payload_too_large' });
    expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(sent).toBeLessThan(GARDEN_WIRE_MAX + 4 * 65_536);
  });
});

describe('the client’s address', () => {
  const from = (value: string): Headers => new Headers({ 'x-forwarded-for': value });

  it('is read only when the setting says so', () => {
    expect(parseClientAddress(undefined)).toBe('none');
    expect(parseClientAddress('X-Forwarded-For')).toBe('x-forwarded-for');
    expect(() => parseClientAddress('true')).toThrow('CLIENT_ADDRESS');
    expect(clientAddress(from('203.0.113.9'), 'none')).toBe(NO_ADDRESS);
  });

  it('is the first entry, if that is an address', () => {
    expect(clientAddress(from('203.0.113.9, 10.0.0.1'), 'x-forwarded-for')).toBe('203.0.113.9');
    expect(clientAddress(from('2001:db8::1'), 'x-forwarded-for')).toBe('2001:db8::1');
    expect(clientAddress(from('unknown, 10.0.0.1'), 'x-forwarded-for')).toBe(NO_ADDRESS);
    expect(clientAddress(new Headers(), 'x-forwarded-for')).toBe(NO_ADDRESS);
  });

  it('is the last entry where the host adds to what the caller sent', () => {
    expect(parseClientAddress('x-forwarded-for-last')).toBe('x-forwarded-for-last');
    expect(clientAddress(from('198.51.100.1, 203.0.113.9'), 'x-forwarded-for-last')).toBe('203.0.113.9');
    expect(clientAddress(from('203.0.113.9'), 'x-forwarded-for-last')).toBe('203.0.113.9');
    expect(clientAddress(from('203.0.113.9, unknown'), 'x-forwarded-for-last')).toBe(NO_ADDRESS);
  });

  it('is what the limits count', async () => {
    const guess = (address: string): Promise<Response> => call('/v1/me', { headers: { ...bearer('A'.repeat(43)), 'x-forwarded-for': address } });
    const seen: number[] = [];
    for (let i = 0; i < 61; i++) seen.push((await guess('203.0.113.50')).status);
    expect(seen.slice(0, 60).every((s) => s === 401)).toBe(true);
    expect(seen[60]).toBe(429);
    expect((await guess('203.0.113.51')).status).toBe(401);
  });
});

describe('the nightly call', () => {
  it('runs the clean-up for the host’s trigger and for nobody else', async () => {
    const trigger = (headers: Record<string, string>): Promise<Response> => call(UPKEEP_PATH, { method: 'POST', headers, body: '{}' });
    upkeeps = 0;
    expect((await trigger({ 'content-type': 'application/json' })).status).toBe(404);
    expect((await call(UPKEEP_PATH, { headers: { [TRIGGER_HEADER]: 'x' } })).status).toBe(404);
    expect(upkeeps).toBe(0);
    expect((await trigger({ [TRIGGER_HEADER]: 'x' })).status).toBe(200);
    expect(upkeeps).toBe(1);
  });

  it('asks to be called again when it failed, and does not exist where it is not given', async () => {
    const init = { method: 'POST', headers: { [TRIGGER_HEADER]: 'x' } };
    const failing = await handlerOn(db, { upkeep: () => Promise.reject(new Error('away')) })(new Request(`${API}${UPKEEP_PATH}`, init));
    expect([failing.status, failing.headers.get('retry-after')]).toEqual([503, '600']);
    expect((await handlerOn(db)(new Request(`${API}${UPKEEP_PATH}`, init))).status).toBe(404);
  });
});

describe('when something is away', () => {
  it('answers 503 with Retry-After and the CORS headers while the database sleeps or is out of hours', async () => {
    const away = Object.assign(new Error('Your project has exceeded the compute time quota.'), { code: 'XX000' });
    const down = calmDb({ query: () => Promise.reject(away), tx: () => Promise.reject(away), close: async () => undefined });
    const res = await handlerOn(down)(new Request(`${API}/v1/garden`, { headers: { ...bearer('B'.repeat(43)), origin: SITE } }));
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('30');
    expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(await res.json()).toEqual({ error: 'unavailable', message: expect.not.stringContaining('quota') });
  });

  it('builds once for many calls, and tries again after a failed start', async () => {
    let builds = 0;
    const errors: unknown[] = [];
    const lazy = lazily(
      async () => {
        builds += 1;
        if (builds === 1) throw new Error('no settings');
        return async () => new Response('ok');
      },
      (e) => errors.push(e),
    );
    const ask = (): Promise<Response> => lazy(new Request(API));
    expect((await ask()).status).toBe(503);
    expect(await Promise.all([ask(), ask(), ask()]).then((all) => all.map((r) => r.status))).toEqual([200, 200, 200]);
    expect([builds, errors.length]).toEqual([2, 1]);
  });
});

describe('the local stand-in for the host', () => {
  it('drops client-set host headers, as the host does', async () => {
    const server = createServer((req, res) => void adapter(handle)(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect((await fetch(`${base}${UPKEEP_PATH}`, { method: 'POST', headers: { [TRIGGER_HEADER]: 'forged' } })).status).toBe(404);
      expect((await fetch(`${base}/v1/health`)).status).toBe(200);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
