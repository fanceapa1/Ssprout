import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.ts';
import type { Db } from '../db.ts';
import { DbRateLimitStore, MemoryRateLimitStore, SplitRateLimitStore } from '../ratelimit.ts';
import { testConfig } from '../test/helpers.ts';
import type { AuthOptions } from './context.ts';
import { fakeClock, seededRandom, TEST_COST } from './testing.ts';

const NO_LIMIT = { limit: Number.MAX_SAFE_INTEGER, windowMs: 60_000 };
const SHEDDING_OFF = {
  perIp: NO_LIMIT,
  gardenWrite: NO_LIMIT,
  gardenGrowthPerAccount: NO_LIMIT,
  gardenGrowthPerIp: NO_LIMIT,
  trafficPerAccountHour: NO_LIMIT,
  trafficPerAccountDay: NO_LIMIT,
  trafficPerIpHour: NO_LIMIT,
  trafficPerIpDay: NO_LIMIT,
};
let apps = 0;

/**
 * An app on `db` with a fake clock, a seeded source and the test cost. Its limits are its own unless
 * `copyOf` names a group; the ones that only shed load are off (a fake clock can stand still) unless given.
 */
export async function authApp(db: Db, seed: string, options: AuthOptions & { env?: Record<string, string>; copyOf?: string } = {}) {
  const clock = fakeClock();
  const { env, copyOf, rules, ...auth } = options;
  const rateStore = new SplitRateLimitStore(new MemoryRateLimitStore(), new DbRateLimitStore(db, copyOf ?? `${seed} ${apps++}`));
  const app: FastifyInstance = buildApp({ db, config: testConfig(env), auth: { now: clock.now, randomBytes: seededRandom(seed), cost: TEST_COST, rateStore, rules: { ...SHEDDING_OFF, ...rules }, ...auth } });
  await app.ready();
  return { app, clock };
}

export const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

export interface NewDevice {
  accountId: string;
  deviceId: string;
  token: string;
}

/** `POST /v1/accounts`: a fresh unnamed account and its device. */
export async function newAccount(app: FastifyInstance, deviceName = 'Firefox on Linux', remoteAddress?: string): Promise<NewDevice> {
  const res = await app.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName }, ...(remoteAddress ? { remoteAddress } : {}) });
  if (res.statusCode !== 201) throw new Error(`newAccount: ${res.statusCode} ${res.body}`);
  return res.json();
}

/** A named account: created, then claimed. Returns its device and garden key. */
export async function namedAccount(app: FastifyInstance, username: string, password: string): Promise<NewDevice & { gardenKey: string }> {
  const device = await newAccount(app);
  const res = await app.inject({ method: 'POST', url: '/v1/accounts/claim', headers: bearer(device.token), payload: { username, password } });
  if (res.statusCode !== 200) throw new Error(`namedAccount: ${res.statusCode} ${res.body}`);
  return { ...device, gardenKey: res.json().gardenKey };
}
