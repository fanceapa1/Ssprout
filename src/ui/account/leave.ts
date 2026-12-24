import { backupKeys, keepBackup } from '../../account/sync';
import { exportFileName, exportState } from '../../core/persistence';
import { h, setText, show } from '../dom';
import { accountButton, createDialog, createField, createForm } from '../kit';
import { showProblem } from './auth';
import { CODE_EMPTY, PASSWORD_TEXT } from './model';
import type { AccountDeps, AccountShell } from './shell';

/** Removes the engine's copies of a garden that is leaving this browser. */
function dropBackups(deps: AccountDeps): void {
  if (!deps.storage) return;
  for (const key of backupKeys(deps.storage)) deps.storage.removeItem(key);
}

/** The garden leaves this browser with the account (ADR 0412). */
function clearGarden(deps: AccountDeps): void {
  dropBackups(deps);
  deps.store.dispatch({ type: 'state/reset', now: deps.clock.now() });
}

/** Where focus goes once there is no account: Log in where it shows, else the person icon. */
function focusGuest(shell: AccountShell): void {
  if (shell.user().signedIn) return;
  const logIn = shell.host.root.querySelector<HTMLElement>('.account-log-in');
  (logIn && logIn.getClientRects().length > 0 ? logIn : accountButton(shell.host.root))?.focus({ preventScroll: true });
}

/** "Log out?": one question, one more only when study time has not reached the server. */
export function createLogOut(shell: AccountShell, deps: AccountDeps): (opener: HTMLElement) => void {
  const { api, accounts, sync, store, clock } = deps;
  let turn = 0;
  let busy = false;

  const text = h('p');
  const go = h('button.seal', { type: 'button', onclick: () => void saveAndLeave() }, 'Log out');
  const cancel = h('button.quiet', { type: 'button', onclick: () => dialog.close() }, 'Cancel');
  const copy = h('button.quiet.ink', { type: 'button', onclick: () => download() }, 'Download a copy');
  const anyway = h('button.quiet.ink.kit-danger', { type: 'button', onclick: () => void leave(true) }, 'Log out anyway');
  const note = h('p.account-note', { role: 'status' });
  const ask = h('div.kit-actions', {}, go);
  const warn = h('div.kit-actions', { hidden: true }, copy, anyway);
  const dialog = createDialog(shell.host, {
    name: 'log-out',
    title: 'Log out?',
    width: 480,
    onClose: () => {
      turn++;
      focusGuest(shell);
    },
  });
  dialog.body.append(text, ask, warn, note);

  function download(): void {
    const now = clock.now();
    deps.download(exportFileName(now), exportState(store.get(), now));
    setText(note, `Downloaded ${exportFileName(now)}.`);
  }

  function setBusy(on: boolean, label = 'Log out'): void {
    busy = on;
    setText(go, label);
    if (on) go.setAttribute('aria-disabled', 'true');
    else go.removeAttribute('aria-disabled');
  }

  async function saveAndLeave(): Promise<void> {
    if (busy) return;
    const mine = turn;
    setBusy(true, 'Saving your garden…');
    const s = await sync.sync();
    if (mine !== turn) return; // closed meanwhile: the person stays logged in
    if (!s.leader || (!s.unsynced && s.state === 'idle')) return leave(false);
    setBusy(false);
    setText(text, "Some changes aren't saved to your account yet. If you log out now, they'll be missing from your other devices.");
    show(ask, false);
    show(warn, true);
    warn.prepend(cancel);
    cancel.focus({ preventScroll: true });
  }

  async function leave(unsaved: boolean): Promise<void> {
    await shell.visit.current()?.leave();
    const who = accounts.status();
    const garden = store.get();
    dropBackups(deps);
    if (unsaved && deps.storage) keepBackup(deps.storage, garden, clock.now());
    await api.signOut(); // this device leaves whatever the answer: the garden must not stay on a shared computer
    accounts.clear();
    if (who.accountId) await deps.forget(who.accountId);
    store.dispatch({ type: 'state/reset', now: clock.now() });
    setBusy(false);
    dialog.close();
    shell.toast({ text: "You're logged out." });
  }

  return (opener) => {
    setBusy(false);
    setText(text, 'Your garden is saved to your account. It will be removed from this browser until you log in again.');
    setText(note, '');
    show(ask, true);
    show(warn, false);
    ask.append(cancel);
    dialog.open(opener);
  };
}

/** "Delete your account?": the password or the recovery code, and what happens to this browser's garden. */
export function createDeleteAccount(shell: AccountShell, deps: AccountDeps): (opener: HTMLElement | undefined, back: () => void) => void {
  const { api, accounts } = deps;
  let back: () => void = () => undefined;
  const password = createField({ label: 'Password', name: 'current-password', type: 'password', autocomplete: 'current-password', reveal: true });
  const code = createField({ label: 'Recovery code', name: 'recovery-code', autocomplete: 'off', hint: "Six words. Capitals don't matter." });
  const user = h('input.visually-hidden', { type: 'text', name: 'username', autocomplete: 'username', tabindex: -1, 'aria-hidden': 'true', readonly: true });
  const swap = h('button.quiet.kit-link', { type: 'button', onclick: () => useCode(!code.el.hidden ? false : true, true) });
  const clear = h('input', { type: 'checkbox', name: 'clear' });
  const cancel = h('button.quiet', { type: 'button', onclick: () => dialog.close() }, 'Cancel');
  const form = createForm({
    name: 'delete-account',
    submit: 'Delete account',
    busy: 'Deleting…',
    danger: true,
    fields: [user, password, code, h('p.account-forgot', {}, swap), h('label.kit-check', {}, clear, h('span', {}, 'Also remove the garden from this browser'))],
    onSubmit: async () => {
      const withCode = !code.el.hidden;
      const field = withCode ? code : password;
      if (field.value.trim() === '') return field.setError(withCode ? CODE_EMPTY : PASSWORD_TEXT.empty);
      await shell.visit.current()?.leave();
      const who = accounts.status();
      const r = await api.deleteAccount(withCode ? { gardenKey: field.value } : { password: field.value });
      if (r.kind !== 'ok') return showProblem(form, { password, code }, r, 'delete', deps.reload, { withCode });
      accounts.clear();
      if (who.accountId) await deps.forget(who.accountId);
      deps.setLocalOnly(true);
      if (clear.checked) clearGarden(deps);
      dialog.close();
      shell.toast({ text: clear.checked ? 'Your account was deleted.' : 'Your account was deleted. Your garden is still in this browser.' });
    },
  });
  form.el.querySelector('.kit-actions')!.append(cancel);
  const dialog = createDialog(shell.host, {
    name: 'delete-account',
    title: 'Delete your account?',
    width: 480,
    dismissOutside: false,
    onClose: () => {
      password.value = '';
      code.value = '';
      if (shell.user().signedIn) back(); // nothing was deleted: Settings again
      else focusGuest(shell);
    },
  });
  dialog.body.append(h('p', {}, "This deletes your account, your saved garden and your friends list for good. You can't undo it."), form.el);

  function useCode(on: boolean, focus = false): void {
    show(code.el, on);
    show(password.el, !on);
    setText(swap, on ? 'Use my password instead' : 'Use my recovery code instead');
    form.setError(null);
    if (focus) (on ? code : password).input.focus();
  }

  return (opener, whenKept) => {
    back = whenKept;
    user.value = shell.user().username ?? '';
    clear.checked = false;
    useCode(false);
    dialog.open(opener);
  };
}
