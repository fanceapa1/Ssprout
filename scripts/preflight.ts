/**
 * Checks a deployed site and API from the outside, one line per check (docs/systems/deploy.md › Preflight):
 *   npm run deploy:check -- example.com
 *   npm run deploy:check -- --site http://127.0.0.1:4760 --api http://127.0.0.1:8930     (local)
 * It makes one throwaway account and deletes it again. Nothing it prints is secret.
 */
import { randomBytes } from 'node:crypto';
import { resolve4, resolve6, resolveCname } from 'node:dns/promises';
import { connect } from 'node:tls';
import { pathToFileURL } from 'node:url';
import { createDefaultState, STATE_VERSION } from '../src/core/state.ts';

export interface Target {
  site: string;
  api: string;
  /** the commit the API should be on; without it any version passes */
  commit?: string;
}
export interface Result {
  name: string;
  outcome: 'pass' | 'fail' | 'skip';
  detail: string;
}

/** A failed check: what is wrong, and what to do. */
class Problem extends Error {}
class Skip extends Error {}

const expect = (ok: boolean, message: string): void => {
  if (!ok) throw new Problem(message);
};
const isLocal = (url: string): boolean => ['127.0.0.1', 'localhost'].includes(new URL(url).hostname);
const CERT_DAYS = 10;
const ADDRESS_CHECK = 'API: does not believe a made-up address';
/** over twice the server's limit for unknown devices: the calls may reach two copies of it */
const FILL_TRIES = 150;
/** what a caller may claim about its own address */
const CLAIMS: Array<(i: number) => Record<string, string>> = [
  (i) => ({ 'x-forwarded-for': `198.51.100.${i}` }),
  (i) => ({ 'x-forwarded-for': `198.51.100.${i}, 203.0.113.${i}` }),
  (i) => ({ 'x-real-ip': `198.51.100.${i}`, 'cf-connecting-ip': `198.51.100.${i}`, 'true-client-ip': `198.51.100.${i}`, forwarded: `for=198.51.100.${i}` }),
];

async function addresses(host: string): Promise<string[]> {
  const found = await Promise.allSettled([resolve4(host), resolve6(host)]);
  return found.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

function certificate(host: string): Promise<{ days: number; issuer: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port: 443, servername: host, timeout: 10_000 }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      resolve({ days: Math.floor((Date.parse(cert.valid_to) - Date.now()) / 86_400_000), issuer: String(cert.issuer.O ?? 'unknown') });
    });
    socket.on('timeout', () => socket.destroy(new Error('no answer in 10 s')));
    socket.on('error', reject);
  });
}

export async function preflight(target: Target, print: (r: Result) => void = () => undefined): Promise<Result[]> {
  const site = new URL(target.site);
  const api = new URL(target.api);
  const origin = site.origin;
  const results: Result[] = [];

  async function check(name: string, run: () => Promise<string>): Promise<boolean> {
    let result: Result;
    try {
      result = { name, outcome: 'pass', detail: await run() };
    } catch (error) {
      const { message, cause } = error as Error & { cause?: { code?: string } };
      const known = error instanceof Problem || error instanceof Skip;
      result = { name, outcome: error instanceof Skip ? 'skip' : 'fail', detail: known ? message : `no usable answer (${cause?.code ?? message})` };
    }
    results.push(result);
    print(result);
    return result.outcome === 'pass';
  }
  const call = (path: string, init: RequestInit = {}): Promise<Response> =>
    fetch(new URL(path, api), { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...init, headers: { origin, ...(init.headers as Record<string, string>) } });
  const page = (path: string): Promise<Response> => fetch(new URL(path, site), { redirect: 'follow', signal: AbortSignal.timeout(20_000) });

  for (const [what, url] of [['site', site], ['API', api]] as const) {
    await check(`${what}: domain name`, async () => {
      if (isLocal(url.href)) throw new Skip('local address');
      const found = await addresses(url.hostname);
      expect(found.length > 0, `${url.hostname} has no address yet. A new DNS record can take up to an hour.`);
      const alias = await resolveCname(url.hostname).catch(() => [] as string[]);
      return alias.length > 0 ? `points at ${alias.join(', ')}` : `${found.length} addresses`;
    });
    await check(`${what}: certificate`, async () => {
      if (isLocal(url.href)) throw new Skip('local address');
      const { days, issuer } = await certificate(url.hostname);
      expect(days >= CERT_DAYS, `the certificate ends in ${days} days; it should have been renewed by itself`);
      return `${issuer}, ${days} days left`;
    });
  }

  let html = '';
  await check('site: opens', async () => {
    const res = await page('/');
    html = await res.text();
    expect(res.status === 200, `answered ${res.status}`);
    expect(html.includes('assets/'), 'answered, but it is not the app');
    return '200';
  });
  await check('site: security headers', async () => {
    const h = (await page('/')).headers;
    const csp = h.get('content-security-policy') ?? '';
    expect(csp !== '', 'no Content-Security-Policy header: the _headers file did not reach the host');
    expect(csp.includes("frame-ancestors 'none'"), 'the Content-Security-Policy lets other sites frame the app');
    expect(csp.includes(api.origin), `the site was built for another API: its policy does not name ${api.origin}`);
    expect(h.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options is missing');
    if (!isLocal(site.href)) expect(/max-age=\d{7,}/.test(h.get('strict-transport-security') ?? ''), 'Strict-Transport-Security is missing');
    return 'policy, framing, sniffing';
  });
  await check('site: files are cached', async () => {
    const asset = /["'(]([^"'(]*assets\/[^"')]+\.js)/.exec(html)?.[1];
    expect(asset !== undefined, 'no script found in the page');
    const res = await page(asset as string);
    const cache = res.headers.get('cache-control') ?? '';
    expect(res.status === 200, `a script of the page answered ${res.status}`);
    expect(/immutable/.test(cache) && !/no-cache|max-age=0/.test(cache), `a hashed file has "Cache-Control: ${cache}"`);
    return cache;
  });
  await check('site: unknown pages', async () => {
    const res = await page(`/no-such-page-${randomBytes(3).toString('hex')}`);
    expect(res.status === 404, `answered ${res.status} instead of 404`);
    return '404';
  });

  const up = await check('API: health and version', async () => {
    const started = Date.now();
    const res = await call('/v1/health');
    const body = (await res.json().catch(() => null)) as { ok?: boolean; version?: string } | null;
    expect(res.status === 200 && body?.ok === true, `answered ${res.status}`);
    const version = String(body?.version);
    if (target.commit) expect(version.endsWith(`+${target.commit.slice(0, 7)}`), `runs version ${version}, not commit ${target.commit.slice(0, 7)}`);
    return `version ${version}, ${Date.now() - started} ms`;
  });
  if (!up) return results;

  await check('API: lets the site in', async () => {
    const res = await call('/v1/garden', {
      method: 'OPTIONS',
      headers: { 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization,content-type,content-encoding,if-match' },
    });
    expect(res.status === 204, `the browser's question before a save was answered ${res.status}: is ALLOWED_ORIGINS ${origin}?`);
    expect(res.headers.get('access-control-allow-origin') === origin, `it allows ${res.headers.get('access-control-allow-origin')}, not ${origin}`);
    const seen = ((await call('/v1/health')).headers.get('access-control-expose-headers') ?? '').toLowerCase();
    for (const name of ['etag', 'retry-after', 'date']) expect(seen.includes(name), `the ${name} header is hidden from the site`);
    return origin;
  });
  await check('API: keeps other sites out', async () => {
    const res = await call('/v1/health', { headers: { origin: 'https://other-site.example' } });
    expect(res.status === 403, `answered ${res.status} to another site`);
    return '403';
  });
  await check('API: refuses a made-up nightly call', async () => {
    const res = await call('/internal/upkeep', { method: 'POST', headers: { 'content-type': 'application/json', 'x-neon-trigger-invocation-id': 'made-up' }, body: '{"invocation_id":"made-up"}' });
    expect(res.status === 404, `answered ${res.status}: anyone can start the clean-up`);
    return '404';
  });

  await check('API: an account from start to end', async () => {
    const json = { 'content-type': 'application/json' };
    const made = await call('/v1/accounts', { method: 'POST', headers: json, body: JSON.stringify({ deviceName: 'Preflight check' }) });
    expect(made.status === 201, `making an account answered ${made.status}${made.status === 503 ? ': the database is away or out of its monthly hours' : ''}`);
    const { token } = (await made.json()) as { token: string };
    const auth = { authorization: `Bearer ${token}` };
    const put = async (match: string, minutes: number): Promise<Response> => {
      const doc = createDefaultState(Date.UTC(2026, 0, 1));
      doc.settings = { ...doc.settings, lastGoalMinutes: minutes };
      const packed = new Response(new Blob([JSON.stringify({ schemaVersion: STATE_VERSION, doc })]).stream().pipeThrough(new CompressionStream('gzip')));
      return call('/v1/garden', { method: 'PUT', headers: { ...json, ...auth, 'content-encoding': 'gzip', 'if-match': match }, body: await packed.arrayBuffer() });
    };
    let deleted = false;
    try {
      const first = await put('*', 25);
      expect(first.status === 200, `saving a gzipped garden answered ${first.status}`);
      expect(first.headers.get('etag') === '"1"', `the saved garden's ETag is ${first.headers.get('etag')}, not "1": the host changes headers`);
      const read = await call('/v1/garden', { headers: { ...auth, 'accept-encoding': 'gzip' } });
      const back = (await read.json().catch(() => null)) as { revision?: number; doc?: { settings?: { lastGoalMinutes?: number } } } | null;
      expect(read.status === 200 && back?.revision === 1 && back.doc?.settings?.lastGoalMinutes === 25, `reading it back answered ${read.status} with another garden`);
      const same = await call('/v1/garden', { headers: { ...auth, 'if-none-match': '"1"' } });
      expect(same.status === 304, `an unchanged garden answered ${same.status} instead of 304`);
      const stale = await put('"7"', 30);
      expect(stale.status === 412, `saving over a newer garden answered ${stale.status} instead of 412: If-Match does not get through`);
      const second = await put('"1"', 30);
      expect(second.status === 200 && second.headers.get('etag') === '"2"', `a second save answered ${second.status}`);
    } finally {
      deleted = (await call('/v1/me', { method: 'DELETE', headers: auth }).catch(() => null))?.status === 204;
    }
    expect(deleted, 'the test account could not be deleted (it is unnamed, so the nightly clean-up removes it in 13 months)');
    const after = await call('/v1/me', { headers: auth });
    expect(after.status === 401, `the deleted account still answers ${after.status}`);
    return 'made, saved, read, refused a stale save, deleted';
  });
  // last: it uses up this address's budget for unknown devices for a minute
  await check(ADDRESS_CHECK, async () => {
    let sent = 0;
    const refused = async (claim: Record<string, string> = {}): Promise<boolean> => {
      sent += 1;
      const res = await call('/v1/me', { headers: { authorization: `Bearer ${randomBytes(32).toString('base64url')}`, ...claim } });
      expect(res.status === 401 || res.status === 429, `an unknown device was answered ${res.status}`);
      return res.status === 429;
    };
    const fill = async (): Promise<void> => {
      while (!(await refused())) expect(sent < FILL_TRIES, `${sent} calls from here were never refused, so nothing is proven: is a limit switched off? See docs/systems/deploy.md › Client address.`);
    };
    await fill();
    for (const [n, claim] of CLAIMS.entries()) {
      for (let i = 1; !(await refused(claim(10 * n + i))); i++) {
        // let through: another copy of the server that still had room, or the claim was believed
        const full = (await refused()) && (await refused()) && (await refused());
        expect(!full && i < 9, `this computer was refused, and let in again with a made-up address (${Object.keys(claim(0)).join(', ')}). Set the variable CLIENT_ADDRESS to the other value and deploy: docs/systems/deploy.md › Client address.`);
        await fill();
      }
    }
    return `refused after ${sent} calls, whatever address they claimed`;
  });
  return results;
}

/** The last lines: whether all is well, and whether accounts may open, which hangs on the address check alone. */
export function verdict(results: Result[]): string {
  const failed = results.filter((r) => r.outcome === 'fail').length;
  const address = results.find((r) => r.name === ADDRESS_CHECK)?.outcome;
  const lines = [failed === 0 && address === 'pass' ? 'All good.' : `${failed} of ${results.length} checks failed.`];
  if (address !== 'pass') {
    const why = address === 'fail' ? 'the check of made-up addresses failed, so anybody could go around every limit' : 'the check of made-up addresses did not run, so nothing says that the limits hold';
    lines.push(`DO NOT OPEN ACCOUNTS: ${why}.`);
  }
  return lines.join('\n');
}

export function parseTarget(argv: string[]): Target {
  const flag = (name: string): string | undefined => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const commit = flag('--commit');
  const more = commit ? { commit } : {};
  const domain = argv[0]?.startsWith('--') ? undefined : argv[0];
  if (domain) {
    if (!/^[a-z0-9.-]+\.[a-z]+$/.test(domain)) throw new Error(`"${domain}" is not a domain such as example.com`);
    return { site: `https://${domain}/`, api: flag('--api') ?? `https://api.${domain}/`, ...more };
  }
  const site = flag('--site');
  const api = flag('--api');
  if (!site || !api) throw new Error('usage: npm run deploy:check -- example.com [--commit <commit>], or -- --site <address> --api <address>');
  return { site, api, ...more };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = parseTarget(process.argv.slice(2));
    console.log(`Site ${target.site}\nAPI  ${target.api}\n`);
    const results = await preflight(target, ({ name, outcome, detail }) => console.log(`${outcome.toUpperCase().padEnd(5)} ${name}: ${detail}`));
    const last = verdict(results);
    console.log(`\n${last}`);
    process.exitCode = last === 'All good.' ? 0 : 1;
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 2;
  }
}
