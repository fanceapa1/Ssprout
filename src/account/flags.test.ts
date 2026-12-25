import { afterEach, describe, expect, it, vi } from 'vitest';

async function flags(apiUrl: string | undefined) {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', apiUrl ?? '');
  return import('./flags');
}

afterEach(() => vi.unstubAllEnvs());

describe('accountsBuilt', () => {
  it('is false without an API URL, even an empty one', async () => {
    expect((await flags(undefined)).accountsBuilt).toBe(false);
    expect((await flags('')).accountsBuilt).toBe(false);
  });
  it('is true with one', async () => {
    expect((await flags('https://api.example.org')).accountsBuilt).toBe(true);
  });
});

describe('accountsOn', () => {
  it('needs the build and ?accounts', async () => {
    const built = await flags('https://api.example.org');
    expect(built.accountsOn({ search: '?accounts' })).toBe(true);
    expect(built.accountsOn({ search: '?dev&accounts' })).toBe(true);
    expect(built.accountsOn({ search: '' })).toBe(false);
    expect(built.accountsOn({ search: '?dev' })).toBe(false);
    const bare = await flags(undefined);
    expect(bare.accountsOn({ search: '?accounts' })).toBe(false);
    expect(bare.accountsOn({ search: '?dev&accounts&api=http://127.0.0.1:1' })).toBe(false);
  });
  it('is not released yet', async () => {
    expect((await flags('https://api.example.org')).ACCOUNTS_RELEASED).toBe(false);
  });
});

describe('apiBase', () => {
  it('is the built URL without a trailing slash', async () => {
    const f = await flags('https://api.example.org/');
    expect(f.apiBase({ search: '?accounts' })).toBe('https://api.example.org');
  });
  it('can be overridden by ?dev&api= and only with ?dev', async () => {
    const f = await flags('https://api.example.org');
    expect(f.apiBase({ search: '?dev&accounts&api=http://127.0.0.1:8794/' })).toBe('http://127.0.0.1:8794');
    expect(f.apiBase({ search: '?accounts&api=http://127.0.0.1:8794' })).toBe('https://api.example.org');
  });
  it('is never moved to another machine by a link', async () => {
    const f = await flags('https://api.example.org');
    for (const api of ['https://evil.example', 'http://127.0.0.1.evil.example', 'http://localhost@evil.example', 'http://192.168.1.5:8787', '//evil.example', ''])
      expect(f.apiBase({ search: `?dev&accounts&api=${encodeURIComponent(api)}` }), api).toBe('https://api.example.org');
  });
  it('is empty when not built', async () => {
    expect((await flags(undefined)).apiBase({ search: '?dev&api=http://127.0.0.1:8794' })).toBe('');
  });
});
