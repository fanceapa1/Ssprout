import { defineConfig, devices } from '@playwright/test';

/**
 * E2E runs against the production build served by `vite preview`, so tests exercise exactly
 * what ships to GitHub Pages (base path included). See docs/adr/0010-e2e-against-preview-build.md.
 *
 * E2E_PORT overrides the port (use it when several checkouts run e2e at the same time).
 * E2E_REUSE=1 reuses an already running server on that port (fast local iteration; make sure
 * it serves a fresh build).
 * E2E_WORKERS sets local parallelism (default 2): the owner's laptop runs two agents' suites at
 * once, so a local run keeps to two browsers (docs/TESTING.md › CPU budget).
 *
 * Timeouts are sized for a loaded machine (several agents, CI runners): the garden paints in
 * workers and the planting sheet paints every species preview synchronously, which can take
 * seconds under CPU contention. Tests never sleep; they wait for explicit readiness signals
 * (docs/TESTING.md). CI retries once and keeps traces, screenshots and the HTML report.
 *
 * Service workers are blocked by default: the app registers its caching worker at boot (ADR 0230),
 * and a spec must not depend on what an earlier page load cached. The specs about the worker
 * (sw-*.spec.ts, widget.spec.ts) opt in with `test.use({ serviceWorkers: 'allow' })`.
 *
 * `E2E_ACCOUNTS=1` (npm run e2e:accounts) runs the account specs instead, against their own
 * servers (docs/TESTING.md › Account specs); ports E2E_ACCOUNTS_PORT and E2E_API_PORT.
 */
const port = Number(process.env.E2E_PORT ?? 4173);
const accountsPort = Number(process.env.E2E_ACCOUNTS_PORT ?? 4174);
const apiPort = Number(process.env.E2E_API_PORT ?? 8788);
const ci = !!process.env.CI;
const accounts = process.env.E2E_ACCOUNTS === '1';
const accountSpecs = /accounts-[^/]*\.spec\.ts$/;
const reuse = process.env.E2E_REUSE === '1';

process.env.E2E_ACCOUNTS_PORT = String(accountsPort);
process.env.E2E_API_PORT = String(apiPort);

const defaultServer = {
  command: `npm run build && npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
  url: `http://127.0.0.1:${port}/Ssprout/`,
  reuseExistingServer: reuse,
  timeout: 180_000,
  stdout: 'ignore',
  stderr: 'pipe',
} as const;

const accountServers = [
  {
    command: 'npm run server:build && node server/dist/server.mjs',
    env: {
      NODE_ENV: 'production',
      DATABASE_URL: 'pglite:memory',
      HOST: '127.0.0.1',
      PORT: String(apiPort),
      ALLOWED_ORIGINS: `http://127.0.0.1:${accountsPort}`,
      TRUST_PROXY: '1',
      LOG_LEVEL: 'error',
    },
    url: `http://127.0.0.1:${apiPort}/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
  {
    command: `npx vite build --outDir dist-accounts && npx vite preview --outDir dist-accounts --host 127.0.0.1 --port ${accountsPort} --strictPort`,
    env: { VITE_API_URL: `http://127.0.0.1:${apiPort}` },
    url: `http://127.0.0.1:${accountsPort}/Ssprout/`,
    reuseExistingServer: reuse,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
] as const;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: ci ? 2 : Number(process.env.E2E_WORKERS ?? 2),
  outputDir: accounts ? 'test-results-accounts' : 'test-results',
  reporter: ci ? [['github'], ['list'], ['html', { open: 'never', outputFolder: accounts ? 'playwright-report-accounts' : 'playwright-report' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${accounts ? accountsPort : port}/Ssprout/`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
  },
  projects: accounts
    ? [{ name: 'accounts', testMatch: accountSpecs, use: { ...devices['Desktop Chrome'] } }]
    : [{ name: 'chromium', testIgnore: accountSpecs, use: { ...devices['Desktop Chrome'] } }],
  webServer: accounts ? [...accountServers] : defaultServer,
});
