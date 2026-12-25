// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAccountStore } from '../../account/account-store';
import type { Api, ApiResult } from '../../account/api';
import { createFriends } from '../../account/friends';
import type { FriendList } from '../../account/wire';
import { createManualClock } from '../../core/clock';
import type { AccountDeps, AccountShell, AuthOptions, SettingsTab, ShellMenuItem, VisitHandler } from '../account/shell';
import type { UIContext } from '../context';
import { attachFriends } from '.';
import { CANT_CONNECT, CANT_LOAD, CANT_REFRESH, LOADING, NAME_EMPTY, NO_FRIENDS } from './model';

/**
 * The Friends dialogs over the real store and a scripted client: what shows in which state, what
 * each control sends, and where the focus goes. The real server is in accounts-friends.spec.ts.
 */

const NOW = new Date(2026, 11, 23, 15).getTime();
const day = (d: number): string => new Date(2026, 11, d, 12).toISOString();
const ok = <T>(value: T, status = 200): ApiResult<T> => ({ kind: 'ok', status, value });
const err = (code: string, extra = {}) => ({ kind: 'error', status: 409, message: '<i>server</i>', code, ...extra }) as never;
const OFFLINE = { kind: 'unreachable', reason: 'network' } as const;

const MIKA = { id: 'acc-mika', displayName: 'Mika', since: day(3), garden: null };
const TOM = { id: 'acc-tom', displayName: 'Tom', since: day(9), garden: null };
const ADA = { id: 'req-ada', accountId: 'acc-ada', displayName: 'Ada', sentAt: day(22) };
const lists = (over: Partial<FriendList> = {}): FriendList => ({
  me: { displayName: 'Noor', friendCode: 'plum-wren-moss-73', visibility: 'friends' },
  friends: [],
  incoming: [],
  outgoing: [],
  invites: [],
  blocked: [],
  ...over,
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function setup(opts: { server?: FriendList; guest?: boolean; invite?: boolean; studying?: boolean; offline?: boolean } = {}) {
  const clock = createManualClock(NOW);
  const accounts = createAccountStore(null, { clock });
  const logIn = () => accounts.set({ accountId: 'acc-me', deviceId: 'dev-1', token: 't'.repeat(43), claimed: true, username: 'noor.study' });
  if (!opts.guest) logIn();
  const net = { offline: opts.offline ?? false };
  const server = { ...(opts.server ?? lists()) };
  const answer = <T>(value: () => ApiResult<T>) => vi.fn(async (..._: unknown[]): Promise<ApiResult<T>> => (net.offline ? OFFLINE : value()));
  const api = {
    friends: answer(() => ok(structuredClone(server))),
    updateFriendProfile: vi.fn(async (input: { displayName?: string; visibility?: 'friends' | 'private'; newFriendCode?: boolean }) => {
      if (net.offline) return OFFLINE;
      const { newFriendCode, ...rest } = input;
      server.me = { ...server.me, ...rest, friendCode: newFriendCode || !server.me.friendCode ? 'fern-lark-pond-04' : server.me.friendCode };
      return ok(server.me);
    }),
    sendFriendRequest: answer(() => ok({ status: 'requested', request: { id: 'req-out', sentAt: day(23) } }, 201)),
    acceptFriendRequest: answer(() => {
      server.incoming = [];
      server.friends = [...server.friends, { id: ADA.accountId, displayName: 'Ada', since: day(23), garden: null }];
      return ok({ friend: server.friends[server.friends.length - 1]! });
    }),
    deleteFriendRequest: answer(() => ok(undefined, 204)),
    createInvite: answer(() => {
      server.invites = [{ id: 'inv-1', createdAt: day(23), expiresAt: day(30) }];
      return ok({ id: 'inv-1', token: 'tok-1', expiresAt: day(30) }, 201);
    }),
    deleteInvite: answer(() => ok(undefined, 204)),
    acceptInvite: answer(() => {
      server.friends = [MIKA];
      return ok({ friend: MIKA });
    }),
    removeFriend: answer(() => ok(undefined, 204)),
    block: answer(() => ok(undefined, 204)),
    unblock: answer(() => ok(undefined, 204)),
    reportName: answer(() => ok(undefined, 204)),
  };
  const friends = createFriends({
    api: api as unknown as Api,
    accounts,
    clock,
    storage: null,
    invite: opts.invite ? 'tok-1' : null,
    location: { origin: 'https://example.test', pathname: '/Ssprout/' },
    released: false,
    visible: () => true,
  });

  const opener = document.createElement('button');
  document.body.append(opener);
  const openers = new Map<HTMLDialogElement, HTMLElement | null>();
  const ctx = {
    deps: { clock },
    openDialog(d: HTMLDialogElement, from?: HTMLElement | null) {
      openers.set(d, from ?? null);
      d.setAttribute('open', '');
    },
    closeDialog(d: HTMLDialogElement) {
      if (!d.open) return;
      d.removeAttribute('open');
      openers.get(d)?.focus();
      d.dispatchEvent(new Event('close'));
    },
    openDialogs: () => [...document.querySelectorAll('dialog[open]')],
  } as unknown as UIContext;
  const items: ShellMenuItem[] = [];
  const tabs: SettingsTab[] = [];
  const seen = { displayName: null as string | null, requests: 0, auth: [] as Array<[string, AuthOptions | undefined]> };
  let visit: VisitHandler | null = null;
  const shell: AccountShell = {
    host: { ctx, root: document.body, addDialog: (el: HTMLElement) => document.body.append(el) } as unknown as AccountShell['host'],
    toast: vi.fn(),
    user: () => ({ signedIn: accounts.status().claimed, accountId: accounts.status().accountId, username: accounts.status().username, displayName: seen.displayName }),
    onUser: () => () => undefined,
    setDisplayName: (n) => void (seen.displayName = n),
    setRequests: (n) => void (seen.requests = n),
    addMenuItem: (item) => (items.push(item), { render: () => undefined }),
    addSettingsTab: (tab) => void tabs.push(tab),
    openAuth: (mode, o) => void seen.auth.push([mode, o]),
    openSettings: vi.fn(),
    busyStudying: () => opts.studying ?? false,
    visit: { register: (v) => void (visit = v), current: () => visit },
  };
  const copy = vi.fn(async () => true);
  attachFriends(shell, { clock, copy, reload: vi.fn(), friends } as unknown as AccountDeps);

  const dialog = (name: string) => document.querySelector<HTMLDialogElement>(`dialog[data-dialog="${name}"]`)!;
  const shown = (el: Element | null | undefined): el is HTMLElement => !!el && !el.closest('[hidden]') && (!el.closest('dialog') || el.closest('dialog')!.open);
  const button = (name: string): HTMLButtonElement => {
    const all = [...document.querySelectorAll<HTMLButtonElement>('button:not([role="tab"])')].filter((b) => shown(b) && (b.getAttribute('aria-label') ?? b.textContent) === name);
    if (all.length !== 1) throw new Error(`${all.length} buttons named ${name}`);
    return all[0]!;
  };
  const text = (name: string): string => {
    const copyOf = dialog(name).cloneNode(true) as HTMLElement;
    for (const el of copyOf.querySelectorAll('[hidden]')) el.remove();
    return copyOf.textContent ?? '';
  };
  const idle = async () => {
    await friends.whenIdle();
    await new Promise((r) => setTimeout(r, 0));
    await friends.whenIdle();
  };
  return {
    ...{ api, friends, accounts, server, net, shell, items, tabs, seen, opener, copy, clock, dialog, shown, button, text, idle, logIn },
    item: (id: string) => items.find((i) => i.id === id)!,
    tab: () => dialog('friends').querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('data-tab'),
    async open() {
      items.find((i) => i.id === 'friends')!.run(opener);
      await idle();
    },
    async press(name: string) {
      button(name).focus();
      button(name).click();
      await idle();
    },
    async type(form: string, value: string) {
      const f = [...document.querySelectorAll<HTMLFormElement>(`form[data-form="${form}"]`)].find(shown)!;
      const input = f.querySelector('input')!;
      input.value = value;
      f.requestSubmit();
      await vi.waitFor(() => expect(f.getAttribute('aria-busy')).toBeNull());
      await idle();
      return f;
    },
  };
}

describe('the Friends dialog', () => {
  it('waits, then opens on add with no friends, and copies the code', async () => {
    const t = await setup();
    t.item('friends').run(t.opener);
    expect(t.text('friends')).toContain(LOADING);
    await t.idle();
    expect(t.tab()).toBe('add');
    expect(t.text('friends')).toContain('plum-wren-moss-73');
    await t.press('Copy your code');
    expect(t.copy).toHaveBeenCalledWith('plum-wren-moss-73');
    expect(t.text('friends')).toContain('Copied');
    t.dialog('friends').querySelector<HTMLElement>('[data-tab="friends"]')!.click();
    expect(t.text('friends')).toContain(NO_FRIENDS);
    await t.press('Add friend');
    expect(t.tab()).toBe('add');
  });

  it('asks for a display name first, with the rules said at the field', async () => {
    const t = await setup({ server: lists({ me: { displayName: null, friendCode: null, visibility: 'friends' } }) });
    await t.open();
    expect(t.dialog('friends').querySelector('.title')!.textContent).toBe('Choose a display name');
    expect(t.shown(t.dialog('friends').querySelector('[role="tablist"]'))).toBe(false);
    const form = await t.type('display-name', '  ');
    expect(form.textContent).toContain(NAME_EMPTY);
    expect(t.api.updateFriendProfile).not.toHaveBeenCalled();
    t.api.updateFriendProfile.mockResolvedValueOnce(err('bad_display_name'));
    await t.type('display-name', 'admin');
    expect(form.textContent).toContain("That name can't be used.");
    await t.type('display-name', 'Noor');
    expect(t.tab()).toBe('add');
    expect(t.seen.displayName).toBe('Noor');
  });

  it('opens on requests, tells the shell how many, and accepts one', async () => {
    const t = await setup({ server: lists({ friends: [MIKA], incoming: [ADA] }) });
    await t.open();
    expect(t.tab()).toBe('requests');
    expect(t.seen.requests).toBe(1);
    expect(t.item('friends').badge).toBe(1);
    await t.press('Accept Ada');
    expect(t.api.acceptFriendRequest).toHaveBeenCalledWith(ADA.id);
    expect(t.text('friends')).toContain('You and Ada are now friends.');
    expect(t.seen.requests).toBe(0);
    expect(document.activeElement?.getAttribute('data-tab')).toBe('requests');
  });

  it('chooses the tab again when fresh lists land, but not once the person has', async () => {
    const t = await setup({ server: lists({ friends: [MIKA] }) });
    await t.idle();
    t.server.incoming = [ADA];
    t.item('friends').run(t.opener);
    expect(t.tab()).toBe('friends');
    await t.idle();
    expect(t.tab()).toBe('requests');
    t.dialog('friends').querySelector<HTMLElement>('.sheet-close')!.click();
    t.server.incoming = [];
    t.item('friends').run(t.opener);
    const add = t.dialog('friends').querySelector<HTMLElement>('[data-tab="add"]')!;
    for (const type of ['pointerdown', 'pointerup']) add.dispatchEvent(new Event(type, { bubbles: true }));
    add.click();
    await t.idle();
    expect(t.tab()).toBe('add');
  });

  it('puts a refused change back and says why in its row', async () => {
    const t = await setup({ server: lists({ incoming: [ADA] }) });
    await t.open();
    t.api.acceptFriendRequest.mockResolvedValueOnce(err('friend_limit'));
    await t.press('Accept Ada');
    const row = t.dialog('friends').querySelector(`[data-request-id="${ADA.id}"]`)!;
    expect(t.shown(row)).toBe(true);
    expect(row.textContent).toContain('You or they have reached the limit of 50 friends.');
    expect(row.textContent).not.toContain('server');
  });

  it('asks before removing; the next row gets the focus', async () => {
    const t = await setup({ server: lists({ friends: [MIKA, TOM] }) });
    await t.open();
    expect(t.tab()).toBe('friends');
    const choose = (action: string) => {
      t.button('More options for Mika').click();
      t.dialog('friends').querySelector<HTMLElement>(`[data-friend-id="${MIKA.id}"] [data-item="${action}"]`)!.click();
    };
    choose('remove');
    await t.idle();
    expect(document.activeElement).toBe(t.button('Cancel'));
    t.button('Cancel').click();
    expect(t.api.removeFriend).not.toHaveBeenCalled();
    choose('remove');
    t.server.friends = [TOM];
    await t.press('Remove');
    expect(t.api.removeFriend).toHaveBeenCalledWith(MIKA.id);
    expect(t.text('friends')).toContain('Mika was removed.');
    expect(document.activeElement).toBe(t.button('More options for Tom'));
  });

  it('blocks, lists the blocked person and unblocks them', async () => {
    const t = await setup({ server: lists({ friends: [MIKA] }) });
    await t.open();
    t.button('More options for Mika').click();
    t.dialog('friends').querySelector<HTMLElement>('[data-item="block"]')!.click();
    await t.press('Block');
    expect(t.api.block).toHaveBeenCalledWith(MIKA.id);
    expect(t.text('friends')).toContain('Blocked people (1)');
    await t.press('Unblock Mika');
    expect(t.api.unblock).toHaveBeenCalledWith(MIKA.id);
    expect(t.text('friends')).not.toContain('Blocked people');
  });

  it('shows Visit only when visits exist; an error stays in the row, success closes', async () => {
    const t = await setup({ server: lists({ friends: [MIKA] }) });
    await t.open();
    expect(() => t.button('Visit Mika')).toThrow();
    const visit = vi.fn<VisitHandler['visit']>().mockResolvedValueOnce({ ok: false, text: "Mika's garden is private right now." }).mockResolvedValueOnce({ ok: true });
    t.shell.visit.register({ visit, active: () => false, leave: async () => undefined });
    await t.open();
    await t.press('Visit Mika');
    expect(t.text('friends')).toContain('private right now');
    await t.press('Visit Mika');
    expect(visit).toHaveBeenLastCalledWith({ id: MIKA.id, displayName: 'Mika' });
    expect(t.dialog('friends').open).toBe(false);
  });

  it('says a failed load, tries again, and keeps the last lists when a refresh fails', async () => {
    const t = await setup({ server: lists({ friends: [MIKA] }), offline: true });
    await t.open();
    expect(t.text('friends')).toContain(CANT_LOAD);
    t.net.offline = false;
    await t.press('Try again');
    expect(t.text('friends')).toContain('Friends since 3 December');
    t.net.offline = true;
    await t.friends.refresh();
    expect(t.text('friends')).toContain('Friends since 3 December');
    expect(t.text('friends')).toContain(CANT_REFRESH);
    expect(t.text('friends')).not.toContain(CANT_LOAD);
  });

  it('forgets what it said and what was typed when it opens again', async () => {
    const t = await setup({ server: lists({ friends: [MIKA] }) });
    t.shell.visit.register({ visit: async () => ({ ok: false, text: "Mika's garden is private right now." }), active: () => false, leave: async () => undefined });
    await t.open();
    await t.press('Visit Mika');
    expect(t.text('friends')).toContain('private right now');
    t.dialog('friends').querySelector<HTMLElement>('[data-tab="add"]')!.click();
    const form = await t.type('friend-code', 'hello');
    t.button('Close').click();
    await t.open();
    expect(t.text('friends')).not.toContain('private right now');
    expect(form.querySelector('input')!.value).toBe('');
    expect(form.querySelector('.field-error:not([hidden])')).toBeNull();
  });

  it('sends a code: wrong ones at the field, the rest above the button', async () => {
    const t = await setup();
    await t.open();
    const form = await t.type('friend-code', '');
    expect(form.textContent).toContain("Enter your friend's code.");
    t.api.sendFriendRequest.mockResolvedValueOnce(err('no_such_code'));
    await t.type('friend-code', 'moss-moss-moss-00');
    expect(form.querySelector('.field-error')!.textContent).toContain('No one has that code.');
    t.net.offline = true;
    await t.type('friend-code', 'moss-moss-moss-00');
    expect(form.querySelector('.kit-form-error')!.textContent).toContain(CANT_CONNECT);
    expect(form.querySelector('input')!.value).toBe('moss-moss-moss-00');
    t.net.offline = false;
    await t.type('friend-code', ' Fern-Lark-Pond-04 ');
    expect(form.textContent).toContain('Request sent.');
    expect(form.querySelector('input')!.value).toBe('');
    t.dialog('friends').querySelector<HTMLElement>('[data-tab="requests"]')!.click();
    expect(t.text('friends')).toContain('fern-lark-pond-04 · today');
  });

  it('makes an invite link and drops it once it is used', async () => {
    const t = await setup();
    await t.open();
    await t.press('Create invite link');
    const url = t.dialog('friends').querySelector<HTMLInputElement>('[data-ui="invite-link"]')!;
    expect(url.value).toBe('https://example.test/Ssprout/?accounts&friend=tok-1');
    expect(document.activeElement).toBe(t.button('Copy the invite link'));
    t.server.invites = [];
    await t.friends.refresh();
    expect(t.shown(url)).toBe(false);
    expect(t.button('Create invite link')).toBeTruthy();
  });

  it('gets a new code only after asking', async () => {
    const t = await setup();
    await t.open();
    await t.press('Get a new code');
    expect(t.api.updateFriendProfile).not.toHaveBeenCalled();
    await t.press('Get new code');
    expect(t.text('friends')).toContain('fern-lark-pond-04');
  });

  it('closes when the account leaves this browser', async () => {
    const t = await setup({ server: lists({ friends: [MIKA] }) });
    await t.open();
    t.accounts.clear();
    expect(t.dialog('friends').open).toBe(false);
  });
});

describe('an opened invite link', () => {
  it('a guest signs up, chooses a name, and accepts', async () => {
    const t = await setup({ guest: true, invite: true, server: lists({ me: { displayName: null, friendCode: null, visibility: 'friends' } }) });
    expect(t.text('friend-invite')).toContain('A friend invited you. Sign up or log in to accept.');
    await t.press('Sign up');
    expect(t.dialog('friend-invite').open).toBe(false);
    const [mode, options] = t.seen.auth[0]!;
    expect(mode).toBe('sign-up');
    t.logIn();
    options!.then!();
    await t.idle();
    await t.type('display-name', 'Noor');
    expect(t.text('friend-invite')).toContain('Accept this invite?');
    await t.press('Accept');
    expect(t.api.acceptInvite).toHaveBeenCalledWith('tok-1');
    expect(t.text('friend-invite')).toContain('You and Mika are now friends.');
    await t.press('Done');
    expect(t.item('invite').visible()).toBe(false);
  });

  it('waits in the menu while studying; Not now lets it go', async () => {
    const t = await setup({ invite: true, studying: true });
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(t.item('invite').visible()).toBe(true);
    expect(t.item('invite').attention!()).toBe(true);
    t.item('invite').run(t.opener);
    await t.idle();
    await t.press('Not now');
    expect(t.dialog('friend-invite').open).toBe(false);
    expect(t.item('invite').visible()).toBe(false);
    expect(t.api.acceptInvite).not.toHaveBeenCalled();
  });

  it('says when the link is over, and keeps the invite when the network fails', async () => {
    const t = await setup({ invite: true });
    await t.idle();
    t.net.offline = true;
    await t.press('Accept');
    expect(t.text('friend-invite')).toContain(CANT_CONNECT);
    expect(t.item('invite').visible()).toBe(true);
    t.net.offline = false;
    t.api.acceptInvite.mockResolvedValueOnce(err('invite_gone'));
    await t.press('Accept');
    expect(t.text('friend-invite')).toContain('This link has expired or was already used.');
    expect(() => t.button('Accept')).toThrow();
  });
});

describe('Settings › Profile', () => {
  it('opens from the Friends dialog', async () => {
    const t = await setup({ server: lists({ friends: [MIKA] }) });
    await t.open();
    expect(t.text('friends')).toContain('Friends see you as Noor.');
    await t.press('Edit profile');
    expect(t.shell.openSettings).toHaveBeenCalledWith('profile', t.button('Edit profile'));
  });

  it('says a wrong name on leaving the field, and forgets what was not saved when the dialog closes', async () => {
    const t = await setup();
    const dialog = document.createElement('dialog');
    const el = document.createElement('div');
    dialog.append(el);
    document.body.append(dialog);
    dialog.setAttribute('open', '');
    t.tabs.find((x) => x.id === 'profile')!.mount(el);
    await t.idle();
    const input = el.querySelector<HTMLInputElement>('input[name="display-name"]')!;
    input.focus();
    input.value = 'x'.repeat(25);
    input.blur();
    expect(el.querySelector('.field-error')!.textContent).toBe('Use 24 characters or fewer.');
    dialog.dispatchEvent(new Event('close'));
    expect(input.value).toBe('Noor');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('changes the name and who can visit; a refused choice goes back', async () => {
    const t = await setup();
    const el = document.createElement('div');
    document.body.append(el);
    t.tabs.find((x) => x.id === 'profile')!.mount(el);
    await t.idle();
    const input = el.querySelector<HTMLInputElement>('input[name="display-name"]')!;
    expect(input.value).toBe('Noor');
    await t.type('display-name', 'Noor B');
    expect(el.textContent).toContain('Saved.');
    const radio = (v: string) => el.querySelector<HTMLInputElement>(`input[value="${v}"]`)!;
    radio('private').click();
    await t.idle();
    expect(t.server.me.visibility).toBe('private');
    t.net.offline = true;
    radio('friends').click();
    await t.idle();
    expect(radio('private').checked).toBe(true);
    expect(el.textContent).toContain(CANT_CONNECT);
  });
});
