import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError } from '../errors.ts';
import { enforce } from '../ratelimit.ts';
import { readBearer, tokenHash } from './secrets.ts';

/** The signed-in device behind a request's bearer token. */
export interface Device {
  id: string;
  accountId: string;
  named: boolean;
  /** When this device last proved the password or garden key (sign-in, claim, recovery, a checked password change). */
  signedInAt: number | null;
}

export const TOUCH_EVERY_MS = 60 * 60_000;

export const unknownDevice = (): ApiError => new ApiError(401, 'unknown_device', 'This device was signed out. Sign in to keep it in step.');

interface Row {
  id: string;
  account_id: string;
  last_seen_at: Date;
  signed_in_at: Date | null;
  claimed_at: Date | null;
}

/**
 * Reads `Authorization: Bearer <token>`, finds the device by the token's hash, counts the request
 * against the per-device limit and refreshes `last_seen_at` at most once an hour.
 */
export async function requireDevice(app: FastifyInstance, req: FastifyRequest): Promise<Device> {
  const { auth, db } = app;
  const token = readBearer(req.headers.authorization);
  if (token === null) throw new ApiError(401, 'unauthorized', 'Sign in first.');
  const now = auth.now();
  const { rows } = await db.query<Row>(
    `SELECT d.id, d.account_id, d.last_seen_at, d.signed_in_at, a.claimed_at
       FROM devices d JOIN accounts a ON a.id = d.account_id
      WHERE d.token_hash = $1`,
    [tokenHash(token)],
  );
  const row = rows[0];
  if (row === undefined) {
    await enforce(auth.rates, now, [['unknown-token-ip', auth.rules.unknownTokenPerIp, req.ip]]);
    throw unknownDevice();
  }
  await enforce(auth.rates, now, [['device', auth.rules.perDevice, row.id]]);
  if (now - row.last_seen_at.getTime() >= TOUCH_EVERY_MS) {
    const at = new Date(now).toISOString();
    await db.tx(async (t) => {
      await t.query('UPDATE devices SET last_seen_at = $2 WHERE id = $1', [row.id, at]);
      await t.query('UPDATE accounts SET last_seen_at = greatest(last_seen_at, $2::timestamptz) WHERE id = $1', [row.account_id, at]);
    });
  }
  return { id: row.id, accountId: row.account_id, named: row.claimed_at !== null, signedInAt: row.signed_in_at?.getTime() ?? null };
}
