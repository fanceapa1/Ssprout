import type { ApiFailure } from '../../account/api';
import { h } from '../dom';
import { checkOnLeave, createDialog, createField, createForm, type Dialog, type Field, type Form } from '../kit';
import { legalLinks } from '../more';
import type { ChooseGarden } from './choose';
import type { RecoveryCode } from './code';
import {
  CODE_EMPTY,
  failureText,
  hasProgress,
  NAME_HINT,
  NAME_TEXT,
  nameProblem,
  PASSWORD_HINT,
  PASSWORD_TEXT,
  passwordProblem,
  type Action,
  type Place,
} from './model';
import type { AccountDeps, AccountShell, AuthMode, AuthOptions } from './shell';
import { choiceWaiting } from './status';

type Mode = AuthMode | 'reset-password';

/** Shows a failed call at its field, or above the button. */
export function showProblem(form: Form, fields: Partial<Record<Place, Field>>, r: ApiFailure, action: Action, reload: () => void, input: { username?: string; password?: string; withCode?: boolean } = {}): void {
  const p = failureText(r, action, input);
  const field = fields[p.place];
  if (field) field.setError(p.text);
  else form.setError(p.text, p.action === 'reload' ? { label: 'Reload', run: reload } : undefined);
}

/** Sign up, log in and reset: three dialogs that swap in place (accounts-ux.md §4). */
export function createAuth(shell: AccountShell, deps: AccountDeps, parts: { code: RecoveryCode; garden: ChooseGarden; lastUsername(): string | null }): (mode: AuthMode, options: AuthOptions) => void {
  const { api, accounts, sync, store } = deps;
  let options: AuthOptions = {};

  const username = (hint?: string): Field => createField({ label: 'Username', name: 'username', autocomplete: 'username', ...(hint ? { hint } : {}) });
  const link = (text: string, run: () => void) => h('button.btn.btn-text', { type: 'button', onclick: run }, text);

  // ── what each field must be ─────────────────────────────────────────────────────────────────
  const newName = (f: Field): string | null => {
    const p = nameProblem(f.value);
    return p && NAME_TEXT[p];
  };
  const newPassword = (f: Field, name: Field): string | null => {
    const p = passwordProblem(f.value, name.value);
    return p && PASSWORD_TEXT[p];
  };
  const present = (f: Field, text: string): string | null => (f.value.trim() === '' ? text : null);
  /** checks on leaving a field that has something in it, and all of them on submit */
  function check(rules: Array<[Field, () => string | null]>): () => boolean {
    for (const [f, rule] of rules) checkOnLeave(f, rule);
    return () => rules.map(([f, rule]) => (f.setError(rule()), f.hasError())).every((wrong) => !wrong);
  }

  // ── sign up ─────────────────────────────────────────────────────────────────────────────────
  const upName = username(NAME_HINT);
  const upPassword = createField({ label: 'Password', name: 'password', type: 'password', autocomplete: 'new-password', hint: PASSWORD_HINT, reveal: true });
  const upReady = check([
    [upName, () => newName(upName)],
    [upPassword, () => newPassword(upPassword, upName)],
  ]);
  const upForm = createForm({
    name: 'sign-up',
    submit: 'Sign up',
    busy: 'Creating account…',
    fields: [
      upName,
      upPassword,
      h('p.account-info', {}, "We don't ask for an email, so we can't send a reset link. Next you'll get a recovery code: keep it safe."),
    ],
    onSubmit: async () => {
      if (!upReady()) return;
      const name = upName.value;
      const password = upPassword.value;
      const fields = { username: upName, password: upPassword };
      if (!accounts.status().signedIn) {
        const made = await api.createAccount(deps.deviceName);
        if (made.kind !== 'ok') return showProblem(upForm, fields, made, 'sign-up', deps.reload);
        accounts.set({ ...made.value, claimed: false });
      }
      const r = await api.claim(name, password);
      if (r.kind !== 'ok') return showProblem(upForm, fields, r, 'sign-up', deps.reload, { username: name, password });
      deps.setLocalOnly(false);
      accounts.update({ claimed: true, username: r.value.username });
      void sync.sync();
      parts.code.show(r.value.gardenKey, options.opener, () => finish('Account created. Your garden is now saved to your account.'));
    },
  });
  const keeps = h('p.account-note', {}, 'Your garden is saved to your new account as it is.');
  const signUp = createDialog(shell.host, { name: 'sign-up', title: 'Create your account', width: 460, onClose: () => wipe() });
  upForm.foot.append(h('p', {}, 'Already have an account? ', link('Log in', () => open('log-in', upName.value))), keeps);
  const [privacy, terms] = legalLinks();
  if (privacy && terms) upForm.foot.append(h('p.account-note.sign-up-terms', {}, 'Signing up means you accept the ', terms, '. What we keep, and why: ', privacy, '.'));
  signUp.body.append(h('p', {}, 'Save your garden, open it on any device and visit your friends.'), upForm.el);

  // ── log in ──────────────────────────────────────────────────────────────────────────────────
  const inName = username();
  const inPassword = createField({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password', reveal: true });
  const inReady = check([
    [inName, () => present(inName, NAME_TEXT.empty)],
    [inPassword, () => (inPassword.value === '' ? PASSWORD_TEXT.empty : null)],
  ]);
  const inForm = createForm({
    name: 'log-in',
    submit: 'Log in',
    busy: 'Logging in…',
    fields: [inName, inPassword, h('p.account-forgot', {}, link('Forgot password?', () => open('reset-password', inName.value)))],
    onSubmit: async () => {
      if (!inReady()) return;
      const r = await api.signIn(inName.value, { password: inPassword.value }, deps.deviceName);
      if (r.kind !== 'ok') {
        showProblem(inForm, {}, r, 'log-in', deps.reload);
        if (r.kind !== 'error' || r.code !== 'bad_credentials') return;
        inPassword.input.focus(); // the likely slip: typing replaces it
        return inPassword.input.select();
      }
      await adopt(r.value);
      logIn.close();
      finish(`Welcome back, ${r.value.username}.`);
    },
  });
  const logIn = createDialog(shell.host, { name: 'log-in', title: 'Log in', width: 460, onClose: () => wipe() });
  inForm.foot.append(h('p', {}, 'New here? ', link('Sign up', () => open('sign-up', inName.value))));
  logIn.body.append(inForm.el);

  // ── reset with the recovery code ────────────────────────────────────────────────────────────
  const reName = username();
  const reCode = createField({ label: 'Recovery code', name: 'recovery-code', autocomplete: 'off', hint: "Six words. Capitals don't matter." });
  const rePassword = createField({ label: 'New password', name: 'new-password', type: 'password', autocomplete: 'new-password', hint: PASSWORD_HINT, reveal: true });
  const reReady = check([
    [reName, () => present(reName, NAME_TEXT.empty)],
    [reCode, () => present(reCode, CODE_EMPTY)],
    [rePassword, () => newPassword(rePassword, reName)],
  ]);
  const reForm = createForm({
    name: 'reset-password',
    submit: 'Reset password',
    busy: 'Resetting…',
    fields: [reName, reCode, rePassword],
    onSubmit: async () => {
      if (!reReady()) return;
      const r = await api.recover(reName.value, reCode.value, rePassword.value, deps.deviceName);
      if (r.kind !== 'ok') return showProblem(reForm, { password: rePassword }, r, 'reset', deps.reload, { username: reName.value, password: rePassword.value });
      await adopt(r.value);
      parts.code.show(r.value.gardenKey, options.opener, () => finish("Password changed. You're logged in."));
    },
  });
  const reset = createDialog(shell.host, { name: 'reset-password', title: 'Reset your password', width: 460, onClose: () => wipe() });
  reForm.foot.append(
    h(
      'details.account-fold',
      {},
      h('summary', {}, "I don't have my recovery code"),
      h(
        'p',
        {},
        "We can't reset your password without it, because we have no other way to know it's you. If you're still logged in on another device, your garden is safe there: open Settings › Data on it and export your garden, then create a new account and import it.",
      ),
    ),
    h('p', {}, link('Back to log in', () => open('log-in', reName.value))),
  );
  reset.body.append(h('p', {}, 'Enter the recovery code you saved when you signed up. Your other devices will be logged out.'), reForm.el);

  // ── together ────────────────────────────────────────────────────────────────────────────────
  const dialogs: Record<Mode, { dialog: Dialog; name: Field }> = {
    'sign-up': { dialog: signUp, name: upName },
    'log-in': { dialog: logIn, name: inName },
    'reset-password': { dialog: reset, name: reName },
  };

  /** secrets do not outlive their dialog */
  function wipe(): void {
    for (const f of [upPassword, inPassword, rePassword, reCode]) f.value = '';
  }

  function open(mode: Mode, name?: string): void {
    const to = dialogs[mode];
    for (const f of [upName, inName, reName]) f.setError(null);
    for (const form of [upForm, inForm, reForm]) form.setError(null);
    if (name) to.name.value = name;
    keeps.hidden = !hasProgress(store.get());
    to.dialog.open(options.opener);
  }

  /** The account's garden comes in, or waits for a choice, before the dialog closes. */
  async function adopt(who: { accountId: string; deviceId: string; token: string; username: string }): Promise<void> {
    await deps.lifecycle.signedIn({ accountId: who.accountId, deviceId: who.deviceId, token: who.token, claimed: true, username: who.username });
  }

  function finish(text: string): void {
    const { then } = options;
    const after = (): void => {
      if (shell.user().signedIn) then?.();
    };
    const state = sync.status().state;
    if (choiceWaiting(accounts.status(), sync.status())) return parts.garden.open(options.opener, after);
    if (then) return after(); // what comes next says enough; the toast would wait behind it and speak too late
    shell.toast({ text: state === 'offline' || state === 'error' ? "You're logged in. Your garden will load when you're back online." : text });
    after();
  }

  return (mode, next) => {
    options = next;
    deps.lifecycle.tipFollowed(); // the sign-up tip has done its work
    open(mode, mode === 'log-in' ? (parts.lastUsername() ?? undefined) : undefined);
  };
}
