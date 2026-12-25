import { readSnapshot, type VisitAnswer } from '../core/visit';

/**
 * What the API sends and takes, written once for the client (docs/systems/accounts.md › Client).
 * Answers are read, not trusted: each reader returns null for anything that is not the documented
 * shape, and `wire.test.ts` runs the real server and checks the shapes and the error codes.
 */

/** Every `error` code the server can answer (docs/systems/server.md › Errors). */
export const API_ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'unknown_device',
  'bad_credentials',
  'current_password_required',
  'forbidden',
  'resting',
  'origin_not_allowed',
  'not_found',
  'no_such_device',
  'method_not_allowed',
  'conflict',
  'already_named',
  'username_taken',
  'not_named',
  'no_garden',
  'client_outdated',
  'server_outdated',
  'precondition_failed',
  'precondition_required',
  'payload_too_large',
  'unsupported_media_type',
  'bad_username',
  'weak_password',
  'invalid',
  'no_display_name',
  'bad_display_name',
  'no_such_code',
  'own_code',
  'already_friends',
  'already_requested',
  'no_such_request',
  'no_such_friend',
  'no_such_person',
  'no_such_block',
  'no_such_invite',
  'invite_gone',
  'own_invite',
  'friend_limit',
  'request_limit',
  'invite_limit',
  'too_many_requests',
  'busy',
  'storage_full',
  'unavailable',
  'internal',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const isApiErrorCode = (code: unknown): code is ApiErrorCode => (API_ERROR_CODES as readonly unknown[]).includes(code);

type Guard<T> = (v: unknown) => v is T;
const str: Guard<string> = (v): v is string => typeof v === 'string';
const num: Guard<number> = (v): v is number => typeof v === 'number' && Number.isFinite(v);
const bool: Guard<boolean> = (v): v is boolean => typeof v === 'boolean';
const nullable =
  <T>(g: Guard<T>): Guard<T | null> =>
  (v): v is T | null =>
    v === null || g(v);
const anything: Guard<unknown> = (v): v is unknown => true;

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

type Out<G> = { [K in keyof G]: G[K] extends Guard<infer U> ? U : never };

/** A reader for an object with exactly these fields; `keys` is what the server must send. */
function shape<G extends Record<string, Guard<unknown>>>(guards: G) {
  const keys = Object.keys(guards);
  return {
    keys,
    read(v: unknown): Out<G> | null {
      if (!isRecord(v)) return null;
      const out: Record<string, unknown> = {};
      for (const key of keys) {
        if (!(guards[key] as Guard<unknown>)(v[key])) return null;
        out[key] = v[key];
      }
      return out as Out<G>;
    },
  };
}

const created = shape({ accountId: str, deviceId: str, token: str });
const claimed = shape({ username: str, gardenKey: str });
const me = shape({ accountId: str, named: bool, username: nullable(str), createdAt: str, claimedAt: nullable(str) });
const count = shape({ signedOut: num });
const newKey = shape({ gardenKey: str });
const signedIn = shape({ accountId: str, username: str, deviceId: str, token: str });
const recovered = shape({ accountId: str, username: str, deviceId: str, token: str, gardenKey: str });
const device = shape({ id: str, name: str, createdAt: str, lastSeenAt: str, current: bool });
const garden = shape({ revision: num, schemaVersion: num, doc: anything });
const saved = shape({ revision: num, schemaVersion: num });
const conflict = shape({ revision: nullable(num), schemaVersion: nullable(num), doc: anything });
const problem = shape({ path: str });

export type Visibility = 'friends' | 'private';
const visibility: Guard<Visibility> = (v): v is Visibility => v === 'friends' || v === 'private';
const only =
  <T extends string>(value: T): Guard<T> =>
  (v): v is T =>
    v === value;
const like =
  <T>(reader: { read(v: unknown): T | null }): Guard<T> =>
  (v): v is T =>
    reader.read(v) !== null;
const listOf =
  <T>(g: Guard<T>): Guard<T[]> =>
  (v): v is T[] =>
    Array.isArray(v) && v.every(g);

const profile = shape({ displayName: nullable(str), friendCode: nullable(str), visibility });
/** `null` on a friend's entry: the garden is resting. `mostPlanted` may be a garden this build lacks. */
const gardenSummary = shape({ gardens: num, plants: num, mostPlanted: nullable(str) });
const friend = shape({ id: str, displayName: nullable(str), since: str, garden: nullable(like(gardenSummary)) });
const incoming = shape({ id: str, accountId: str, displayName: nullable(str), sentAt: str });
const sentRequest = shape({ id: str, sentAt: str });
const invite = shape({ id: str, createdAt: str, expiresAt: str });
const blockedPerson = shape({ id: str, displayName: nullable(str), since: str });
const friendList = shape({
  me: like(profile),
  friends: listOf(like(friend)),
  incoming: listOf(like(incoming)),
  outgoing: listOf(like(sentRequest)),
  invites: listOf(like(invite)),
  blocked: listOf(like(blockedPerson)),
});
const requested = shape({ status: only('requested'), request: like(sentRequest) });
const befriended = shape({ status: only('friends'), friend: like(friend) });
const friendAnswer = shape({ friend: like(friend) });
const newInvite = shape({ id: str, token: str, expiresAt: str });

/** `POST /accounts`: a new unnamed account and this device's token. */
export type Created = NonNullable<ReturnType<typeof created.read>>;
export type Claimed = NonNullable<ReturnType<typeof claimed.read>>;
export type Me = NonNullable<ReturnType<typeof me.read>>;
export type SignedOutCount = NonNullable<ReturnType<typeof count.read>>;
export type NewKey = NonNullable<ReturnType<typeof newKey.read>>;
export type SignedIn = NonNullable<ReturnType<typeof signedIn.read>>;
export type Recovered = NonNullable<ReturnType<typeof recovered.read>>;
export type DeviceInfo = NonNullable<ReturnType<typeof device.read>>;
export type GardenAnswer = NonNullable<ReturnType<typeof garden.read>>;
export type Saved = NonNullable<ReturnType<typeof saved.read>>;
/** The garden a `412` carries; every field is null when the account has no garden. */
export type Conflict = NonNullable<ReturnType<typeof conflict.read>>;

/** A `null` display name (reset by the owner, or reported by this person) reads "A gardener". */
export type Profile = NonNullable<ReturnType<typeof profile.read>>;
export type GardenSummary = NonNullable<ReturnType<typeof gardenSummary.read>>;
export type Friend = NonNullable<ReturnType<typeof friend.read>>;
export type IncomingRequest = NonNullable<ReturnType<typeof incoming.read>>;
export type SentRequest = NonNullable<ReturnType<typeof sentRequest.read>>;
export type Invite = NonNullable<ReturnType<typeof invite.read>>;
export type BlockedPerson = NonNullable<ReturnType<typeof blockedPerson.read>>;
export type FriendList = NonNullable<ReturnType<typeof friendList.read>>;
export type RequestAnswer = NonNullable<ReturnType<typeof requested.read>> | NonNullable<ReturnType<typeof befriended.read>>;
export type FriendAnswer = NonNullable<ReturnType<typeof friendAnswer.read>>;
export type NewInvite = NonNullable<ReturnType<typeof newInvite.read>>;

/** Readers by name, with the keys the server sends: `wire.test.ts` compares them to real answers. */
export const READERS = {
  ...{ created, claimed, me, count, newKey, signedIn, recovered, device, garden, saved, conflict, problem },
  ...{ profile, gardenSummary, friend, incoming, sentRequest, invite, blockedPerson, friendList, requested, befriended, friendAnswer, newInvite },
} as const;

export const readCreated = created.read;
export const readClaimed = claimed.read;
export const readMe = me.read;
export const readCount = count.read;
export const readNewKey = newKey.read;
export const readSignedIn = signedIn.read;
export const readRecovered = recovered.read;
export const readGarden = garden.read;
export const readSaved = saved.read;
export const readConflict = conflict.read;
export const readProblemPath = (v: unknown): string | null => problem.read(v)?.path ?? null;
export const readProfile = profile.read;
export const readFriendList = friendList.read;
export const readRequestAnswer = (v: unknown): RequestAnswer | null => requested.read(v) ?? befriended.read(v);
export const readFriendAnswer = friendAnswer.read;
export const readNewInvite = newInvite.read;

/** `GET /v1/friends/:id/garden`, its snapshot read by the core's own reader. */
export type FriendGarden = VisitAnswer;

export function readFriendGarden(v: unknown): FriendGarden | null {
  if (!isRecord(v) || !(v.displayName === null || str(v.displayName))) return null;
  const snapshot = readSnapshot(v.snapshot);
  return snapshot === null ? null : { displayName: v.displayName, snapshot };
}

export function readDeviceList(v: unknown): DeviceInfo[] | null {
  if (!isRecord(v) || !Array.isArray(v.devices)) return null;
  const list: DeviceInfo[] = [];
  for (const raw of v.devices) {
    const d = device.read(raw);
    if (d === null) return null;
    list.push(d);
  }
  return list;
}

/** What a body of `{ error, message }` says; null when it is not an API error body. */
export function readErrorBody(v: unknown): { code: string; message: string } | null {
  if (!isRecord(v) || !str(v.error)) return null;
  return { code: v.error, message: str(v.message) ? v.message : '' };
}

/** What a sign-in takes: the password or the garden key. */
export type Secret = { password: string } | { gardenKey: string };
/** What deleting an account takes: nothing for an unnamed one. */
export type Proof = Secret | Record<string, never>;
