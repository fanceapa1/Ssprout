import type { Db } from './db.ts';
import { ApiError } from './errors.ts';

export const RETRY_AFTER_SECONDS = 30;

const NODE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);
/** Classes: 08 connection, 53 out of room or connections, 57P the server is stopping or starting. */
const SQLSTATE = /^(08|53|57P0)/;
const LOST = /connection terminated|connection error and is not queryable|terminating connection|connection ended unexpectedly/i;
const DOWN = /timeout exceeded when trying to connect|connect to compute|control plane|endpoint (is|has been) (disabled|suspended)|exceeded the .*(quota|limit|allowance)|compute time quota|data transfer quota|too many connections/i;

const fieldsOf = (error: unknown): { code: string; message: string } => {
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  return { code: typeof e.code === 'string' ? e.code : '', message: typeof e.message === 'string' ? e.message : '' };
};

/** The connection broke: nothing says the database itself is away. */
export function isConnectionLost(error: unknown): boolean {
  const { code, message } = fieldsOf(error);
  return code === 'ECONNRESET' || code === 'EPIPE' || code === '57P01' || LOST.test(message);
}

/** The database is asleep, starting, full or out of its monthly quota: not a fault of the request. */
export function isDatabaseDown(error: unknown): boolean {
  if (error instanceof ApiError) return false;
  const inner = (error as { errors?: unknown })?.errors;
  if (Array.isArray(inner) && inner.some(isDatabaseDown)) return true;
  const { code, message } = fieldsOf(error);
  return NODE_CODES.has(code) || SQLSTATE.test(code) || DOWN.test(message) || isConnectionLost(error);
}

/**
 * `db`, answering `503 unavailable` with `Retry-After` while the database is away. A pooled connection
 * that died while the process slept is replaced once, and only where nothing can have been written yet.
 */
export function calmDb(db: Db, onDown: (error: unknown) => void = () => undefined): Db {
  const answer = (error: unknown): unknown => {
    if (!isDatabaseDown(error)) return error;
    onDown(error);
    return new ApiError(503, 'unavailable', 'The garden server is resting. Try again in a minute.', RETRY_AFTER_SECONDS);
  };
  async function calm<T>(run: () => Promise<T>, unsent: () => boolean): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (!isConnectionLost(error) || !unsent()) throw answer(error);
    }
    try {
      return await run();
    } catch (error) {
      throw answer(error);
    }
  }
  return {
    query: (sql, params) => calm(() => db.query(sql, params), () => /^\s*select\b/i.test(sql)),
    tx(fn) {
      let begun = false;
      const run = () =>
        db.tx((t) => {
          begun = true;
          return fn(t);
        });
      return calm(run, () => !begun);
    },
    close: () => db.close(),
  };
}
