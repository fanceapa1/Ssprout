import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from './db.ts';
import { acceptsGzip } from './garden-http.ts';
import { perAddress, take, type Hit } from './ratelimit.ts';

/** Bytes of the host's month (ADR 0423): an answer counts, and so may what the database sends to the API. */

const DAY = 24 * 60 * 60_000;

/** A garden of `size` bytes leaves the database as text, a little longer, then the API, packed or plain. */
export const gardenTraffic = (size: number, zipped: boolean): number => Math.ceil(size * (zipped ? 1.5 : 2.5));

/** Spends `bytes` for an account, its address and everybody, or answers 429. Ask before the bytes leave the database. */
export async function spendTraffic(app: FastifyInstance, req: FastifyRequest, accountId: string, bytes: number): Promise<void> {
  if (bytes <= 0) return;
  const { rates, rules } = app.auth;
  const { trafficDayMb } = app.config;
  const everybody: Hit[] = trafficDayMb === null ? [] : [['traffic-day', { limit: trafficDayMb * 1024 * 1024, windowMs: DAY }, 'all', bytes]];
  await take(rates, app.auth.now(), [
    ['traffic-hour', rules.trafficPerAccountHour, accountId, bytes],
    ['traffic-day', rules.trafficPerAccountDay, accountId, bytes],
    ...perAddress('traffic-ip-hour', rules.trafficPerIpHour, req.ip, bytes),
    ...perAddress('traffic-ip-day', rules.trafficPerIpDay, req.ip, bytes),
    ...everybody,
  ]);
}

export const spendGarden = (app: FastifyInstance, req: FastifyRequest, accountId: string, size: number): Promise<void> =>
  spendTraffic(app, req, accountId, gardenTraffic(size, acceptsGzip(req)));

export async function gardenSize(db: Db, accountId: string): Promise<number> {
  return (await db.query<{ size_bytes: number }>('SELECT size_bytes FROM gardens WHERE account_id = $1', [accountId])).rows[0]?.size_bytes ?? 0;
}
