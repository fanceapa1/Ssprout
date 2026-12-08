import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { newId } from '../auth/secrets.ts';
import { bearer } from '../auth/test-app.ts';
import { seededRandom } from '../auth/testing.ts';
import type { Db } from '../db.ts';

/** Test helpers for the friends routes: people with their own address, and SQL seeding. */
export interface Person {
  accountId: string;
  deviceId: string;
  token: string;
  username: string;
  addr: string;
  code: string | null;
  call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object): Promise<LightMyRequestResponse>;
}

export const PW = 'quiet moss under stones';

export function friendsKit(app: FastifyInstance, prefix: string) {
  let n = 0;
  const as = (token: string, addr: string): Person['call'] => (method, url, payload) =>
    app.inject({ method, url, headers: bearer(token), remoteAddress: addr, ...(payload ? { payload } : {}) });

  /** A named account with its own address; with a display name (and so a code) unless `null`. */
  async function person(displayName: string | null = 'Mika'): Promise<Person> {
    n += 1;
    const addr = `10.${(n >> 8) & 255}.${n & 255}.${prefix.length}`;
    const created = await app.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'Firefox on Linux' }, remoteAddress: addr });
    if (created.statusCode !== 201) throw new Error(`person: ${created.statusCode} ${created.body}`);
    const d = created.json() as { accountId: string; deviceId: string; token: string };
    const claim = await app.inject({ method: 'POST', url: '/v1/accounts/claim', headers: bearer(d.token), payload: { username: `${prefix}${n}`, password: PW }, remoteAddress: addr });
    if (claim.statusCode !== 200) throw new Error(`person claim: ${claim.statusCode} ${claim.body}`);
    const p: Person = { ...d, username: `${prefix}${n}`, addr, code: null, call: as(d.token, addr) };
    if (displayName !== null) {
      const res = await p.call('PATCH', '/v1/friends/me', { displayName });
      if (res.statusCode !== 200) throw new Error(`person name: ${res.statusCode} ${res.body}`);
      p.code = res.json().friendCode;
    }
    return p;
  }

  /** An unnamed account (no claim). */
  async function unnamed(): Promise<Person> {
    n += 1;
    const addr = `10.${(n >> 8) & 255}.${n & 255}.${prefix.length}`;
    const d = (await app.inject({ method: 'POST', url: '/v1/accounts', payload: { deviceName: 'Firefox on Linux' }, remoteAddress: addr })).json();
    return { ...d, username: '', addr, code: null, call: as(d.token, addr) };
  }

  /** The same account signed in on another device. */
  async function secondDevice(p: Person): Promise<Person> {
    const res = await app.inject({ method: 'POST', url: '/v1/sessions', payload: { username: p.username, password: PW, deviceName: 'Safari on iPhone' }, remoteAddress: p.addr });
    if (res.statusCode !== 201) throw new Error(`secondDevice: ${res.statusCode} ${res.body}`);
    const d = res.json() as { deviceId: string; token: string };
    return { ...p, deviceId: d.deviceId, token: d.token, call: as(d.token, p.addr) };
  }

  return { person, unnamed, secondDevice };
}

export const request = (from: Person, to: Person) => from.call('POST', '/v1/friends/requests', { code: to.code });
export const list = async (p: Person) => (await p.call('GET', '/v1/friends')).json();

/** Makes the two friends through a request and its acceptance. */
export async function befriend(a: Person, b: Person): Promise<void> {
  const sent = await request(a, b);
  if (sent.statusCode !== 201) throw new Error(`befriend: ${sent.statusCode} ${sent.body}`);
  if (sent.json().status === 'friends') return;
  const accepted = await b.call('POST', `/v1/friends/requests/${sent.json().request.id}/accept`);
  if (accepted.statusCode !== 200) throw new Error(`befriend accept: ${accepted.statusCode} ${accepted.body}`);
}

/** Named accounts written straight to the database, with a display name and no device. */
export async function seedAccounts(db: Db, count: number, seed: string): Promise<string[]> {
  const random = seededRandom(seed);
  const ids = Array.from({ length: count }, () => newId(random));
  const at = new Date(Date.UTC(2026, 0, 1)).toISOString();
  for (const [i, id] of ids.entries()) {
    await db.query(
      `INSERT INTO accounts (id, created_at, last_seen_at, claimed_at, username, password_hash, key_hash, display_name)
       VALUES ($1, $2, $2, $2, $3, 'x', 'x', $4)`,
      [id, at, `seed${seed.replace(/[^a-z0-9]/g, '')}${i}`, `Seed ${i}`],
    );
  }
  return ids;
}

/** Friendships written straight to the database (the counter triggers still run). */
export async function seedFriends(db: Db, accountId: string, others: string[]): Promise<void> {
  const at = new Date(Date.UTC(2026, 0, 1)).toISOString();
  for (const other of others) {
    const [a, b] = accountId < other ? [accountId, other] : [other, accountId];
    await db.query('INSERT INTO friendships (a_id, b_id, created_at) VALUES ($1, $2, $3)', [a, b, at]);
  }
}
