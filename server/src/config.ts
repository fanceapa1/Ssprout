import { isIP } from 'node:net';
import { OWASP_FLOOR, meetsFloor, type HashCost } from './auth/hash.ts';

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
  /** Fastify's `trustProxy`: off, a number of proxy hops, or the proxies' addresses (ADR 0407). */
  trustProxy: false | number | string[];
  argon2: HashCost;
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

export function parseTrustProxy(raw: string): false | number | string[] {
  if (raw === '' || raw === 'false') return false;
  if (/^\d+$/.test(raw)) {
    const hops = Number(raw);
    if (hops < 1 || hops > 10) throw new ConfigError(`TRUST_PROXY must be 1 to 10 hops, or proxy addresses, got "${raw}"`);
    return hops;
  }
  const list = raw.split(',').map((s) => s.trim()).filter((s) => s !== '');
  for (const item of list) {
    const [ip, bits, ...rest] = item.split('/');
    const family = isIP(ip ?? '');
    const max = family === 6 ? 128 : 32;
    if (family === 0 || rest.length > 0 || (bits !== undefined && (!/^\d+$/.test(bits) || Number(bits) > max)))
      throw new ConfigError(`TRUST_PROXY: "${item}" is not a hop count, an IP address or a CIDR range (never "true": that trusts any client)`);
  }
  return list;
}

function parseWhole(name: string, raw: string | undefined, fallback: number): number {
  const text = raw?.trim() || String(fallback);
  if (!/^\d{1,9}$/.test(text)) throw new ConfigError(`${name} must be a whole number, got "${text}"`);
  return Number(text);
}

export function parseArgon2(env: Env): HashCost {
  const cost = {
    memoryKiB: parseWhole('ARGON2_MEMORY_KIB', env.ARGON2_MEMORY_KIB, OWASP_FLOOR.memoryKiB),
    passes: parseWhole('ARGON2_PASSES', env.ARGON2_PASSES, OWASP_FLOOR.passes),
    parallelism: parseWhole('ARGON2_PARALLELISM', env.ARGON2_PARALLELISM, OWASP_FLOOR.parallelism),
  };
  if (!meetsFloor(cost))
    throw new ConfigError(`ARGON2_MEMORY_KIB, ARGON2_PASSES and ARGON2_PARALLELISM may only raise the cost above m=${OWASP_FLOOR.memoryKiB}, t=${OWASP_FLOOR.passes}, p=${OWASP_FLOOR.parallelism}`);
  if (cost.memoryKiB > 1_048_576 || cost.passes > 20 || cost.parallelism > 16)
    throw new ConfigError('ARGON2_MEMORY_KIB, ARGON2_PASSES and ARGON2_PARALLELISM are capped at 1048576 KiB, 20 passes and 16 lanes');
  return cost;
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
    trustProxy: parseTrustProxy(env.TRUST_PROXY?.trim() ?? ''),
    argon2: parseArgon2(env),
  };
}
