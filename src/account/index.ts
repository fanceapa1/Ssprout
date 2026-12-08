import type { Clock } from '../core/clock';
import type { Store } from '../core/state';
import { createApi, type Api } from './api';
import { ACCOUNT_KEY, createAccountStore, type AccountStorage, type AccountStore } from './account-store';
import { installAccountDebug } from './debug';
import { apiBase } from './flags';

/**
 * The account layer's entry: its own lazy chunk, imported by `main.ts` only when
 * `accountsOn(location)` (ADR 0408). It makes the store and the client and, under `?dev`, the
 * debug hook. It creates no account and sends no request by itself.
 */
export interface AccountLayer {
  api: Api;
  accounts: AccountStore;
}

export interface StartDeps {
  store: Store;
  clock: Clock;
  /** the `?dev` API is installed */
  dev: boolean;
}

function browserStorage(): AccountStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function start({ store, clock, dev }: StartDeps): AccountLayer {
  const accounts = createAccountStore(browserStorage(), {
    clock,
    onRecovered: (info) => console.warn('[account] unreadable record kept as', info.backupKey, info.reason),
    onError: () => console.warn('[account] storage failed'),
  });
  addEventListener('storage', (e) => {
    if (e.key === ACCOUNT_KEY || e.key === null) accounts.reload();
  });
  const base = apiBase(location);
  const api = createApi({ base, token: accounts.token });
  if (dev) installAccountDebug({ api, accounts, getState: store.get, apiBase: base });
  return { api, accounts };
}
