import type { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import type { DatabaseTarget } from './config.ts';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

type Exec = (sql: string, params?: unknown[]) => Promise<unknown[]>;

function inTx(exec: Exec, depth = 0): Db {
  return {
    query: async <T>(sql: string, params?: unknown[]) => ({ rows: (await exec(sql, params)) as T[] }),
    async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
      const name = `sp_${depth + 1}`;
      await exec(`SAVEPOINT ${name}`);
      try {
        const result = await fn(inTx(exec, depth + 1));
        await exec(`RELEASE SAVEPOINT ${name}`);
        return result;
      } catch (error) {
        await exec(`ROLLBACK TO SAVEPOINT ${name}`);
        throw error;
      }
    },
    close: () => Promise.reject(new Error('close() is not available inside a transaction')),
  };
}

function bigintOrNumber(text: string): number | bigint {
  const n = BigInt(text);
  return n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n;
}

function lastRows(result: pg.QueryResult | pg.QueryResult[]): unknown[] {
  const last = Array.isArray(result) ? result.at(-1) : result;
  return last?.rows ?? [];
}

export interface PgOptions {
  /** TLS with the certificate checked. */
  tls?: boolean;
  /** A PEM root for a host that signs its own certificates. */
  ca?: string;
  max?: number;
}

export function pgDb(url: string, { tls = false, ca, max = 10 }: PgOptions = {}): Db {
  const pool = new pg.Pool({
    connectionString: url,
    max,
    ...(tls ? { ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) } } : {}),
    connectionTimeoutMillis: 5_000,
    query_timeout: 30_000,
    idleTimeoutMillis: 30_000,
    types: {
      getTypeParser: (oid, format) => (oid === 20 ? bigintOrNumber : pg.types.getTypeParser(oid, format)),
    },
  });
  pool.on('error', (error) => console.error('postgres: idle client error:', error.message));
  const execOn =
    (target: pg.Pool | pg.PoolClient): Exec =>
    async (sql, params) =>
      lastRows(await target.query(sql, params));
  return {
    ...inTx(execOn(pool)),
    async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query('BEGIN');
        const result = await fn(inTx(execOn(client)));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {
          broken = true;
        });
        throw error;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

export async function pgliteDb(dir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  return wrapPglite(await PGlite.create(dir));
}

export function wrapPglite(pglite: PGlite): Db {
  type Runner = Pick<PGlite, 'query' | 'exec'>;
  const execOn =
    (target: Runner): Exec =>
    async (sql, params) =>
      params === undefined ? ((await target.exec(sql)).at(-1)?.rows ?? []) : (await target.query(sql, params)).rows;
  return {
    ...inTx(execOn(pglite)),
    tx: (fn) => pglite.transaction((tx) => fn(inTx(execOn(tx)))),
    close: () => pglite.close(),
  };
}

export function openDb(target: DatabaseTarget): Promise<Db> {
  return target.kind === 'pglite' ? pgliteDb(target.dir) : Promise.resolve(pgDb(target.url, { tls: target.tls, ca: target.ca, max: target.poolMax }));
}
