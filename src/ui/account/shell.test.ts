// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createAccountStore } from '../../account/account-store';
import type { SyncEngine, SyncStatus } from '../../account/sync';
import { createManualClock } from '../../core/clock';
import { createDefaultState, createStore, reducer } from '../../core/state';
import { fakeHost } from '../kit/testing';
import { createShell, type AccountDeps, type ShellDialogs } from './shell';

const T0 = new Date(2026, 11, 8, 15).getTime();

function setup() {
  const host = fakeHost();
  const clock = createManualClock(T0);
  const accounts = createAccountStore(null, { clock });
  let status = { state: 'idle', reason: null, leader: true, lastSyncedAt: T0 - 120_000, skewMs: 0, notes: [] } as unknown as SyncStatus;
  const listeners = new Set<(s: SyncStatus) => void>();
  const tipFollowed = vi.fn();
  const deps = {
    accounts,
    clock,
    store: createStore(createDefaultState(T0), reducer),
    sync: { status: () => status, subscribe: (fn: (s: SyncStatus) => void) => (listeners.add(fn), () => void listeners.delete(fn)) } as unknown as SyncEngine,
    lifecycle: { tipFollowed },
    localOnly: () => false,
    reload: vi.fn(),
  } as unknown as AccountDeps;
  const dialogs = { auth: vi.fn(), settings: vi.fn(), logOut: vi.fn(), chooseGarden: vi.fn(), tabAdded: vi.fn(), codeWaiting: () => false, showCode: vi.fn() } satisfies ShellDialogs;
  const shell = createShell(host, deps, () => dialogs);
  const q = <E extends HTMLElement = HTMLElement>(sel: string) => host.root.querySelector<E>(sel)!;
  const round = q<HTMLButtonElement>('.account-round');
  const logIn = (username = 'mika.study') => accounts.set({ accountId: 'acc-1', deviceId: 'd', token: 't'.repeat(43), claimed: true, username });
  const items = () => [...host.root.querySelectorAll<HTMLElement>('[data-ui="account-menu"] [data-item]')].map((i) => i.dataset.item);
  const setSync = (patch: Partial<SyncStatus>) => {
    status = { ...status, ...patch } as SyncStatus;
    for (const fn of listeners) fn(status);
  };
  return { host, shell, dialogs, accounts, q, round, logIn, items, setSync, tipFollowed, deps };
}

describe('the account button', () => {
  it('offers a guest Log in and Sign up, and the same two in the small menu', () => {
    const t = setup();
    expect(t.q('[data-ui="account"]').dataset).toMatchObject({ state: 'guest', mark: 'none' });
    t.q<HTMLButtonElement>('.account-log-in').click();
    t.q<HTMLButtonElement>('.account-sign-up').click();
    expect(t.dialogs.auth.mock.calls.map((c) => c[0])).toEqual(['log-in', 'sign-up']);
    expect(t.round.getAttribute('aria-label')).toBe('Account');
    t.round.click();
    expect(t.items()).toEqual(['sign-up', 'log-in']);
    expect(t.q('.account-name').textContent).toBe("You're not signed up");
    expect(t.tipFollowed).toHaveBeenCalledOnce();
  });

  it('becomes the person’s button once logged in, with who and how the garden is', () => {
    const t = setup();
    const heard = vi.fn();
    t.shell.onUser(heard);
    t.logIn();
    expect(heard).toHaveBeenCalledOnce();
    expect(t.shell.user()).toEqual({ signedIn: true, accountId: 'acc-1', username: 'mika.study', displayName: null });
    expect(t.host.root.dataset.account).toBe('user');
    t.shell.setDisplayName('Mika');
    expect(t.round.getAttribute('aria-label')).toBe('Account: Mika');
    t.round.click();
    expect(t.items()).toEqual(['settings', 'log-out']);
    expect([t.q('.account-name').textContent, t.q('.account-username').textContent, t.q('[data-ui="sync-status"]').textContent]).toEqual(['Mika', 'mika.study', 'Saved · 2 minutes ago']);
    t.accounts.clear();
    expect(t.shell.user().displayName).toBeNull();
    expect(t.host.root.dataset.account).toBe('guest');
  });

  it('a silent backup leaves the person a guest', () => {
    const t = setup();
    t.accounts.set({ accountId: 'acc-0', deviceId: 'd', token: 't'.repeat(43), claimed: false });
    expect(t.shell.user().signedIn).toBe(false);
    expect(t.q('[data-ui="sync-status"]').textContent).toBe('Backed up · only in this browser');
  });

  it('shows one mark: attention before the number of requests', () => {
    const t = setup();
    t.logIn();
    t.shell.setRequests(12);
    expect(t.q('[data-ui="account"]').dataset.mark).toBe('12');
    expect(t.q('.account-round .kit-badge').textContent).toBe('9+');
    t.setSync({ state: 'paused', reason: 'unlinked' });
    expect(t.q('[data-ui="account"]').dataset.mark).toBe('attention');
    expect(t.round.getAttribute('aria-label')).toBe('Account: mika.study, needs your attention');
    t.round.click();
    expect(t.items()[0]).toBe('choose-garden');
    t.q('[data-item="choose-garden"]').click();
    expect(t.dialogs.chooseGarden).toHaveBeenCalledWith(t.round);
  });

  it('takes items from the other features, in order, and their attention', () => {
    const t = setup();
    t.logIn();
    let invite = false;
    const run = vi.fn();
    t.shell.addMenuItem({ id: 'friends', label: 'Friends', order: 30, visible: () => true, run });
    const item = t.shell.addMenuItem({ id: 'invite', label: 'Open friend invite', order: 5, visible: () => invite, attention: () => invite, run });
    t.round.click();
    expect(t.items()).toEqual(['friends', 'settings', 'log-out']);
    invite = true;
    item.render();
    expect(t.items()[0]).toBe('invite');
    expect(t.q('[data-ui="account"]').dataset.mark).toBe('attention');
  });

  it('steps back while a spot is being chosen', async () => {
    const t = setup();
    t.host.root.dataset.mode = 'placement';
    await vi.waitFor(() => expect(t.q('[data-ui="account"]').inert).toBe(true));
  });
});
