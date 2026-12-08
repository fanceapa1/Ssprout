import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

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
  ])('fails fast naming %s', (name, env) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(name);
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
