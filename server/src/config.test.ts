import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, requireProxyChoice } from './config.ts';

describe('loadConfig', () => {
  it('defaults to a loopback in-memory development server', () => {
    const c = loadConfig({});
    expect(c).toMatchObject({ production: false, host: '127.0.0.1', port: 8787, databaseUrl: 'pglite:memory', allowedOrigins: [], logLevel: 'info' });
    expect(c.database).toEqual({ kind: 'pglite', dir: undefined });
  });

  it('reads the three documented variables', () => {
    const c = loadConfig({ PORT: '9000', DATABASE_URL: 'pglite:./.data/dev', ALLOWED_ORIGINS: 'https://a.github.io, http://127.0.0.1:5173' });
    expect(c.port).toBe(9000);
    expect(c.database).toEqual({ kind: 'pglite', dir: './.data/dev' });
    expect(c.allowedOrigins).toEqual(['https://a.github.io', 'http://127.0.0.1:5173']);
  });

  it('accepts postgres URLs of both spellings', () => {
    expect(loadConfig({ DATABASE_URL: 'postgres://u:p@db.example:5432/app?sslmode=require' }).database.kind).toBe('postgres');
    expect(loadConfig({ DATABASE_URL: 'postgresql://u@db/app' }).database.kind).toBe('postgres');
  });

  it('binds to every interface only in production', () => {
    const c = loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://u@db/app', ALLOWED_ORIGINS: 'https://a.github.io' });
    expect(c.host).toBe('0.0.0.0');
  });

  it.each([
    ['PORT', { PORT: 'abc' }],
    ['PORT', { PORT: '0' }],
    ['PORT', { PORT: '70000' }],
    ['PORT', { PORT: '80.5' }],
    ['DATABASE_URL', { DATABASE_URL: 'mysql://x' }],
    ['DATABASE_URL', { DATABASE_URL: 'pglite:' }],
    ['DATABASE_URL', { DATABASE_URL: 'postgres://' }],
    ['ALLOWED_ORIGINS', { ALLOWED_ORIGINS: 'example.com' }],
    ['ALLOWED_ORIGINS', { ALLOWED_ORIGINS: 'https://a.github.io/' }],
    ['ALLOWED_ORIGINS', { ALLOWED_ORIGINS: 'https://a.github.io/Ssprout' }],
    ['ALLOWED_ORIGINS', { ALLOWED_ORIGINS: 'ftp://a.example' }],
    ['LOG_LEVEL', { LOG_LEVEL: 'loud' }],
    ['DATABASE_URL', { NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://a.github.io' }],
    ['ALLOWED_ORIGINS', { NODE_ENV: 'production', DATABASE_URL: 'postgres://u@db/app' }],
    ['TRUST_PROXY', { TRUST_PROXY: 'true' }],
    ['TRUST_PROXY', { TRUST_PROXY: '0' }],
    ['TRUST_PROXY', { TRUST_PROXY: '11' }],
    ['TRUST_PROXY', { TRUST_PROXY: '10.0.0.0/33' }],
    ['TRUST_PROXY', { TRUST_PROXY: 'proxy.example' }],
    ['ARGON2_MEMORY_KIB', { ARGON2_MEMORY_KIB: '19455' }],
    ['ARGON2_PASSES', { ARGON2_PASSES: '1' }],
    ['ARGON2_MEMORY_KIB', { ARGON2_MEMORY_KIB: '2000000' }],
    ['ARGON2_PASSES', { ARGON2_PASSES: 'two' }],
    ['ARGON2_CONCURRENCY', { ARGON2_CONCURRENCY: '0' }],
    ['DATABASE_POOL_MAX', { DATABASE_URL: 'postgres://u@db/app', DATABASE_POOL_MAX: '0' }],
    ['DATABASE_MAX_MB', { DATABASE_MAX_MB: 'lots' }],
    ['TRAFFIC_DAY_MB', { TRAFFIC_DAY_MB: 'some' }],
  ])('fails fast naming %s', (name, env) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(name);
  });

  it.each([
    ['postgres://u:p@db.example/app?sslmode=require', true],
    ['postgres://u:p@db.example/app?sslmode=verify-full&channel_binding=require', true],
    ['postgres://u:p@db.example/app?uselibpqcompat=true&sslmode=require', true],
    ['postgres://u@db/app', false],
    ['postgres://u@10.1.2.3/app?sslmode=disable', false],
    ['postgres://u@db.internal/app', false],
  ])('reads TLS from %s in production, always verified', (url, tls) => {
    const { database } = loadConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://a.example', DATABASE_URL: url });
    expect(database).toMatchObject({ kind: 'postgres', tls, poolMax: 5 });
    expect((database as { url: string }).url).not.toMatch(/sslmode|uselibpqcompat/);
  });

  it.each(['postgres://u:secret@db.example/app', 'postgres://u:secret@db.example/app?sslmode=disable', 'postgres://u:secret@db.example/app?sslmode=no-verify', 'postgres://u:secret@db.example/app?sslmode=prefer'])(
    'refuses an unprotected database over the internet: %s',
    (url) => {
      const run = () => loadConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://a.example', DATABASE_URL: url });
      expect(run).toThrow(/sslmode/);
      expect(run).not.toThrow(/secret/);
    },
  );

  it('makes a production server say what stands in front of it', () => {
    expect(() => requireProxyChoice({ NODE_ENV: 'production' })).toThrow('TRUST_PROXY');
    for (const TRUST_PROXY of ['1', 'false']) expect(() => requireProxyChoice({ NODE_ENV: 'production', TRUST_PROXY })).not.toThrow();
    expect(() => requireProxyChoice({})).not.toThrow();
  });

  it('trusts no proxy by default, or a hop count, or listed addresses', () => {
    expect(loadConfig({}).trustProxy).toBe(false);
    expect(loadConfig({ TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(loadConfig({ TRUST_PROXY: '10.0.0.0/8, 127.0.0.1, ::1' }).trustProxy).toEqual(['10.0.0.0/8', '127.0.0.1', '::1']);
  });

  it('hashes at the OWASP floor by default and lets the cost only rise', () => {
    expect(loadConfig({}).argon2).toEqual({ memoryKiB: 19_456, passes: 2, parallelism: 1 });
    expect(loadConfig({ ARGON2_MEMORY_KIB: '47104', ARGON2_PASSES: '3' }).argon2).toEqual({ memoryKiB: 47_104, passes: 3, parallelism: 1 });
  });

  it('never repeats the database URL in an error', () => {
    let message = '';
    try {
      loadConfig({ DATABASE_URL: 'mysql://user:secret@host/db' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('secret');
  });
});
