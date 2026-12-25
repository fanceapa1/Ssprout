/**
 * What a site needs beside the app (ADR 0421, docs/systems/site.md): the head tags, the web app
 * manifest, robots.txt, the sitemap and the parts of a page that depend on the build. BUILD-TIME ONLY.
 */
import { APP_NAME } from '../core/app-name.ts';
import { PAPER } from '../ui/theme-colour.ts';
import type { SiteBuild } from './site.ts';

export const SITE_LINE = 'A study timer that grows a painted garden. Each session is a plant, from seed to bloom, while you work.';
export const SOCIAL_PICTURE = { file: 'social.jpg', width: 1200, height: 630, alt: `A watercolour garden with a pond, and the words ${APP_NAME}` } as const;

export interface HeadTag {
  tag: 'meta' | 'link';
  attrs: Record<string, string>;
  injectTo: 'head';
}
const meta = (name: string, content: string): HeadTag => ({ tag: 'meta', attrs: { name, content }, injectTo: 'head' });
const og = (property: string, content: string): HeadTag => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' });
const link = (rel: string, href: string, more: Record<string, string> = {}): HeadTag => ({ tag: 'link', attrs: { rel, href, ...more }, injectTo: 'head' });

/** The pages people may find, by file. Cloudflare and Pages both serve them without `.html`. */
export const PUBLIC_PAGES: Readonly<Record<string, { path: string; title: string }>> = {
  'index.html': { path: '', title: `${APP_NAME}: a study timer that grows a garden` },
  'privacy.html': { path: 'privacy', title: `Privacy · ${APP_NAME}` },
  'terms.html': { path: 'terms', title: `Terms · ${APP_NAME}` },
};

/** The tags of one page's head that depend on where it is served. */
export function headTags(file: string, site: SiteBuild): HeadTag[] {
  const page = PUBLIC_PAGES[file];
  if (!page) return [];
  if (site.movePage) return [link('canonical', site.newUrl)];
  const url = site.publicUrl + page.path;
  const picture = site.publicUrl + SOCIAL_PICTURE.file;
  return [
    link('canonical', url),
    og('og:type', 'website'),
    og('og:site_name', APP_NAME),
    og('og:title', page.title),
    og('og:description', SITE_LINE),
    og('og:url', url),
    og('og:image', picture),
    og('og:image:width', String(SOCIAL_PICTURE.width)),
    og('og:image:height', String(SOCIAL_PICTURE.height)),
    og('og:image:alt', SOCIAL_PICTURE.alt),
    meta('twitter:card', 'summary_large_image'),
    // the old address gets none: an installed app there would keep a garden of its own (ADR 0421)
    ...(site.kind === 'own' ? [link('manifest', `${site.base}manifest.webmanifest`)] : []),
  ];
}

export function webManifest(site: SiteBuild): string {
  const icon = (file: string, size: number, purpose = 'any') => ({ src: `${site.base}icons/${file}`, sizes: `${size}x${size}`, type: 'image/png', purpose });
  return JSON.stringify(
    {
      id: site.base,
      name: APP_NAME,
      short_name: APP_NAME,
      description: SITE_LINE,
      lang: 'en',
      start_url: site.base,
      scope: site.base,
      display: 'standalone',
      background_color: PAPER.day,
      theme_color: PAPER.day,
      categories: ['education', 'productivity'],
      icons: [icon('icon-192.png', 192), icon('icon-512.png', 512), icon('icon-maskable-512.png', 512, 'maskable')],
    },
    null,
    2,
  );
}

export const robotsTxt = (site: SiteBuild): string => `User-agent: *\nAllow: /\n\nSitemap: ${site.newUrl}sitemap.xml\n`;

/** The pages the owner has to complete: left out of a build, links and all, while a blank is in one. */
export const LEGAL_PAGES = ['privacy', 'terms'] as const;

export function sitemapXml(site: SiteBuild, legal = true): string {
  const pages = Object.values(PUBLIC_PAGES).filter((p) => legal || !(LEGAL_PAGES as readonly string[]).includes(p.path));
  const urls = pages.map((p) => `  <url><loc>${site.newUrl}${p.path}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/** What a page's HTML takes from the build: the app's name, and the parts for a build with or without accounts. */
export const fillPage = (html: string, accounts: boolean): string => accountParts(html.replace(/ *<!-- check: [\s\S]*?-->\n?/g, ''), accounts).replaceAll('%APP_NAME%', APP_NAME);

/** What the owner still has to write into a page. */
export const blanks = (html: string): string[] => [...html.matchAll(/<mark>([\s\S]*?)<\/mark>/g)].map((m) => m[1]!);

/** Keeps the `<!-- if:accounts -->…<!-- end -->` parts of a page in a build with accounts, the `if:no-accounts` ones in one without. */
export function accountParts(html: string, accounts: boolean): string {
  const out = html.replace(/<!-- if:(accounts|no-accounts) -->([\s\S]*?)<!-- end -->/g, (_all, kind: string, body: string) => ((kind === 'accounts') === accounts ? body : ''));
  if (/<!-- (if:|end)/.test(out)) throw new Error('a page has an unclosed <!-- if:… --> part');
  return out;
}
