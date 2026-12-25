// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createAccountStore } from '../../account/account-store';
import type { Api, ApiResult } from '../../account/api';
import type { Friends } from '../../account/friends';
import type { ChoiceResult, GardenCounts, Lifecycle, Preview } from '../../account/lifecycle';
import type { SyncEngine, SyncStatus } from '../../account/sync';
import { createManualClock } from '../../core/clock';
import { createDefaultState, createStore, reducer, type GardenState } from '../../core/state';
import { fakeHost } from '../kit/testing';
import { createAccount } from './attach';
import type { AccountDeps } from './shell';

/**
 * The dialogs' flows against a scripted client (ADR 0425): what each form sends, what an answer
 * does to this browser, what the person reads. The real server is in the accounts specs.
 */
const T0 = new Date(2026, 11, 8, 15).getTime();
const CODE = 'moss wren plum stone kite river';
const ok = <T>(value: T, status = 200): ApiResult<T> => ({ kind: 'ok', status, value });
const err = (code: string, status = 400, more = {}) => ({ kind: 'error', status, message: '<i>x</i>', code, ...more }) as never;
const planted = (): GardenState => {
  const g = createDefaultState(T0 - 1000);
  return { ...g, plants: [{ id: 'p' } as GardenState['plants'][number]], stats: { ...g.stats, completed: 1, totalMinutes: 50 } };
};

function setup(opts: { garden?: GardenState; signedIn?: 'unnamed' | 'named'; sync?: Partial<SyncStatus>; refused?: boolean } = {}) {
  const clock = createManualClock(T0);
  const store = createStore(opts.garden ?? createDefaultState(T0), reducer);
  const accounts = createAccountStore(null, { clock });
  if (opts.signedIn) accounts.set({ accountId: 'acc-1', deviceId: 'dev-1', token: 't'.repeat(43), claimed: opts.signedIn === 'named', ...(opts.signedIn === 'named' ? { username: 'mika' } : {}) });
  let status = { state: 'idle', reason: null, leader: true, lastSyncedAt: T0 - 60_000, nextAttemptAt: null, unsynced: false, skewMs: 0, notes: [], ...opts.sync } as SyncStatus;
  const startedAs = accounts.status();
  if (opts.refused) {
    accounts.clear();
    status = { ...status, state: 'paused', reason: 'device-removed' };
  }
  const listeners = new Set<(s: SyncStatus) => void>();
  const sync = { status: () => status, subscribe: (fn: (s: SyncStatus) => void) => (listeners.add(fn), () => void listeners.delete(fn)), sync: vi.fn(async () => status) };
  const setSync = (patch: Partial<SyncStatus>) => {
    status = { ...status, ...patch } as SyncStatus;
    for (const fn of listeners) fn(status);
  };
  const api = {
    createAccount: vi.fn(async () => ok({ accountId: 'acc-new', deviceId: 'dev-new', token: 'n'.repeat(43) }, 201)),
    claim: vi.fn(async (username: string) => ok({ username, gardenKey: CODE })),
    signIn: vi.fn(async (username: string) => ok({ accountId: 'acc-2', deviceId: 'dev-2', token: 's'.repeat(43), username }, 201)),
    recover: vi.fn(async (username: string) => ok({ accountId: 'acc-2', deviceId: 'dev-2', token: 's'.repeat(43), username, gardenKey: CODE }, 201)),
    signOut: vi.fn(async () => ok(undefined, 204)),
    devices: vi.fn(async () =>
      ok([
        { id: 'dev-1', name: 'Chrome on Mac', createdAt: '', lastSeenAt: new Date(T0).toISOString(), current: true },
        { id: 'dev-8', name: 'Firefox on Windows', createdAt: '', lastSeenAt: new Date(T0).toISOString(), current: false },
        { id: 'dev-9', name: 'Safari on iPhone', createdAt: '', lastSeenAt: new Date(T0 - 86_400_000).toISOString(), current: false },
      ]),
    ),
    removeDevice: vi.fn(async () => ok(undefined, 204)),
    removeOtherDevices: vi.fn(async () => ok({ signedOut: 2 })),
    changePassword: vi.fn(async () => ok({ signedOut: 2 })),
    newGardenKey: vi.fn(async () => ok({ gardenKey: CODE })),
    deleteAccount: vi.fn(async () => ok(undefined, 204)),
    exportAccount: vi.fn(async () => ok({ account: 1 })),
  };
  const kept = new Map<string, string>();
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    key: (i: number) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  };
  let localOnly = false;
  const downloads: Array<[string, string]> = [];
  const c = (plants: number, minutes: number): GardenCounts => ({ plants, pressed: 0, minutes, sessions: plants, growing: 0 });
  const preview: Preview = { meeting: 'unlinked', here: c(12, 580), there: c(42, 1860), together: c(54, 2440), notes: [], name: 'mika' };
  const lifecycle = {
    preview: vi.fn(async (): Promise<Preview | null> => preview),
    choose: vi.fn(async (choice: string): Promise<ChoiceResult> => ({ ok: true, status, backupKey: choice === 'leave' ? null : 'studysprout:backup:1', notes: [], after: c(54, 2440) })),
    signedIn: vi.fn(async (record: Parameters<Lifecycle['signedIn']>[0]) => (accounts.set(record), status)),
    tipFollowed: vi.fn(),
    backupFile: vi.fn((key: string) => ({ name: 'study-sprout-garden-2026-12-08.json', text: `{"from":"${key}"}` })),
  };
  const host = fakeHost({ store, clock } as never);
  const deps = {
    api: api as unknown as Api,
    accounts,
    sync: sync as unknown as SyncEngine,
    store,
    clock,
    storage,
    localOnly: () => localOnly,
    setLocalOnly: (on: boolean) => void (localOnly = on),
    forget: vi.fn(async () => undefined),
    deviceName: 'Chrome on Mac',
    startedAs,
    reload: vi.fn(),
    copy: vi.fn(async () => true),
    download: (name: string, text: string) => void downloads.push([name, text]),
    lifecycle: lifecycle as unknown as Lifecycle,
    friends: {} as Friends,
  } satisfies AccountDeps;
  const shell = createAccount(host, deps);
  const dialog = (name: string) => host.root.querySelector<HTMLElement>(`dialog[data-dialog="${name}"]`)!;
  const openNow = () => host.ctx.openDialogs();
  const button = (root: ParentNode, name: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.textContent === name || b.getAttribute('aria-label') === name) && !b.closest('[hidden]'))!;
  const submit = async (formName: string, values: Record<string, string> = {}) => {
    const f = host.root.querySelector<HTMLFormElement>(`form[data-form="${formName}"]`)!;
    for (const [name, value] of Object.entries(values)) f.querySelector<HTMLInputElement>(`[data-field="${name}"] input`)!.value = value;
    f.requestSubmit();
    await vi.waitFor(() => expect(f.getAttribute('aria-busy')).toBeNull());
  };
  const errorAt = (form: string, field: string) => host.root.querySelector<HTMLElement>(`form[data-form="${form}"] [data-field="${field}"] .field-error:not([hidden])`)?.textContent ?? null;
  const formError = (form: string) => host.root.querySelector(`form[data-form="${form}"] .kit-form-error`)!.textContent;
  const toast = () => host.root.querySelector<HTMLElement>('[data-ui="toast"]:not([hidden]) p')?.textContent ?? null;
  const keepCode = async () => {
    dialog('recovery-code').querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked = true;
    await submit('recovery-code');
  };
  return { host, shell, api, sync, setSync, lifecycle, accounts, store, deps, kept, downloads, dialog, openNow, button, submit, errorAt, formError, toast, keepCode, preview, isLocal: () => localOnly };
}

describe('signing up', () => {
  it('shows the rules before sending, and sends nothing that breaks them', async () => {
    const t = setup();
    t.shell.openAuth('sign-up');
    expect(t.lifecycle.tipFollowed).toHaveBeenCalled();
    await t.submit('sign-up');
    expect([t.errorAt('sign-up', 'username'), t.errorAt('sign-up', 'password')]).toEqual(['Enter a username.', 'Enter a password.']);
    await t.submit('sign-up', { username: 'mika', password: 'mika1' });
    expect([t.errorAt('sign-up', 'username'), t.errorAt('sign-up', 'password')]).toEqual([null, 'Use at least 8 characters.']);
    expect(document.activeElement?.getAttribute('name')).toBe('password');
    expect(t.api.createAccount).not.toHaveBeenCalled();
  });

  it('checks a field on leaving it, but not an empty one', () => {
    const t = setup();
    t.shell.openAuth('sign-up');
    const input = t.dialog('sign-up').querySelector<HTMLInputElement>('[name="username"]')!;
    input.dispatchEvent(new Event('blur'));
    expect(t.errorAt('sign-up', 'username')).toBeNull();
    input.value = 'a b';
    input.dispatchEvent(new Event('blur'));
    expect(t.errorAt('sign-up', 'username')).toContain('Use 3–32 letters');
  });

  it('makes the account, then keeps the code in reach until it is saved', async () => {
    const t = setup({ garden: planted() });
    t.shell.openAuth('sign-up');
    expect(t.dialog('sign-up').textContent).toContain('Your garden is saved to your new account as it is.');
    await t.submit('sign-up', { username: 'mika', password: 'lantern pond willow' });
    expect(t.api.createAccount).toHaveBeenCalledWith('Chrome on Mac');
    expect(t.api.claim).toHaveBeenCalledWith('mika', 'lantern pond willow');
    expect(t.openNow()).toEqual(['recovery-code']);
    const code = t.dialog('recovery-code');
    expect(code.querySelector('.account-code')!.textContent).toBe(CODE);
    t.button(code, 'Download').click();
    expect(t.downloads[0]![0]).toBe('study-sprout-recovery-code.txt');
    expect(t.downloads[0]![1]).toContain(`Username: mika\nRecovery code: ${CODE}`);
    await t.submit('recovery-code');
    expect(code.textContent).toContain("Tick the box once you've saved your code.");
    t.button(code, 'Close').click();
    await vi.waitFor(() => expect(t.toast()).toBe('Account created. Your garden is now saved to your account.'));
    const cluster = t.host.root.querySelector<HTMLElement>('[data-ui="account"]')!;
    expect(cluster.dataset.mark).toBe('attention');
    cluster.querySelector<HTMLButtonElement>('.account-round')!.click();
    cluster.querySelector<HTMLElement>('[data-item="recovery-code"]')!.click();
    expect(code.querySelector('.account-code')!.textContent).toBe(CODE);
    await t.keepCode();
    expect(cluster.dataset.mark).toBe('none');
    expect(code.querySelector('.account-code')!.textContent).toBe('');
  });

  it('goes on to what asked for the account, and leaves no message behind it', async () => {
    const t = setup();
    const then = vi.fn();
    t.shell.openAuth('sign-up', { then });
    await t.submit('sign-up', { username: 'mika', password: 'lantern pond willow' });
    expect(then).not.toHaveBeenCalled();
    await t.keepCode();
    expect(then).toHaveBeenCalledOnce();
    expect(t.toast()).toBeNull();
  });

  it.each([
    [err('username_taken', 409), 'username', 'That username is taken. Try another.'],
    [err('bad_username'), 'username', "That username isn't available. Try another."],
    [err('weak_password'), 'password', 'That password is too common. Try three unrelated words.'],
  ])('says a refusal at its field and keeps what was typed (%#)', async (answer, field, text) => {
    const t = setup({ signedIn: 'unnamed' });
    t.api.claim.mockResolvedValueOnce(answer);
    t.shell.openAuth('sign-up');
    await t.submit('sign-up', { username: 'mika', password: 'lantern pond willow' });
    expect(t.api.createAccount).not.toHaveBeenCalled();
    expect(t.errorAt('sign-up', field)).toBe(text);
    expect(t.dialog('sign-up').querySelector<HTMLInputElement>('[name="password"]')!.value).toBe('lantern pond willow');
    expect(t.dialog('sign-up').innerHTML).not.toContain('<i>x</i>');
  });

  it.each([
    [{ kind: 'unreachable', reason: 'network' } as never, "Can't connect. Check your internet connection and try again."],
    [err('too_many_requests', 429, { retryAfterSeconds: 200 }), 'Too many attempts. Try again in 4 minutes.'],
    [err('too_many_requests', 429, { retryAfterSeconds: null }), 'Too many attempts. Try again in a few minutes.'],
    [{ kind: 'outdated', side: 'client', message: '' } as never, 'Study Sprout has been updated. Reload the page to continue. Reload'],
    [err('conflict', 409), 'Something went wrong. Please try again.'],
  ])('says anything else above the button (%#)', async (answer, text) => {
    const t = setup();
    t.api.createAccount.mockResolvedValueOnce(answer);
    t.shell.openAuth('sign-up');
    await t.submit('sign-up', { username: 'mika', password: 'lantern pond willow' });
    expect(t.formError('sign-up')).toBe(text);
  });
});

describe('logging in', () => {
  it('swaps the dialogs in place, carries the username and forgets the password', async () => {
    const t = setup();
    t.shell.openAuth('log-in');
    const logIn = t.dialog('log-in');
    logIn.querySelector<HTMLInputElement>('[name="username"]')!.value = 'mika';
    logIn.querySelector<HTMLInputElement>('[name="password"]')!.value = 'secret words';
    t.button(logIn, 'Forgot password?').click();
    expect(t.openNow()).toEqual(['reset-password']);
    expect(t.dialog('reset-password').querySelector<HTMLInputElement>('[name="username"]')!.value).toBe('mika');
    expect(logIn.querySelector<HTMLInputElement>('[name="password"]')!.value).toBe('');
  });

  it('one line for a wrong username or password, then in with a welcome', async () => {
    const t = setup();
    t.api.signIn.mockResolvedValueOnce(err('bad_credentials', 401));
    t.shell.openAuth('log-in');
    await t.submit('log-in', { username: 'mika', password: 'nope nope nope' });
    expect(t.formError('log-in')).toBe('Wrong username or password.');
    await t.submit('log-in', { password: 'lantern pond willow' });
    expect(t.api.signIn).toHaveBeenLastCalledWith('mika', { password: 'lantern pond willow' }, 'Chrome on Mac');
    expect(t.lifecycle.signedIn).toHaveBeenCalledWith({ accountId: 'acc-2', deviceId: 'dev-2', token: 's'.repeat(43), claimed: true, username: 'mika' });
    expect(t.openNow()).toEqual([]);
    await vi.waitFor(() => expect(t.toast()).toBe('Welcome back, mika.'));
  });

  it('says so when the garden could not load yet', async () => {
    const t = setup({ sync: { state: 'offline', reason: 'network' } as never });
    t.shell.openAuth('log-in');
    await t.submit('log-in', { username: 'mika', password: 'lantern pond willow' });
    await vi.waitFor(() => expect(t.toast()).toBe("You're logged in. Your garden will load when you're back online."));
  });

  it('resets with the recovery code, then shows the new one', async () => {
    const t = setup();
    t.api.recover.mockResolvedValueOnce(err('bad_credentials', 401));
    t.shell.openAuth('log-in');
    t.button(t.dialog('log-in'), 'Forgot password?').click();
    await t.submit('reset-password', { username: 'mika', 'recovery-code': CODE, 'new-password': 'lantern pond willow two' });
    expect(t.formError('reset-password')).toBe("That username and recovery code don't match.");
    await t.submit('reset-password');
    expect(t.api.recover).toHaveBeenLastCalledWith('mika', CODE, 'lantern pond willow two', 'Chrome on Mac');
    expect(t.openNow()).toEqual(['recovery-code']);
    await t.keepCode();
    await vi.waitFor(() => expect(t.toast()).toBe("Password changed. You're logged in."));
  });
});

describe('two gardens', () => {
  const rows = (t: ReturnType<typeof setup>) => [...t.dialog('choose-garden').querySelectorAll('tr')].map((r) => [...r.children].map((x) => x.textContent!.replace(/\u00a0/g, ' ')));
  const pick = (t: ReturnType<typeof setup>, choice: string) => {
    const input = t.dialog('choose-garden').querySelector<HTMLInputElement>(`input[value="${choice}"]`)!;
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const meet = async (reason: 'unlinked' | 'replaced' = 'unlinked') => {
    const t = setup({ garden: planted() });
    t.setSync({ state: 'paused', reason });
    const after = vi.fn();
    t.shell.openAuth('log-in', { then: after });
    await t.submit('log-in', { username: 'mika', password: 'lantern pond willow' });
    expect(t.openNow()).toEqual(['choose-garden']);
    await vi.waitFor(() => expect(rows(t).length).toBeGreaterThan(0));
    return { t, after };
  };

  it('opens after the login with the numbers, combining by default, and changes nothing before Continue', async () => {
    const { t, after } = await meet();
    expect(t.dialog('choose-garden').querySelector('.title')!.textContent).toBe('You have two gardens');
    expect(rows(t)).toEqual([
      ['', 'This browser', 'Your account', 'Combined'],
      ['Plants', '12', '42', '54'],
      ['Time studied', '9 h 40 min', '31 h', '40 h 40 min'],
    ]);
    expect(t.lifecycle.choose).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
    await t.submit('choose-garden');
    expect(t.lifecycle.choose).toHaveBeenCalledWith('combine');
    await vi.waitFor(() => expect(t.toast()).toBe('Gardens combined: 54 plants.'));
    expect(after).toHaveBeenCalledOnce();
    t.button(t.host.root, 'Download backup').click();
    expect(t.downloads).toEqual([['study-sprout-garden-2026-12-08.json', '{"from":"studysprout:backup:1"}']]);
  });

  it('a failure changes nothing and says so', async () => {
    const { t } = await meet();
    t.lifecycle.choose.mockResolvedValueOnce({ ok: false, status: { state: 'error' } as SyncStatus, backupKey: null, notes: [], after: t.preview.here });
    pick(t, 'remote');
    await t.submit('choose-garden');
    expect(t.formError('choose-garden')).toBe("That didn't work, and nothing has changed. Please try again.");
    expect(t.openNow()).toEqual(['choose-garden']);
    await t.submit('choose-garden');
    expect(t.lifecycle.choose).toHaveBeenLastCalledWith('remote');
    await vi.waitFor(() => expect(t.toast()).toBe("You're now using your account's garden."));
  });

  it('keeping this browser’s garden logs out; what was to follow the login does not', async () => {
    const { t, after } = await meet();
    t.lifecycle.choose.mockImplementationOnce(async () => {
      t.accounts.clear();
      return { ok: true, status: t.sync.status(), backupKey: null, notes: [], after: t.preview.here };
    });
    pick(t, 'leave');
    await t.submit('choose-garden');
    await vi.waitFor(() => expect(t.toast()).toBe("You're logged out. This browser's garden hasn't changed."));
    expect(after).not.toHaveBeenCalled();
  });

  it('closed without a choice, it waits behind the mark', async () => {
    const { t } = await meet();
    t.button(t.dialog('choose-garden'), 'Close').click();
    expect(t.host.root.querySelector<HTMLElement>('[data-ui="account"]')!.dataset.mark).toBe('attention');
    t.host.root.querySelector<HTMLButtonElement>('.account-round')!.click();
    t.host.root.querySelector<HTMLElement>('[data-item="choose-garden"]')!.click();
    expect(t.openNow()).toEqual(['choose-garden']);
  });

  it('a person’s import asks with its own words; a guest’s asks nothing', async () => {
    const t = setup({ signedIn: 'named' });
    t.sync.sync.mockImplementationOnce(async () => (t.setSync({ state: 'paused', reason: 'replaced' }), t.sync.status()));
    t.host.imported();
    await vi.waitFor(() => expect(t.openNow()).toEqual(['choose-garden']));
    expect(t.dialog('choose-garden').querySelector('.title')!.textContent).toBe('Your garden was replaced');
    expect([...t.dialog('choose-garden').querySelectorAll('b')].map((b) => b.textContent)).toEqual(['Combine both (recommended)', 'Use this garden on all my devices', "Restore my account's garden"]);

    const g = setup({ signedIn: 'unnamed' });
    g.sync.sync.mockImplementationOnce(async () => (g.setSync({ state: 'paused', reason: 'replaced' }), g.sync.status()));
    g.host.imported();
    await vi.waitFor(() => expect(g.lifecycle.choose).toHaveBeenCalledWith('local'));
    expect(g.lifecycle.choose).toHaveBeenCalledOnce();
    expect(g.openNow()).toEqual([]);
  });
});

describe('settings', () => {
  it('asks for the current password only when the server wants it, and says who was logged out', async () => {
    const t = setup({ signedIn: 'named' });
    t.api.changePassword.mockResolvedValueOnce(err('current_password_required', 401));
    t.shell.openSettings();
    const s = t.dialog('settings');
    t.button(s, 'Change password').click();
    const current = () => s.querySelector<HTMLElement>('form [data-field="current-password"]')!;
    expect(current().hidden).toBe(true);
    await t.submit('password', { 'new-password': 'a brand new phrase' });
    expect(current().hidden).toBe(false);
    expect(t.errorAt('password', 'current-password')).toBe('Enter your current password to continue.');
    await t.submit('password', { 'current-password': 'lantern pond willow' });
    expect(t.api.changePassword).toHaveBeenLastCalledWith({ next: 'a brand new phrase', current: 'lantern pond willow', signOutOthers: true });
    expect(s.querySelector('.settings-result')!.textContent).toBe('Password changed. 2 other devices were logged out.');
    expect(document.activeElement).toBe(t.button(s, 'Change password'));
  });

  it('a new recovery code comes with the password', async () => {
    const t = setup({ signedIn: 'named' });
    t.shell.openSettings();
    t.button(t.dialog('settings'), 'Get a new code').click();
    t.api.newGardenKey.mockResolvedValueOnce(err('bad_credentials', 401));
    await t.submit('new-code', { 'current-password': 'wrong' });
    expect(t.errorAt('new-code', 'current-password')).toBe("That password isn't right.");
    await t.submit('new-code');
    expect(t.openNow()).toEqual(['recovery-code']);
    await t.keepCode();
    expect(t.openNow()).toEqual(['settings']);
    const settings = t.dialog('settings');
    expect(settings.querySelector('[data-form="new-code"]')).toBeNull();
    expect(settings.querySelector('.settings-result')!.textContent).toBe("You have a new recovery code. The old one doesn't work any more.");
  });

  it('a new code closed before it is saved waits behind the account button, not under Settings', async () => {
    const t = setup({ signedIn: 'named' });
    t.shell.openSettings();
    t.button(t.dialog('settings'), 'Get a new code').click();
    await t.submit('new-code', { 'current-password': 'lantern pond willow' });
    t.button(t.dialog('recovery-code'), 'Close').click();
    expect(t.openNow()).toEqual([]);
    expect(t.host.root.querySelector<HTMLElement>('[data-ui="account"]')!.dataset.mark).toBe('attention');
  });

  it('says why the recovery code is not shown again', () => {
    const t = setup({ signedIn: 'named' });
    t.shell.openSettings('account');
    expect(t.dialog('settings').querySelector('[data-row="recovery-code"]')!.textContent).toContain("We can't show your code again. If you've lost it, get a new one.");
  });

  it('lists the devices, logs one out in place, and the others after a question', async () => {
    const t = setup({ signedIn: 'named' });
    t.shell.openSettings('devices');
    const s = t.dialog('settings');
    await vi.waitFor(() => expect(s.querySelectorAll('[data-device-id]')).toHaveLength(3));
    expect(s.querySelector('[data-device-id="dev-1"]')!.textContent).toBe('Chrome on MacThis device');
    expect(s.querySelector('[data-device-id="dev-9"]')!.textContent).toContain('Last active yesterday');
    t.button(s, 'Log out of all other devices').click();
    t.button(s.querySelector('.kit-confirm')!, 'Cancel').click();
    expect(t.api.removeOtherDevices).not.toHaveBeenCalled();
    t.button(s, 'Log out Firefox on Windows').click();
    await vi.waitFor(() => expect(s.querySelectorAll('[data-device-id]')).toHaveLength(2));
    expect(s.textContent).toContain('Firefox on Windows was logged out.');
    expect(document.activeElement).toBe(t.button(s, 'Log out Safari on iPhone'));
    t.api.devices.mockResolvedValueOnce({ kind: 'unreachable', reason: 'network' } as never);
    t.shell.openSettings('devices');
    await vi.waitFor(() => expect(t.button(s, 'Try again')).toBeTruthy());
  });

  it('takes a tab from another feature, in order, and falls back to Account', () => {
    const t = setup({ signedIn: 'named' });
    const mount = vi.fn();
    const items = () => [...t.host.root.querySelectorAll<HTMLElement>('[data-ui="account-menu"] [data-item]')].map((i) => i.dataset.item);
    t.host.root.querySelector<HTMLButtonElement>('.account-round')!.click();
    expect(items()).toEqual(['settings', 'log-out']);
    t.host.root.querySelector<HTMLButtonElement>('.account-round')!.click();
    t.shell.addSettingsTab({ id: 'profile', label: 'Profile', order: 10, mount });
    t.host.root.querySelector<HTMLButtonElement>('.account-round')!.click();
    expect(items()).toEqual(['profile', 'settings', 'log-out']);
    t.host.root.querySelector<HTMLElement>('[data-item="profile"]')!.click();
    const tabs = () => [...t.dialog('settings').querySelectorAll('[role="tab"]')].map((x) => `${x.textContent}${x.getAttribute('aria-selected') === 'true' ? '*' : ''}`);
    expect(tabs()).toEqual(['Profile*', 'Account', 'Devices', 'Data']);
    t.shell.openSettings('nothing');
    expect(tabs()).toEqual(['Profile', 'Account*', 'Devices', 'Data']);
    expect(mount).toHaveBeenCalledOnce();
  });
});

describe('leaving', () => {
  const logOut = (t: ReturnType<typeof setup>) => {
    t.host.root.querySelector<HTMLButtonElement>('.account-round')!.click();
    t.host.root.querySelector<HTMLElement>('[data-item="log-out"]')!.click();
    return t.dialog('log-out');
  };

  it('saves first, then the garden leaves this browser', async () => {
    const t = setup({ signedIn: 'named', garden: planted() });
    t.button(logOut(t), 'Log out').click();
    await vi.waitFor(() => expect(t.toast()).toBe("You're logged out."));
    expect(t.sync.sync).toHaveBeenCalled();
    expect(t.api.signOut).toHaveBeenCalled();
    expect(t.store.get().plants).toHaveLength(0);
    expect(t.kept.size).toBe(0);
  });

  it('asks once more when something is not saved; going anyway keeps a copy', async () => {
    const t = setup({ signedIn: 'named', garden: planted(), sync: { unsynced: true } });
    const ask = logOut(t);
    t.button(ask, 'Log out').click();
    await vi.waitFor(() => expect(ask.textContent).toContain("Some changes aren't saved to your account yet."));
    expect(document.activeElement).toBe(t.button(ask, 'Cancel'));
    expect(t.accounts.status().signedIn).toBe(true);
    t.button(ask, 'Download a copy').click();
    expect(t.downloads[0]![0]).toBe('study-sprout-garden-2026-12-08.json');
    t.button(ask, 'Log out anyway').click();
    await vi.waitFor(() => expect(t.accounts.status().signedIn).toBe(false));
    expect([...t.kept.keys()].filter((k) => k.startsWith('studysprout:backup:'))).toHaveLength(1);
    expect(t.store.get().createdAt).toBe(T0);
  });

  it('comes home from a visit before leaving', async () => {
    const t = setup({ signedIn: 'named' });
    const leave = vi.fn(async () => undefined);
    t.shell.visit.register({ visit: async () => ({ ok: true }), active: () => true, leave });
    t.button(logOut(t), 'Log out').click();
    await vi.waitFor(() => expect(t.accounts.status().signedIn).toBe(false));
    expect(leave).toHaveBeenCalledOnce();
  });

  it('deletes with the password or the code; the garden stays unless asked', async () => {
    const t = setup({ signedIn: 'named', garden: planted() });
    const ask = () => {
      t.shell.openSettings();
      t.button(t.dialog('settings'), 'Delete account…').click();
      return t.dialog('delete-account');
    };
    t.api.deleteAccount.mockResolvedValueOnce(err('bad_credentials', 401));
    t.button(ask(), 'Cancel').click();
    expect(t.openNow()).toEqual(['settings']);
    ask();
    await t.submit('delete-account', { 'current-password': 'wrong one here' });
    expect(t.errorAt('delete-account', 'current-password')).toBe("That password isn't right.");
    t.button(t.dialog('delete-account'), 'Use my recovery code instead').click();
    await t.submit('delete-account', { 'recovery-code': CODE });
    expect(t.api.deleteAccount).toHaveBeenLastCalledWith({ gardenKey: CODE });
    await vi.waitFor(() => expect(t.toast()).toBe('Your account was deleted. Your garden is still in this browser.'));
    expect(t.openNow()).toEqual([]);
    expect(t.isLocal()).toBe(true);
    expect(t.store.get().plants).toHaveLength(1);
  });
});

describe('a guest', () => {
  const row = (t: ReturnType<typeof setup>) => t.host.dataBody.querySelector<HTMLElement>('[data-part="backup"]')!;

  it('turns the backup off after a question, and on again', async () => {
    const t = setup({ signedIn: 'unnamed', garden: planted() });
    const toggle = t.button(row(t), 'Automatic backup');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    toggle.click();
    expect(row(t).textContent).toContain('This deletes the online backup. Your garden stays in this browser.');
    t.button(row(t), 'Turn off').click();
    await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(t.api.deleteAccount).toHaveBeenCalledWith({});
    expect([t.isLocal(), t.accounts.status().signedIn]).toEqual([true, false]);
    expect(row(t).textContent).toContain('Your garden is only in this browser.');
    toggle.click();
    await vi.waitFor(() => expect(t.accounts.status().signedIn).toBe(true));
    expect(t.isLocal()).toBe(false);
  });

  it('before the first session the switch sends nothing', () => {
    const t = setup();
    expect(row(t).textContent).toContain('Starts after your first finished session.');
    t.button(row(t), 'Automatic backup').click();
    t.button(row(t), 'Automatic backup').click();
    expect(t.isLocal()).toBe(false);
    expect(t.api.createAccount).not.toHaveBeenCalled();
  });

  it('is told of being logged out elsewhere when the server refused the device before the UI was here', () => {
    const t = setup({ signedIn: 'named', refused: true });
    expect(t.toast()).toBe('You were logged out on this device. Log in to keep your garden in sync.');
    t.button(t.host.root.querySelector('[data-ui="toast"]')!, 'Log in').click();
    expect(t.dialog('log-in').querySelector<HTMLInputElement>('[name="username"]')!.value).toBe('mika');
  });

  it('is told of being logged out elsewhere once, and not while studying', async () => {
    const t = setup({ signedIn: 'named' });
    t.accounts.clear();
    t.setSync({ state: 'paused', reason: 'device-removed' });
    expect(t.toast()).toBe('You were logged out on this device. Log in to keep your garden in sync.');
    t.button(t.host.root.querySelector('[data-ui="toast"]')!, 'Log in').click();
    expect(t.dialog('log-in').querySelector<HTMLInputElement>('[name="username"]')!.value).toBe('mika');
    t.button(t.dialog('log-in'), 'Close').click();
    await new Promise((r) => setTimeout(r));
    expect(t.toast()).toBeNull();
  });
});
