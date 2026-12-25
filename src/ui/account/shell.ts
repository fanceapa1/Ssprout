import './account.css';
import type { AccountStatus, AccountStore } from '../../account/account-store';
import type { Api } from '../../account/api';
import type { Friends } from '../../account/friends';
import type { Lifecycle } from '../../account/lifecycle';
import type { SyncEngine, SyncStorage } from '../../account/sync';
import type { Clock } from '../../core/clock';
import type { Store } from '../../core/state';
import { fragment, h, setText } from '../dom';
import type { AccountHost } from '../garden-data';
import { createAvatar, createBadge, createMenu, createToaster, PERSON, type MenuItem, type Toaster } from '../kit';
import { buttonName, choiceWaiting, loggedOutElsewhere, outdated, statusLine } from './status';

/**
 * The account button, its menu, and what friends and visits build on (docs/research/accounts-ux.md
 * §3 and §10, ADR 0425). The dialogs are in their own files; this one only opens them.
 */

export interface AccountDeps {
  api: Api;
  accounts: AccountStore;
  sync: SyncEngine;
  store: Store;
  clock: Clock;
  storage: SyncStorage | null;
  localOnly(): boolean;
  setLocalOnly(on: boolean): void;
  /** drops the sync engine's saved base for an account that left this device */
  forget(accountId: string): Promise<void>;
  deviceName: string;
  /** who was logged in when the page opened: the server may refuse the device before the UI is here */
  startedAs: AccountStatus;
  reload(): void;
  copy(text: string): Promise<boolean>;
  download(name: string, text: string): void;
  lifecycle: Lifecycle;
  friends: Friends;
}

export interface ShellUser {
  /** has a username: a guest's silent backup is not an account to the person */
  signedIn: boolean;
  accountId: string | null;
  username: string | null;
  displayName: string | null;
}

export interface VisitHandler {
  /** resolves once loaded, then enters */
  visit(friend: { id: string; displayName: string | null }): Promise<{ ok: true } | { ok: false; text: string }>;
  active(): boolean;
  leave(): Promise<void>;
}

export interface ShellMenuItem extends MenuItem {
  order: number;
  visible(): boolean;
  /** true puts *!* on the avatar */
  attention?(): boolean;
  /** short words for a wide-screen guest's own button under Log in and Sign up, as they have no menu */
  slip?: string;
}

export interface SettingsTab {
  id: string;
  label: string;
  order: number;
  mount(el: HTMLElement): void;
}

export type AuthMode = 'sign-up' | 'log-in';
export interface AuthOptions {
  opener?: HTMLElement;
  /** after success and any choice between two gardens */
  then?(): void;
}

export interface AccountShell {
  host: AccountHost;
  toast: Toaster;
  user(): ShellUser;
  onUser(fn: () => void): () => void;
  setDisplayName(name: string | null): void;
  setRequests(n: number): void;
  addMenuItem(item: ShellMenuItem): { render(): void };
  addSettingsTab(tab: SettingsTab): void;
  openAuth(mode: AuthMode, options?: AuthOptions): void;
  openSettings(tab?: string, opener?: HTMLElement): void;
  /** an active session: hold back unasked dialogs and toasts */
  busyStudying(): boolean;
  visit: { register(handler: VisitHandler): void; current(): VisitHandler | null };
}

/** The dialogs behind the shell's buttons. */
export interface ShellDialogs {
  auth(mode: AuthMode, options: AuthOptions): void;
  settings(tab: string | undefined, opener: HTMLElement | undefined): void;
  /** a tab was added */
  tabAdded(): void;
  logOut(opener: HTMLElement): void;
  chooseGarden(opener?: HTMLElement): void;
  /** a recovery code is waiting to be saved */
  codeWaiting(): boolean;
  showCode(opener: HTMLElement): void;
}

/** The shell with what only the account's own files use. */
export interface OwnShell extends AccountShell {
  readonly settingsTabs: readonly SettingsTab[];
  chooseGarden(opener?: HTMLElement): void;
}

export function createShell(host: AccountHost, deps: AccountDeps, dialogs: (shell: OwnShell, changed: () => void) => ShellDialogs): OwnShell {
  const { accounts, sync, store, clock } = deps;
  let displayName: string | null = null;
  let requests = 0;
  let handler: VisitHandler | null = null;
  const items: ShellMenuItem[] = [];
  const tabs: SettingsTab[] = [];
  const userListeners = new Set<() => void>();
  const toast = createToaster(host);

  // ── the corner cluster: a guest's two buttons, or one round button with a menu ───────────────
  const logIn = h('button.shell-bar.account-log-in', { type: 'button', onclick: () => open.auth('log-in', { opener: logIn }) }, 'Log in');
  const signUp = h('button.shell-bar.account-sign-up', { type: 'button', 'data-anchor': 'account', onclick: () => open.auth('sign-up', { opener: signUp }) }, 'Sign up');
  const avatar = createAvatar();
  const badge = createBadge();
  const person = h('span.account-person', {}, fragment(PERSON));
  const round = h('button.btn.btn-icon.account-round', { type: 'button', 'data-anchor': 'account' }, person, avatar.el, badge.el);
  const cluster = h('div.account', { 'data-ui': 'account' }, logIn, signUp, round);
  const slips = new Map<ShellMenuItem, HTMLButtonElement>();
  function addSlip(item: ShellMenuItem, text: string): void {
    const mark = createBadge();
    mark.set('!');
    const label = `${item.label}, needs your attention`;
    const slip: HTMLButtonElement = h('button.shell-bar.account-slip', { type: 'button', 'data-slip': item.id, 'aria-label': label, onclick: () => item.run(slip) }, text, mark.el);
    slips.set(item, slip);
    cluster.append(slip);
  }

  // ── the menu's header: who, and how the garden is doing ──────────────────────────────────────
  const menuAvatar = createAvatar();
  const nameLine = h('p.account-name');
  const userLine = h('p.account-username');
  const syncText = h('p.account-sync', { 'data-ui': 'sync-status' });
  const spoken = h('p.visually-hidden', { role: 'status' });
  const header = h('div.account-head', {}, menuAvatar.el, h('div', {}, nameLine, userLine), syncText);
  let spokenKey = '';

  const user = (): ShellUser => {
    const who = accounts.status();
    return who.claimed
      ? { signedIn: true, accountId: who.accountId, username: who.username, displayName }
      : { signedIn: false, accountId: null, username: null, displayName: null };
  };

  const own: ShellMenuItem[] = [
    { id: 'reload', label: 'Reload', badge: '!', order: 1, visible: () => outdated(sync.status()), attention: () => outdated(sync.status()), run: () => deps.reload() },
    {
      id: 'choose-garden',
      label: 'Choose which garden…',
      badge: '!',
      order: 2,
      visible: () => choiceWaiting(accounts.status(), sync.status()),
      attention: () => choiceWaiting(accounts.status(), sync.status()),
      run: (opener) => open.chooseGarden(opener),
    },
    { id: 'recovery-code', label: 'Save your recovery code', badge: '!', order: 3, visible: () => open.codeWaiting(), attention: () => open.codeWaiting(), run: (opener) => open.showCode(opener) },
    { id: 'sign-up', label: 'Sign up', order: 10, visible: () => !user().signedIn, run: (opener) => open.auth('sign-up', { opener }) },
    { id: 'log-in', label: 'Log in', order: 11, visible: () => !user().signedIn, run: (opener) => open.auth('log-in', { opener }) },
    { id: 'profile', label: 'Profile', order: 20, visible: () => user().signedIn && tabs.some((t) => t.id === 'profile'), run: (opener) => open.settings('profile', opener) },
    { id: 'settings', label: 'Settings', order: 40, visible: () => user().signedIn, run: (opener) => open.settings(undefined, opener) },
    { id: 'log-out', label: 'Log out', order: 90, separated: true, visible: () => user().signedIn, run: (opener) => open.logOut(opener) },
  ];
  items.push(...own);

  const menu = createMenu(round, {
    label: 'Account',
    header,
    items: () => items.filter((i) => i.visible()).sort((a, b) => a.order - b.order),
    onOpen: () => {
      if (!user().signedIn) deps.lifecycle.tipFollowed();
      render();
    },
  });
  menu.el.dataset.ui = 'account-menu';
  menu.el.classList.add('account-menu');
  cluster.append(menu.el, spoken);

  function render(): void {
    const who = user();
    const line = statusLine({ account: accounts.status(), sync: sync.status(), localOnly: deps.localOnly(), now: clock.now() });
    const state = who.signedIn ? 'user' : 'guest';
    cluster.dataset.state = state;
    host.root.dataset.account = state; // the room in the top row (room.ts)
    const attention = items.some((i) => i.visible() && i.attention?.());
    const waiting = who.signedIn ? requests : 0;
    const name = who.displayName ?? who.username;
    badge.set(attention ? '!' : waiting);
    for (const [item, slip] of slips) slip.hidden = !item.visible();
    cluster.dataset.mark = attention ? 'attention' : waiting > 0 ? String(waiting) : 'none';
    round.setAttribute('aria-label', who.signedIn ? buttonName(name ?? '', waiting, attention) : attention ? 'Account, needs your attention' : 'Account');
    for (const a of [avatar, menuAvatar]) a.set({ name, seed: who.accountId });
    menuAvatar.el.hidden = !who.signedIn;
    setText(nameLine, who.signedIn ? (name ?? '') : loggedOutElsewhere(accounts.status(), sync.status()) ? "You're logged out" : "You're not signed up");
    setText(userLine, who.displayName ? (who.username ?? '') : '');
    userLine.hidden = !who.displayName;
    setText(syncText, line.text);
    syncText.dataset.key = line.key;
    // a change of kind is spoken while the menu is open, never the minutes
    if (menu.isOpen() && spokenKey && line.key !== spokenKey) setText(spoken, line.text);
    spokenKey = line.key;
    if (menu.isOpen()) menu.render();
  }

  const placing = (): void => void (cluster.inert = host.root.dataset.mode === 'placement');
  new MutationObserver(placing).observe(host.root, { attributes: true, attributeFilter: ['data-mode'] });
  placing();

  let ready = false; // the dialogs are made before the first drawing
  const shell: OwnShell = {
    host,
    toast,
    user,
    onUser: (fn) => (userListeners.add(fn), () => void userListeners.delete(fn)),
    setDisplayName(name) {
      if (displayName === name) return;
      displayName = name;
      told();
    },
    setRequests(n) {
      requests = n;
      render();
    },
    addMenuItem(item) {
      items.push(item);
      if (item.slip) addSlip(item, item.slip);
      render();
      return { render };
    },
    addSettingsTab(tab) {
      tabs.push(tab);
      open.tabAdded();
      render();
    },
    settingsTabs: tabs,
    chooseGarden: (opener) => open.chooseGarden(opener),
    openAuth: (mode, options = {}) => open.auth(mode, options),
    openSettings: (tab, opener) => open.settings(tab, opener),
    busyStudying: () => store.get().session !== null,
    visit: { register: (v) => void (handler = v), current: () => handler },
  };
  const open = dialogs(shell, () => ready && render());

  function told(): void {
    render();
    for (const fn of [...userListeners]) fn();
  }
  let last = JSON.stringify(user());
  accounts.subscribe(() => {
    if (accounts.status().accountId === null || !accounts.status().claimed) {
      displayName = null;
      requests = 0;
    }
    const now = JSON.stringify(user());
    if (now === last) return render();
    last = now;
    told();
  });
  sync.subscribe(render);
  ready = true;
  render();
  host.topEnd.append(cluster);
  host.ctx.changed(); // the tips look for their controls again
  return shell;
}
