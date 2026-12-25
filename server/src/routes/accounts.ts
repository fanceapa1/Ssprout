import type { FastifyInstance } from 'fastify';
import { badUsername, currentPasswordRequired, notNamed, weakPassword, wrongSecret } from '../auth/answers.ts';
import { requireDevice, type Device } from '../auth/device.ts';
import { checkName } from '../auth/names.ts';
import { normalisePassword, passwordProblem } from '../auth/passwords.ts';
import { canonicalGardenKey, newGardenKey, newId, newToken, tokenHash } from '../auth/secrets.ts';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { enforce, enforcePerAddress } from '../ratelimit.ts';
import { friendSnapshotsSize } from '../friends/store.ts';
import { sendJson } from '../garden-http.ts';
import { gardenSize, spendGarden } from '../traffic.ts';
import { readBody, readDeviceName, readOptionalBoolean, readOptionalString, readString } from '../validate.ts';

export const AUTH_BODY_LIMIT = 4096;
export const SECRET_MAX = 1024;

/** A section of `GET /v1/me/export` added by another area (the garden, friends). */
export type ExportPart = (db: Db, accountId: string) => Promise<unknown>;

export const iso = (d: Date | null): string | null => (d === null ? null : d.toISOString());

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';
}

interface AccountRow {
  id: string;
  created_at: Date;
  last_seen_at: Date;
  claimed_at: Date | null;
  username: string | null;
  password_hash: string | null;
  key_hash: string | null;
}

async function accountOf(db: Db, device: Device): Promise<AccountRow> {
  const { rows } = await db.query<AccountRow>('SELECT * FROM accounts WHERE id = $1', [device.accountId]);
  if (rows[0] === undefined) throw new ApiError(401, 'unknown_device', 'This device was signed out. Sign in to keep it in step.');
  return rows[0];
}

/**
 * Checks the password or garden key a named account's risky actions need (never a signed-in device
 * alone, ADR 0422). Leaves in `account` the hashes that are stored once it returns.
 */
async function proveOwner(app: FastifyInstance, account: AccountRow, fields: { password?: string; gardenKey?: string }): Promise<void> {
  const { auth } = app;
  const now = auth.now();
  if (fields.password === undefined && fields.gardenKey === undefined) throw currentPasswordRequired();
  if (fields.password !== undefined && fields.gardenKey !== undefined) throw new ApiError(400, 'bad_request', 'Send a password or a garden key, not both.');
  await enforce(auth.rates, now, [['credentials-account', auth.rules.credentialsPerAccount, account.id]]);
  const usePassword = fields.password !== undefined;
  const stored = usePassword ? account.password_hash : account.key_hash;
  const secret = usePassword ? normalisePassword(fields.password as string) : canonicalGardenKey(fields.gardenKey as string);
  const { ok, rehash } = await auth.hasher.verify(stored, secret);
  if (!ok) throw wrongSecret(usePassword ? 'password' : 'gardenKey');
  if (!rehash) return;
  const column = usePassword ? 'password_hash' : 'key_hash';
  const next = await auth.hasher.hash(secret);
  const { rows } = await app.db.query(`UPDATE accounts SET ${column} = $2 WHERE id = $1 AND ${column} = $3 RETURNING id`, [account.id, next, stored]);
  if (rows.length > 0) account[column] = next;
}

export function accountRoutes(app: FastifyInstance, exportParts: Map<string, ExportPart>): void {
  const { db, auth } = app;
  const opts = { bodyLimit: AUTH_BODY_LIMIT };

  app.post('/v1/accounts', opts, async (req, reply) => {
    const fields = readBody(req.body, ['deviceName']);
    const deviceName = readDeviceName(fields);
    const now = auth.now();
    await enforcePerAddress(auth.rates, now, 'create-ip', auth.rules.createAccount, req.ip);
    await app.storage.assertRoom(now);
    const accountId = newId(auth.random);
    const deviceId = newId(auth.random);
    const token = newToken(auth.random);
    const at = new Date(now).toISOString();
    await db.tx(async (t) => {
      await t.query('INSERT INTO accounts (id, created_at, last_seen_at) VALUES ($1, $2, $2)', [accountId, at]);
      await t.query(
        'INSERT INTO devices (id, account_id, token_hash, name, created_at, last_seen_at) VALUES ($1, $2, $3, $4, $5, $5)',
        [deviceId, accountId, tokenHash(token), deviceName, at],
      );
    });
    return reply.code(201).send({ accountId, deviceId, token });
  });

  app.post('/v1/accounts/claim', opts, async (req) => {
    const device = await requireDevice(app, req);
    const fields = readBody(req.body, ['username', 'password']);
    const rawName = readString(fields, 'username', SECRET_MAX);
    const password = normalisePassword(readString(fields, 'password', SECRET_MAX));
    if (device.named) throw new ApiError(409, 'already_named', 'This garden already has a name.');
    const name = checkName(rawName);
    if (!name.ok) throw badUsername(name.reason);
    const problem = passwordProblem(password, name.name);
    if (problem !== null) throw weakPassword(problem);
    const now = auth.now();
    await enforce(auth.rates, now, [['claim-account', auth.rules.claimPerAccount, device.accountId]]);
    await enforcePerAddress(auth.rates, now, 'sign-in-ip', auth.rules.signInPerIp, req.ip);
    const taken = () => new ApiError(409, 'username_taken', 'That name is already taken. Try another.');
    if ((await db.query('SELECT 1 FROM accounts WHERE username = $1', [name.name])).rows.length > 0) throw taken();
    const gardenKey = newGardenKey(auth.random);
    const [passwordHash, keyHash] = [await auth.hasher.hash(password), await auth.hasher.hash(gardenKey)];
    const at = new Date(now).toISOString();
    let claimed: boolean;
    try {
      claimed = await db.tx(async (t) => {
        const { rows } = await t.query(
          `UPDATE accounts SET username = $2, password_hash = $3, key_hash = $4, claimed_at = $5, last_seen_at = $5
            WHERE id = $1 AND claimed_at IS NULL RETURNING id`,
          [device.accountId, name.name, passwordHash, keyHash, at],
        );
        if (rows.length === 0) return false;
        await t.query('UPDATE devices SET signed_in_at = $2 WHERE id = $1', [device.id, at]);
        return true;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw taken();
      throw error;
    }
    if (!claimed) throw new ApiError(409, 'already_named', 'This garden already has a name.');
    return { username: name.name, gardenKey };
  });

  app.get('/v1/me', async (req) => {
    const account = await accountOf(db, await requireDevice(app, req));
    return { accountId: account.id, named: account.claimed_at !== null, username: account.username, createdAt: iso(account.created_at), claimedAt: iso(account.claimed_at) };
  });

  app.put('/v1/me/password', opts, async (req) => {
    const device = await requireDevice(app, req);
    const fields = readBody(req.body, ['current', 'next', 'signOutOthers']);
    const current = readOptionalString(fields, 'current', SECRET_MAX);
    const next = normalisePassword(readString(fields, 'next', SECRET_MAX));
    const signOutOthers = readOptionalBoolean(fields, 'signOutOthers') ?? true;
    if (!device.named) throw notNamed();
    const account = await accountOf(db, device);
    const problem = passwordProblem(next, account.username as string);
    if (problem !== null) throw weakPassword(problem);
    await proveOwner(app, account, { password: current });
    const passwordHash = await auth.hasher.hash(next);
    const at = new Date(auth.now()).toISOString();
    const signedOut = await db.tx(async (t) => {
      const changed = await t.query('UPDATE accounts SET password_hash = $2 WHERE id = $1 AND password_hash = $3 RETURNING id', [account.id, passwordHash, account.password_hash]);
      if (changed.rows.length === 0) throw wrongSecret('password');
      await t.query('UPDATE devices SET signed_in_at = $2 WHERE id = $1', [device.id, at]);
      if (!signOutOthers) return 0;
      const { rows } = await t.query('DELETE FROM devices WHERE account_id = $1 AND id <> $2 RETURNING id', [account.id, device.id]);
      return rows.length;
    });
    return { signedOut };
  });

  app.post('/v1/me/garden-key', opts, async (req) => {
    const device = await requireDevice(app, req);
    const fields = readBody(req.body, ['password']);
    const password = readString(fields, 'password', SECRET_MAX);
    if (!device.named) throw notNamed();
    const account = await accountOf(db, device);
    await proveOwner(app, account, { password });
    const gardenKey = newGardenKey(auth.random);
    const { rows } = await db.query('UPDATE accounts SET key_hash = $2 WHERE id = $1 AND password_hash = $3 RETURNING id', [
      account.id,
      await auth.hasher.hash(gardenKey),
      account.password_hash,
    ]);
    if (rows.length === 0) throw wrongSecret('password');
    return { gardenKey };
  });

  app.delete('/v1/me', opts, async (req, reply) => {
    const device = await requireDevice(app, req);
    const fields = readBody(req.body, ['password', 'gardenKey']);
    const password = readOptionalString(fields, 'password', SECRET_MAX);
    const gardenKey = readOptionalString(fields, 'gardenKey', SECRET_MAX);
    if (device.named) await proveOwner(app, await accountOf(db, device), { password, gardenKey });
    await db.query('DELETE FROM accounts WHERE id = $1', [device.accountId]);
    return reply.code(204).send();
  });

  app.get('/v1/me/export', async (req, reply) => {
    const device = await requireDevice(app, req);
    const account = await accountOf(db, device);
    const { rows: devices } = await db.query<{ id: string; name: string; created_at: Date; last_seen_at: Date; signed_in_at: Date | null }>(
      'SELECT id, name, created_at, last_seen_at, signed_in_at FROM devices WHERE account_id = $1 ORDER BY created_at, id',
      [account.id],
    );
    await spendGarden(app, req, account.id, (await gardenSize(db, account.id)) + (await friendSnapshotsSize(db, account.id)));
    const parts: Record<string, unknown> = {};
    for (const [name, part] of exportParts) parts[name] = await part(db, account.id);
    return sendJson(req, reply, 200, {
      exportedAt: new Date(auth.now()).toISOString(),
      account: {
        id: account.id,
        createdAt: iso(account.created_at),
        lastSeenAt: iso(account.last_seen_at),
        claimedAt: iso(account.claimed_at),
        username: account.username,
        password: account.password_hash === null ? null : 'kept only as an Argon2id hash',
        gardenKey: account.key_hash === null ? null : 'kept only as an Argon2id hash',
      },
      devices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        createdAt: iso(d.created_at),
        lastSeenAt: iso(d.last_seen_at),
        signedInAt: iso(d.signed_in_at),
        current: d.id === device.id,
      })),
      ...parts,
    });
  });
}
