import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../server/src/app.ts';
import { TEST_COST } from '../server/src/auth/testing.ts';
import type { Db } from '../server/src/db.ts';
import { adapter } from '../server/src/dev/serve-function.ts';
import { createHandler, type ClientAddress, type FetchHandler } from '../server/src/function.ts';
import { openTestDb, testConfig } from '../server/src/test/helpers.ts';
import { parseTarget, preflight, verdict, type Result } from './preflight.ts';

let db: Db;
const servers: Server[] = [];

const listen = async (server: Server): Promise<string> => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

interface Faults {
  /** what the host does with an address the caller claims (it should overwrite it) */
  claimed?: 'passed on' | 'added to';
  /** the server's setting */
  reads?: ClientAddress;
  /** the site's header file did not arrive */
  noHeaders?: boolean;
  /** something between the browser and the API drops this request header */
  drops?: string;
}

/** A small deployment: a page with a script, and the API through the function. */
async function deployment({ claimed, reads = 'x-forwarded-for', noHeaders = false, drops }: Faults = {}): Promise<{ site: string; api: string }> {
  let handle: FetchHandler = async () => new Response(null, { status: 500 });
  const passing: FetchHandler = async (request) => {
    if (drops) request.headers.delete(drops);
    return handle(request);
  };
  const api = await listen(createServer((req, res) => void adapter(passing, { keepForwardedFor: claimed === 'passed on', appendForwardedFor: claimed === 'added to' })(req, res)));
  const site = await listen(
    createServer((req, res) => {
      if (!noHeaders) {
        res.setHeader('content-security-policy', `default-src 'self'; connect-src 'self' ${api}; frame-ancestors 'none'`);
        res.setHeader('x-content-type-options', 'nosniff');
      }
      if (req.url === '/') res.end('<script type="module" src="/assets/main-abc.js"></script>');
      else if (req.url === '/assets/main-abc.js') res.setHeader('cache-control', 'public, max-age=31536000, immutable').end('1');
      else res.writeHead(404).end();
    }),
  );
  const app = buildApp({ db, config: testConfig({ ALLOWED_ORIGINS: site }), auth: { cost: TEST_COST } });
  handle = createHandler(app, { clientAddress: reads, upkeep: async () => undefined });
  return { site, api };
}

const outcomes = (results: Result[], outcome: Result['outcome']): string[] => results.filter((r) => r.outcome === outcome).map((r) => r.name);

beforeAll(async () => {
  db = await openTestDb();
}, 60_000);

afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
  await db.close();
});

describe('the preflight', () => {
  it('passes a working deployment and leaves no account behind', async () => {
    const results = await preflight(await deployment());
    expect(results.filter((r) => r.outcome === 'fail')).toEqual([]);
    expect(outcomes(results, 'pass')).toHaveLength(10);
    expect(outcomes(results, 'skip')).toHaveLength(4);
    expect((await db.query('SELECT id FROM accounts')).rows).toEqual([]);
  });

  it.each([
    ['passes on', { claimed: 'passed on' }],
    ['adds to', { claimed: 'added to' }],
  ] as const)('notices a host that %s a made-up address, and says that accounts must stay closed', async (_what, faults) => {
    const results = await preflight(await deployment(faults));
    expect(outcomes(results, 'fail')).toEqual(['API: does not believe a made-up address']);
    expect(results.at(-1)?.detail).toContain('CLIENT_ADDRESS');
    expect(verdict(results)).toMatch(/^DO NOT OPEN ACCOUNTS/m);
  });

  it('passes with the last entry where the host adds to the list, but not where it passes the list on', async () => {
    expect(outcomes(await preflight(await deployment({ claimed: 'added to', reads: 'x-forwarded-for-last' })), 'fail')).toEqual([]);
    expect(outcomes(await preflight(await deployment({ claimed: 'passed on', reads: 'x-forwarded-for-last' })), 'fail')).toEqual(['API: does not believe a made-up address']);
  });

  it('lets accounts open only when the address check has passed', async () => {
    const good = await preflight(await deployment());
    expect(verdict(good)).toBe('All good.');
    expect(verdict(good.slice(0, -1))).toMatch(/^DO NOT OPEN ACCOUNTS.*did not run/m);
    expect(verdict(good.map((r, i) => (i === 0 ? { ...r, outcome: 'fail' as const } : r)))).not.toContain('DO NOT OPEN');
  });

  it('notices missing site headers', async () => {
    const results = await preflight(await deployment({ noHeaders: true }));
    expect(outcomes(results, 'fail')).toEqual(['site: security headers']);
  });

  it('notices a request header that gets lost, and still deletes its account', async () => {
    const results = await preflight(await deployment({ drops: 'if-none-match' }));
    expect(outcomes(results, 'fail')).toEqual(['API: an account from start to end']);
    expect(results.find((r) => r.outcome === 'fail')?.detail).toContain('304');
    expect((await db.query('SELECT id FROM accounts')).rows).toEqual([]);
  });

  it('stops after the health check when the API does not answer or is another version', async () => {
    const target = await deployment();
    const old = await preflight({ ...target, commit: 'abcdef1234' });
    expect(old.at(-1)).toMatchObject({ name: 'API: health and version', outcome: 'fail', detail: expect.stringContaining('abcdef1') });
    const none = await preflight({ ...target, api: 'http://127.0.0.1:1' });
    expect(none.at(-1)).toMatchObject({ name: 'API: health and version', outcome: 'fail' });
  });

  it('reads its target from a domain or two addresses', () => {
    expect(parseTarget(['garden.example', '--commit', 'abc'])).toEqual({ site: 'https://garden.example/', api: 'https://api.garden.example/', commit: 'abc' });
    expect(parseTarget(['--site', 'http://a', '--api', 'http://b'])).toEqual({ site: 'http://a', api: 'http://b' });
    expect(() => parseTarget(['https://garden.example'])).toThrow('not a domain');
    expect(() => parseTarget([])).toThrow('usage');
  });
});
