import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import { openTestDb, testConfig } from './test/helpers.ts';

const PAGES = 'https://owner.github.io';
const PREFLIGHT = { 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization,content-type,if-match' };

let db: Db;
let app: FastifyInstance;

async function appFor(env: Record<string, string>): Promise<FastifyInstance> {
  const built = buildApp({ db, config: testConfig(env) });
  await built.ready();
  return built;
}

beforeAll(async () => {
  db = await openTestDb();
  app = await appFor({ ALLOWED_ORIGINS: PAGES });
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.close();
});

describe('health', () => {
  it('answers ok with the version', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, version: expect.stringMatching(/^\d+\.\d+\.\d+/) });
  });

  it('exposes the database and config to routes', () => {
    expect(app.db).toBe(db);
    expect(app.config.allowedOrigins).toEqual([PAGES]);
  });
});

describe('errors', () => {
  it('answers an unknown route as { error, message }', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/nothing' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'not_found', message: expect.any(String) });
  });

  it('maps client errors thrown by routes and by Fastify', async () => {
    const local = buildApp({ db, config: testConfig() });
    local.get('/boom/api', () => {
      throw new ApiError(409, 'conflict', 'Taken.');
    });
    local.post('/boom/json', () => ({ ok: true }));
    expect((await local.inject({ method: 'GET', url: '/boom/api' })).json()).toEqual({ error: 'conflict', message: 'Taken.' });
    const bad = await local.inject({ method: 'POST', url: '/boom/json', headers: { 'content-type': 'application/json' }, payload: '{nope' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'bad_request', message: expect.any(String) });
    await local.close();
  });

  it('hides the detail of a server error', async () => {
    const local = buildApp({ db, config: testConfig() });
    local.get('/boom/server', () => {
      throw new Error('secret detail');
    });
    const res = await local.inject({ method: 'GET', url: '/boom/server' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'internal', message: 'Something went wrong.' });
    await local.close();
  });
});

describe('cors', () => {
  it('passes a preflight from the allowed origin', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/v1/health', headers: { origin: PAGES, ...PREFLIGHT } });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(PAGES);
    expect(res.headers['access-control-allow-methods']).toBe('GET, PUT, POST, PATCH, DELETE');
    expect(res.headers['access-control-allow-headers']).toBe('Authorization, Content-Type, Content-Encoding, If-Match, If-None-Match');
    expect(res.headers['access-control-max-age']).toBe('7200');
  });

  it('refuses a preflight from another origin', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/v1/health', headers: { origin: 'https://evil.example', ...PREFLIGHT } });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'origin_not_allowed', message: expect.any(String) });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('refuses an actual request from another origin and marks the allowed one', async () => {
    const bad = await app.inject({ method: 'GET', url: '/v1/health', headers: { origin: 'https://evil.example' } });
    expect(bad.statusCode).toBe(403);
    const good = await app.inject({ method: 'GET', url: '/v1/health', headers: { origin: PAGES } });
    expect(good.statusCode).toBe(200);
    expect(good.headers['access-control-allow-origin']).toBe(PAGES);
    expect(good.headers['access-control-expose-headers']).toBe('ETag, Retry-After, Date');
  });

  it('lists Date among the exposed headers, and a real response carries one', async () => {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    try {
      const res = await fetch(`${address}/v1/health`, { headers: { origin: PAGES } });
      const exposed = (res.headers.get('access-control-expose-headers') ?? '').split(',').map((h) => h.trim().toLowerCase());
      expect(exposed).toContain('date');
      expect(Number.isFinite(Date.parse(res.headers.get('date') ?? ''))).toBe(true);
    } finally {
      await app.close();
      app = await appFor({ ALLOWED_ORIGINS: PAGES });
    }
  });

  it('serves requests that carry no Origin header', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('allows loopback origins in development only', async () => {
    const dev = await appFor({});
    const prod = await appFor({ NODE_ENV: 'production', DATABASE_URL: 'postgres://u@db/app', ALLOWED_ORIGINS: PAGES });
    for (const origin of ['http://127.0.0.1:5173', 'http://localhost:4173']) {
      expect((await dev.inject({ method: 'GET', url: '/v1/health', headers: { origin } })).statusCode).toBe(200);
      expect((await prod.inject({ method: 'GET', url: '/v1/health', headers: { origin } })).statusCode).toBe(403);
    }
    expect((await dev.inject({ method: 'GET', url: '/v1/health', headers: { origin: 'http://127.0.0.1.evil.example:80' } })).statusCode).toBe(403);
    await dev.close();
    await prod.close();
  });
});
