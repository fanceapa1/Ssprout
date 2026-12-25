import { isIP } from 'node:net';
import { OWASP_FLOOR, meetsFloor, type HashCost } from './auth/hash.ts';

export type DatabaseTarget =
  | { kind: 'pglite'; dir: string | undefined }
  | { kind: 'postgres'; url: string; tls: boolean; ca?: string; poolMax?: number };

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
  /** Hashes computed at once in one process; each takes `argon2.memoryKiB`. */
  argon2Concurrency: number;
  /** New gardens and big growth are refused above this size; null for no limit. */
  databaseMaxMb: number | null;
  /** What reading gardens may take of the host's traffic in a day, all clients together; null for no limit. */
  trafficDayMb: number | null;
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

const VERIFIED = new Set(['require', 'verify-ca', 'verify-full']);
const PRIVATE_HOST = /^(\/.*|[^.:]+|.+\.internal|\[::1\]|127\..+|10\..+|192\.168\..+|172\.(1[6-9]|2\d|3[01])\..+)$/;

/** TLS as the URL's `sslmode` asks, always with the certificate checked; the parameter itself is taken out. */
function databaseTls(u: URL, host: string, production: boolean): boolean {
  const mode = u.searchParams.get('sslmode');
  u.searchParams.delete('sslmode');
  u.searchParams.delete('uselibpqcompat');
  if (mode !== null && VERIFIED.has(mode)) return true;
  if (mode !== null && mode !== 'disable') throw new ConfigError(`DATABASE_URL: sslmode=${mode.slice(0, 20)} does not check the server; use sslmode=require (always verified here) or disable`);
  if (production && !PRIVATE_HOST.test(host)) throw new ConfigError('DATABASE_URL must have ?sslmode=require when the database is not on a private network');
  return false;
}

export function parseDatabaseUrl(url: string, production = false): DatabaseTarget {
  if (url.startsWith('pglite:')) {
    const dir = url.slice('pglite:'.length);
    if (dir === '') throw new ConfigError('DATABASE_URL "pglite:" needs "memory" or a folder, e.g. pglite:memory or pglite:./.data/dev');
    return { kind: 'pglite', dir: dir === 'memory' ? undefined : dir };
  }
  if (/^postgres(ql)?:\/\//.test(url)) {
    let u: URL | null = null;
    try {
      u = new URL(url);
    } catch {
      // reported below
    }
    const host = u?.hostname || u?.searchParams.get('host') || '';
    if (u === null || host === '') throw new ConfigError('DATABASE_URL is not a valid postgres://user:password@host/database URL');
    const tls = databaseTls(u, host, production);
    return { kind: 'postgres', url: u.href, tls };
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

function withPool(target: DatabaseTarget, env: Env): DatabaseTarget {
  if (target.kind === 'pglite') return target;
  const poolMax = parseWhole('DATABASE_POOL_MAX', env.DATABASE_POOL_MAX, 5);
  if (poolMax < 1 || poolMax > 50) throw new ConfigError('DATABASE_POOL_MAX must be 1 to 50');
  const ca = env.DATABASE_CA_CERT?.trim();
  return { ...target, poolMax, ...(ca ? { ca } : {}) };
}

/** A long-lived server behind a proxy that nobody named would count every visitor as one address. */
export function requireProxyChoice(env: Env = process.env): void {
  if (env.NODE_ENV === 'production' && !env.TRUST_PROXY?.trim()) throw new ConfigError('TRUST_PROXY is required when NODE_ENV=production: the number of proxies in front, or "false"');
}

export function loadConfig(env: Env = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const databaseUrl = env.DATABASE_URL?.trim() || (production ? '' : 'pglite:memory');
  if (databaseUrl === '') throw new ConfigError('DATABASE_URL is required when NODE_ENV=production');
  const allowedOrigins = parseOrigins(env.ALLOWED_ORIGINS ?? '');
  if (production && allowedOrigins.length === 0) throw new ConfigError('ALLOWED_ORIGINS is required when NODE_ENV=production');
  const logLevel = (env.LOG_LEVEL?.trim() || 'info') as LogLevel;
  if (!LOG_LEVELS.includes(logLevel)) throw new ConfigError(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}, got "${logLevel}"`);
  const argon2Concurrency = parseWhole('ARGON2_CONCURRENCY', env.ARGON2_CONCURRENCY, 2);
  if (argon2Concurrency < 1 || argon2Concurrency > 64) throw new ConfigError('ARGON2_CONCURRENCY must be 1 to 64');
  const databaseMaxMb = env.DATABASE_MAX_MB?.trim() ? parseWhole('DATABASE_MAX_MB', env.DATABASE_MAX_MB, 0) : null;
  const trafficDayMb = env.TRAFFIC_DAY_MB?.trim() ? parseWhole('TRAFFIC_DAY_MB', env.TRAFFIC_DAY_MB, 0) : null;
  const host = env.HOST?.trim() || (production ? '0.0.0.0' : '127.0.0.1');
  return {
    production,
    host,
    port: parsePort(env.PORT?.trim() || '8787'),
    databaseUrl,
    database: withPool(parseDatabaseUrl(databaseUrl, production), env),
    allowedOrigins,
    logLevel,
    trustProxy: parseTrustProxy(env.TRUST_PROXY?.trim() ?? ''),
    argon2: parseArgon2(env),
    argon2Concurrency,
    databaseMaxMb,
    trafficDayMb,
  };
}
