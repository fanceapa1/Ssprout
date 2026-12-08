import { extendDebug } from '../dev/debug';
import type { GardenState } from '../core/state';
import type { Api, ApiResult, GardenPull, GardenPush } from './api';
import type { AccountStatus, AccountStore } from './account-store';
import type { SyncEngine, SyncStatus } from './sync';
import type { Claimed, Me } from './wire';

declare module '../dev/debug' {
  interface SproutDebug {
    /** The account layer's test hooks (`?dev&accounts`, a build with an API URL). Not a user feature. */
    account?: AccountDebug;
  }
}

export interface AccountDebug {
  /** the record without its token; `hasToken` says whether one is held */
  status(): AccountStatus & { hasToken: boolean; apiBase: string };
  create(deviceName?: string): Promise<ApiResult<{ accountId: string; deviceId: string }>>;
  claim(username: string, password: string): Promise<ApiResult<Claimed>>;
  /** a password, or `{ gardenKey }` */
  signIn(username: string, secret: string | { gardenKey: string }, deviceName?: string): Promise<ApiResult<{ accountId: string; deviceId: string; username: string }>>;
  /** signs this device out on the server and forgets the token, unless the server could not be reached */
  signOut(): Promise<ApiResult<undefined>>;
  me(): Promise<ApiResult<Me>>;
  /** reads the whole garden and remembers its revision */
  pullGarden(): Promise<ApiResult<GardenPull>>;
  /** writes `sprout.state()` over the remembered revision (`*` before any), or over `ifMatch` */
  pushGarden(ifMatch?: number | '*'): Promise<ApiResult<GardenPush>>;
  /** runs the sync engine now (also during a backoff) and resolves with its status once done */
  sync(): Promise<SyncStatus | null>;
  /** the sync engine's status (no token, no document) */
  syncStatus(): SyncStatus | null;
}

export interface AccountDebugDeps {
  api: Api;
  accounts: AccountStore;
  getState: () => GardenState;
  apiBase: string;
  sync?: SyncEngine;
}

const DEFAULT_DEVICE = 'Debug device';

function mapOk<T, U>(result: ApiResult<T>, f: (value: T) => U): ApiResult<U> {
  return result.kind === 'ok' ? { ...result, value: f(result.value) } : result;
}

export function createAccountDebug({ api, accounts, getState, apiBase, sync }: AccountDebugDeps): AccountDebug {
  let revision: number | null = null;

  return {
    status: () => ({ ...accounts.status(), hasToken: accounts.token() !== null, apiBase }),
    async create(deviceName = DEFAULT_DEVICE) {
      const result = await api.createAccount(deviceName);
      if (result.kind === 'ok') accounts.set({ ...result.value, claimed: false });
      revision = null;
      return mapOk(result, ({ accountId, deviceId }) => ({ accountId, deviceId }));
    },
    async claim(username, password) {
      const result = await api.claim(username, password);
      if (result.kind === 'ok') accounts.update({ claimed: true, username: result.value.username });
      return result;
    },
    async signIn(username, secret, deviceName = DEFAULT_DEVICE) {
      const result = await api.signIn(username, typeof secret === 'string' ? { password: secret } : secret, deviceName);
      if (result.kind === 'ok') accounts.set({ accountId: result.value.accountId, deviceId: result.value.deviceId, token: result.value.token, claimed: true, username: result.value.username });
      revision = null;
      return mapOk(result, ({ accountId, deviceId, username: name }) => ({ accountId, deviceId, username: name }));
    },
    async signOut() {
      const result = await api.signOut();
      if (result.kind !== 'unreachable') accounts.clear();
      revision = null;
      return result;
    },
    async me() {
      const result = await api.me();
      if (result.kind === 'ok') accounts.update({ claimed: result.value.named, ...(result.value.username === null ? {} : { username: result.value.username }) });
      return result;
    },
    async pullGarden() {
      const result = await api.getGarden();
      if (result.kind === 'ok' && result.value.changed) revision = result.value.revision;
      return result;
    },
    async pushGarden(ifMatch) {
      const result = await api.putGarden(ifMatch ?? revision ?? '*', getState());
      if (result.kind === 'ok') revision = result.value.revision;
      return result;
    },
    sync: async () => (sync ? sync.sync() : null),
    syncStatus: () => sync?.status() ?? null,
  };
}

/** Hangs `sprout.account` on the `?dev` API (no-op without it). */
export function installAccountDebug(deps: AccountDebugDeps): void {
  extendDebug({ account: createAccountDebug(deps) });
}
