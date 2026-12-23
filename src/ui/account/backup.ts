import { h, setText, show } from '../dom';
import { confirmRow } from '../kit';
import { failureText } from './model';
import type { AccountDeps, AccountShell } from './shell';

/**
 * "Automatic backup": a guest's one row at the end of Garden data (accounts-ux.md §6). It is a
 * switch over "this device only"; the silent account behind it is never called an account.
 */
export function addBackupRow(shell: AccountShell, deps: AccountDeps): void {
  const { api, accounts, store, sync } = deps;
  let busy = false;
  const text = h('p', { id: 'automatic-backup-text' });
  const word = h('span', { 'aria-hidden': 'true' });
  const toggle = h(
    'button.kit-switch',
    { type: 'button', role: 'switch', 'aria-label': 'Automatic backup', 'aria-describedby': text.id, onclick: () => void flip() },
    h('span.kit-switch-track', { 'aria-hidden': 'true' }),
    word,
  );
  const error = h('p.kit-error', { role: 'alert' });
  const row = h('section.data-row.account-backup', { 'data-part': 'backup' }, h('div.account-backup-head', {}, h('p.account-backup-title', { 'aria-hidden': 'true' }, 'Automatic backup'), toggle), text, error);
  shell.host.dataBody.append(row);

  function render(): void {
    const on = !deps.localOnly();
    show(row, !shell.user().signedIn);
    toggle.setAttribute('aria-checked', String(on));
    setText(word, on ? 'On' : 'Off');
    const backedUp = accounts.status().signedIn && sync.status().lastSyncedAt !== null;
    setText(
      text,
      !on
        ? 'Your garden is only in this browser.'
        : backedUp
          ? 'Your garden is backed up online. Only this browser can open the backup. Sign up to use your garden on other devices.'
          : store.get().stats.completed > 0
            ? 'Your garden will be backed up soon.'
            : 'Starts after your first finished session.',
    );
  }

  async function flip(): Promise<void> {
    if (busy || row.querySelector('.kit-confirm')) return;
    setText(error, '');
    if (!deps.localOnly()) {
      if (!accounts.status().signedIn) {
        deps.setLocalOnly(true);
        return render();
      }
      row.append(confirmRow({ text: 'This deletes the online backup. Your garden stays in this browser.', yes: 'Turn off', onYes: turnOff }));
      return;
    }
    if (store.get().stats.completed === 0) {
      deps.setLocalOnly(false);
      return render();
    }
    busy = true;
    const made = await api.createAccount(deps.deviceName);
    busy = false;
    if (made.kind !== 'ok') return setText(error, failureText(made, 'other').text);
    deps.setLocalOnly(false);
    accounts.set({ ...made.value, claimed: false });
    void sync.sync();
    render();
  }

  async function turnOff(): Promise<void> {
    const who = accounts.status();
    const r = await api.deleteAccount({});
    const gone = r.kind === 'error' && (r.code === 'unknown_device' || r.code === 'unauthorized');
    if (r.kind !== 'ok' && !gone) return setText(error, failureText(r, 'other').text);
    accounts.clear();
    if (who.accountId) await deps.forget(who.accountId);
    deps.setLocalOnly(true);
    render();
  }

  accounts.subscribe(render);
  sync.subscribe(render);
  store.subscribe(render);
  render();
}
