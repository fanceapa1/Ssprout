import type { RandomBytes } from '../auth/hash.ts';
import { visitSummary, type VisitSummary } from '../../../src/core/visit.ts';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { SNAPSHOT_COLUMN, storedOrDerived } from '../garden-snapshot.ts';
import { iso, isUniqueViolation } from '../routes/accounts.ts';
import { newFriendCode } from './codes.ts';

export type Visibility = 'friends' | 'private';

export interface Friend {
  id: string;
  /** Null when the owner reset it, or while the viewer has an open report about it. */
  displayName: string | null;
  since: string;
  /** Null while the garden rests (`visibility` is private). */
  garden: VisitSummary | null;
}

export interface Profile {
  displayName: string | null;
  friendCode: string | null;
  visibility: Visibility;
}

export const friendLimit = (): ApiError => new ApiError(422, 'friend_limit', 'One of you already has 50 garden friends.');

const LIMITS: Record<string, () => ApiError> = {
  accounts_friend_limit: friendLimit,
  accounts_outgoing_limit: () => new ApiError(422, 'request_limit', 'You have 20 requests waiting. Withdraw one to send another.'),
  accounts_invite_limit: () => new ApiError(422, 'invite_limit', 'You have 10 invites waiting. Withdraw one to make another.'),
};

const RETRY = new Set(['40P01', '40001']);

/**
 * Runs `fn` in a transaction, once more after a deadlock (an account deletion cascades in another
 * lock order), and turns a limit's CHECK violation (migration 004) into its 422 answer.
 */
export async function friendTx<T>(db: Db, fn: (t: Db) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.tx(fn);
    } catch (error) {
      const e = error as { code?: unknown; constraint?: unknown };
      if (typeof e.code === 'string' && RETRY.has(e.code) && attempt < 3) continue;
      const answer = e.code === '23514' && typeof e.constraint === 'string' ? LIMITS[e.constraint] : undefined;
      throw answer ? answer() : error;
    }
  }
}

/**
 * Locks the accounts' rows in id order, so two transactions over the same people queue instead
 * of deadlocking (the counter triggers update these rows). Returns the rows found.
 */
export async function lockAccounts(t: Db, ids: string[]): Promise<Map<string, { display_name: string | null; friend_code: string | null }>> {
  const { rows } = await t.query<{ id: string; display_name: string | null; friend_code: string | null }>(
    'SELECT id, display_name, friend_code FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

export const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);

export async function areFriends(t: Db, x: string, y: string): Promise<boolean> {
  return (await t.query('SELECT 1 FROM friendships WHERE a_id = $1 AND b_id = $2', pair(x, y))).rows.length > 0;
}

export async function blockedEitherWay(t: Db, x: string, y: string): Promise<boolean> {
  const { rows } = await t.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [x, y]);
  return rows.length > 0;
}

/** `name` as `viewer` sees the account `alias.id`: hidden while the viewer has an open report about it. */
const shownName = (viewer: string, alias: string, name: string) =>
  `CASE WHEN EXISTS (SELECT 1 FROM reports r WHERE r.reporter_id = ${viewer} AND r.reported_id = ${alias}.id AND r.resolved_at IS NULL) THEN NULL ELSE ${name} END`;

interface FriendRow {
  id: string;
  name: string | null;
  visibility: Visibility;
  snapshot: unknown;
}

async function friendFrom(db: Db, row: FriendRow, since: Date, now: number): Promise<Friend> {
  const garden = row.visibility === 'friends' ? visitSummary(await storedOrDerived(db, row.id, row.snapshot, now)) : null;
  return { id: row.id, displayName: row.name, since: since.toISOString(), garden };
}

async function friendOf(t: Db, viewer: string, other: string, since: Date, now: number): Promise<Friend> {
  const { rows } = await t.query<FriendRow>(
    `SELECT a.id, ${shownName('$1', 'a', 'a.display_name')} AS name, a.visibility, ${SNAPSHOT_COLUMN}
       FROM accounts a LEFT JOIN gardens g ON g.account_id = a.id WHERE a.id = $2`,
    [viewer, other],
  );
  return friendFrom(t, rows[0] ?? { id: other, name: null, visibility: 'private', snapshot: null }, since, now);
}

/** `owner`'s garden for `viewer`: only with a friendship and an open garden, checked in the statement that reads it. */
export async function openGarden(db: Db, viewer: string, owner: string): Promise<{ displayName: string | null; snapshot: unknown } | null> {
  const { rows } = await db.query<{ name: string | null; snapshot: unknown }>(
    `SELECT ${shownName('$1', 'a', 'a.display_name')} AS name, ${SNAPSHOT_COLUMN}
       FROM friendships f JOIN accounts a ON a.id = $2 LEFT JOIN gardens g ON g.account_id = a.id
      WHERE f.a_id = $3 AND f.b_id = $4 AND a.visibility = 'friends'`,
    [viewer, owner, ...pair(viewer, owner)],
  );
  return rows[0] ? { displayName: rows[0].name, snapshot: rows[0].snapshot } : null;
}

const SNAPSHOT_SIZE = 'octet_length(g.snapshot::text)';

/** Bytes of the snapshots `friendsView` reads for `me`. */
export async function friendSnapshotsSize(db: Db, me: string): Promise<number> {
  const { rows } = await db.query<{ size: number | bigint | null }>(
    `SELECT sum(${SNAPSHOT_SIZE})::bigint AS size FROM gardens g
      WHERE g.account_id IN (SELECT b_id FROM friendships WHERE a_id = $1 UNION ALL SELECT a_id FROM friendships WHERE b_id = $1)`,
    [me],
  );
  return Number(rows[0]?.size ?? 0);
}

/** Bytes of the snapshot a visit reads; 0 without one or without the right to see it. */
export async function openSnapshotSize(db: Db, viewer: string, owner: string): Promise<number> {
  const { rows } = await db.query<{ size: number | null }>(
    `SELECT ${SNAPSHOT_SIZE} AS size FROM friendships f JOIN accounts a ON a.id = $1 JOIN gardens g ON g.account_id = a.id
      WHERE f.a_id = $2 AND f.b_id = $3 AND a.visibility = 'friends'`,
    [owner, ...pair(viewer, owner)],
  );
  return rows[0]?.size ?? 0;
}

/** Both requests between the two go, and the one friendship row is written (once, whoever wins). */
export async function makeFriends(t: Db, me: string, other: string, now: number): Promise<Friend> {
  const at = new Date(now);
  await t.query('DELETE FROM friend_requests WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', [me, other]);
  await t.query('INSERT INTO friendships (a_id, b_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [...pair(me, other), at.toISOString()]);
  const { rows } = await t.query<{ created_at: Date }>('SELECT created_at FROM friendships WHERE a_id = $1 AND b_id = $2', pair(me, other));
  return friendOf(t, me, other, rows[0]?.created_at ?? at, now);
}

/** Replaces the account's friend code with a fresh unique one; the old one stops working at once. */
export async function assignFriendCode(t: Db, accountId: string, random: RandomBytes): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newFriendCode(random);
    try {
      await t.tx((s) => s.query('UPDATE accounts SET friend_code = $2 WHERE id = $1', [accountId, code]));
      return code;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new Error('no free friend code after 8 draws');
}

export async function profileOf(db: Db, accountId: string): Promise<Profile> {
  const { rows } = await db.query<{ display_name: string | null; friend_code: string | null; visibility: Visibility }>(
    'SELECT display_name, friend_code, visibility FROM accounts WHERE id = $1',
    [accountId],
  );
  const row = rows[0];
  return { displayName: row?.display_name ?? null, friendCode: row?.friend_code ?? null, visibility: row?.visibility ?? 'friends' };
}

/** Everything the Friends section shows its owner. `includeExpired` is for the export. */
export async function friendsView(db: Db, me: string, now: number, includeExpired = false) {
  const at = new Date(now).toISOString();
  const friends = await db.query<FriendRow & { created_at: Date }>(
    `SELECT a.id, ${shownName('$1', 'a', 'a.display_name')} AS name, a.visibility, ${SNAPSHOT_COLUMN}, f.created_at
       FROM (SELECT b_id AS other, created_at FROM friendships WHERE a_id = $1
             UNION ALL SELECT a_id, created_at FROM friendships WHERE b_id = $1) f
       JOIN accounts a ON a.id = f.other
       LEFT JOIN gardens g ON g.account_id = a.id
      ORDER BY f.created_at, a.id`,
    [me],
  );
  const incoming = await db.query<{ id: string; from_id: string; name: string | null; created_at: Date }>(
    `SELECT q.id, q.from_id, ${shownName('$1', 'a', 'a.display_name')} AS name, q.created_at
       FROM friend_requests q JOIN accounts a ON a.id = q.from_id
      WHERE q.to_id = $1 AND q.declined_at IS NULL
      ORDER BY q.created_at, q.id`,
    [me],
  );
  const outgoing = await db.query<{ id: string; created_at: Date }>('SELECT id, created_at FROM friend_requests WHERE from_id = $1 ORDER BY created_at, id', [me]);
  const invites = await db.query<{ id: string; created_at: Date; expires_at: Date }>(
    `SELECT id, created_at, expires_at FROM invites WHERE account_id = $1 AND ($3 OR expires_at > $2) ORDER BY created_at, id`,
    [me, at, includeExpired],
  );
  const blocked = await db.query<{ id: string; name: string | null; created_at: Date }>(
    `SELECT a.id, ${shownName('$1', 'a', 'b.blocked_name')} AS name, b.created_at
       FROM blocks b JOIN accounts a ON a.id = b.blocked_id
      WHERE b.blocker_id = $1
      ORDER BY b.created_at, a.id`,
    [me],
  );
  const cards: Friend[] = [];
  for (const r of friends.rows) cards.push(await friendFrom(db, r, r.created_at, now));
  return {
    friends: cards,
    incoming: incoming.rows.map((r) => ({ id: r.id, accountId: r.from_id, displayName: r.name, sentAt: r.created_at.toISOString() })),
    outgoing: outgoing.rows.map((r) => ({ id: r.id, sentAt: r.created_at.toISOString() })),
    invites: invites.rows.map((r) => ({ id: r.id, createdAt: r.created_at.toISOString(), expiresAt: r.expires_at.toISOString() })),
    blocked: blocked.rows.map((r) => ({ id: r.id, displayName: r.name, since: r.created_at.toISOString() })),
  };
}

/** The `friends` part of `GET /v1/me/export`: the person's own friends data, as they see it. */
export async function exportFriends(db: Db, accountId: string, now: number) {
  const profile = await profileOf(db, accountId);
  const view = await friendsView(db, accountId, now, true);
  const friends = view.friends.map(({ id, displayName, since }) => ({ id, displayName, since }));
  const { rows } = await db.query<{ id: string; reported_id: string; reported_name: string | null; created_at: Date; resolved_at: Date | null }>(
    'SELECT id, reported_id, reported_name, created_at, resolved_at FROM reports WHERE reporter_id = $1 ORDER BY created_at, id',
    [accountId],
  );
  const reports = rows.map((r) => ({ id: r.id, accountId: r.reported_id, reportedName: r.reported_name, createdAt: r.created_at.toISOString(), resolvedAt: iso(r.resolved_at) }));
  return { ...profile, ...view, friends, reportsMade: reports };
}

/** Removes invites past their 7 days; part of `runUpkeep`. */
export async function deleteExpiredInvites(db: Db, now: number): Promise<number> {
  const { rows } = await db.query('DELETE FROM invites WHERE expires_at <= $1 RETURNING id', [new Date(now).toISOString()]);
  return rows.length;
}
