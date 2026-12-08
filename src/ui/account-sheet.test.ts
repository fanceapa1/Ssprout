// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createAccountStore } from '../account/account-store';
import type { Api, ApiResult } from '../account/api';
import type { SyncEngine, SyncStatus } from '../account/sync';
import { createManualClock } from '../core/clock';
import { createDefaultState, createStore, reducer, type GardenState } from '../core/state';
import type { DataEntry, DataEntryHost } from './account-sheet-link';
import { createAccountSheet, ENTRY_NAME } from './account-sheet';
import type { UIContext } from './context';
import { createGardenData } from './garden-data';

/**
 * The sheet's flows against a scripted client (ADR 0412): which part shows in which state, what
 * each form sends, what an answer does to the device. The real server is in the e2e spec.
 */

const T0 = new Date(2026, 11, 8, 15).getTime();
const KEY = 'moss wren plum stone kite river';
const ok = <T>(value: T, status = 200): ApiResult<T> => ({ kind: 'ok', status, value });
const err = (code: string, status = 400) => ({ kind: 'error', status, message: '<i>x</i>', code }) as never;

function setup(opts: { garden?: GardenState; signedIn?: 'unnamed' | 'named'; sync?: Partial<SyncStatus> } = {}) {
  const clock = createManualClock(T0);
  const store = createStore(opts.garden ?? createDefaultState(T0), reducer);
  const accounts = createAccountStore(null, { clock });
  if (opts.signedIn) accounts.set({ accountId: 'acc-1', deviceId: 'dev-1', token: 't'.repeat(43), claimed: opts.signedIn === 'named', ...(opts.signedIn === 'named' ? { username: 'mika' } : {}) });
  let status: SyncStatus = { state: 'idle', reason: null, leader: true, lastSyncedAt: T0 - 60_000, nextAttemptAt: null, unsynced: false, skewMs: 0, notes: [], ...opts.sync } as SyncStatus;
  const listeners = new Set<(s: SyncStatus) => void>();
  const sync = {
    status: () => status,
    subscribe: (fn: (s: SyncStatus) => void) => (listeners.add(fn), () => void listeners.delete(fn)),
    sync: vi.fn(async () => status),
    link: vi.fn(async () => status),
    whenIdle: async () => undefined,
  } as unknown as SyncEngine & { sync: ReturnType<typeof vi.fn>; link: ReturnType<typeof vi.fn> };
  const setSync = (patch: Partial<SyncStatus>) => {
    status = { ...status, ...patch } as SyncStatus;
    for (const fn of listeners) fn(status);
  };
  const api = {
    createAccount: vi.fn(async () => ok({ accountId: 'acc-new', deviceId: 'dev-new', token: 'n'.repeat(43) }, 201)),
    claim: vi.fn(async (username: string) => ok({ username, gardenKey: KEY })),
    signIn: vi.fn(async (username: string) => ok({ accountId: 'acc-2', deviceId: 'dev-2', token: 's'.repeat(43), username }, 201)),
    recover: vi.fn(async (username: string) => ok({ accountId: 'acc-2', deviceId: 'dev-2', token: 's'.repeat(43), username, gardenKey: KEY }, 201)),
    signOut: vi.fn(async () => ok(undefined, 204)),
    devices: vi.fn(async () =>
      ok([
        { id: 'dev-1', name: 'Chrome on Mac', createdAt: '', lastSeenAt: new Date(T0).toISOString(), current: true },
        { id: 'dev-9', name: 'Safari on iPhone', createdAt: '', lastSeenAt: new Date(T0 - 86_400_000).toISOString(), current: false },
      ]),
    ),
    removeDevice: vi.fn(async () => ok(undefined, 204)),
    removeOtherDevices: vi.fn(async () => ok({ signedOut: 1 })),
    changePassword: vi.fn(async () => ok({ signedOut: 1 })),
    newGardenKey: vi.fn(async () => ok({ gardenKey: KEY })),
    deleteAccount: vi.fn(async () => ok(undefined, 204)),
    me: vi.fn(async () => ok({ accountId: 'acc-1', named: true, username: 'mika', createdAt: '', claimedAt: '' })),
  };
  const announced: string[] = [];
  const ctx = {
    deps: { store, clock, isKnownSpecies: () => true },
    announce: (t: string) => void announced.push(t),
    openDialog: (d: HTMLDialogElement) => d.setAttribute('open', ''),
    closeDialog: (d: HTMLDialogElement) => d.removeAttribute('open'),
  } as unknown as UIContext;
  const data = createGardenData(ctx);
  document.body.replaceChildren(data.el);
  let entry: DataEntry | null = null;
  const entryHost: DataEntryHost = { set: (e) => void (entry = e), render: () => undefined };
  const storage = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    key: (i: number) => [...storage.keys()][i] ?? null,
    get length() {
      return storage.size;
    },
  };
  let localOnly = false;
  const downloads: Array<[string, string]> = [];
  const sheet = createAccountSheet(
    { ctx, sheet: data, summary: data.el.querySelector('.data-summary')!, reset: () => undefined },
    entryHost,
    {
      api: api as unknown as Api,
      accounts,
      sync,
      store,
      clock,
      storage: fakeStorage,
      localOnly: () => localOnly,
      setLocalOnly: (on) => void (localOnly = on),
      forget: vi.fn(async () => undefined),
      deviceName: 'Chrome on Mac',
      reload: vi.fn(),
      copy: vi.fn(async () => true),
      download: (name, text) => void downloads.push([name, text]),
    },
  );
  const el = data.el;
  const q = <E extends Element = HTMLElement>(sel: string) => el.querySelector<E & HTMLElement>(sel)!;
  const open = () => entry!.run(document.createElement('button'));
  const button = (name: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name && !b.closest('[hidden]'))!;
  const submit = async (formName: string, values: Record<string, string>) => {
    const f = q<HTMLFormElement>(`form[data-form="${formName}"]`);
    for (const [name, value] of Object.entries(values)) {
      const input = [...f.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)].find((i) => !i.closest('[hidden]'))!;
      input.value = value;
    }
    f.requestSubmit();
    await vi.waitFor(() => expect(f.getAttribute('aria-busy')).toBeNull());
  };
  const visible = (part: string) => !q(`[data-part="${part}"]`).closest('[hidden]') && !q(`[data-part="${part}"]`).hidden;
  return { sheet, el, q, api, sync, setSync, accounts, store, clock, open, button, submit, visible, announced, downloads, storage, entry: () => entry!, isLocal: () => localOnly };
}

describe('the account sheet', () => {
  it('renames the Garden data entry and sheet, and keeps the export and import rows inside', () => {
    const t = setup();
    expect(t.entry().name).toBe(ENTRY_NAME);
    expect(t.entry().note()).toBe('Only on this device — name it to keep it everywhere.');
    t.open();
    expect(t.q('.title').textContent).toBe('Garden & sign-in');
    expect(t.q('[data-part="data"] button.export').textContent).toBe('Export garden');
    expect(t.q('.acct-status-text').textContent).toBe('Only on this device for now.');
    expect(t.visible('claim')).toBe(true);
    expect(t.visible('devices')).toBe(false);
    t.sheet.dispose();
    expect(t.q('.title').textContent).toBe('Garden data');
    expect(t.el.querySelector('.acct')).toBeNull();
  });

  it('shows the server’s rules before sending, and sends nothing that breaks them', async () => {
    const t = setup();
    t.open();
    await t.submit('claim', { username: 'a', password: 'lantern pond willow' });
    expect(t.q('form[data-form="claim"] .acct-error').textContent).toMatch(/3 to 32/);
    expect(t.q('form[data-form="claim"] input[name="username"]').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(t.q('form[data-form="claim"] input[name="username"]'));
    await t.submit('claim', { username: 'mika', password: 'short' });
    expect(t.q('form[data-form="claim"] .acct-error').textContent).toBe('A password needs eight letters or more. Three words work well.');
    expect(t.api.createAccount).not.toHaveBeenCalled();
    expect(t.q('input[name="password"][autocomplete="new-password"]')).toBeTruthy();
    expect(t.q('form[data-form="claim"] input[name="username"]').getAttribute('autocomplete')).toBe('username');
  });

  it('names a garden: makes the device’s backup first, then shows the key once until it is kept', async () => {
    const t = setup();
    t.open();
    await t.submit('claim', { username: 'mika', password: 'lantern pond willow' });
    expect(t.api.createAccount).toHaveBeenCalledWith('Chrome on Mac');
    expect(t.api.claim).toHaveBeenCalledWith('mika', 'lantern pond willow');
    expect(t.sheet.view()).toBe('key');
    expect([...t.el.querySelectorAll('.acct-key-word')].map((w) => w.textContent)).toEqual(KEY.split(' '));
    expect(t.accounts.status()).toMatchObject({ claimed: true, username: 'mika' });
    t.button('Download as a file').click();
    expect(t.downloads[0]![0]).toBe('study-sprout-garden-key.txt');
    expect(t.downloads[0]![1]).toContain(KEY);
    // closing and opening again does not lose the key before it is kept
    t.open();
    expect(t.sheet.view()).toBe('key');
    t.button('I’ve kept it').click();
    expect(t.sheet.view()).toBe('home');
    expect(t.el.querySelector('.acct-key-word')).toBeNull();
    expect(t.visible('claim')).toBe(false);
    expect(t.visible('devices')).toBe(true);
    expect(t.q('.acct-who').textContent).toBe('Signed in as mika.');
  });

  it('a taken name: says so at the name, keeps the password typed', async () => {
    const t = setup({ signedIn: 'unnamed' });
    t.api.claim.mockResolvedValueOnce(err('username_taken', 409));
    t.open();
    await t.submit('claim', { username: 'mika', password: 'lantern pond willow' });
    expect(t.api.createAccount).not.toHaveBeenCalled();
    expect(t.q('form[data-form="claim"] .acct-error').textContent).toBe('That name is already taken. Try another.');
    expect(document.activeElement).toBe(t.q('form[data-form="claim"] input[name="username"]'));
    expect(t.q<HTMLInputElement>('form[data-form="claim"] input[name="password"]').value).toBe('lantern pond willow');
    expect(t.el.innerHTML).not.toContain('<i>x</i>');
  });

  it('signs in on an empty device by taking the account’s garden, and drops the device’s unnamed copy', async () => {
    const t = setup({ signedIn: 'unnamed' });
    t.open();
    t.button('Open my garden here').click();
    expect(t.sheet.view()).toBe('signIn');
    expect(t.q('form[data-form="signIn"] input[name="password"]').getAttribute('autocomplete')).toBe('current-password');
    await t.submit('signIn', { username: 'mika', password: 'lantern pond willow' });
    expect(t.api.signIn).toHaveBeenCalledWith('mika', { password: 'lantern pond willow' }, 'Chrome on Mac');
    expect(t.api.signOut).toHaveBeenCalledTimes(1);
    expect(t.accounts.status()).toMatchObject({ accountId: 'acc-2', claimed: true, username: 'mika' });
    expect(t.sync.link).toHaveBeenCalledWith('remote');
    expect(t.sheet.view()).toBe('home');
  });

  it('a device with its own garden is never replaced: it waits, with the plan’s holding message', async () => {
    const g = createDefaultState(T0);
    const t = setup({ garden: { ...g, plants: [{ id: 'p' } as GardenState['plants'][number]], stats: { ...g.stats, totalMinutes: 50 } } });
    t.open();
    t.button('Open my garden here').click();
    await t.submit('signIn', { username: 'mika', password: 'lantern pond willow' });
    expect(t.sync.link).not.toHaveBeenCalled();
    expect(t.sync.sync).toHaveBeenCalled();
    t.setSync({ state: 'paused', reason: 'unlinked' });
    expect(t.q('.acct-status-text').textContent).toBe('This device has its own garden: one plant, 50 min studied.');
    expect(t.q('.acct-holding').hidden).toBe(false);
    expect(t.el.querySelector('button.seal:not([hidden])')?.textContent).not.toMatch(/replace|use only/i);
  });

  it('a wrong password reads like an unknown name; the garden key can be used instead', async () => {
    const t = setup();
    t.api.signIn.mockResolvedValueOnce(err('bad_credentials', 401));
    t.open();
    t.button('Open my garden here').click();
    await t.submit('signIn', { username: 'mika', password: 'nope nope nope' });
    expect(t.q('form[data-form="signIn"] .acct-error').textContent).toBe("That name and password don't open a garden.");
    t.button('Use my garden key instead').click();
    await t.submit('signIn', { username: 'mika', 'garden-key': KEY });
    expect(t.api.signIn).toHaveBeenLastCalledWith('mika', { gardenKey: KEY }, 'Chrome on Mac');
  });

  it('recovers with the garden key and shows the new key once', async () => {
    const t = setup();
    t.open();
    t.button('Open my garden here').click();
    t.button('Use your garden key').click();
    expect(t.sheet.view()).toBe('recover');
    await t.submit('recover', { username: 'mika', 'garden-key': KEY, 'new-password': 'lantern pond willow two' });
    expect(t.api.recover).toHaveBeenCalledWith('mika', KEY, 'lantern pond willow two', 'Chrome on Mac');
    expect(t.sheet.view()).toBe('key');
  });

  it('changes the password: asks for the current one only when the server wants it', async () => {
    const t = setup({ signedIn: 'named' });
    t.api.changePassword.mockResolvedValueOnce(err('current_password_required', 401));
    t.open();
    t.button('Change password').click();
    const current = t.q('form[data-form="password"] input[name="current-password"]');
    expect(current.closest<HTMLElement>('.acct-field')!.hidden).toBe(true);
    await t.submit('password', { 'new-password': 'a brand new phrase' });
    expect(current.closest<HTMLElement>('.acct-field')!.hidden).toBe(false);
    expect(document.activeElement).toBe(current);
    await t.submit('password', { 'new-password': 'a brand new phrase', 'current-password': 'lantern pond willow' });
    expect(t.api.changePassword).toHaveBeenLastCalledWith({ next: 'a brand new phrase', current: 'lantern pond willow', signOutOthers: true });
    expect(t.sheet.view()).toBe('home');
    expect(t.q('.acct-notice').textContent).toBe('Your password is changed. Your other device was signed out.');
  });

  it('lists the signed-in devices, this one marked, and signs another out', async () => {
    const t = setup({ signedIn: 'named' });
    t.open();
    await vi.waitFor(() => expect(t.el.querySelectorAll('.acct-device')).toHaveLength(2));
    expect(t.q('.acct-device[data-current="true"]').textContent).toContain('this device');
    expect(t.q('.acct-device[data-current="true"] button')).toBeNull();
    expect(t.entry().note()).toBe('Kept safe · in step on 2 devices.');
    t.q('button[aria-label="Sign out Safari on iPhone"]').click();
    await vi.waitFor(() => expect(t.api.removeDevice).toHaveBeenCalledWith('dev-9'));
  });

  it('signing out with study time not yet sent asks first; going anyway keeps a backup and leaves a fresh garden', async () => {
    const g = createDefaultState(T0 - 1000);
    const t = setup({ signedIn: 'named', garden: { ...g, plants: [{ id: 'p' } as GardenState['plants'][number]] }, sync: { unsynced: true } });
    t.open();
    t.button('Sign out on this device').click();
    t.button('Sign out').click();
    await vi.waitFor(() => expect(t.q('.acct-confirm[role="group"]:not([hidden])').textContent).toContain('Some study time hasn’t reached your other devices yet.'));
    expect(t.api.signOut).not.toHaveBeenCalled();
    expect(t.accounts.status().signedIn).toBe(true);
    t.button('Sign out anyway').click();
    await vi.waitFor(() => expect(t.accounts.status().signedIn).toBe(false));
    expect(t.api.signOut).toHaveBeenCalled();
    expect([...t.storage.keys()].filter((k) => k.startsWith('studysprout:backup:'))).toHaveLength(1);
    expect(t.store.get().plants).toHaveLength(0);
    expect(t.store.get().createdAt).toBe(T0);
    expect(t.sheet.view()).toBe('home');
  });

  it('signing out when in step goes at once and keeps no copy', async () => {
    const t = setup({ signedIn: 'named' });
    t.open();
    t.button('Sign out on this device').click();
    t.button('Sign out').click();
    await vi.waitFor(() => expect(t.accounts.status().signedIn).toBe(false));
    expect(t.sync.sync).toHaveBeenCalled();
    expect(t.storage.size).toBe(0);
  });

  it('deletes with the password, then asks whether to keep the garden here (yes by default)', async () => {
    const g = createDefaultState(T0);
    const t = setup({ signedIn: 'named', garden: { ...g, plants: [{ id: 'p' } as GardenState['plants'][number]] } });
    t.open();
    t.api.deleteAccount.mockResolvedValueOnce(err('bad_credentials', 401));
    await t.submit('delete', { 'current-password': 'wrong one here' });
    expect(t.q('form[data-form="delete"] .acct-error').textContent).toBe("That password doesn't match.");
    await t.submit('delete', { 'current-password': 'lantern pond willow' });
    expect(t.api.deleteAccount).toHaveBeenLastCalledWith({ password: 'lantern pond willow' });
    expect(t.sheet.view()).toBe('deleted');
    expect(t.isLocal()).toBe(true);
    expect(t.accounts.status().signedIn).toBe(false);
    t.button('Keep it here').click();
    expect(t.store.get().plants).toHaveLength(1);
    expect(t.q('.acct-status-text').textContent).toBe('Only on this device, as you chose.');
  });

  it('keeps an unnamed garden on this device only: its copy online is erased', async () => {
    const t = setup({ signedIn: 'unnamed' });
    t.open();
    expect(t.q('.acct-status-text').textContent).toBe('Kept safe · a minute ago · only this device can open it.');
    t.button('Keep my garden on this device only').click();
    t.button('Keep it on this device').click();
    await vi.waitFor(() => expect(t.accounts.status().signedIn).toBe(false));
    expect(t.api.deleteAccount).toHaveBeenCalledWith({});
    expect(t.isLocal()).toBe(true);
    t.button('Keep a safe copy again').click();
    await vi.waitFor(() => expect(t.accounts.status().signedIn).toBe(true));
    expect(t.isLocal()).toBe(false);
  });

  it('follows the engine: offline, signed out elsewhere, a newer app', () => {
    const t = setup({ signedIn: 'named' });
    t.open();
    t.setSync({ state: 'offline', reason: 'network' });
    expect(t.q('.acct-status-text').textContent).toBe('Waiting for a connection — your garden is safe on this device.');
    expect(t.q('.acct-status [role="status"]').textContent).toBe('Waiting for a connection — your garden is safe on this device.');
    t.setSync({ state: 'paused', reason: 'client-outdated' });
    expect(t.q('.acct-reload').hidden).toBe(false);
    t.accounts.clear();
    t.setSync({ state: 'paused', reason: 'device-removed' });
    expect(t.q('.acct-status-text').textContent).toBe('This device was signed out. Sign in to keep it in step.');
    expect(t.visible('claim')).toBe(false);
    expect(t.button('Sign in again')).toBeTruthy();
  });
});
