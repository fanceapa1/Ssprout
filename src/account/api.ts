import { STATE_VERSION, type GardenState } from '../core/state';
import {
  isApiErrorCode,
  readClaimed,
  readConflict,
  readCount,
  readCreated,
  readDeviceList,
  readErrorBody,
  readFriendAnswer,
  readFriendGarden,
  readFriendList,
  readGarden,
  readMe,
  readNewInvite,
  readNewKey,
  readProblemPath,
  readProfile,
  readRecovered,
  readRequestAnswer,
  readSaved,
  readSignedIn,
  type ApiErrorCode,
  type Claimed,
  type Conflict,
  type Created,
  type DeviceInfo,
  type FriendAnswer,
  type FriendGarden,
  type FriendList,
  type GardenAnswer,
  type Me,
  type NewInvite,
  type NewKey,
  type Profile,
  type Proof,
  type Recovered,
  type RequestAnswer,
  type Saved,
  type Secret,
  type SignedIn,
  type SignedOutCount,
  type Visibility,
} from './wire';

/**
 * The typed API client (docs/systems/accounts.md › Client, ADR 0408). Every call resolves, never
 * throws, and never retries (the sync engine owns backoff). The token goes in one header and
 * nowhere else: not in a result, not in a message.
 */

export type ApiResult<T> = Ok<T> | ApiFailure;
export type ApiFailure = Rejected | Outdated | Unreachable;

export interface Ok<T> {
  kind: 'ok';
  status: number;
  value: T;
}

type Plain = Exclude<ApiErrorCode, 'precondition_failed' | 'invalid' | 'too_many_requests' | 'client_outdated' | 'server_outdated' | 'busy' | 'storage_full' | 'unavailable' | 'internal'>;
interface RejectedBase {
  kind: 'error';
  status: number;
  message: string;
}
/** The server refused: branch on `code`, never on `status` (four different 401s). */
export type Rejected =
  | (RejectedBase & { code: 'precondition_failed'; current: Conflict | null })
  | (RejectedBase & { code: 'invalid'; path: string })
  | (RejectedBase & { code: 'too_many_requests'; retryAfterSeconds: number | null })
  | (RejectedBase & { code: Plain | 'unknown' });

/** `client`: the stored garden is newer than this app; `server`: this app is newer than the server. */
export interface Outdated {
  kind: 'outdated';
  side: 'client' | 'server';
  message: string;
}

/** Offline, DNS, a refused connection (`network`), `timeout`, a 5xx (`server`) or an unreadable answer. */
export interface Unreachable {
  kind: 'unreachable';
  reason: 'network' | 'timeout' | 'server' | 'bad-answer';
  status?: number;
}

export type GardenPull = ({ changed: true } & GardenAnswer) | { changed: false; revision: number };
/** `clientOutdated`: the answer's `schemaVersion` is higher than what was sent, so this app must update. */
export type GardenPush = Saved & { clientOutdated: boolean };

export interface ApiOptions {
  base: string;
  /** The device token, or null when signed out. Read at each call. */
  token: () => string | null;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 8000;

interface Call<T> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  auth?: boolean;
  body?: unknown;
  gzip?: boolean;
  headers?: Record<string, string>;
  /** `null` means "not the documented shape" */
  read: (json: unknown) => T | null;
  /** an answer with no body (204) */
  empty?: boolean;
  on304?: (res: Response) => T | null;
}

const none = (): undefined => undefined;
const ok = <T>(status: number, value: T): Ok<T> => ({ kind: 'ok', status, value });
const trimMessage = (m: string): string => (m.length > 300 ? `${m.slice(0, 300)}…` : m);

async function gzipped(text: string): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  } catch {
    return null;
  }
}

function retryAfter(res: Response): number | null {
  const n = Number(res.headers.get('retry-after'));
  return Number.isFinite(n) && n >= 0 && res.headers.has('retry-after') ? n : null;
}

function rejected(res: Response, json: unknown): Rejected | Outdated {
  const body = readErrorBody(json);
  const status = res.status;
  const message = trimMessage(body?.message ?? '');
  if (body === null || !isApiErrorCode(body.code)) return { kind: 'error', status, message, code: 'unknown' };
  switch (body.code) {
    case 'client_outdated':
      return { kind: 'outdated', side: 'client', message };
    case 'server_outdated':
      return { kind: 'outdated', side: 'server', message };
    case 'precondition_failed':
      return { kind: 'error', status, message, code: body.code, current: readConflict(json) };
    case 'invalid':
      return { kind: 'error', status, message, code: body.code, path: readProblemPath(json) ?? '' };
    case 'too_many_requests':
      return { kind: 'error', status, message, code: body.code, retryAfterSeconds: retryAfter(res) };
    case 'busy':
    case 'storage_full':
    case 'unavailable':
    case 'internal':
      return { kind: 'error', status, message, code: 'unknown' };
    default:
      return { kind: 'error', status, message, code: body.code };
  }
}

export function createApi(options: ApiOptions) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const base = options.base.replace(/\/+$/, '');

  async function call<T>(c: Call<T>): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { accept: 'application/json', ...c.headers };
    if (c.auth) {
      const token = options.token();
      if (token === null) return { kind: 'error', status: 0, code: 'unauthorized', message: 'This device is not signed in.' };
      headers.authorization = `Bearer ${token}`;
    }
    let body: BodyInit | undefined;
    if (c.body !== undefined) {
      const json = JSON.stringify(c.body);
      headers['content-type'] = 'application/json';
      const packed = c.gzip ? await gzipped(json) : null;
      if (packed !== null) headers['content-encoding'] = 'gzip';
      body = packed ?? json;
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
      const res = await doFetch(`${base}${c.path}`, {
        method: c.method,
        headers,
        ...(body === undefined ? {} : { body }),
        signal: controller.signal,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      const text = await res.text();
      if (res.status >= 500) return { kind: 'unreachable', reason: 'server', status: res.status };
      if (res.status === 304 && c.on304) {
        const value = c.on304(res);
        return value === null ? { kind: 'unreachable', reason: 'bad-answer', status: 304 } : ok(304, value);
      }
      let json: unknown;
      try {
        json = text === '' ? undefined : JSON.parse(text);
      } catch {
        json = undefined;
      }
      if (res.status >= 200 && res.status < 300) {
        if (c.empty) return ok(res.status, c.read(undefined) as T);
        const value = c.read(json);
        return value === null ? { kind: 'unreachable', reason: 'bad-answer', status: res.status } : ok(res.status, value);
      }
      return rejected(res, json);
    } catch {
      return { kind: 'unreachable', reason: timedOut ? 'timeout' : 'network' };
    } finally {
      clearTimeout(timer);
    }
  }

  const etag = (revision: number): string => `"${revision}"`;
  const at = (path: string, id: string): string => `/v1/friends${path}/${encodeURIComponent(id)}`;
  const remove = (path: string): Promise<ApiResult<undefined>> => call({ method: 'DELETE', path, auth: true, empty: true, read: none });
  const about = (path: string, accountId: string): Promise<ApiResult<undefined>> =>
    call({ method: 'POST', path, auth: true, body: { accountId }, empty: true, read: none });

  return {
    /** `POST /v1/accounts`: an unnamed account and this device. */
    createAccount: (deviceName: string): Promise<ApiResult<Created>> =>
      call({ method: 'POST', path: '/v1/accounts', body: { deviceName }, read: readCreated }),
    claim: (username: string, password: string): Promise<ApiResult<Claimed>> =>
      call({ method: 'POST', path: '/v1/accounts/claim', auth: true, body: { username, password }, read: readClaimed }),
    me: (): Promise<ApiResult<Me>> => call({ method: 'GET', path: '/v1/me', auth: true, read: readMe }),
    changePassword: (input: { next: string; current?: string; signOutOthers?: boolean }): Promise<ApiResult<SignedOutCount>> =>
      call({ method: 'PUT', path: '/v1/me/password', auth: true, body: input, read: readCount }),
    newGardenKey: (password: string): Promise<ApiResult<NewKey>> =>
      call({ method: 'POST', path: '/v1/me/garden-key', auth: true, body: { password }, read: readNewKey }),
    /** Deletes the account and every device: a named one needs its password or garden key. */
    deleteAccount: (proof: Proof = {}): Promise<ApiResult<undefined>> =>
      call({ method: 'DELETE', path: '/v1/me', auth: true, ...(Object.keys(proof).length ? { body: proof } : {}), empty: true, read: none }),
    /** `GET /v1/me/export`: everything the server holds for the account; the shape is not fixed. */
    exportAccount: (): Promise<ApiResult<Record<string, unknown>>> =>
      call({ method: 'GET', path: '/v1/me/export', auth: true, read: (v) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null) }),

    signIn: (username: string, secret: Secret, deviceName: string): Promise<ApiResult<SignedIn>> =>
      call({ method: 'POST', path: '/v1/sessions', body: { username, ...secret, deviceName }, read: readSignedIn }),
    recover: (username: string, gardenKey: string, newPassword: string, deviceName: string): Promise<ApiResult<Recovered>> =>
      call({ method: 'POST', path: '/v1/sessions/recover', body: { username, gardenKey, newPassword, deviceName }, read: readRecovered }),
    /** Signs this device out on the server (an unnamed account with no device left is deleted). */
    signOut: (): Promise<ApiResult<undefined>> => call({ method: 'DELETE', path: '/v1/sessions/current', auth: true, empty: true, read: none }),

    devices: (): Promise<ApiResult<DeviceInfo[]>> => call({ method: 'GET', path: '/v1/devices', auth: true, read: readDeviceList }),
    removeDevice: (id: string): Promise<ApiResult<undefined>> =>
      call({ method: 'DELETE', path: `/v1/devices/${encodeURIComponent(id)}`, auth: true, empty: true, read: none }),
    removeOtherDevices: (): Promise<ApiResult<SignedOutCount>> => call({ method: 'DELETE', path: '/v1/devices/others', auth: true, read: readCount }),

    /** `GET /v1/garden`; with `known` (the revision held) an unchanged garden answers `changed: false`. */
    getGarden: (known?: number): Promise<ApiResult<GardenPull>> =>
      call<GardenPull>({
        method: 'GET',
        path: '/v1/garden',
        auth: true,
        ...(known === undefined ? {} : { headers: { 'if-none-match': etag(known) } }),
        read: (v) => {
          const g = readGarden(v);
          return g === null ? null : { changed: true, ...g };
        },
        on304: (res) => {
          const n = Number((res.headers.get('etag') ?? '').replace(/"/g, ''));
          return Number.isInteger(n) && n > 0 ? { changed: false, revision: n } : known === undefined ? null : { changed: false, revision: known };
        },
      }),
    /**
     * `PUT /v1/garden` over `ifMatch` (the revision held, or `*` for the first write), gzipped when
     * the browser can. A `412` comes back as `precondition_failed` carrying the current garden.
     */
    putGarden: (ifMatch: number | '*', doc: GardenState, schemaVersion: number = STATE_VERSION): Promise<ApiResult<GardenPush>> =>
      call({
        method: 'PUT',
        path: '/v1/garden',
        auth: true,
        headers: { 'if-match': ifMatch === '*' ? '*' : etag(ifMatch) },
        body: { schemaVersion, doc },
        gzip: true,
        read: (v) => {
          const s = readSaved(v);
          return s === null ? null : { ...s, clientOutdated: s.schemaVersion > schemaVersion };
        },
      }),

    /** `GET /v1/friends`: the person's own name and code, and every list (named accounts only). */
    friends: (): Promise<ApiResult<FriendList>> => call({ method: 'GET', path: '/v1/friends', auth: true, read: readFriendList }),
    updateFriendProfile: (change: { displayName?: string; visibility?: Visibility; newFriendCode?: true }): Promise<ApiResult<Profile>> =>
      call({ method: 'PATCH', path: '/v1/friends/me', auth: true, body: change, read: readProfile }),
    sendFriendRequest: (code: string): Promise<ApiResult<RequestAnswer>> =>
      call({ method: 'POST', path: '/v1/friends/requests', auth: true, body: { code }, read: readRequestAnswer }),
    acceptFriendRequest: (id: string): Promise<ApiResult<FriendAnswer>> =>
      call({ method: 'POST', path: `${at('/requests', id)}/accept`, auth: true, read: readFriendAnswer }),
    /** the sender withdraws, the receiver declines (silently) */
    deleteFriendRequest: (id: string): Promise<ApiResult<undefined>> => remove(at('/requests', id)),
    /** single use; the token is shown once */
    createInvite: (): Promise<ApiResult<NewInvite>> => call({ method: 'POST', path: '/v1/friends/invites', auth: true, read: readNewInvite }),
    deleteInvite: (id: string): Promise<ApiResult<undefined>> => remove(at('/invites', id)),
    acceptInvite: (token: string): Promise<ApiResult<FriendAnswer>> =>
      call({ method: 'POST', path: '/v1/friends/invites/accept', auth: true, body: { token }, read: readFriendAnswer }),
    removeFriend: (id: string): Promise<ApiResult<undefined>> => remove(at('', id)),
    block: (accountId: string): Promise<ApiResult<undefined>> => about('/v1/friends/blocks', accountId),
    unblock: (accountId: string): Promise<ApiResult<undefined>> => remove(at('/blocks', accountId)),
    reportName: (accountId: string): Promise<ApiResult<undefined>> => about('/v1/friends/reports', accountId),
    getFriendGarden: (friendId: string): Promise<ApiResult<FriendGarden>> =>
      call({ method: 'GET', path: `${at('', friendId)}/garden`, auth: true, read: readFriendGarden }),
  };
}

export type Api = ReturnType<typeof createApi>;
