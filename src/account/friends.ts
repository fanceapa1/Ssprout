import type { Clock } from '../core/clock';
import type { AccountStorage, AccountStore } from './account-store';
import type { Api, ApiFailure, ApiResult } from './api';
import { inviteLink } from './friend-invite';
import type { ApiErrorCode, Friend, FriendGarden, FriendList, NewInvite, Profile, RequestAnswer, SentRequest, Visibility } from './wire';

/**
 * What the Friends UI subscribes to (docs/systems/friends.md › Client). Like the client, no call
 * throws. It loads when asked, or on becoming visible with lists over 5 minutes old; never on a timer.
 */

export type FriendsPhase =
  /** no named account: naming or signing in comes first */
  | 'signed-out'
  /** nothing loaded and nothing loading */
  | 'idle'
  | 'loading'
  | 'ready'
  /** no friends, requests or invites (there may be blocks) */
  | 'empty'
  /** unreachable; the lists are the last known ones, if any */
  | 'offline'
  | 'error';

/** `garden` is missing for a friend just accepted here, until the lists are read. */
export type ListedFriend = Omit<Friend, 'garden'> & { garden?: Friend['garden'] };
type Lists = Omit<FriendList, 'friends'> & { friends: ListedFriend[] };

export interface OutgoingRequest extends SentRequest {
  /** the code typed on this device; the server does not say who was asked */
  code: string | null;
}

export interface FriendsState extends Omit<Lists, 'me' | 'outgoing'> {
  phase: FriendsPhase;
  /** the lists below are the server's (not the empty ones of a first load) */
  loaded: boolean;
  refreshing: boolean;
  me: Profile | null;
  outgoing: OutgoingRequest[];
  /** requests waiting for this person's answer (the badge) */
  pending: number;
  /** why the phase is `offline` or `error` */
  error: ApiFailure | null;
  /** an invite link was opened and is waiting to be redeemed or dismissed */
  invite: boolean;
}

export interface FriendInvite extends NewInvite {
  url: string;
}

export interface Friends {
  state(): FriendsState;
  subscribe(fn: (state: FriendsState) => void): () => void;
  /** call when the panel opens; a call during a load shares it */
  refresh(): Promise<FriendsState>;
  /** resolves once nothing is loading */
  whenIdle(): Promise<FriendsState>;
  /** the page became visible or the network came back: reads again if the lists are old or failed */
  onVisible(): void;
  /** another tab wrote the sent codes */
  onStorage(): void;
  setName(displayName: string): Promise<ApiResult<Profile>>;
  setVisibility(visibility: Visibility): Promise<ApiResult<Profile>>;
  newCode(): Promise<ApiResult<Profile>>;
  sendRequest(code: string): Promise<ApiResult<RequestAnswer>>;
  accept(requestId: string): Promise<ApiResult<{ friend: Friend }>>;
  decline(requestId: string): Promise<ApiResult<undefined>>;
  withdraw(requestId: string): Promise<ApiResult<undefined>>;
  createInvite(): Promise<ApiResult<FriendInvite>>;
  withdrawInvite(id: string): Promise<ApiResult<undefined>>;
  /** redeems the invite opened from a link; null when none is waiting */
  redeemInvite(): Promise<ApiResult<{ friend: Friend }> | null>;
  dismissInvite(): void;
  remove(friendId: string): Promise<ApiResult<undefined>>;
  block(accountId: string): Promise<ApiResult<undefined>>;
  unblock(accountId: string): Promise<ApiResult<undefined>>;
  report(accountId: string): Promise<ApiResult<undefined>>;
  /** kept in memory for 10 minutes; failures are not kept */
  getFriendGarden(friendId: string): Promise<ApiResult<FriendGarden>>;
}

export interface FriendsDeps {
  api: Api;
  accounts: AccountStore;
  clock: Clock;
  storage: AccountStorage | null;
  /** the token of the link this page was opened with */
  invite?: string | null;
  visible(): boolean;
  /** the app's address, for invite links */
  location: { origin: string; pathname: string };
  released: boolean;
}

export const SENT_CODES_KEY = 'studysprout:sent-codes';
export const GARDEN_CACHE_MS = 10 * 60_000;
export const LISTS_OLD_MS = 5 * 60_000;

/** refusals that mean the lists held here are not the server's */
const STALE: ReadonlySet<ApiErrorCode | 'unknown'> = new Set([
  'no_such_request',
  'no_such_friend',
  'no_such_person',
  'no_such_block',
  'no_such_invite',
  'already_friends',
  'already_requested',
  'friend_limit',
]);
/** refusals after which an invite can never work for this person */
const SPENT: ReadonlySet<ApiErrorCode | 'unknown'> = new Set(['invite_gone', 'own_invite', 'already_friends']);

type Patch = (list: Lists) => Lists;
const without = <T extends { id: string }>(list: T[], id: string): T[] => list.filter((x) => x.id !== id);
const withFriend = (l: Lists, friend: ListedFriend): Lists => ({
  ...l,
  friends: [...without(l.friends, friend.id), friend],
  incoming: l.incoming.filter((r) => r.accountId !== friend.id),
});
const noName = <T extends { displayName: string | null }>(list: T[], is: (x: T) => boolean): T[] =>
  list.map((x) => (is(x) ? { ...x, displayName: null } : x));

export function createFriends(deps: FriendsDeps): Friends {
  const { api, accounts, clock, storage } = deps;
  const listeners = new Set<(state: FriendsState) => void>();
  const gardens = new Map<string, { at: number; value: FriendGarden }>();
  const fetching = new Map<string, Promise<ApiResult<FriendGarden>>>();
  const named = (): string | null => {
    const s = accounts.status();
    return s.signedIn && s.claimed ? s.accountId : null;
  };

  let who = named();
  /** as the server last said; `optimistic` is laid over it until each change is answered */
  let data: Lists | null = null;
  let optimistic: Patch[] = [];
  let failure: ApiFailure | null = null;
  let loading: Promise<void> | null = null;
  /** bumps when the account changes: the old one's answers are dropped */
  let era = 0;
  /** bumps when a change lands: a read sent before it is read again */
  let changes = 0;
  let codes = readCodes();
  let invite = deps.invite ?? null;
  let readAt = 0;

  function readCodes(): Record<string, string> {
    try {
      const v = JSON.parse(storage?.getItem(SENT_CODES_KEY) ?? 'null') as { accountId?: unknown; codes?: Record<string, string> } | null;
      return v && v.accountId === who && typeof v.codes === 'object' && v.codes !== null ? v.codes : {};
    } catch {
      return {};
    }
  }
  function saveCodes(next: Record<string, string>): void {
    codes = next;
    try {
      if (Object.keys(codes).length === 0) storage?.removeItem(SENT_CODES_KEY);
      else storage?.setItem(SENT_CODES_KEY, JSON.stringify({ accountId: who, codes }));
    } catch {
      // blocked storage: the codes last for this page
    }
  }

  function view(): FriendsState {
    const list = data === null ? null : optimistic.reduce((l, patch) => patch(l), data);
    const nothing = list !== null && list.friends.length + list.incoming.length + list.outgoing.length + list.invites.length === 0;
    let phase: FriendsPhase = nothing ? 'empty' : 'ready';
    if (who === null) phase = 'signed-out';
    else if (failure !== null) phase = failure.kind === 'unreachable' ? 'offline' : 'error';
    else if (list === null) phase = loading ? 'loading' : 'idle';
    return {
      phase,
      loaded: list !== null,
      refreshing: loading !== null,
      me: list?.me ?? null,
      friends: list?.friends ?? [],
      incoming: list?.incoming ?? [],
      outgoing: (list?.outgoing ?? []).map((r) => ({ ...r, code: codes[r.id] ?? null })),
      invites: list?.invites ?? [],
      blocked: list?.blocked ?? [],
      pending: list?.incoming.length ?? 0,
      error: failure,
      invite: invite !== null,
    };
  }

  let current = view();
  function publish(): void {
    current = view();
    for (const fn of [...listeners]) fn(current);
  }

  function received(list: FriendList): void {
    data = list;
    failure = null;
    readAt = clock.now();
    const waiting = new Set(list.outgoing.map((r) => r.id));
    saveCodes(Object.fromEntries(Object.entries(codes).filter(([id]) => waiting.has(id))));
    for (const id of gardens.keys()) if (!list.friends.some((f) => f.id === id)) gardens.delete(id);
  }

  async function read(mine: number): Promise<void> {
    for (;;) {
      const before = changes;
      const result = await api.friends();
      if (mine !== era) return;
      if (result.kind !== 'ok') failure = result;
      else if (before !== changes) continue;
      else received(result.value);
      return;
    }
  }

  function refresh(): Promise<FriendsState> {
    if (who === null) return Promise.resolve(current);
    if (loading === null) {
      const run: Promise<void> = read(era).finally(() => {
        if (loading !== run) return;
        loading = null;
        publish();
      });
      loading = run;
      publish();
    }
    return loading.then(() => current);
  }

  const onVisible = (): void => {
    const age = clock.now() - readAt;
    if (deps.visible() && (data === null || failure !== null || age < 0 || age >= LISTS_OLD_MS)) void refresh();
  };

  /** One change: shown at once when `guess` is given, rolled back if the server does not take it. */
  async function change<T>(call: () => Promise<ApiResult<T>>, guess: Patch | null, settle?: (value: T) => Patch): Promise<ApiResult<T>> {
    const mine = era;
    if (guess) {
      optimistic.push(guess);
      publish();
    }
    const result = await call();
    if (mine !== era) return result;
    optimistic = optimistic.filter((p) => p !== guess);
    if (result.kind === 'ok') {
      changes++;
      const patch = settle ? settle(result.value) : guess;
      if (data !== null && patch) {
        data = patch(data);
        failure = null;
      }
    }
    publish();
    if (result.kind === 'error' ? STALE.has(result.code) : result.kind === 'ok' && data === null) void refresh();
    return result;
  }

  /** a new friendship also settles requests this side cannot match by id: read again */
  async function befriending<T>(result: Promise<ApiResult<T>>): Promise<ApiResult<T>> {
    const r = await result;
    if (r.kind === 'ok') void refresh();
    return r;
  }

  const profile = (input: Parameters<Api['updateFriendProfile']>[0], guess: Patch | null): Promise<ApiResult<Profile>> =>
    change(() => api.updateFriendProfile(input), guess, (me) => (l) => ({ ...l, me }));

  const dropRequest = (id: string): Promise<ApiResult<undefined>> =>
    change(
      () => api.deleteFriendRequest(id),
      (l) => ({ ...l, incoming: without(l.incoming, id), outgoing: without(l.outgoing, id) }),
    );

  const forgetting = async (id: string, result: Promise<ApiResult<undefined>>): Promise<ApiResult<undefined>> => {
    const r = await result;
    if (r.kind === 'ok') gardens.delete(id);
    return r;
  };

  accounts.subscribe(() => {
    const next = named();
    if (next === who) return;
    const loggedOut = who !== null;
    era++;
    data = null;
    optimistic = [];
    failure = null;
    loading = null;
    gardens.clear();
    fetching.clear();
    if (loggedOut) {
      saveCodes({});
      invite = null;
    }
    who = next;
    codes = readCodes();
    publish();
    onVisible();
  });

  return {
    state: () => current,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    refresh,
    async whenIdle() {
      while (loading) await loading;
      return current;
    },
    onVisible,
    onStorage() {
      codes = readCodes();
      publish();
    },
    setName: (displayName) => profile({ displayName }, null),
    setVisibility: (visibility) => profile({ visibility }, (l) => ({ ...l, me: { ...l.me, visibility } })),
    newCode: () => profile({ newFriendCode: true }, null),
    async sendRequest(code) {
      const mine = era;
      const result = await change(
        () => api.sendFriendRequest(code),
        null,
        (answer) => (l) =>
          answer.status === 'friends' ? withFriend(l, answer.friend) : { ...l, outgoing: [...without(l.outgoing, answer.request.id), answer.request] },
      );
      if (result.kind !== 'ok' || mine !== era) return result;
      if (result.value.status === 'friends') void refresh();
      else {
        saveCodes({ ...codes, [result.value.request.id]: code.trim().toLowerCase() });
        publish();
      }
      return result;
    },
    accept(id) {
      const request = current.incoming.find((r) => r.id === id);
      const since = new Date(clock.now()).toISOString();
      const guess: Patch | null = request
        ? (l) => withFriend(l, { id: request.accountId, displayName: request.displayName, since })
        : null;
      return befriending(
        change(
          () => api.acceptFriendRequest(id),
          guess,
          ({ friend }) => (l) => withFriend({ ...l, incoming: without(l.incoming, id) }, friend),
        ),
      );
    },
    decline: dropRequest,
    withdraw: dropRequest,
    async createInvite() {
      const result = await change(
        () => api.createInvite(),
        null,
        ({ id, expiresAt }) => (l) => ({ ...l, invites: [...without(l.invites, id), { id, createdAt: new Date(clock.now()).toISOString(), expiresAt }] }),
      );
      if (result.kind !== 'ok') return result;
      return { ...result, value: { ...result.value, url: inviteLink(deps.location, result.value.token, deps.released) } };
    },
    withdrawInvite: (id) =>
      change(
        () => api.deleteInvite(id),
        (l) => ({ ...l, invites: without(l.invites, id) }),
      ),
    async redeemInvite() {
      const token = invite;
      if (token === null) return null;
      const result = await befriending(
        change(
          () => api.acceptInvite(token),
          null,
          ({ friend }) => (l) => withFriend(l, friend),
        ),
      );
      const done = result.kind === 'ok' || (result.kind === 'error' && SPENT.has(result.code));
      if (done && invite === token) {
        invite = null;
        publish();
      }
      return result;
    },
    dismissInvite() {
      invite = null;
      publish();
    },
    remove: (id) =>
      forgetting(
        id,
        change(
          () => api.removeFriend(id),
          (l) => ({ ...l, friends: without(l.friends, id) }),
        ),
      ),
    block(accountId) {
      const known = current.friends.find((f) => f.id === accountId) ?? current.incoming.find((r) => r.accountId === accountId);
      const gone = { id: accountId, displayName: known?.displayName ?? null, since: new Date(clock.now()).toISOString() };
      return forgetting(
        accountId,
        change(
          () => api.block(accountId),
          (l) => ({
            ...l,
            friends: without(l.friends, accountId),
            incoming: l.incoming.filter((r) => r.accountId !== accountId),
            blocked: [...without(l.blocked, accountId), gone],
          }),
        ),
      );
    },
    unblock: (accountId) =>
      change(
        () => api.unblock(accountId),
        (l) => ({ ...l, blocked: without(l.blocked, accountId) }),
      ),
    report: (accountId) =>
      change(
        () => api.reportName(accountId),
        (l) => ({
          ...l,
          friends: noName(l.friends, (f) => f.id === accountId),
          incoming: noName(l.incoming, (r) => r.accountId === accountId),
          blocked: noName(l.blocked, (b) => b.id === accountId),
        }),
      ),
    getFriendGarden(friendId) {
      const hit = gardens.get(friendId);
      const age = hit ? clock.now() - hit.at : -1;
      if (hit && age >= 0 && age < GARDEN_CACHE_MS) return Promise.resolve({ kind: 'ok', status: 200, value: hit.value });
      const running = fetching.get(friendId);
      if (running) return running;
      const mine = era;
      const before = changes;
      const run = api.getFriendGarden(friendId).then((result) => {
        if (mine !== era) return result;
        fetching.delete(friendId);
        if (result.kind === 'ok' && before === changes) gardens.set(friendId, { at: clock.now(), value: result.value });
        else if (result.kind === 'error') gardens.delete(friendId);
        return result;
      });
      fetching.set(friendId, run);
      return run;
    },
  };
}
