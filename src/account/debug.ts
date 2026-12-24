import { extendDebug } from '../dev/debug';
import type { GardenState } from '../core/state';
import type { Api, ApiResult, GardenPull, GardenPush } from './api';
import type { AccountStatus, AccountStore } from './account-store';
import type { VisitHandler } from '../ui/account/shell';
import type { Friends } from './friends';
import type { Choice, ChoiceResult, Lifecycle, LifecycleStatus, Preview } from './lifecycle';
import type { LinkChoice, SyncEngine, SyncStatus } from './sync';
import type { Claimed, DeviceInfo, Me, NewKey, Proof, SignedOutCount } from './wire';

declare module '../dev/debug' {
  interface SproutDebug {
    /** The account layer's test hooks (`?dev&accounts`, a build with an API URL). Not a user feature. */
    account?: AccountDebug;
  }
}

export interface AccountDebug {
  /** going to a friend's garden and back, once the visit UI has loaded (ADR 0419) */
  visits?: VisitHandler;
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
  /** resolves once no sync is running, with the engine's status */
  settled(): Promise<SyncStatus | null>;
  /** the way out of `unlinked` and `replaced` (U11's choice): runs the engine with it */
  link(choice: LinkChoice): Promise<SyncStatus | null>;
  devices(): Promise<ApiResult<DeviceInfo[]>>;
  changePassword(next: string, current?: string, signOutOthers?: boolean): Promise<ApiResult<SignedOutCount>>;
  /** a new garden key (shown once); the old one stops */
  newGardenKey(password: string): Promise<ApiResult<NewKey>>;
  /** deletes the account on the server and forgets it here; the garden stays on the device */
  deleteAccount(proof?: Proof): Promise<ApiResult<undefined>>;
  /** U11: silent creation, the naming tip's facts, the meeting of two gardens */
  lifecycle?: LifecycleDebug;
  /** the Friends store itself; `whenIdle()` is the readiness signal */
  friends?: Friends;
}

export interface LifecycleDebug {
  status(): LifecycleStatus;
  /** resolves once no account is being created, with the status */
  settled(): Promise<LifecycleStatus>;
  /** the naming tip is offered (the account layer's half of its rule) */
  namingOffered(): boolean;
  preview(): Promise<Preview | null>;
  choose(choice: Choice): Promise<ChoiceResult>;
  /** the backup keys on this device, oldest first */
  backups(): string[];
}

export interface AccountDebugDeps {
  api: Api;
  accounts: AccountStore;
  getState: () => GardenState;
  apiBase: string;
  sync?: SyncEngine;
  lifecycle?: Lifecycle;
  friends?: Friends;
}

const DEFAULT_DEVICE = 'Debug device';

function mapOk<T, U>(result: ApiResult<T>, f: (value: T) => U): ApiResult<U> {
  return result.kind === 'ok' ? { ...result, value: f(result.value) } : result;
}

function lifecycleDebug(lifecycle: Lifecycle): LifecycleDebug {
  return {
    status: () => lifecycle.status(),
    async settled() {
      await lifecycle.whenIdle();
      return lifecycle.status();
    },
    namingOffered: () => lifecycle.tipFacts().naming === true,
    preview: () => lifecycle.preview(),
    choose: (choice) => lifecycle.choose(choice),
    backups: () => Object.keys(localStorage).filter((k) => k.startsWith('studysprout:backup:')).sort(),
  };
}

export function createAccountDebug({ api, accounts, getState, apiBase, sync, lifecycle, friends }: AccountDebugDeps): AccountDebug {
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
    async settled() {
      if (!sync) return null;
      await sync.whenIdle();
      return sync.status();
    },
    link: async (choice) => (sync ? sync.link(choice) : null),
    devices: () => api.devices(),
    changePassword: (next, current, signOutOthers) =>
      api.changePassword({ next, ...(current === undefined ? {} : { current }), ...(signOutOthers === undefined ? {} : { signOutOthers }) }),
    newGardenKey: (password) => api.newGardenKey(password),
    async deleteAccount(proof = {}) {
      const result = await api.deleteAccount(proof);
      if (result.kind === 'ok') accounts.clear();
      revision = null;
      return result;
    },
    ...(lifecycle ? { lifecycle: lifecycleDebug(lifecycle) } : {}),
    ...(friends ? { friends } : {}),
  };
}

/** Hangs `sprout.account` on the `?dev` API (no-op without it). */
export function installAccountDebug(deps: AccountDebugDeps): void {
  extendDebug({ account: createAccountDebug(deps) });
}
