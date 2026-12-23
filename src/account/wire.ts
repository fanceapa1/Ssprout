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

/** Readers by name, with the keys the server sends: `wire.test.ts` compares them to real answers. */
export const READERS = { created, claimed, me, count, newKey, signedIn, recovered, device, garden, saved, conflict, problem } as const;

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
