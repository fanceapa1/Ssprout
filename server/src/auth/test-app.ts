import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.ts';
import type { Db } from '../db.ts';
import { testConfig } from '../test/helpers.ts';
import type { AuthOptions } from './context.ts';
import { fakeClock, seededRandom, TEST_COST } from './testing.ts';

/** An app on `db` with a fake clock, a seeded source and the test cost. */
export async function authApp(db: Db, seed: string, options: AuthOptions & { env?: Record<string, string> } = {}) {
  const clock = fakeClock();
  const { env, ...auth } = options;
  const app: FastifyInstance = buildApp({ db, config: testConfig(env), auth: { now: clock.now, randomBytes: seededRandom(seed), cost: TEST_COST, ...auth } });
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
