import type { DeviceInfo } from '../../account/wire';
import { fragment, h, setText, show } from '../dom';
import { ICONS } from '../icons';
import { checkOnLeave, confirmRow, createDialog, createField, createForm, createTabs, type Tabs } from '../kit';
import { showProblem } from './auth';
import type { RecoveryCode } from './code';
import { devicesOut, failureText, PASSWORD_HINT, PASSWORD_TEXT, passwordProblem, seenText } from './model';
import type { AccountDeps, AccountShell, SettingsTab } from './shell';
import { statusLine } from './status';

export interface Settings {
  open(tab?: string, opener?: HTMLElement): void;
  /** a tab was added: the dialog is built again when it next opens */
  changed(): void;
}

/** Settings: one dialog, a tab for each kind of thing (accounts-ux.md §5). */
export function createSettings(
  shell: AccountShell,
  deps: AccountDeps,
  parts: { tabs: readonly SettingsTab[]; code: RecoveryCode; deleteAccount(opener: HTMLElement | undefined, back: () => void): void },
): Settings {
  const { api, accounts, sync, clock } = deps;
  let tabs: Tabs | null = null;
  let opener: HTMLElement | undefined;

  const hiddenUser = () => h('input.visually-hidden', { type: 'text', name: 'username', autocomplete: 'username', tabindex: -1, 'aria-hidden': 'true', readonly: true, value: shell.user().username ?? '' });
  const button = (text: string, run: () => void, danger = false) => h(`button.quiet.ink${danger ? '.kit-danger' : ''}`, { type: 'button', onclick: run }, text);
  const row = (label: string, value: Node | string, action: Node | null, id: string) =>
    h('div.settings-row', { 'data-row': id }, h('h3.settings-label', {}, label), h('div.settings-value', {}, value), action ? h('div.settings-action', {}, action) : null);

  const main = h('div');
  const view = h('div.settings-view', { hidden: true });
  const dialog = createDialog(shell.host, { name: 'settings', title: 'Settings', width: 680, onClose: () => leaveView(false) });
  dialog.body.append(main, view);

  // ── account ─────────────────────────────────────────────────────────────────────────────────
  const username = h('p');
  const syncText = h('p', { 'data-ui': 'sync-status', role: 'status' });
  const syncNow = button('Sync now', () => void doSync());
  const accountNote = h('p.account-note.settings-result', { role: 'status' });
  const passwordBtn = button('Change password', () => changePassword());
  const codeBtn = button('Get a new code', () => newCode());
  const account = h(
    'div',
    {},
    row('Username', h('div', {}, username, h('p.account-note', {}, "Usernames can't be changed.")), null, 'username'),
    row('Sync', syncText, syncNow, 'sync'),
    row('Password', '', passwordBtn, 'password'),
    row('Recovery code', h('p.account-note', {}, "We can't show your code again. If you've lost it, get a new one."), codeBtn, 'recovery-code'),
    accountNote,
    row('Delete account', h('p', {}, 'Permanently deletes your account.'), button('Delete account…', () => parts.deleteAccount(opener, () => open('account', opener)), true), 'delete'),
  );

  let spokenKey = '';
  function render(): void {
    const line = statusLine({ account: accounts.status(), sync: sync.status(), localOnly: deps.localOnly(), now: clock.now() });
    setText(username, shell.user().username ?? '');
    // spoken when the kind changes; the minutes alone are written without the live region hearing it
    syncText.setAttribute('aria-live', line.key === spokenKey ? 'off' : 'polite');
    spokenKey = line.key;
    setText(syncText, line.text);
    syncText.dataset.key = line.key;
    setText(syncNow, line.action === 'reload' ? 'Reload' : 'Sync now');
    show(syncNow, line.key !== 'choose');
  }
  async function doSync(): Promise<void> {
    if (statusLine({ account: accounts.status(), sync: sync.status(), localOnly: false, now: clock.now() }).action === 'reload') return deps.reload();
    if (syncNow.getAttribute('aria-disabled') === 'true') return;
    syncNow.setAttribute('aria-disabled', 'true');
    setText(syncNow, 'Syncing…');
    await sync.sync();
    syncNow.removeAttribute('aria-disabled');
    render();
  }

  // ── a view inside the dialog, with Back ─────────────────────────────────────────────────────
  let viewFrom: HTMLElement | null = null;
  function openView(title: string, from: HTMLElement, ...nodes: Node[]): void {
    viewFrom = from;
    setText(accountNote, '');
    const heading = h('h3.settings-heading', { tabindex: -1 }, title);
    view.replaceChildren(h('button.quiet.settings-back', { type: 'button', onclick: () => leaveView(true) }, fragment(ICONS.back), h('span', {}, 'Back')), heading, ...nodes);
    show(main, false);
    show(view, true);
    heading.focus({ preventScroll: true });
  }
  function leaveView(focus: boolean): void {
    if (view.hidden) return;
    show(view, false);
    show(main, true);
    view.replaceChildren();
    if (focus) viewFrom?.focus({ preventScroll: true });
  }

  function changePassword(): void {
    const current = createField({ label: 'Current password', name: 'current-password', type: 'password', autocomplete: 'current-password', reveal: true });
    const next = createField({ label: 'New password', name: 'new-password', type: 'password', autocomplete: 'new-password', hint: PASSWORD_HINT, reveal: true });
    current.el.hidden = true;
    const problem = (): string | null => {
      const p = passwordProblem(next.value, shell.user().username ?? undefined);
      return p && PASSWORD_TEXT[p];
    };
    checkOnLeave(next, problem);
    const form = createForm({
      name: 'password',
      submit: 'Change password',
      busy: 'Changing password…',
      fields: [hiddenUser(), current, next],
      onSubmit: async () => {
        next.setError(problem());
        current.setError(!current.el.hidden && current.value === '' ? 'Enter your current password to continue.' : null);
        if (next.hasError() || current.hasError()) return;
        const r = await api.changePassword({ next: next.value, ...(current.el.hidden ? {} : { current: current.value }), signOutOthers: true });
        if (r.kind !== 'ok') {
          if (r.kind === 'error' && r.code === 'current_password_required') current.el.hidden = false;
          return showProblem(form, { password: next, current }, r, 'password', deps.reload, { password: next.value });
        }
        leaveView(true);
        setText(accountNote, `Password changed. ${devicesOut(r.value.signedOut)}`.trim());
        if (devices) void loadDevices();
      },
    });
    openView('Change password', passwordBtn, h('p', {}, 'Your other devices will be logged out.'), form.el);
  }

  function newCode(): void {
    const password = createField({ label: 'Password', name: 'current-password', type: 'password', autocomplete: 'current-password', reveal: true });
    const form = createForm({
      name: 'new-code',
      submit: 'Get new code',
      busy: 'Getting a new code…',
      fields: [hiddenUser(), password],
      onSubmit: async () => {
        if (password.value === '') return password.setError(PASSWORD_TEXT.empty);
        const r = await api.newGardenKey(password.value);
        if (r.kind !== 'ok') return showProblem(form, { password }, r, 'new-code', deps.reload);
        parts.code.show(r.value.gardenKey, opener, () => {
          if (parts.code.waiting()) return; // closed without saving it: the account button has the mark
          open('account', opener);
          setText(accountNote, "You have a new recovery code. The old one doesn't work any more.");
        });
      },
    });
    openView('Get a new recovery code', codeBtn, h('p', {}, 'Your old code will stop working.'), form.el);
  }

  // ── devices ─────────────────────────────────────────────────────────────────────────────────
  let devices: DeviceInfo[] | null = null;
  let asked = 0;
  const deviceList = h('ul.settings-devices', { role: 'list' });
  const deviceNote = h('p.account-note.settings-result', { role: 'status' });
  const deviceError = h('div.kit-form-error', { role: 'alert' });
  const othersBtn = button('Log out of all other devices', () => askOthers());
  const others = h('div.settings-others', {}, othersBtn);
  const devicesPanel = h('div', {}, deviceList, deviceError, others, deviceNote);

  function drawDevices(): void {
    const list = devices ?? [];
    deviceList.replaceChildren(
      ...list.map((d) =>
        h(
          'li.settings-device',
          { 'data-device-id': d.id, 'data-current': String(d.current) },
          h('div', {}, h('p.settings-device-name', {}, d.name), h('p.account-note', {}, d.current ? 'This device' : seenText(d.lastSeenAt, clock.now()))),
          d.current ? null : h('button.quiet.ink', { type: 'button', 'aria-label': `Log out ${d.name}`, onclick: (e: Event) => void removeDevice(d, e.currentTarget as HTMLElement) }, 'Log out'),
        ),
      ),
    );
    others.hidden = list.filter((d) => !d.current).length < 2;
  }
  async function loadDevices(): Promise<void> {
    const mine = ++asked;
    if (!devices) deviceList.replaceChildren(h('li.account-note', {}, 'Loading devices…'));
    deviceError.replaceChildren();
    const r = await api.devices();
    if (mine !== asked) return;
    if (r.kind === 'ok') {
      devices = r.value;
      return drawDevices();
    }
    devices = null;
    deviceList.replaceChildren();
    others.hidden = true;
    deviceError.replaceChildren(failureText(r, 'other').text, ' ', h('button.quiet.kit-link', { type: 'button', onclick: () => void loadDevices() }, 'Try again'));
  }
  async function removeDevice(d: DeviceInfo, b: HTMLElement): Promise<void> {
    if (b.getAttribute('aria-disabled') === 'true') return;
    b.setAttribute('aria-disabled', 'true');
    const r = await api.removeDevice(d.id);
    if (r.kind !== 'ok' && !(r.kind === 'error' && r.code === 'no_such_device')) {
      b.removeAttribute('aria-disabled');
      return deviceError.replaceChildren(failureText(r, 'other').text);
    }
    const at = (devices ?? []).findIndex((x) => x.id === d.id);
    devices = (devices ?? []).filter((x) => x.id !== d.id);
    drawDevices();
    setText(deviceNote, `${d.name} was logged out.`);
    const left = [...deviceList.querySelectorAll<HTMLElement>('button')];
    (left[Math.max(0, Math.min(at - 1, left.length - 1))] ?? dialog.el.querySelector<HTMLElement>('[data-tab="devices"]'))?.focus({ preventScroll: true });
  }
  function askOthers(): void {
    const n = (devices ?? []).filter((d) => !d.current).length;
    othersBtn.hidden = true;
    const ask = confirmRow({
      text: `Log out of ${n} other devices?`,
      yes: 'Log out',
      onYes: async () => {
        const r = await api.removeOtherDevices();
        if (r.kind !== 'ok') return deviceError.replaceChildren(failureText(r, 'other').text);
        setText(deviceNote, devicesOut(r.value.signedOut));
        await loadDevices();
      },
    });
    others.append(ask);
    const gone = new MutationObserver(() => {
      if (ask.isConnected) return;
      gone.disconnect();
      othersBtn.hidden = false;
      if (!others.hidden) othersBtn.focus({ preventScroll: true });
      else dialog.el.querySelector<HTMLElement>('[data-tab="devices"]')?.focus({ preventScroll: true });
    });
    gone.observe(others, { childList: true });
  }

  // ── data ────────────────────────────────────────────────────────────────────────────────────
  const rows = shell.host.dataRows();
  // an import is for one's own garden: come home first
  rows.addEventListener(
    'click',
    (e) => {
      if (e.target instanceof Element && e.target.closest('.import') && shell.visit.current()?.active()) void shell.visit.current()!.leave();
    },
    true,
  );
  const dataNote = h('p.account-note.settings-result', { role: 'status' });
  const exportBtn = button('Download my account data', () => void exportAccount());
  const data = h('div', {}, rows, h('section.data-row', { 'data-row': 'account-data' }, h('p', {}, 'Everything we store about your account.'), exportBtn, dataNote));

  async function exportAccount(): Promise<void> {
    if (exportBtn.getAttribute('aria-disabled') === 'true') return;
    exportBtn.setAttribute('aria-disabled', 'true');
    const r = await api.exportAccount();
    exportBtn.removeAttribute('aria-disabled');
    if (r.kind !== 'ok') return setText(dataNote, failureText(r, 'other').text);
    const d = new Date(clock.now());
    const pad = (n: number) => String(n).padStart(2, '0');
    const name = `study-sprout-account-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
    deps.download(name, JSON.stringify(r.value, null, 2));
    setText(dataNote, `Saved as ${name}.`);
  }

  // ── the dialog ──────────────────────────────────────────────────────────────────────────────
  const own: Array<{ id: string; label: string; order: number; panel: HTMLElement }> = [
    { id: 'account', label: 'Account', order: 20, panel: account },
    { id: 'devices', label: 'Devices', order: 30, panel: devicesPanel },
    { id: 'data', label: 'Data', order: 40, panel: data },
  ];
  const added = new Map<string, HTMLElement>();
  function build(): Tabs {
    const theirs = parts.tabs.map((t) => {
      let panel = added.get(t.id);
      if (!panel) {
        panel = h('div');
        added.set(t.id, panel);
        t.mount(panel);
      }
      return { id: t.id, label: t.label, order: t.order, panel };
    });
    const built = createTabs({
      label: 'Settings',
      tabs: [...own, ...theirs].sort((a, b) => a.order - b.order),
      onShow: (id) => {
        setText(accountNote, '');
        if (id === 'devices' && dialog.isOpen()) void loadDevices();
      },
    });
    main.replaceChildren(built.el);
    return built;
  }

  accounts.subscribe(() => {
    devices = null;
    if (dialog.isOpen() && !shell.user().signedIn) dialog.close();
    else render();
  });
  sync.subscribe(render);

  function open(tab: string | undefined, from: HTMLElement | undefined): void {
    opener = from;
    tabs ??= build();
    devices = null;
    for (const note of [accountNote, deviceNote, dataNote]) setText(note, '');
    leaveView(false);
    render();
    // before opening: the first focus goes to something on this tab
    tabs.show(tab && (added.has(tab) || own.some((t) => t.id === tab)) ? tab : 'account');
    dialog.open(from);
    if (tabs.current() === 'devices') void loadDevices();
  }

  return { changed: () => (tabs = null), open };
}
