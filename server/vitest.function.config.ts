import { defineConfig } from 'vitest/config';

/** The server's own tests, sent through the function entry (docs/systems/deploy.md › Tests). */
export default defineConfig({
  test: {
    include: ['server/src/routes/*.test.ts', 'server/src/auth/*.test.ts', 'server/src/app.test.ts'],
    environment: 'node',
    setupFiles: ['server/src/test/via-function.ts'],
    // TRUST_PROXY belongs to the listening server; function.test.ts has the function's own rule
    testNamePattern: /^(?!.*unless a proxy is trusted)/,
    testTimeout: 30_000,
    maxWorkers: process.env.CI ? undefined : Number(process.env.VITEST_WORKERS ?? 2),
  },
});
