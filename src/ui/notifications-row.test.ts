// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createDefaultState, createStore, reducer, type Settings } from '../core/state';
import { T0 } from '../core/testing';
import type { UIContext } from './context';
import { createNotificationsView, NOTIFICATION_LINES, notificationState } from './notifications-row';
import type { NotificationAnswer } from './types';

function setup(setting: Settings['notifications'], permission: NotificationAnswer, answer: NotificationAnswer = 'granted') {
  const base = createDefaultState(T0);
  const store = createStore({ ...base, settings: { ...base.settings, notifications: setting } }, reducer);
  const controller = { updateSettings: (patch: Partial<Settings>) => void store.dispatch({ type: 'settings/update', patch }) };
  const request = vi.fn(async () => (permission = answer));
  const notifications = { supported: true, permission: () => permission, request };
  const view = createNotificationsView({ deps: { store, controller, notifications } } as unknown as UIContext);
  document.body.replaceChildren(view.el);
  const button = view.el.querySelector('button')!;
  const press = async () => {
    button.focus();
    button.click();
    await new Promise((r) => setTimeout(r));
  };
  return { view, button, press, request, line: () => view.el.querySelector('[role="status"]')!.textContent, setting: () => store.get().settings.notifications };
}

describe('notificationState', () => {
  it.each([
    ['granted', 'granted', 'on'],
    ['denied', 'granted', 'off'],
    ['denied', 'default', 'off'],
    ['unasked', 'default', 'unasked'],
    ['unasked', 'granted', 'unasked'],
    // the permission was reset in the browser: nothing is sent, so it is not on
    ['granted', 'default', 'unasked'],
    ['granted', 'denied', 'blocked'],
    ['denied', 'denied', 'blocked'],
    ['unasked', 'denied', 'blocked'],
  ] as const)('%s here and %s in the browser is %s', (setting, permission, state) => {
    expect(notificationState(setting, { supported: true, permission: () => permission })).toBe(state);
    expect(notificationState(setting, { supported: false, permission: () => permission })).toBe('unsupported');
  });
});

describe('More › Notifications', () => {
  it('where there are none it says what to do instead', () => {
    const store = createStore(createDefaultState(T0), reducer);
    const notifications = { supported: false, permission: () => 'denied' as const, request: vi.fn() };
    const { el } = createNotificationsView({ deps: { store, controller: {}, notifications } } as unknown as UIContext);
    expect([...el.querySelectorAll('p')].map((p) => p.textContent)).toEqual([NOTIFICATION_LINES.unsupported, 'Keep this page open to see when a session ends.']);
    expect(el.querySelector('button')!.hidden).toBe(true);
  });

  it('turns off and on again without asking the browser twice', async () => {
    const t = setup('granted', 'granted');
    expect([t.line(), t.button.textContent]).toEqual([NOTIFICATION_LINES.on, 'Turn off']);
    await t.press();
    expect([t.setting(), t.line(), t.button.textContent]).toEqual(['denied', 'Off', 'Turn on']);
    await t.press();
    expect([t.setting(), t.line()]).toEqual(['granted', NOTIFICATION_LINES.on]);
    expect(t.request).not.toHaveBeenCalled();
  });

  it('asks the browser when it has not answered; a dismissed question changes nothing', async () => {
    const yes = setup('unasked', 'default');
    expect(yes.line()).toBe('Not asked yet');
    await yes.press();
    expect([yes.request.mock.calls.length, yes.setting(), yes.view.state()]).toEqual([1, 'granted', 'on']);
    const later = setup('unasked', 'default', 'default');
    await later.press();
    expect([later.setting(), later.view.state()]).toEqual(['unasked', 'unasked']);
  });

  it('blocked: says where to change it, offers no button and keeps the focus', async () => {
    const t = setup('unasked', 'default', 'denied');
    await t.press();
    expect([t.setting(), t.line(), t.button.hidden]).toEqual(['denied', NOTIFICATION_LINES.blocked, true]);
    expect(t.view.el.textContent).toContain('Allow notifications for this site');
    expect(t.view.el.contains(document.activeElement)).toBe(true);
  });
});
