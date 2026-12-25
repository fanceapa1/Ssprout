/**
 * Serves the move's spec: the old address as GitHub Pages does, its ten minutes of cache included, and the
 * new one as Cloudflare does, with the headers of the build. Started by playwright.config.ts under
 * E2E_MOVE=1. E2E_OLD_APP: the folder of a released build to start from (docs/TESTING.md › The move).
 */
import { createServer, type RequestListener } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { headersFor, siteHeaders } from '../../src/build/site-headers.ts';
import { moveSites } from './move-sites.ts';

const DIST = resolve(import.meta.dirname, '../../dist-move');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.xml': 'application/xml',
};
const rules = siteHeaders('');
const seen: string[] = [];
let showing = 'app';

const file = async (dir: string, path: string): Promise<[Buffer, string] | null> => {
  const root = dir === 'app' && process.env.E2E_OLD_APP ? resolve(process.env.E2E_OLD_APP) : join(DIST, dir);
  const name = path.endsWith('/') ? `${path}index.html` : path;
  for (const n of [name, `${name}.html`]) {
    const body = await readFile(join(root, n)).catch(() => null);
    if (body) return [body, TYPES[extname(n)] ?? 'application/octet-stream'];
  }
  return null;
};

const old: RequestListener = async (req, res) => {
  const url = new URL(req.url!, moveSites.oldUrl);
  if (url.pathname === '/__show') showing = url.search.slice(1);
  if (url.pathname.startsWith('/__')) return void res.end(JSON.stringify(seen));
  seen.push(req.url!);
  const path = url.pathname.replace(/^\/Ssprout/, '');
  const hit = await file(showing, path);
  const [body, type] = hit ?? (await file(showing, '/404.html')) ?? [Buffer.from('not found'), 'text/plain'];
  res.writeHead(hit ? 200 : 404, { 'content-type': type, 'cache-control': 'max-age=600' }).end(body);
};

const own: RequestListener = async (req, res) => {
  seen.push(req.url!);
  const url = new URL(req.url!, moveSites.newUrl);
  if (url.pathname.endsWith('.html')) return void res.writeHead(307, { location: url.pathname.replace(/\.html$/, '') + url.search }).end();
  const hit = await file('own', url.pathname);
  const [body, type] = hit ?? (await file('own', '/404.html'))!;
  res.writeHead(hit ? 200 : 404, { 'cache-control': 'public, max-age=0, must-revalidate', ...headersFor(url.pathname, rules), 'content-type': type }).end(body);
};

createServer(old).listen(moveSites.oldPort, '127.0.0.1');
createServer(own).listen(moveSites.newPort, 'localhost');
