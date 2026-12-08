export type DatabaseTarget =
  | { kind: 'pglite'; dir: string | undefined }
  | { kind: 'postgres'; url: string };

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Config {
  production: boolean;
  host: string;
  port: number;
  databaseUrl: string;
  database: DatabaseTarget;
  allowedOrigins: string[];
  logLevel: LogLevel;
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

export function parseDatabaseUrl(url: string): DatabaseTarget {
  if (url.startsWith('pglite:')) {
    const dir = url.slice('pglite:'.length);
    if (dir === '') throw new ConfigError('DATABASE_URL "pglite:" needs "memory" or a folder, e.g. pglite:memory or pglite:./.data/dev');
    return { kind: 'pglite', dir: dir === 'memory' ? undefined : dir };
  }
  if (/^postgres(ql)?:\/\//.test(url)) {
    let host = '';
    try {
      const u = new URL(url);
      host = u.hostname || u.searchParams.get('host') || '';
    } catch {
      // reported below
    }
    if (host === '') throw new ConfigError('DATABASE_URL is not a valid postgres://user:password@host/database URL');
    return { kind: 'postgres', url };
  }
  throw new ConfigError('DATABASE_URL must start with pglite:memory, pglite:<folder> or postgres://');
}

export function parseOrigins(list: string): string[] {
  const origins: string[] = [];
  for (const raw of list.split(',')) {
    const item = raw.trim();
    if (item === '') continue;
    let origin: string;
    try {
      const u = new URL(item);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('scheme');
      origin = u.origin;
    } catch {
      throw new ConfigError(`ALLOWED_ORIGINS: "${item}" is not an http(s) origin such as https://example.github.io`);
    }
    if (origin !== item) throw new ConfigError(`ALLOWED_ORIGINS: "${item}" must be written as an origin: ${origin} (no path, no trailing slash)`);
    origins.push(origin);
  }
  return origins;
}

function parsePort(raw: string): number {
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) throw new ConfigError(`PORT must be a whole number from 1 to 65535, got "${raw}"`);
  return port;
}

export function loadConfig(env: Env = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const databaseUrl = env.DATABASE_URL?.trim() || (production ? '' : 'pglite:memory');
  if (databaseUrl === '') throw new ConfigError('DATABASE_URL is required when NODE_ENV=production');
  const allowedOrigins = parseOrigins(env.ALLOWED_ORIGINS ?? '');
  if (production && allowedOrigins.length === 0) throw new ConfigError('ALLOWED_ORIGINS is required when NODE_ENV=production');
  const logLevel = (env.LOG_LEVEL?.trim() || 'info') as LogLevel;
  if (!LOG_LEVELS.includes(logLevel)) throw new ConfigError(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}, got "${logLevel}"`);
  const host = env.HOST?.trim() || (production ? '0.0.0.0' : '127.0.0.1');
  return {
    production,
    host,
    port: parsePort(env.PORT?.trim() || '8787'),
    databaseUrl,
    database: parseDatabaseUrl(databaseUrl),
    allowedOrigins,
    logLevel,
  };
}
