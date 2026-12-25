import { describe, expect, it } from 'vitest';
import type { Db } from './db.ts';
import { calmDb, isConnectionLost, isDatabaseDown, RETRY_AFTER_SECONDS } from './db-down.ts';
import { ApiError } from './errors.ts';

const failure = (message: string, code?: string): Error => Object.assign(new Error(message), code ? { code } : {});

/** A database whose next calls fail with `errors`, in order, and then work. */
function shaky(...errors: Error[]) {
  const log: string[] = [];
  const step = (what: string): void => {
    log.push(what);
    const error = errors.shift();
    if (error) throw error;
  };
  const inner: Db = {
    query: async (sql) => {
      step(sql);
      return { rows: [] };
    },
    tx: (fn) => fn(inner),
    close: async () => undefined,
  };
  const db: Db = {
    ...inner,
    async tx(fn) {
      step('BEGIN');
      return fn(inner);
    },
  };
  return { db, log };
}

describe('telling a database that is away from a fault', () => {
  it.each([
    ['refused', failure('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED')],
    ['no name', failure('getaddrinfo ENOTFOUND db.example', 'ENOTFOUND')],
    ['slow to wake', failure('timeout exceeded when trying to connect')],
    ['stopping', failure('terminating connection due to administrator command', '57P01')],
    ['starting', failure('the database system is starting up', '57P03')],
    ['no connections left', failure('too many connections for role', '53300')],
    ['disk full', failure('could not extend file because project size limit has been exceeded', '53100')],
    ['out of hours', failure('Your project has exceeded the compute time quota. Upgrade your plan to increase limits.', 'XX000')],
    ['out of traffic', failure('Your project has exceeded the data transfer quota.', 'XX000')],
    ['several addresses', Object.assign(new AggregateError([failure('x', 'ECONNREFUSED')]), {})],
  ])('%s', (_name, error) => expect(isDatabaseDown(error)).toBe(true));

  it.each([
    ['a duplicate', failure('duplicate key value violates unique constraint', '23505')],
    ['bad SQL', failure('syntax error at or near', '42601')],
    ['an answer of ours', new ApiError(409, 'conflict', 'exceeded the quota')],
    ['nothing', undefined],
  ])('not %s', (_name, error) => expect(isDatabaseDown(error)).toBe(false));

  it('knows a broken connection from a refused one', () => {
    expect(isConnectionLost(failure('Connection terminated unexpectedly'))).toBe(true);
    expect(isConnectionLost(failure('connect ECONNREFUSED', 'ECONNREFUSED'))).toBe(false);
  });
});

describe('the calm database', () => {
  const lost = (): Error => failure('Connection terminated unexpectedly');
  const down = (): Error => failure('connect ECONNREFUSED', 'ECONNREFUSED');

  it('answers 503 with Retry-After while the database is away, and tells the log why', async () => {
    const heard: unknown[] = [];
    const db = calmDb(shaky(down(), down()).db, (e) => heard.push(e));
    const expected = { status: 503, code: 'unavailable', retryAfterSeconds: RETRY_AFTER_SECONDS };
    await expect(db.query('SELECT 1')).rejects.toMatchObject(expected);
    await expect(db.tx(async (t) => t.query('SELECT 1'))).rejects.toMatchObject(expected);
    expect(heard).toHaveLength(2);
  });

  it('passes every other error on as it is', async () => {
    const error = failure('duplicate key', '23505');
    await expect(calmDb(shaky(error).db).query('INSERT')).rejects.toBe(error);
  });

  it('reads again once when a kept connection had died, but never writes twice', async () => {
    const read = shaky(lost());
    await calmDb(read.db).query('SELECT 1');
    expect(read.log).toEqual(['SELECT 1', 'SELECT 1']);

    const write = shaky(lost());
    await expect(calmDb(write.db).query('INSERT INTO t VALUES (1)')).rejects.toMatchObject({ status: 503 });
    expect(write.log).toHaveLength(1);

    await expect(calmDb(shaky(lost(), lost()).db).query('SELECT 1')).rejects.toMatchObject({ status: 503 });
  });

  it('begins a transaction again only when nothing of it had run', async () => {
    const unsent = shaky(lost());
    await calmDb(unsent.db).tx((t) => t.query('INSERT'));
    expect(unsent.log).toEqual(['BEGIN', 'BEGIN', 'INSERT']);

    const midway = shaky();
    let runs = 0;
    const db = calmDb({ ...midway.db, tx: (fn) => midway.db.tx(async (t) => { await fn(t); throw lost(); }) });
    await expect(db.tx(async () => { runs += 1; })).rejects.toMatchObject({ status: 503 });
    expect(runs).toBe(1);
  });
});
