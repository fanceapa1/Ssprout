import type { FastifyInstance, FastifyRequest } from 'fastify';
import { notNamed } from '../auth/answers.ts';
import { requireDevice, type Device } from '../auth/device.ts';
import { newId, UUID } from '../auth/secrets.ts';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { inviteTokenHash, isInviteToken, newInviteToken } from '../friends/codes.ts';
import { FRIEND_RULES, INVITE_LIFETIME_MS } from '../friends/limits.ts';
import { checkDisplayName, type DisplayNameProblem } from '../friends/names.ts';
import {
  areFriends,
  assignFriendCode,
  blockedEitherWay,
  exportFriends,
  friendSnapshotsSize,
  friendsView,
  lockAccounts,
  friendTx,
  makeFriends,
  pair,
  profileOf,
  type Visibility,
} from '../friends/store.ts';
import { enforce, enforcePerAddress } from '../ratelimit.ts';
import { spendTraffic } from '../traffic.ts';
import { readBody, readOptionalBoolean, readOptionalString, readString } from '../validate.ts';
import { canonicalFriendCode } from '../words.ts';
import type { ExportPart } from './accounts.ts';

const BODY_LIMIT = 4096;

const noSuchCode = () => new ApiError(404, 'no_such_code', 'No garden has that code. Check it and try again.');
const ownCode = () => new ApiError(409, 'own_code', 'That is your own code.');
const alreadyFriends = () => new ApiError(409, 'already_friends', 'You are already garden friends.');
const alreadyRequested = () => new ApiError(409, 'already_requested', 'Your request is already waiting.');
const noSuchRequest = () => new ApiError(404, 'no_such_request', 'That request is no longer waiting.');
const noSuchFriend = () => new ApiError(404, 'no_such_friend', 'That is not one of your garden friends.');
const noSuchPerson = () => new ApiError(404, 'no_such_person', 'That gardener is not in your lists.');
const noSuchBlock = () => new ApiError(404, 'no_such_block', 'That gardener is not blocked.');
const noSuchInvite = () => new ApiError(404, 'no_such_invite', 'That invite is not waiting.');
const inviteGone = () => new ApiError(410, 'invite_gone', 'This invite has been used, withdrawn or has expired. Ask for a new one.');
const ownInvite = () => new ApiError(409, 'own_invite', 'That is your own invite. Send it to a friend.');
const noDisplayName = () => new ApiError(409, 'no_display_name', 'Choose the name your friends will see first.');

const NAME_PROBLEMS: Record<DisplayNameProblem, string> = {
  empty: 'Choose a name your friends will see.',
  long: 'A name can be at most 24 characters.',
  characters: "A name can hold letters, numbers, spaces and ' - . only.",
  letter: 'A name needs at least one letter.',
  marks: 'A name can hold at most two accents on a letter.',
  scripts: 'A name can use one alphabet at a time.',
  blocked: 'Choose another name.',
};

export async function requireNamed(app: FastifyInstance, req: FastifyRequest): Promise<Device> {
  const device = await requireDevice(app, req);
  if (!device.named) throw notNamed();
  return device;
}

async function requireDisplayName(db: Db, accountId: string): Promise<void> {
  const { rows } = await db.query<{ display_name: string | null }>('SELECT display_name FROM accounts WHERE id = $1', [accountId]);
  if (rows[0]?.display_name == null) throw noDisplayName();
}

/** A UUID from the path, or the route's own 404: a malformed id is an unknown one. */
function pathId(req: FastifyRequest, notFound: () => ApiError): string {
  const id = (req.params as { id?: string }).id ?? '';
  if (!UUID.test(id)) throw notFound();
  return id;
}

function readAccountId(fields: Record<string, unknown>): string {
  const id = readString(fields, 'accountId', 64);
  if (!UUID.test(id)) throw noSuchPerson();
  return id;
}

export function friendRoutes(app: FastifyInstance, exportParts: Map<string, ExportPart>): void {
  const { db, auth } = app;
  const opts = { bodyLimit: BODY_LIMIT };
  const lookups = async (req: FastifyRequest, accountId: string): Promise<void> => {
    await enforce(auth.rates, auth.now(), [['friend-code-account', FRIEND_RULES.codeLookupPerAccount, accountId]]);
    await enforcePerAddress(auth.rates, auth.now(), 'friend-code-ip', FRIEND_RULES.codeLookupPerIp, req.ip);
  };

  exportParts.set('friends', (t, accountId) => exportFriends(t, accountId, auth.now()));

  app.get('/v1/friends', async (req) => {
    const device = await requireNamed(app, req);
    await spendTraffic(app, req, device.accountId, await friendSnapshotsSize(db, device.accountId));
    return { me: await profileOf(db, device.accountId), ...(await friendsView(db, device.accountId, auth.now())) };
  });

  app.patch('/v1/friends/me', opts, async (req) => {
    const device = await requireNamed(app, req);
    const fields = readBody(req.body, ['displayName', 'visibility', 'newFriendCode']);
    const rawName = readOptionalString(fields, 'displayName', 400);
    const visibility = fields.visibility;
    if (visibility !== undefined && visibility !== 'friends' && visibility !== 'private') throw new ApiError(400, 'bad_request', '"visibility" must be "friends" or "private".');
    const newCode = readOptionalBoolean(fields, 'newFriendCode') === true;
    if (rawName === undefined && visibility === undefined && !newCode) throw new ApiError(400, 'bad_request', 'Nothing to change.');
    let name: string | undefined;
    if (rawName !== undefined) {
      const check = checkDisplayName(rawName);
      if (!check.ok) throw new ApiError(422, 'bad_display_name', NAME_PROBLEMS[check.problem]);
      name = check.name;
    }
    const me = device.accountId;
    if (name !== undefined || newCode) await enforce(auth.rates, auth.now(), [['friend-profile-account', FRIEND_RULES.profilePerAccount, me]]);
    await friendTx(db, async (t) => {
      const current = (await lockAccounts(t, [me])).get(me);
      if (name !== undefined) await t.query('UPDATE accounts SET display_name = $2 WHERE id = $1', [me, name]);
      if (visibility !== undefined) await t.query('UPDATE accounts SET visibility = $2 WHERE id = $1', [me, visibility as Visibility]);
      const hasName = name !== undefined || current?.display_name != null;
      if (newCode && !hasName) throw noDisplayName();
      if (newCode || (hasName && current?.friend_code == null)) await assignFriendCode(t, me, auth.random);
    });
    return profileOf(db, me);
  });

  app.post('/v1/friends/requests', opts, async (req, reply) => {
    const device = await requireNamed(app, req);
    const raw = readString(readBody(req.body, ['code']), 'code', 200);
    const me = device.accountId;
    await requireDisplayName(db, me);
    await lookups(req, me);
    const code = canonicalFriendCode(raw);
    if (code === null) throw noSuchCode();
    const now = auth.now();
    const at = new Date(now).toISOString();
    const result = await friendTx(db, async (t) => {
      const them = (await t.query<{ id: string }>('SELECT id FROM accounts WHERE friend_code = $1', [code])).rows[0]?.id;
      if (them === undefined) throw noSuchCode();
      if (them === me) throw ownCode();
      if ((await lockAccounts(t, [me, them])).get(them)?.friend_code !== code) throw noSuchCode();
      if (await areFriends(t, me, them)) throw alreadyFriends();
      const blocked = await blockedEitherWay(t, me, them);
      const between = async (from: string, to: string) => (await t.query('SELECT 1 FROM friend_requests WHERE from_id = $1 AND to_id = $2', [from, to])).rows.length > 0;
      if (await between(me, them)) throw alreadyRequested();
      if (!blocked && (await between(them, me))) return { status: 'friends', friend: await makeFriends(t, me, them, now) };
      const id = newId(auth.random);
      await t.query('INSERT INTO friend_requests (id, from_id, to_id, created_at, declined_at) VALUES ($1, $2, $3, $4, $5)', [id, me, them, at, blocked ? at : null]);
      return { status: 'requested', request: { id, sentAt: at } };
    });
    return reply.code(201).send(result);
  });

  app.post('/v1/friends/requests/:id/accept', opts, async (req) => {
    const device = await requireNamed(app, req);
    const id = pathId(req, noSuchRequest);
    readBody(req.body, []);
    const me = device.accountId;
    await requireDisplayName(db, me);
    const now = auth.now();
    const friend = await friendTx(db, async (t) => {
      const from = (await t.query<{ from_id: string }>('SELECT from_id FROM friend_requests WHERE id = $1 AND to_id = $2 AND declined_at IS NULL', [id, me])).rows[0]?.from_id;
      if (from === undefined) throw noSuchRequest();
      await lockAccounts(t, [me, from]);
      const taken = await t.query('DELETE FROM friend_requests WHERE id = $1 AND to_id = $2 AND declined_at IS NULL RETURNING id', [id, me]);
      if (taken.rows.length === 0 || (await blockedEitherWay(t, me, from))) throw noSuchRequest();
      return makeFriends(t, me, from, now);
    });
    return { friend };
  });

  app.delete('/v1/friends/requests/:id', async (req, reply) => {
    const device = await requireNamed(app, req);
    const id = pathId(req, noSuchRequest);
    const me = device.accountId;
    const at = new Date(auth.now()).toISOString();
    await friendTx(db, async (t) => {
      const row = (await t.query<{ from_id: string; to_id: string }>('SELECT from_id, to_id FROM friend_requests WHERE id = $1 AND (from_id = $2 OR to_id = $2)', [id, me])).rows[0];
      if (row === undefined) throw noSuchRequest();
      await lockAccounts(t, [row.from_id, row.to_id]);
      const withdrawn = await t.query('DELETE FROM friend_requests WHERE id = $1 AND from_id = $2 RETURNING id', [id, me]);
      if (withdrawn.rows.length > 0) return;
      const declined = await t.query('UPDATE friend_requests SET declined_at = $3 WHERE id = $1 AND to_id = $2 AND declined_at IS NULL RETURNING id', [id, me, at]);
      if (declined.rows.length === 0) throw noSuchRequest();
    });
    return reply.code(204).send();
  });

  app.post('/v1/friends/invites', opts, async (req, reply) => {
    const device = await requireNamed(app, req);
    readBody(req.body, []);
    const me = device.accountId;
    await requireDisplayName(db, me);
    const now = auth.now();
    await enforce(auth.rates, now, [['friend-invite-account', FRIEND_RULES.invitesPerAccount, me]]);
    const id = newId(auth.random);
    const token = newInviteToken(auth.random);
    const expiresAt = new Date(now + INVITE_LIFETIME_MS).toISOString();
    await friendTx(db, async (t) => {
      await lockAccounts(t, [me]);
      await t.query('DELETE FROM invites WHERE account_id = $1 AND expires_at <= $2', [me, new Date(now).toISOString()]);
      await t.query('INSERT INTO invites (id, token_hash, account_id, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)', [
        id,
        inviteTokenHash(token),
        me,
        new Date(now).toISOString(),
        expiresAt,
      ]);
    });
    return reply.code(201).send({ id, token, expiresAt });
  });

  app.delete('/v1/friends/invites/:id', async (req, reply) => {
    const device = await requireNamed(app, req);
    const id = pathId(req, noSuchInvite);
    await friendTx(db, async (t) => {
      await lockAccounts(t, [device.accountId]);
      const { rows } = await t.query('DELETE FROM invites WHERE id = $1 AND account_id = $2 RETURNING id', [id, device.accountId]);
      if (rows.length === 0) throw noSuchInvite();
    });
    return reply.code(204).send();
  });

  app.post('/v1/friends/invites/accept', opts, async (req) => {
    const device = await requireNamed(app, req);
    const token = readString(readBody(req.body, ['token']), 'token', 200);
    const me = device.accountId;
    await requireDisplayName(db, me);
    await lookups(req, me);
    if (!isInviteToken(token)) throw inviteGone();
    const now = auth.now();
    const at = new Date(now).toISOString();
    const hash = inviteTokenHash(token);
    const friend = await friendTx(db, async (t) => {
      const inviter = (await t.query<{ account_id: string }>('SELECT account_id FROM invites WHERE token_hash = $1 AND expires_at > $2', [hash, at])).rows[0]?.account_id;
      if (inviter === undefined) throw inviteGone();
      if (inviter === me) throw ownInvite();
      await lockAccounts(t, [me, inviter]);
      const taken = await t.query('DELETE FROM invites WHERE token_hash = $1 AND expires_at > $2 RETURNING id', [hash, at]);
      if (taken.rows.length === 0 || (await blockedEitherWay(t, me, inviter))) throw inviteGone();
      if (await areFriends(t, me, inviter)) throw alreadyFriends();
      return makeFriends(t, me, inviter, now);
    });
    return { friend };
  });

  app.delete('/v1/friends/:id', async (req, reply) => {
    const device = await requireNamed(app, req);
    const id = pathId(req, noSuchFriend);
    await friendTx(db, async (t) => {
      await lockAccounts(t, [device.accountId, id]);
      const { rows } = await t.query('DELETE FROM friendships WHERE a_id = $1 AND b_id = $2 RETURNING a_id', pair(device.accountId, id));
      if (rows.length === 0) throw noSuchFriend();
    });
    return reply.code(204).send();
  });

  /** The name `me` sees for `them` now, if `me` can see them at all (friend, waiting request, or blocked). */
  async function seenName(t: Db, me: string, them: string): Promise<{ name: string | null; blocked: boolean } | null> {
    const { rows } = await t.query<{ name: string | null; how: string }>(
      `SELECT a.display_name AS name, 'friend' AS how FROM accounts a WHERE a.id = $2 AND EXISTS (SELECT 1 FROM friendships WHERE a_id = $3 AND b_id = $4)
       UNION ALL
       SELECT a.display_name, 'request' FROM accounts a WHERE a.id = $2 AND EXISTS (SELECT 1 FROM friend_requests WHERE from_id = $2 AND to_id = $1 AND declined_at IS NULL)
       UNION ALL
       SELECT blocked_name, 'blocked' FROM blocks WHERE blocker_id = $1 AND blocked_id = $2`,
      [me, them, ...pair(me, them)],
    );
    const blocked = rows.find((r) => r.how === 'blocked');
    const row = blocked ?? rows[0];
    return row === undefined ? null : { name: row.name, blocked: blocked !== undefined };
  }

  app.post('/v1/friends/blocks', opts, async (req, reply) => {
    const device = await requireNamed(app, req);
    const them = readAccountId(readBody(req.body, ['accountId']));
    const me = device.accountId;
    const at = new Date(auth.now()).toISOString();
    await friendTx(db, async (t) => {
      if (them === me || !(await lockAccounts(t, [me, them])).has(them)) throw noSuchPerson();
      const seen = await seenName(t, me, them);
      if (seen === null) throw noSuchPerson();
      if (seen.blocked) return;
      await t.query('DELETE FROM friendships WHERE a_id = $1 AND b_id = $2', pair(me, them));
      await t.query('DELETE FROM friend_requests WHERE from_id = $1 AND to_id = $2', [me, them]);
      await t.query('UPDATE friend_requests SET declined_at = $3 WHERE from_id = $2 AND to_id = $1 AND declined_at IS NULL', [me, them, at]);
      await t.query('INSERT INTO blocks (blocker_id, blocked_id, blocked_name, created_at) VALUES ($1, $2, $3, $4)', [me, them, seen.name, at]);
    });
    return reply.code(204).send();
  });

  app.delete('/v1/friends/blocks/:id', async (req, reply) => {
    const device = await requireNamed(app, req);
    const id = pathId(req, noSuchBlock);
    const { rows } = await db.query('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2 RETURNING blocked_id', [device.accountId, id]);
    if (rows.length === 0) throw noSuchBlock();
    return reply.code(204).send();
  });

  app.post('/v1/friends/reports', opts, async (req, reply) => {
    const device = await requireNamed(app, req);
    const them = readAccountId(readBody(req.body, ['accountId']));
    const me = device.accountId;
    await friendTx(db, async (t) => {
      const seen = them === me ? null : await seenName(t, me, them);
      if (seen === null) throw noSuchPerson();
      await t.query(
        `INSERT INTO reports (id, reporter_id, reported_id, kind, reported_name, created_at) VALUES ($1, $2, $3, 'name', $4, $5)
         ON CONFLICT (reporter_id, reported_id) WHERE resolved_at IS NULL DO NOTHING`,
        [newId(auth.random), me, them, seen.name, new Date(auth.now()).toISOString()],
      );
    });
    return reply.code(204).send();
  });
}
