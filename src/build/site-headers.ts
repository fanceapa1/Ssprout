/**
 * The response headers of the app's own site (ADR 0421, docs/systems/site.md › Headers), written to
 * `dist/_headers` in Cloudflare's format. BUILD-TIME ONLY.
 */
import { buildCsp } from '../account/csp.ts';

export interface HeaderRule {
  /** a path from the root; `*` at the end matches the rest */
  path: string;
  headers: Record<string, string>;
}

const YEAR = 31_536_000;
const DAY = 'public, max-age=86400';

/**
 * Cloudflare joins the values of a header that two matching rules set, so each path gets its
 * `Cache-Control` from one rule. Pages have none here: the host's own is `max-age=0, must-revalidate`.
 */
export function siteHeaders(apiUrl: string): HeaderRule[] {
  return [
    {
      path: '/*',
      headers: {
        'Content-Security-Policy': `${buildCsp(apiUrl)}; frame-ancestors 'none'`,
        'Strict-Transport-Security': `max-age=${YEAR}; includeSubDomains`,
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
      },
    },
    { path: '/assets/*', headers: { 'Cache-Control': `public, max-age=${YEAR}, immutable` } },
    { path: '/sw.js', headers: { 'Cache-Control': 'no-cache' } },
    ...['/icons/*', '/favicon.svg', '/favicon.ico', '/social.jpg'].map((path) => ({ path, headers: { 'Cache-Control': DAY } })),
  ];
}

const LINE_MAX = 2000;

export function headersFile(rules: readonly HeaderRule[]): string {
  const lines = rules.flatMap((r) => [r.path, ...Object.entries(r.headers).map(([name, value]) => `  ${name}: ${value}`), '']);
  const long = lines.find((l) => l.length > LINE_MAX);
  if (long) throw new Error(`_headers: a line is over ${LINE_MAX} characters: ${long.slice(0, 60)}…`);
  return lines.join('\n');
}

/** The headers a path gets, as the host puts them together. */
export function headersFor(path: string, rules: readonly HeaderRule[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) {
    if (r.path.endsWith('*') ? !path.startsWith(r.path.slice(0, -1)) : path !== r.path) continue;
    for (const [name, value] of Object.entries(r.headers)) out[name] = out[name] === undefined ? value : `${out[name]}, ${value}`;
  }
  return out;
}
