import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { missingFiles, wranglerConfig } from './site.ts';

it('serves files only, on the domain only', () => {
  const config = wranglerConfig('garden.example') as Record<string, unknown>;
  expect(config).toMatchObject({ routes: [{ pattern: 'garden.example', custom_domain: true }], workers_dev: false, preview_urls: false });
  expect(config).not.toHaveProperty('main');
});

it('knows a build for the old address from one for the domain', () => {
  const dist = mkdtempSync(join(tmpdir(), 'dist-'));
  try {
    writeFileSync(join(dist, 'index.html'), '');
    expect(missingFiles(dist)).toEqual(['404.html', '_headers', 'robots.txt']);
    for (const f of ['404.html', '_headers', 'robots.txt']) writeFileSync(join(dist, f), '');
    expect(missingFiles(dist)).toEqual([]);
  } finally {
    rmSync(dist, { recursive: true });
  }
});
