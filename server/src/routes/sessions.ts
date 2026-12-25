import type { FastifyInstance, FastifyRequest } from 'fastify';
import { badCredentials, weakPassword } from '../auth/answers.ts';
import { requireDevice } from '../auth/device.ts';
import { checkName, nameLimitKey } from '../auth/names.ts';
import { normalisePassword, passwordProblem } from '../auth/passwords.ts';
import { canonicalGardenKey, newGardenKey, newId, newToken, tokenHash, UUID } from '../auth/secrets.ts';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { clientKey, enforce, enforcePerAddress } from '../ratelimit.ts';
import { readBody, readDeviceName, readOptionalString, readString } from '../validate.ts';
import { AUTH_BODY_LIMIT, iso, SECRET_MAX } from './accounts.ts';

interface Credentials {
  id: string;
  username: string;
  password_hash: string;
  key_hash: string;
}

/** Deletes an unnamed account once its last device is gone: nothing could ever reach it again. */
async function dropOrphan(t: Db, accountId: string): Promise<void> {
  await t.query(
    'DELETE FROM accounts a WHERE a.id = $1 AND a.claimed_at IS NULL AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.account_id = a.id)',
    [accountId],
  );
}

export function sessionRoutes(app: FastifyInstance): void {
  const { db, auth } = app;
  const opts = { bodyLimit: AUTH_BODY_LIMIT };

  /** The account still has the secret that was checked: a change made while Argon2id ran wins. */
  async function lockWith(t: Db, row: Credentials, usedPassword: boolean): Promise<void> {
    const column = usedPassword ? 'password_hash' : 'key_hash';
    const { rows } = await t.query(`SELECT 1 FROM accounts WHERE id = $1 AND ${column} = $2 FOR UPDATE`, [row.id, row[column]]);
    if (rows.length === 0) throw badCredentials(usedPassword ? 'password' : 'gardenKey');
  }

  /**
   * Counts the attempt, finds the account and verifies the secret. An unknown or invalid name
   * verifies against a dummy hash, so every failure costs one Argon2id run and reads the same.
   * A garden key (60 bits) has no per-name limit: guessing at a name cannot lock its owner out.
   */
  async function signInCheck(req: FastifyRequest, rawName: string, secret: { password: string } | { gardenKey: string }) {
    const usePassword = 'password' in secret;
    const [who, from] = [nameLimitKey(rawName), clientKey(req.ip)];
    await enforcePerAddress(auth.rates, auth.now(), 'sign-in-ip', auth.rules.signInPerIp, req.ip);
    if (usePassword) {
      await enforce(auth.rates, auth.now(), [['sign-in-name-ip', auth.rules.signInPerNameAndIp, `${from} ${who}`]]);
      await enforce(auth.rates, auth.now(), [['sign-in-name', auth.rules.signInPerName, who]]);
    }
    const name = checkName(rawName);
    const row = name.ok
      ? (await db.query<Credentials>('SELECT id, username, password_hash, key_hash FROM accounts WHERE username = $1', [name.name])).rows[0]
      : undefined;
    const plain = usePassword ? normalisePassword(secret.password) : canonicalGardenKey(secret.gardenKey);
    const { ok, rehash } = await auth.hasher.verify(row === undefined ? null : usePassword ? row.password_hash : row.key_hash, plain);
    if (!ok || row === undefined) throw badCredentials(usePassword ? 'password' : 'gardenKey');
    return { row, rehashed: rehash ? { column: usePassword ? ('password' as const) : ('key' as const), hash: await auth.hasher.hash(plain) } : null };
  }

  async function addDevice(t: Db, accountId: string, deviceName: string, at: string) {
    const deviceId = newId(auth.random);
    const token = newToken(auth.random);
    await t.query(
      'INSERT INTO devices (id, account_id, token_hash, name, created_at, last_seen_at, signed_in_at) VALUES ($1, $2, $3, $4, $5, $5, $5)',
      [deviceId, accountId, tokenHash(token), deviceName, at],
    );
    await t.query('UPDATE accounts SET last_seen_at = greatest(last_seen_at, $2::timestamptz) WHERE id = $1', [accountId, at]);
    return { deviceId, token };
  }

  app.post('/v1/sessions', opts, async (req, reply) => {
    const fields = readBody(req.body, ['username', 'password', 'gardenKey', 'deviceName']);
    const rawName = readString(fields, 'username', SECRET_MAX);
    const password = readOptionalString(fields, 'password', SECRET_MAX);
    const gardenKey = readOptionalString(fields, 'gardenKey', SECRET_MAX);
    const deviceName = readDeviceName(fields);
    if ((password === undefined) === (gardenKey === undefined)) throw new ApiError(400, 'bad_request', 'Send a password or a garden key.');
    const { row, rehashed } = await signInCheck(req, rawName, password !== undefined ? { password } : { gardenKey: gardenKey as string });
    const at = new Date(auth.now()).toISOString();
    const device = await db.tx(async (t) => {
      await lockWith(t, row, password !== undefined);
      if (rehashed?.column === 'password') await t.query('UPDATE accounts SET password_hash = $2 WHERE id = $1', [row.id, rehashed.hash]);
      if (rehashed?.column === 'key') await t.query('UPDATE accounts SET key_hash = $2 WHERE id = $1', [row.id, rehashed.hash]);
      return addDevice(t, row.id, deviceName, at);
    });
    return reply.code(201).send({ accountId: row.id, username: row.username, ...device });
  });

  app.post('/v1/sessions/recover', opts, async (req, reply) => {
    const fields = readBody(req.body, ['username', 'gardenKey', 'newPassword', 'deviceName']);
    const rawName = readString(fields, 'username', SECRET_MAX);
    const gardenKey = readString(fields, 'gardenKey', SECRET_MAX);
    const newPassword = normalisePassword(readString(fields, 'newPassword', SECRET_MAX));
    const deviceName = readDeviceName(fields);
    const name = checkName(rawName);
    const problem = passwordProblem(newPassword, name.ok ? name.name : undefined);
    if (problem !== null) throw weakPassword(problem);
    const { row } = await signInCheck(req, rawName, { gardenKey });
    const nextKey = newGardenKey(auth.random);
    const [passwordHash, keyHash] = [await auth.hasher.hash(newPassword), await auth.hasher.hash(nextKey)];
    const at = new Date(auth.now()).toISOString();
    const device = await db.tx(async (t) => {
      await lockWith(t, row, false);
      await t.query('UPDATE accounts SET password_hash = $2, key_hash = $3 WHERE id = $1', [row.id, passwordHash, keyHash]);
      await t.query('DELETE FROM devices WHERE account_id = $1', [row.id]);
      return addDevice(t, row.id, deviceName, at);
    });
    return reply.code(201).send({ accountId: row.id, username: row.username, ...device, gardenKey: nextKey });
  });

  app.delete('/v1/sessions/current', async (req, reply) => {
    const device = await requireDevice(app, req);
    await db.tx(async (t) => {
      await t.query('DELETE FROM devices WHERE id = $1', [device.id]);
      await dropOrphan(t, device.accountId);
    });
    return reply.code(204).send();
  });

  app.get('/v1/devices', async (req) => {
    const device = await requireDevice(app, req);
    const { rows } = await db.query<{ id: string; name: string; created_at: Date; last_seen_at: Date }>(
      'SELECT id, name, created_at, last_seen_at FROM devices WHERE account_id = $1 ORDER BY created_at, id',
      [device.accountId],
    );
    return { devices: rows.map((d) => ({ id: d.id, name: d.name, createdAt: iso(d.created_at), lastSeenAt: iso(d.last_seen_at), current: d.id === device.id })) };
  });

  app.delete('/v1/devices/others', async (req) => {
    const device = await requireDevice(app, req);
    const { rows } = await db.query('DELETE FROM devices WHERE account_id = $1 AND id <> $2 RETURNING id', [device.accountId, device.id]);
    return { signedOut: rows.length };
  });

  app.delete<{ Params: { id: string } }>('/v1/devices/:id', async (req, reply) => {
    const device = await requireDevice(app, req);
    const id = req.params.id;
    const gone = UUID.test(id)
      ? await db.tx(async (t) => {
          const { rows } = await t.query('DELETE FROM devices WHERE id = $1 AND account_id = $2 RETURNING id', [id, device.accountId]);
          await dropOrphan(t, device.accountId);
          return rows.length > 0;
        })
      : false;
    if (!gone) throw new ApiError(404, 'no_such_device', "That device isn't signed in.");
    return reply.code(204).send();
  });
}
