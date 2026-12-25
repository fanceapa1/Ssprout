import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { buildCsp } from './src/account/csp.ts';
import { fontPreloadHrefs } from './src/build/font-preload.ts';
import { siteBuild, type SiteBuild } from './src/build/site.ts';
import { blanks, fillPage, headTags, LEGAL_PAGES, robotsTxt, sitemapXml, webManifest } from './src/build/site-files.ts';
import { headersFile, siteHeaders } from './src/build/site-headers.ts';
import { buildPrecacheManifest, describeBundle, injectPrecache, type OutputFileLike } from './src/build/sw-manifest.ts';
import { computePaintVersion } from './src/paint/paint-version.ts';
import { computeSpriteVersions } from './src/plants/sprite-version.ts';
import { speciesMetaPlugin } from './src/build/species-meta.ts';

const root = import.meta.dirname;

/**
 * Writes the precache manifest and its version into the built `sw.js` (ADR 0229,
 * src/build/sw-manifest.ts). Production builds only: the dev server serves `public/sw.js` as it
 * is, with an empty list and version 'dev'.
 */
function swManifest(moved: boolean): Plugin {
  let base = '/';
  return {
    name: 'sprout:sw-manifest',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    writeBundle(options, bundle) {
      const sw = join(options.dir ?? resolve(root, 'dist'), 'sw.js');
      const files = describeBundle(bundle as unknown as Record<string, OutputFileLike>);
      writeFileSync(sw, injectPrecache(readFileSync(sw, 'utf8'), buildPrecacheManifest(files, { base }), moved));
    },
  };
}

/**
 * Preloads the first view's three fonts from the built `index.html` (ADR 0231,
 * src/build/font-preload.ts), so they load with the HTML's own requests instead of after the JS has
 * built the dock. The hashed names come from the bundle. Production builds only, and not the studio.
 */
function fontPreload(): Plugin {
  let base = '/';
  return {
    name: 'sprout:font-preload',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle || !ctx.filename.endsWith('/index.html')) return;
        const assets = Object.values(ctx.bundle).filter((f) => f.type === 'asset');
        return fontPreloadHrefs(assets, base).map((href) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href },
          injectTo: 'head',
        }));
      },
    },
  };
}

/**
 * The Content-Security-Policy `<meta>` (ADRs 0407, 0421), only in a build that has `VITE_API_URL` or is
 * for the app's own domain. Production builds only, since the dev server injects inline scripts.
 */
function cspMeta(apiUrl: string): Plugin {
  const content = buildCsp(apiUrl);
  return {
    name: 'sprout:csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' }],
  };
}

/** The head tags, the manifest, robots.txt, the sitemap and the headers of this build's address (docs/systems/site.md). */
function siteFiles(site: SiteBuild, apiUrl: string): Plugin {
  const name = (path: string) => path.slice(path.lastIndexOf('/') + 1);
  return {
    name: 'sprout:site-files',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        return { html: fillPage(html, apiUrl !== ''), tags: headTags(name(ctx.path), site) };
      },
    },
    generateBundle() {
      if (site.kind !== 'own') return;
      const emit = (fileName: string, source: string) => this.emitFile({ type: 'asset', fileName, source });
      emit('manifest.webmanifest', webManifest(site));
      emit('robots.txt', robotsTxt(site));
      emit('sitemap.xml', sitemapXml(site, legal));
      emit('_headers', headersFile(siteHeaders(apiUrl)));
      if (toFill.length) console.warn(`[site] ${legal ? 'a draft has' : 'privacy and terms are left out, still to fill in'}: ${toFill.join(', ')}`);
      if (new URL(site.newUrl).hostname.endsWith('.example')) console.warn('[site] the domain in site.config.ts is still the placeholder');
    },
  };
}

/** Every page of the old address is the move page, so any old link and the service worker's page lead there. */
function movePage(): Plugin {
  return {
    name: 'sprout:move-page',
    transformIndexHtml: { order: 'pre', handler: () => readFileSync(resolve(root, 'move.html'), 'utf8') },
  };
}

/** The API origin of this build (ADR 0408): empty in the default build, which then has no account layer. */
const apiUrl = loadEnv('production', root, 'VITE_').VITE_API_URL ?? '';
const site = siteBuild(loadEnv('production', root, 'SITE_'));
/** privacy and terms are published whole or not at all; SITE_DRAFTS=1 is for the specs that read them */
const toFill = LEGAL_PAGES.flatMap((p) => blanks(fillPage(readFileSync(resolve(root, `${p}.html`), 'utf8'), apiUrl !== '')));
const legal = toFill.length === 0 || process.env.SITE_DRAFTS === '1';
const pages = site.movePage ? ['index', '404'] : ['index', 'studio', ...(legal ? LEGAL_PAGES : []), '404'];

export default defineConfig(({ command }) => ({
  base: site.base,
  plugins: [
    speciesMetaPlugin(),
    swManifest(site.movePage),
    fontPreload(),
    ...(site.movePage ? [movePage()] : []),
    siteFiles(site, apiUrl),
    ...(apiUrl || site.kind === 'own' || site.movePage ? [cspMeta(site.movePage ? '' : apiUrl)] : []),
  ],
  define: {
    // literals, so that a build for the old address drops the code that takes gardens in (ADR 0421)
    __TAKES_GARDENS__: JSON.stringify(site.kind === 'own'),
    __NEW_URL__: JSON.stringify(site.newUrl),
    __OLD_URL__: JSON.stringify(site.oldUrl),
    __MOVED__: JSON.stringify(site.moved),
    __LEGAL_PAGES__: JSON.stringify(legal),
    // A hash of every source that affects painted pixels, keying the persistent paint cache
    // (src/paint/persist.ts, ADR 0227). The dev server and Vitest get 'dev', which turns the
    // cache off: their sources change without a rebuild.
    __PAINT_VERSION__: JSON.stringify(command === 'build' ? computePaintVersion(root) : 'dev'),
    // the same per species, for the sprites kept between visits (ADR 0433)
    ...(command === 'build' ? { __SPRITE_VERSIONS__: JSON.stringify(computeSpriteVersions(root)) } : {}),
  },
  // the paint worker loads one garden's painters at a time (ADR 0426): its chunks need ES modules
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
    // multi-page: the garden app, the studio (visual review of every sprite/animation) and the plain pages
    rolldownOptions: {
      input: Object.fromEntries(pages.map((p) => [p === 'index' ? 'main' : p, resolve(root, `${p}.html`)])),
    },
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  test: {
    include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'deploy/*.test.ts', 'scripts/*.test.ts'],
    environment: 'node',
    // The fs module cache does not invalidate import.meta.glob results when new files are
    // added (e.g. a new species), which made the registry miss species (ADR 0004).
    fsModuleCache: false,
    // A few tests simulate hours of garden time or paint every species step by step; they take
    // 1–4 s on an idle laptop and several times that when other agents load the machine.
    // A generous ceiling keeps a slow machine from failing them (docs/TESTING.md).
    testTimeout: 20_000,
    // CPU budget on the owner's laptop (docs/TESTING.md): locally at most 3 test workers
    // instead of one per core; CI keeps the default.
    maxWorkers: process.env.CI ? undefined : Number(process.env.VITEST_WORKERS ?? 3),
    // DOM tests opt in per file with: // @vitest-environment jsdom
  },
}));
