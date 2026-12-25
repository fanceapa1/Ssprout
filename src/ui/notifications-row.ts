import type { Settings } from '../core/state';
import type { UIContext } from './context';
import { h, setText } from './dom';
import { browserNotifications } from './notifications';
import type { NotificationIntegration } from './types';

/** Whether we may tell someone about breaks, and why not. */
export type NotificationState = 'on' | 'off' | 'blocked' | 'unasked' | 'unsupported';

/**
 * The browser's permission and the stored answer together. A stored 'denied' under a browser that
 * would allow it is the person's own choice (ADR 0091); a permission reset in the browser asks again.
 */
export function notificationState(setting: Settings['notifications'], n: Pick<NotificationIntegration, 'supported' | 'permission'>): NotificationState {
  if (!n.supported) return 'unsupported';
  const permission = n.permission();
  if (permission === 'denied') return 'blocked';
  if (setting === 'denied') return 'off';
  return permission === 'granted' && setting === 'granted' ? 'on' : 'unasked';
}

export const NOTIFICATION_LINES: Readonly<Record<NotificationState, string>> = {
  on: 'On, for breaks and the end of a session',
  off: 'Off',
  blocked: 'Blocked in your browser’s settings',
  unasked: 'Not asked yet',
  unsupported: 'Not available in this browser',
};

const ABOUT = 'We tell you when a break starts, when focus resumes and when a session is done, but only while this page is out of view.';
const KEEP_OPEN = 'Keep this page open to see when a session ends.';
const UNBLOCK = 'Allow notifications for this site in your browser’s settings, then turn them on here.';

export interface NotificationsView {
  readonly el: HTMLElement;
  state(): NotificationState;
  render(): void;
}

/** More › Notifications: how it stands, and the one button that changes it. */
export function createNotificationsView(ctx: UIContext): NotificationsView {
  const { store, controller } = ctx.deps;
  const browser = ctx.deps.notifications ?? browserNotifications();
  const state = (): NotificationState => notificationState(store.get().settings.notifications, browser);
  const record = (answer: 'granted' | 'denied'): void => void controller.updateSettings({ notifications: answer });

  const line = h('p.notifications-state', { role: 'status', tabindex: -1 });
  const about = h('p.notifications-about');
  const button = h('button.btn.notifications-toggle', { type: 'button', onclick: () => void flip() });
  const el = h('div.notifications-view.ui', {}, line, about, button);

  async function flip(): Promise<void> {
    if (state() === 'on') record('denied');
    // the browser asks here, inside the click; a dismissed question leaves everything as it was
    else if (browser.permission() === 'default') {
      const answer = await browser.request();
      if (answer !== 'default') record(answer);
    } else record('granted');
    render();
  }

  function render(): void {
    const now = state();
    el.dataset.state = now;
    setText(line, NOTIFICATION_LINES[now]);
    setText(about, now === 'blocked' ? UNBLOCK : now === 'unsupported' ? KEEP_OPEN : ABOUT);
    button.classList.toggle('btn-main', now !== 'on');
    setText(button, now === 'on' ? 'Turn off' : 'Turn on');
    const gone = now === 'blocked' || now === 'unsupported';
    if (gone && document.activeElement === button) line.focus({ preventScroll: true });
    button.hidden = gone;
  }
  render();
  return { el, state, render };
}
