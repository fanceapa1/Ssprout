/**
 * Writes `deploy/out/wrangler.json`, what Cloudflare is to do with the built site (docs/systems/deploy.md).
 * Usage: SITE_DOMAIN=example.com node deploy/site.ts, after `npm run build:own`.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Static files only: no code runs on Cloudflare. The domain gets its DNS record and certificate from this. */
export function wranglerConfig(domain: string): object {
  return {
    name: 'study-sprout',
    compatibility_date: '2026-12-01',
    assets: { directory: '../../dist', html_handling: 'auto-trailing-slash', not_found_handling: '404-page' },
    routes: [{ pattern: domain, custom_domain: true }],
    workers_dev: false,
    preview_urls: false,
    send_metrics: false,
  };
}

/** What a build for the own domain must hold; a build for the old address has none of the last three. */
const NEEDED = ['index.html', '404.html', '_headers', 'robots.txt'];

export function missingFiles(dist: string): string[] {
  return NEEDED.filter((file) => !existsSync(`${dist}/${file}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const domain = process.env.SITE_DOMAIN;
  if (!domain) throw new Error('usage: SITE_DOMAIN=example.com node deploy/site.ts');
  const missing = missingFiles('dist');
  if (missing.length > 0) throw new Error(`dist/ is not a build for the own domain (no ${missing.join(', ')}): run "npm run build:own" first`);
  mkdirSync('deploy/out', { recursive: true });
  writeFileSync('deploy/out/wrangler.json', JSON.stringify(wranglerConfig(domain), null, 2));
  console.log(`wrote deploy/out/wrangler.json for ${domain}`);
}
