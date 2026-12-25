import { siteBuild } from '../../src/build/site.ts';

/** The two addresses of the move's spec: two origins, and two sites to a browser (docs/TESTING.md › The move). */
const oldPort = Number(process.env.E2E_OLD_PORT ?? 4175);
const newPort = Number(process.env.E2E_NEW_PORT ?? 4176);

const env = { SITE_URL: `http://localhost:${newPort}/`, SITE_OLD_URL: `http://127.0.0.1:${oldPort}/Ssprout/`, SITE_DRAFTS: '1' };
const vite = (dir: string, build: string) => `${build} npx vite build --outDir dist-move/${dir} --emptyOutDir`;

export const moveSites = {
  oldPort,
  newPort,
  oldUrl: siteBuild(env).oldUrl,
  newUrl: siteBuild(env).newUrl,
  /** what the old address shows: the app as it is today, or the move page */
  control: (what: 'app' | 'move') => `http://127.0.0.1:${oldPort}/__show?${what}`,
  /** every path and query either server was asked for */
  seen: `http://127.0.0.1:${oldPort}/__seen`,
  server: (reuse: boolean) => ({
    command: [vite('app', 'SITE_BUILD=pages SITE_MOVED=0'), vite('move', 'SITE_BUILD=pages SITE_MOVED=1'), vite('own', 'SITE_BUILD=own SITE_MOVED=1'), 'npx tsx tests/e2e/move-server.ts'].join(' && '),
    env: { ...env, E2E_OLD_PORT: String(oldPort), E2E_NEW_PORT: String(newPort) },
    url: `http://127.0.0.1:${oldPort}/__seen`,
    reuseExistingServer: reuse,
    timeout: 300_000,
    stdout: 'ignore' as const,
    stderr: 'pipe' as const,
  }),
};
