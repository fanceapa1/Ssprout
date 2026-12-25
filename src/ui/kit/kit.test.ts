// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_WASHES, initialOf, washFor } from './avatar';
import { checkOnLeave, confirmRow, createAvatar, createBadge, createDialog, createField, createForm, createMenu, createTabs, createToaster, TOAST_MS, type MenuItem } from './index';
import { fakeHost } from './testing';

const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const button = (root: ParentNode, name: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)!;
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const flush = () => new Promise<void>((r) => queueMicrotask(() => r()));

afterEach(() => void vi.useRealTimers());

describe('createDialog', () => {
  it('focuses the first empty field, closes on its button, and gives the focus back', () => {
    const host = fakeHost();
    const opener = document.createElement('button');
    host.topEnd.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const d = createDialog(host, { name: 'log-in', title: 'Log in', width: 460, onClose });
    const name = createField({ label: 'Username', name: 'username', autocomplete: 'username' });
    const password = createField({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password' });
    d.body.append(name.el, password.el);
    name.value = 'mika';
    d.open(opener);
    expect(d.el.dataset.dialog).toBe('log-in');
    expect(document.activeElement).toBe(password.input);
    button(d.el, 'Close').click();
    expect(d.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
  });

  it('closes on a click beside the paper, not when told not to, nor after a press that began inside', () => {
    const host = fakeHost();
    const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const d = createDialog(host, { name: 'a', title: 'A' });
    d.open();
    d.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    click(d.el);
    expect(d.isOpen()).toBe(true);
    click(d.el);
    expect(d.isOpen()).toBe(false);
    const firm = createDialog(host, { name: 'b', title: 'B', dismissOutside: false });
    firm.open();
    click(firm.el);
    expect(firm.isOpen()).toBe(true);
  });
});

describe('createField and createForm', () => {
  it('ties label, hint and error to the box; typing clears the error', () => {
    const f = createField({ label: 'Username', name: 'username', autocomplete: 'username', hint: '3–32 letters or numbers.' });
    document.body.replaceChildren(f.el);
    expect(f.el.querySelector('label')!.htmlFor).toBe(f.input.id);
    f.setError('Enter a username.');
    expect(f.input.getAttribute('aria-invalid')).toBe('true');
    const read = f.input.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent);
    expect(read).toEqual(['Enter a username.']);
    expect(f.el.querySelector<HTMLElement>('.field-hint')!.hidden).toBe(true);
    f.input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(f.hasError()).toBe(false);
    expect(f.input.hasAttribute('aria-invalid')).toBe(false);
    expect(document.getElementById(f.input.getAttribute('aria-describedby')!)!.textContent).toBe('3–32 letters or numbers.');
  });

  it('shows and hides a password, keeping what was typed', () => {
    const f = createField({ label: 'Password', name: 'password', type: 'password', autocomplete: 'new-password', reveal: true });
    f.value = 'lantern pond';
    button(f.el, 'Show password').click();
    expect([f.input.type, f.value]).toEqual(['text', 'lantern pond']);
    button(f.el, 'Hide password').click();
    expect(f.input.type).toBe('password');
  });

  it('checks a field on leaving it, but lets a press on a button finish first', async () => {
    vi.useFakeTimers();
    const f = createField({ label: 'Username', name: 'username', autocomplete: 'username' });
    const other = document.createElement('button');
    document.body.replaceChildren(f.el, other);
    checkOnLeave(f, () => 'No.');
    document.dispatchEvent(new MouseEvent('pointerup')); // whatever an earlier test left pressed
    vi.runAllTimers();
    f.input.focus();
    other.focus();
    expect(f.hasError()).toBe(false); // empty: not yet
    f.input.focus();
    f.value = 'a';
    other.focus();
    expect(f.hasError()).toBe(true);
    f.input.focus();
    f.value = 'ab';
    other.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    other.focus();
    expect(f.hasError()).toBe(false);
    other.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    vi.runAllTimers();
    expect(f.hasError()).toBe(true);
  });

  it('sends once at a time with its busy words, then goes to the first wrong field', async () => {
    const f = createField({ label: 'Username', name: 'username', autocomplete: 'username' });
    let done = (): void => undefined;
    const onSubmit = vi.fn(() => new Promise<void>((r) => (done = r)));
    const form = createForm({ name: 'log-in', submit: 'Log in', busy: 'Logging in…', fields: [f], onSubmit });
    document.body.replaceChildren(form.el);
    form.setError('Something went wrong. Please try again.');
    form.el.requestSubmit();
    form.el.requestSubmit();
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(form.submit.textContent).toBe('Logging in…');
    expect(form.submit.getAttribute('aria-disabled')).toBe('true');
    expect(form.el.querySelector('[role="alert"]')!.textContent).toBe('');
    f.setError('Enter a username.');
    done();
    await vi.waitFor(() => expect(form.submit.textContent).toBe('Log in'));
    expect(document.activeElement).toBe(f.input);
    const reload = vi.fn();
    form.setError('Study Sprout has been updated.', { label: 'Reload', run: reload });
    button(form.el, 'Reload').click();
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('createMenu', () => {
  const setup = () => {
    const ran: string[] = [];
    const item = (id: string, more: Partial<MenuItem> = {}): MenuItem => ({ id, label: id, run: () => void ran.push(id), ...more });
    const trigger = document.createElement('button');
    document.body.replaceChildren(trigger);
    let items = [item('Profile'), item('Friends', { badge: 2 }), item('Log out', { separated: true })];
    const menu = createMenu(trigger, { label: 'Account', items: () => items });
    return { menu, trigger, ran, set: (next: MenuItem[]) => (items = next), item };
  };

  it('opens on its first item, moves with the arrows, runs with the menu closed', () => {
    const { menu, trigger, ran } = setup();
    trigger.focus();
    key(trigger, 'ArrowDown');
    expect(menu.isOpen()).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect((document.activeElement as HTMLElement).dataset.item).toBe('Profile');
    key(document.activeElement!, 'ArrowUp');
    expect((document.activeElement as HTMLElement).dataset.item).toBe('Log out');
    key(document.activeElement!, 'Home');
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Friends, 2');
    (document.activeElement as HTMLElement).click();
    expect(ran).toEqual(['Friends']);
    expect(menu.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Esc, on Tab and on a press elsewhere, and its button toggles it', () => {
    const { menu, trigger } = setup();
    trigger.click();
    key(document.activeElement!, 'Escape');
    expect(menu.isOpen()).toBe(false);
    trigger.click();
    key(document.activeElement!, 'Tab');
    expect(menu.isOpen()).toBe(false);
    trigger.click();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(menu.isOpen()).toBe(false);
    trigger.click();
    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger.click();
    expect(menu.isOpen()).toBe(false);
  });

  it('keeps the focused item through a redraw', () => {
    const { menu, trigger, set, item } = setup();
    trigger.click();
    key(document.activeElement!, 'ArrowDown');
    set([item('New'), item('Friends', { badge: 3 })]);
    menu.render();
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Friends, 3');
  });
});

describe('createTabs', () => {
  it('shows one panel, moves with the arrows, says the count in the name', () => {
    const panel = (t: string) => Object.assign(document.createElement('p'), { textContent: t });
    const tabs = createTabs({ label: 'Friends', tabs: [{ id: 'friends', label: 'Friends', panel: panel('a') }, { id: 'requests', label: 'Requests', count: 2, panel: panel('b') }] });
    document.body.replaceChildren(tabs.el);
    const tab = (id: string) => tabs.el.querySelector<HTMLElement>(`[data-tab="${id}"]`)!;
    const shown = () => [...tabs.el.querySelectorAll<HTMLElement>('[data-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.panel);
    expect(shown()).toEqual(['friends']);
    expect(tab('requests').getAttribute('aria-label')).toBe('Requests, 2');
    tab('friends').focus();
    key(tab('friends'), 'ArrowRight');
    expect(shown()).toEqual(['requests']);
    expect(document.activeElement).toBe(tab('requests'));
    expect([tab('friends').tabIndex, tab('requests').tabIndex]).toEqual([-1, 0]);
    tabs.setCount('requests', 0);
    expect(tab('requests').hasAttribute('aria-label')).toBe(false);
  });
});

describe('createAvatar and createBadge', () => {
  it('shows an initial on a wash picked by the id, and the sprout without a name', () => {
    const a = createAvatar();
    a.set({ name: ' élan', seed: 'acc-1' });
    expect(a.el.textContent).toBe('É');
    expect(a.el.innerHTML).toContain(washFor('acc-1'));
    a.set({ name: null, seed: 'acc-1' });
    expect(a.el.querySelector('.icon')).toBeTruthy();
    expect([initialOf('…'), initialOf('7 pines')]).toEqual([null, '7']);
    expect(new Set(Array.from({ length: 60 }, (_, i) => washFor(`acc-${i}`))).size).toBe(6);
  });

  it.each(AVATAR_WASHES)('ink reads on %s', (wash) => expect((lum(wash) + 0.05) / (lum('#3b352e') + 0.05)).toBeGreaterThanOrEqual(4.5));

  it('says 9+ above nine and leaves at none', () => {
    const b = createBadge();
    const text = ([12, 3, '!'] as const).map((n) => (b.set(n), b.el.textContent));
    expect(text).toEqual(['9+', '3', '!']);
    b.set(null);
    expect(b.el.hidden).toBe(true);
  });
});

describe('createToaster', () => {
  const words = (root: HTMLElement) => {
    const el = root.querySelector<HTMLElement>('[data-ui="toast"]')!;
    return el.hidden ? null : el.querySelector('p')!.textContent;
  };

  it('leaves after six seconds, waits while a dialog is open, and stays when asked to', async () => {
    vi.useFakeTimers();
    const host = fakeHost();
    const toast = createToaster(host);
    toast({ text: 'You’re logged out.' });
    expect(words(host.root)).toBe('You’re logged out.');
    vi.advanceTimersByTime(TOAST_MS);
    expect(words(host.root)).toBeNull();

    const d = createDialog(host, { name: 'a', title: 'A' });
    d.open();
    toast({ text: 'Account created.' });
    expect(words(host.root)).toBeNull();
    d.close();
    await flush();
    expect(words(host.root)).toBe('Account created.');

    const run = vi.fn();
    toast({ text: 'Gardens combined.', stay: true, action: { label: 'Download backup', run } });
    vi.advanceTimersByTime(TOAST_MS * 5);
    expect(words(host.root)).toBe('Gardens combined.');
    button(host.root, 'Download backup').click();
    expect(run).toHaveBeenCalledOnce();
    expect(words(host.root)).toBeNull();
  });

  it('tells the page when it comes and when it has left, so a tip can take its place', () => {
    vi.useFakeTimers();
    const host = fakeHost();
    const seen: (string | null)[] = [];
    host.ctx.changed = () => void seen.push(words(host.root));
    createToaster(host)({ text: 'Saved.' });
    vi.advanceTimersByTime(TOAST_MS);
    expect(seen).toEqual(['Saved.', null]);
  });

  it('holds while it is focused', async () => {
    vi.useFakeTimers();
    const host = fakeHost();
    createToaster(host)({ text: 'Saved.' });
    button(host.root, 'Dismiss').focus();
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(words(host.root)).toBe('Saved.');
    button(host.root, 'Dismiss').click();
    expect(words(host.root)).toBeNull();
  });
});

describe('confirmRow', () => {
  it('asks with Cancel focused, and gives the focus back either way', async () => {
    const opener = document.createElement('button');
    document.body.replaceChildren(opener);
    opener.focus();
    const onYes = vi.fn(async () => undefined);
    const ask = () => {
      const row = confirmRow({ text: 'Remove Mika?', yes: 'Remove', danger: true, onYes });
      document.body.append(row);
      return row;
    };
    let row = ask();
    await flush();
    expect(document.activeElement).toBe(button(row, 'Cancel'));
    key(document.activeElement!, 'Escape');
    expect([row.isConnected, document.activeElement === opener, onYes.mock.calls.length]).toEqual([false, true, 0]);
    row = ask();
    await flush();
    button(row, 'Remove').click();
    button(row, 'Remove').click();
    await vi.waitFor(() => expect(row.isConnected).toBe(false));
    expect(onYes).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
  });
});
