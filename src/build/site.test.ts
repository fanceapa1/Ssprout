import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE } from '../../site.config';
import { buildCsp } from '../account/csp';
import { ACCOUNTS_RELEASED } from '../account/flags';
import { APP_NAME } from '../core/app-name';
import { PAPER } from '../ui/theme-colour';
import { siteBuild } from './site';
import { accountParts, blanks, fillPage, headTags, LEGAL_PAGES, PUBLIC_PAGES, robotsTxt, sitemapXml, SOCIAL_PICTURE, webManifest } from './site-files';
import { headersFile, headersFor, siteHeaders } from './site-headers';

const config = { url: 'https://garden.test/', oldUrl: 'https://someone.github.io/Ssprout/', moved: false };
const own = siteBuild({ SITE_BUILD: 'own' }, config);
const read = (file: string) => readFileSync(resolve(file), 'utf8');

describe('siteBuild', () => {
  it('builds for the old path by default and for / at the own domain', () => {
    expect(siteBuild({}, config)).toMatchObject({ kind: 'app', base: '/Ssprout/', publicUrl: config.oldUrl, movePage: false });
    expect(own).toMatchObject({ base: '/', publicUrl: config.url, movePage: false });
  });
  it('the switch changes what Pages deploys and nothing else', () => {
    const on = { ...config, moved: true };
    expect(siteBuild({ SITE_BUILD: 'pages' }, config).movePage).toBe(false);
    expect(siteBuild({ SITE_BUILD: 'pages' }, on)).toMatchObject({ movePage: true, base: '/Ssprout/' });
    for (const SITE_BUILD of ['app', 'own']) expect(siteBuild({ SITE_BUILD }, on).movePage).toBe(false);
    expect(SITE.moved).toBe(false); // on switch day this line changes with it
  });
  it('never sends anybody to the placeholder', () => {
    expect(() => siteBuild({ SITE_BUILD: 'pages', SITE_MOVED: '1' }, { ...config, url: 'https://studysprout.example/' })).toThrow(/placeholder/);
    expect(siteBuild({ SITE_BUILD: 'pages' }, { ...config, url: 'https://studysprout.example/' }).movePage).toBe(false);
  });
  it('refuses an address that cannot work', () => {
    const with_ = (SITE_URL: string) => () => siteBuild({ SITE_URL }, config);
    for (const bad of ['garden.test', 'http://garden.test/', 'https://garden.test/?a', 'https://someone.github.io/other/']) expect(with_(bad), bad).toThrow();
    expect(siteBuild({ SITE_URL: 'https://garden.test' }, config).newUrl).toBe('https://garden.test/');
    expect(() => siteBuild({ SITE_BUILD: 'x' }, config)).toThrow(/SITE_BUILD/);
  });
});

describe('the site’s files', () => {
  it('names the page and its picture by the full address', () => {
    const tags = headTags('index.html', own).map((t) => [t.attrs.rel ?? t.attrs.property ?? t.attrs.name, t.attrs.href ?? t.attrs.content]);
    expect(tags).toContainEqual(['canonical', 'https://garden.test/']);
    expect(tags).toContainEqual(['og:image', 'https://garden.test/social.jpg']);
    expect(tags).toContainEqual(['manifest', '/manifest.webmanifest']);
    expect(headTags('studio.html', own)).toEqual([]);
  });
  it('gives the old address no manifest, and its move page the new address as canonical', () => {
    expect(headTags('index.html', siteBuild({}, config)).some((t) => t.attrs.rel === 'manifest')).toBe(false);
    expect(headTags('index.html', siteBuild({ SITE_BUILD: 'pages', SITE_MOVED: '1' }, config)).map((t) => t.attrs.href)).toEqual(['https://garden.test/']);
  });
  it('the manifest starts at the base, and every picture it and the head name is there', () => {
    const m = JSON.parse(webManifest(own)) as { name: string; start_url: string; scope: string; icons: { src: string }[] };
    expect(m).toMatchObject({ name: APP_NAME, start_url: '/', scope: '/' });
    for (const f of [...m.icons.map((i) => i.src), '/icons/apple-touch-icon.png', '/favicon.svg', '/favicon.ico', `/${SOCIAL_PICTURE.file}`]) expect(existsSync(resolve(`public${f}`)), f).toBe(true);
  });
  it('robots.txt and the sitemap', () => {
    expect(robotsTxt(own)).toContain('Sitemap: https://garden.test/sitemap.xml');
    expect(sitemapXml(own).match(/<loc>[^<]+/g)).toEqual(['<loc>https://garden.test/', '<loc>https://garden.test/privacy', '<loc>https://garden.test/terms']);
  });
  it('leaves privacy and terms out while a blank is in one, and never takes sign-ups without them', () => {
    expect(sitemapXml(own, false).match(/<loc>[^<]+/g)).toEqual(['<loc>https://garden.test/']);
    const left = LEGAL_PAGES.flatMap((p) => blanks(fillPage(read(`${p}.html`), true)));
    if (ACCOUNTS_RELEASED) expect(left).toEqual([]);
    else expect(left.length).toBeGreaterThan(0); // goes when the owner has filled them in
  });
  it('keeps the parts for this kind of build', () => {
    const html = 'a<!-- if:accounts -->b<!-- end --><!-- if:no-accounts -->c<!-- end -->d';
    expect([accountParts(html, true), accountParts(html, false)]).toEqual(['abd', 'acd']);
    expect(() => accountParts('<!-- if:accounts -->b', true)).toThrow();
  });
  it('every page is whole in both builds, says the name from one place and nothing untrue without accounts', () => {
    for (const file of [...Object.keys(PUBLIC_PAGES), '404.html', 'move.html', 'studio.html']) {
      expect(read(file), file).not.toContain(APP_NAME);
      for (const accounts of [true, false]) expect(fillPage(read(file), accounts), file).not.toMatch(/%APP_NAME%|<!-- (if|end|check)/);
    }
    expect(fillPage(read('privacy.html'), false)).not.toMatch(/sign up|Frankfurt|our server/i);
    expect(blanks(fillPage(read('privacy.html'), true))).toEqual(["owner's name", 'contact address', 'date of release', 'how many days']);
  });
  it('the page starts in the day paper’s colour', () => {
    expect(read('index.html')).toContain(`<meta name="theme-color" content="${PAPER.day}" />`);
  });
});

describe('the headers', () => {
  const rules = siteHeaders('https://api.garden.test');
  it('no path gets a header from two rules, which the host would join', () => {
    for (const path of ['/', '/sw.js', '/assets/main-A1.js', '/icons/icon-192.png', '/favicon.ico', '/social.jpg', '/privacy']) {
      const h = headersFor(path, rules);
      expect(h['X-Frame-Options'], path).toBe('DENY');
      expect((h['Cache-Control'] ?? '').match(/max-age/g)?.length ?? 0, path).toBeLessThan(2);
    }
    expect(headersFor('/assets/x.js', rules)['Cache-Control']).toContain('immutable');
    expect(headersFor('/sw.js', rules)['Cache-Control']).toBe('no-cache');
  });
  it('the policy allows this origin and the API, no frames, no inline script', () => {
    const csp = rules[0]!.headers['Content-Security-Policy']!;
    expect(csp).toContain("connect-src 'self' https://api.garden.test;");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp.match(/script-src [^;]+/)![0]).toBe("script-src 'self'");
    expect(buildCsp('')).toContain("connect-src 'self';");
  });
  it('leaves window.opener alone: gardens arrive through it', () => {
    expect(JSON.stringify(rules)).not.toMatch(/Opener-Policy/i);
  });
  it('is written the way the host reads it', () => {
    expect(headersFile([{ path: '/a', headers: { X: 'y' } }])).toBe('/a\n  X: y\n');
    expect(() => headersFile([{ path: '/a', headers: { X: 'y'.repeat(2000) } }])).toThrow(/2000/);
  });
});
