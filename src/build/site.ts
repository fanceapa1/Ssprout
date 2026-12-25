/**
 * Which site a build is for (ADR 0421, docs/systems/site.md). BUILD-TIME ONLY: read by
 * `vite.config.ts`, `playwright.config.ts` and the scripts.
 */
import { SITE } from '../../site.config.ts';

export type SiteKind =
  /** the app under the old address's path: what `npm run build` makes */
  | 'app'
  /** the app at its own domain: takes gardens in, has a manifest, a sitemap and robots.txt */
  | 'own'
  /** what GitHub Pages deploys: the app, or the move page once `moved` is on */
  | 'pages';

export interface SiteBuild {
  kind: SiteKind;
  /** the path every file is served under */
  base: string;
  /** the address this build is known by: canonical links, the social picture */
  publicUrl: string;
  newUrl: string;
  oldUrl: string;
  moved: boolean;
  /** build the page that hands gardens over instead of the app */
  movePage: boolean;
}

function address(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a full address such as https://example.org/, got "${value}"`);
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error(`${name} must be https, got "${value}"`);
  if (url.search || url.hash) throw new Error(`${name} takes no query and no fragment, got "${value}"`);
  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}

/** `SITE_BUILD` picks the kind; `SITE_URL`, `SITE_OLD_URL` and `SITE_MOVED` stand in for site.config.ts in tests. */
export function siteBuild(env: Record<string, string | undefined> = {}, config: typeof SITE = SITE): SiteBuild {
  const kind = (env.SITE_BUILD || 'app') as SiteKind;
  if (kind !== 'app' && kind !== 'own' && kind !== 'pages') throw new Error(`SITE_BUILD must be app, own or pages, got "${String(kind)}"`);
  const newUrl = address('SITE_URL', env.SITE_URL || config.url);
  const oldUrl = address('SITE_OLD_URL', env.SITE_OLD_URL || config.oldUrl);
  if (new URL(newUrl).origin === new URL(oldUrl).origin) throw new Error('SITE_URL and SITE_OLD_URL are on one origin: there is nothing to move');
  const moved = env.SITE_MOVED ? env.SITE_MOVED === '1' : config.moved;
  const own = kind === 'own';
  const movePage = kind === 'pages' && moved;
  if (movePage && new URL(newUrl).hostname.endsWith('.example')) throw new Error('the move is switched on, but the new address is still the placeholder (site.config.ts, SITE_URL)');
  return { kind, base: new URL(own ? newUrl : oldUrl).pathname, publicUrl: own ? newUrl : oldUrl, newUrl, oldUrl, moved, movePage };
}
