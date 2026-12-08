import './account-sheet.css';
import type { AccountStore } from '../account/account-store';
import type { Api, ApiFailure, ApiResult } from '../account/api';
import type { Choice, ChoiceResult, Lifecycle, Meeting, Preview } from '../account/lifecycle';
import { backupKeys, keepBackup, type SyncEngine, type SyncStatus, type SyncStorage } from '../account/sync';
import { exportFileName, exportState } from '../core/persistence';
import type { DeviceInfo } from '../account/wire';
import type { Clock } from '../core/clock';
import type { Store } from '../core/state';
import { whenHosts, type DataEntryHost, type GardenDataHost } from './garden-data';
import {
  entryNote,
  failureText,
  hasProgress,
  KEY_FILE_NAME,
  keyFileText,
  keyWords,
  meetCopy,
  meetRows,
  noteLines,
  RESULT_BACKUP,
  resultLine,
  UNREACHABLE,
  NAME_HINT,
  NAME_LABEL,
  NAME_TEXT,
  nameProblem,
  PASSWORD_HINT,
  PASSWORD_LABEL,
  PASSWORD_TEXT,
  passwordProblem,
  seenText,
  statusLine,
  type Action,
  type Field,
  type Problem,
} from './account-sheet-model';
import { fragment, h, setText, show } from './dom';
import { ICONS } from './icons';

/**
 * "Garden & sign-in" (docs/systems/accounts.md › The sheet, ADR 0412): the account layer's face,
 * grown inside the Garden data sheet when accounts are on. Words and rules are in
 * `account-sheet-model.ts`; this file is the DOM and the flows.
 */

export interface AccountSheetDeps {
  api: Api;
  accounts: AccountStore;
  sync: SyncEngine;
  store: Store;
  clock: Clock;
  storage: SyncStorage | null;
  localOnly(): boolean;
  setLocalOnly(on: boolean): void;
  /** drops the sync engine's saved base for an account that left this device */
  forget(accountId: string): Promise<void>;
  deviceName: string;
  reload(): void;
  copy(text: string): Promise<boolean>;
  download(name: string, text: string): void;
  lifecycle: Lifecycle;
}

export type View = 'home' | 'signIn' | 'recover' | 'key' | 'password' | 'newKey' | 'signOut' | 'deleted';

export interface AccountSheet {
  view(): View;
  /** re-reads the account and the engine and redraws */
  refresh(): void;
  dispose(): void;
}

export const ENTRY_NAME = 'Garden & sign-in';

let uid = 0;

interface FieldParts {
  el: HTMLElement;
  input: HTMLInputElement;
  label: HTMLElement;
}

function field(o: { label: string; name: string; type?: 'text' | 'password'; autocomplete: string; hint?: string; placeholder?: string }): FieldParts {
  const id = `acct-${o.name}-${++uid}`;
  const hint = o.hint ? h('p.acct-hint', { id: `${id}-hint` }, o.hint) : null;
  const input = h('input.task-input.acct-input', {
    id,
    name: o.name,
    type: o.type ?? 'text',
    autocomplete: o.autocomplete,
    autocapitalize: 'none',
    spellcheck: 'false',
    placeholder: o.placeholder,
    'aria-describedby': hint ? hint.id : undefined,
  });
  const label = h('label.acct-label', { for: id }, o.label);
  return { el: h('div.acct-field', {}, label, input, hint), input, label };
}

interface FormParts {
  el: HTMLFormElement;
  error: HTMLElement;
  submit: HTMLButtonElement;
  fields: Partial<Record<Exclude<Field, null>, FieldParts>>;
  /** extra controls under the button */
  foot: HTMLElement;
}

function form(name: string, submitLabel: string, fields: FormParts['fields'], parts: Array<Node | null>, onSubmit: () => Promise<void>): FormParts {
  const error = h('p.acct-error', { role: 'alert', id: `acct-${name}-error-${++uid}` });
  const submit = h('button.seal', { type: 'submit' }, submitLabel);
  const foot = h('div.acct-foot');
  let busy = false;
  const el = h(
    'form.acct-form',
    {
      'data-form': name,
      novalidate: true,
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (busy) return;
        busy = true;
        el.setAttribute('aria-busy', 'true');
        submit.setAttribute('aria-disabled', 'true');
        void onSubmit().finally(() => {
          busy = false;
          el.removeAttribute('aria-busy');
          submit.removeAttribute('aria-disabled');
        });
      },
    },
    ...parts,
    error,
    h('div.acct-actions', {}, submit),
    foot,
  );
  return { el, error, submit, fields, foot };
}

function clearError(f: FormParts): void {
  setText(f.error, '');
  for (const part of Object.values(f.fields)) {
    part.input.removeAttribute('aria-invalid');
    const described = (part.input.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id && id !== f.error.id);
    if (described.length) part.input.setAttribute('aria-describedby', described.join(' '));
    else part.input.removeAttribute('aria-describedby');
  }
}

/** Shows what went wrong next to the form, marks the field and puts the cursor in it. */
function showError(f: FormParts, problem: Problem): void {
  clearError(f);
  setText(f.error, problem.text);
  const target = problem.field ? f.fields[problem.field] : undefined;
  if (target && !target.el.hidden) {
    target.input.setAttribute('aria-invalid', 'true');
    target.input.setAttribute('aria-describedby', [target.input.getAttribute('aria-describedby'), f.error.id].filter(Boolean).join(' '));
    target.input.focus({ preventScroll: false });
    target.input.select();
  }
}

const failed = <T>(r: ApiResult<T>): r is Exclude<ApiResult<T>, { kind: 'ok' }> => r.kind !== 'ok';

export function createAccountSheet(host: GardenDataHost, entry: DataEntryHost, deps: AccountSheetDeps): AccountSheet {
  const { ctx, sheet } = host;
  const { api, accounts, sync, store, clock } = deps;
  let view: View = 'home';
  let pendingKey: { key: string; then: 'home'; announce: string } | null = null;
  let devices: DeviceInfo[] | null = null;
  let lastLiveKey = '';

  // ── the frame: the Garden data sheet, renamed ───────────────────────────────────────────────
  const title = sheet.el.querySelector<HTMLElement>('.title');
  const originalTitle = title?.textContent ?? '';
  if (title) setText(title, ENTRY_NAME);
  sheet.el.classList.add('sheet-account');
  const dataRows = [...sheet.body.childNodes];

  const backButton = (to: () => void) =>
    h('button.quiet.acct-back', { type: 'button', onclick: to }, fragment(ICONS.back), h('span', {}, 'Back'));
  const heading = (text: string) => h('h3.acct-heading', { tabindex: -1 }, text);

  // ── home: the status line ──────────────────────────────────────────────────────────────────
  const statusText = h('p.acct-status-text');
  const reloadBtn = h('button.quiet.ink.acct-reload', { type: 'button', hidden: true, onclick: () => deps.reload() }, 'Reload');
  const live = h('p.visually-hidden', { role: 'status' });
  const signedInAs = h('p.acct-who', { hidden: true });
  const notice = h('p.acct-notice', { hidden: true });
  const status = h('section.acct-section.acct-status', { 'data-part': 'status' }, h('div.acct-status-line', {}, statusText, reloadBtn), signedInAs, notice, live);

  // ── home: two gardens meeting (U11, ADR 0411) ───────────────────────────────────────────────
  const meet = h('section.acct-section.acct-meet', { 'data-part': 'meet', hidden: true, 'aria-labelledby': `acct-meet-h-${++uid}` });
  const meetHeadingId = `acct-meet-h-${uid}`;

  // ── home: name your garden ─────────────────────────────────────────────────────────────────
  const claimName = field({ label: NAME_LABEL, name: 'username', autocomplete: 'username', hint: NAME_HINT, placeholder: 'fern.and.ink' });
  const claimPassword = field({ label: PASSWORD_LABEL, name: 'password', type: 'password', autocomplete: 'new-password', hint: PASSWORD_HINT });
  const claim: FormParts = form(
    'claim',
    'Keep my garden',
    { name: claimName, password: claimPassword },
    [claimName.el, claimPassword.el],
    () => doClaim(),
  );
  const claimSection = h(
    'section.acct-section',
    { 'data-part': 'claim', 'aria-labelledby': `acct-claim-h-${++uid}` },
    h('h3.acct-heading', { id: `acct-claim-h-${uid}` }, 'Name your garden'),
    h('p.acct-lead', {}, 'Give it a name to keep it on every device. No email, nothing else to fill in.'),
    claim.el,
  );

  // ── home: open a garden named elsewhere ──────────────────────────────────────────────────────
  const openLead = h('p.acct-lead');
  const openBtn = h('button.quiet.ink', { type: 'button', onclick: () => go('signIn', openBtn) }, 'Sign in');
  const openSection = h('section.acct-section', { 'data-part': 'open' }, h('h3.acct-heading', {}, 'Open my garden here'), openLead, h('div.acct-actions', {}, openBtn));

  // ── home: signed-in devices ─────────────────────────────────────────────────────────────────
  const deviceList = h('ul.acct-devices', { role: 'list' });
  const devicesError = h('p.acct-error', { role: 'alert' });
  const othersBtn = h('button.quiet', { type: 'button', onclick: () => void signOutOthers() }, 'Sign out the others');
  const othersRow = h('div.acct-actions', { hidden: true }, othersBtn);
  const devicesSection = h(
    'section.acct-section',
    { 'data-part': 'devices' },
    h('h3.acct-heading', {}, 'Signed-in devices'),
    deviceList,
    devicesError,
    othersRow,
  );

  // ── home: password and key ──────────────────────────────────────────────────────────────────
  const passwordBtn = h('button.quiet.ink', { type: 'button', onclick: () => go('password', passwordBtn) }, 'Change password');
  const newKeyBtn = h('button.quiet.ink', { type: 'button', onclick: () => go('newKey', newKeyBtn) }, 'A new garden key');
  const secretsSection = h(
    'section.acct-section',
    { 'data-part': 'secrets' },
    h('h3.acct-heading', {}, 'Password and garden key'),
    h('p.acct-lead', {}, 'Change your password here, or make a new garden key to replace the old one.'),
    h('div.acct-actions', {}, passwordBtn, newKeyBtn),
  );

  // ── home: the garden data rows, as they were ────────────────────────────────────────────────
  const dataSection = h('section.acct-section.acct-data', { 'data-part': 'data' }, h('h3.acct-heading', {}, 'Garden data'), ...dataRows);

  // ── home: this device only ──────────────────────────────────────────────────────────────────
  const localLead = h('p.acct-lead');
  const localBtn = h('button.quiet', { type: 'button', onclick: () => void localOnlyClicked() });
  const localConfirmText = h('p', {}, 'The copy kept safe online is erased, and nothing is sent until you change your mind.');
  const localYes = h('button.seal', { type: 'button', onclick: () => void keepLocalOnly() }, 'Keep it on this device');
  const localNo = h('button.quiet', { type: 'button', onclick: () => closeLocalConfirm() }, 'Back');
  const localConfirm = h('div.confirm.acct-confirm', { role: 'group', hidden: true }, localConfirmText, h('div.acct-actions', {}, localYes, localNo));
  const localError = h('p.acct-error', { role: 'alert' });
  const localSection = h('section.acct-section', { 'data-part': 'local' }, localLead, h('div.acct-actions', {}, localBtn), localConfirm, localError);

  // ── home: sign out, delete ─────────────────────────────────────────────────────────────────
  const signOutBtn = h('button.quiet.ink', { type: 'button', onclick: () => go('signOut', signOutBtn) }, 'Sign out on this device');
  const deletePassword = field({ label: 'Your password', name: 'current-password', type: 'password', autocomplete: 'current-password' });
  const deleteKey = field({ label: 'Your garden key', name: 'garden-key', autocomplete: 'off' });
  deleteKey.el.hidden = true;
  const deleteToggle = h('button.quiet.acct-toggle', { type: 'button', onclick: () => toggleKey(deleteForm, deletePassword, deleteKey, deleteToggle) }, 'Use my garden key instead');
  const deleteForm: FormParts = form('delete', 'Delete my garden', { password: deletePassword, key: deleteKey }, [deletePassword.el, deleteKey.el], () => doDelete());
  deleteForm.foot.append(deleteToggle);
  const deleteFold = h(
    'details.acct-fold',
    { 'data-part': 'delete' },
    h('summary', {}, 'Delete my garden from the server'),
    h(
      'div.acct-fold-body',
      {},
      h('p', {}, 'This erases, at once and for good: your garden’s name, its password and key, the copy kept for your other devices, and the list of devices signed in.'),
      h('p', {}, 'This device keeps its garden if you like, unnamed. Type your password to go ahead.'),
      deleteForm.el,
    ),
  );
  const leaveSection = h('section.acct-section', { 'data-part': 'leave' }, h('div.acct-actions', {}, signOutBtn), deleteFold);

  const home = h('div.acct-home', { 'data-view': 'home' }, status, meet, claimSection, openSection, devicesSection, secretsSection, dataSection, localSection, leaveSection);

  // ── panel: sign in ──────────────────────────────────────────────────────────────────────────
  const signInName = field({ label: 'Your sign-in name', name: 'username', autocomplete: 'username' });
  const signInPassword = field({ label: 'Your password', name: 'password', type: 'password', autocomplete: 'current-password' });
  const signInKey = field({ label: 'Your garden key', name: 'garden-key', autocomplete: 'off', hint: 'The six words you kept. Spaces or dashes, any case.' });
  signInKey.el.hidden = true;
  const signInToggle = h('button.quiet.acct-toggle', { type: 'button', onclick: () => toggleKey(signIn, signInPassword, signInKey, signInToggle) }, 'Use my garden key instead');
  const forgotBtn = h('button.quiet', { type: 'button', onclick: () => go('recover', forgotBtn) }, 'Use your garden key');
  const signIn: FormParts = form('signIn', 'Open my garden', { name: signInName, password: signInPassword, key: signInKey }, [signInName.el, signInPassword.el, signInKey.el], () => doSignIn());
  signIn.foot.append(signInToggle, h('p.acct-forgot', {}, 'Forgot your password? ', forgotBtn));
  const signInHeading = heading('Open my garden here');
  const signInPanel = h(
    'section.acct-panel',
    { 'data-view': 'signIn', hidden: true },
    backButton(() => goHome()),
    signInHeading,
    h('p.acct-lead', {}, 'With the name and password you gave your garden on another device.'),
    signIn.el,
  );

  // ── panel: recovery ─────────────────────────────────────────────────────────────────────────
  const recoverName = field({ label: 'Your sign-in name', name: 'username', autocomplete: 'username' });
  const recoverKey = field({ label: 'Your garden key', name: 'garden-key', autocomplete: 'off', hint: 'The six words you kept. Spaces or dashes, any case.' });
  const recoverPassword = field({ label: 'A new password', name: 'new-password', type: 'password', autocomplete: 'new-password', hint: 'Eight letters or more; three words work well.' });
  const recover: FormParts = form('recover', 'Open my garden', { name: recoverName, key: recoverKey, password: recoverPassword }, [recoverName.el, recoverKey.el, recoverPassword.el], () => doRecover());
  const recoverPanel = h(
    'section.acct-panel',
    { 'data-view': 'recover', hidden: true },
    backButton(() => go('signIn', null)),
    heading('Forgot your password?'),
    h('p.acct-lead', {}, 'Your garden key opens it with a new password. Your other devices are signed out, and you get a new key.'),
    recover.el,
  );

  // ── panel: the garden key, shown once ───────────────────────────────────────────────────────
  const keyBox = h('p.acct-key');
  const keyStatus = h('p.acct-status-note', { role: 'status' });
  const copyBtn = h('button.quiet.ink', { type: 'button', onclick: () => void copyKey() }, 'Copy');
  const downloadBtn = h('button.quiet.ink', { type: 'button', onclick: () => saveKey() }, 'Download as a file');
  const keptBtn = h('button.seal', { type: 'button', onclick: () => keyKept() }, 'I’ve kept it');
  const keyHeading = heading('Your garden key');
  const keyPanel = h(
    'section.acct-panel.acct-key-panel',
    { 'data-view': 'key', hidden: true },
    keyHeading,
    keyBox,
    h('p.acct-lead', {}, 'Write it down or save it. If you ever forget your password, it opens your garden.'),
    h('p.acct-lead.acct-soft', {}, 'It is shown only this once. You can make a new one here later, which replaces this one.'),
    h('div.acct-actions', {}, copyBtn, downloadBtn),
    keyStatus,
    h('div.acct-actions.acct-kept', {}, keptBtn),
  );

  // ── panel: change password ──────────────────────────────────────────────────────────────────
  const pwUser = h('input.visually-hidden', { type: 'text', name: 'username', autocomplete: 'username', tabindex: -1, 'aria-hidden': 'true', readonly: true });
  const pwNext = field({ label: 'A new password', name: 'new-password', type: 'password', autocomplete: 'new-password', hint: 'Eight letters or more; three words work well.' });
  const pwCurrent = field({ label: 'Your current password', name: 'current-password', type: 'password', autocomplete: 'current-password' });
  pwCurrent.el.hidden = true;
  const password: FormParts = form('password', 'Change password', { password: pwNext, current: pwCurrent }, [pwUser, pwNext.el, pwCurrent.el], () => doChangePassword());
  const passwordPanel = h(
    'section.acct-panel',
    { 'data-view': 'password', hidden: true },
    backButton(() => goHome()),
    heading('Change password'),
    h('p.acct-lead', {}, 'Your other devices are signed out; open your garden there with the new password.'),
    password.el,
  );

  // ── panel: a new garden key ─────────────────────────────────────────────────────────────────
  const nkUser = h('input.visually-hidden', { type: 'text', name: 'username', autocomplete: 'username', tabindex: -1, 'aria-hidden': 'true', readonly: true });
  const nkPassword = field({ label: 'Your password', name: 'current-password', type: 'password', autocomplete: 'current-password' });
  const newKey: FormParts = form('newKey', 'Make a new key', { password: nkPassword }, [nkUser, nkPassword.el], () => doNewKey());
  const newKeyPanel = h(
    'section.acct-panel',
    { 'data-view': 'newKey', hidden: true },
    backButton(() => goHome()),
    heading('A new garden key'),
    h('p.acct-lead', {}, 'The new key replaces the old one, which stops working. Your password makes it.'),
    newKey.el,
  );

  // ── panel: sign out ─────────────────────────────────────────────────────────────────────────
  const signOutLead = h('p.acct-lead', {}, 'Your garden leaves this device after a last save. It stays safe for your other devices, and comes back here when you sign in again. This device then starts a fresh garden.');
  const signOutGo = h('button.seal', { type: 'button', onclick: () => void doSignOut(false) }, 'Sign out');
  const signOutNote = h('p.acct-status-note', { role: 'status' });
  const unsyncedText = h('p', {}, 'Some study time hasn’t reached your other devices yet.');
  const waitBtn = h('button.seal', { type: 'button', onclick: () => goHome() }, 'Wait');
  const anywayBtn = h('button.quiet', { type: 'button', onclick: () => void doSignOut(true) }, 'Sign out anyway');
  const unsynced = h(
    'div.confirm.acct-confirm',
    { role: 'group', hidden: true },
    unsyncedText,
    h('p.soft', {}, 'Sign out anyway keeps a copy of it on this device, just in case.'),
    h('div.acct-actions', {}, waitBtn, anywayBtn),
  );
  const signOutActions = h('div.acct-actions', {}, signOutGo);
  const signOutPanel = h(
    'section.acct-panel',
    { 'data-view': 'signOut', hidden: true },
    backButton(() => goHome()),
    heading('Sign out on this device'),
    signOutLead,
    signOutActions,
    signOutNote,
    unsynced,
  );

  // ── panel: after deleting ───────────────────────────────────────────────────────────────────
  const keepHereBtn = h('button.seal', { type: 'button', onclick: () => afterDelete(true) }, 'Keep it here');
  const clearHereBtn = h('button.quiet', { type: 'button', onclick: () => afterDelete(false) }, 'Clear it from this device');
  const deletedPanel = h(
    'section.acct-panel',
    { 'data-view': 'deleted', hidden: true },
    heading('Keep this garden here, unnamed?'),
    h('p.acct-lead', {}, 'Your garden is gone from the server. This device still has it: it is yours to keep, only here.'),
    h('div.acct-actions', {}, keepHereBtn, clearHereBtn),
  );

  const panels: Record<Exclude<View, 'home'>, HTMLElement> = {
    signIn: signInPanel,
    recover: recoverPanel,
    key: keyPanel,
    password: passwordPanel,
    newKey: newKeyPanel,
    signOut: signOutPanel,
    deleted: deletedPanel,
  };
  const root = h('div.acct', {}, home, ...Object.values(panels));
  sheet.body.replaceChildren(root);

  // ── views ───────────────────────────────────────────────────────────────────────────────────
  const returnTo = new Map<View, HTMLElement | null>();

  function showView(next: View): void {
    view = next;
    show(home, next === 'home');
    for (const [name, el] of Object.entries(panels)) show(el, name === next);
    sheet.el.dataset.view = next;
  }

  function resetPanel(next: View): void {
    for (const f of [signIn, recover, password, newKey]) clearError(f);
    if (next === 'signOut') {
      unsynced.hidden = true;
      signOutActions.hidden = false;
      setText(signOutNote, '');
    }
    if (next === 'password' || next === 'newKey') {
      const name = accounts.status().username ?? '';
      pwUser.value = name;
      nkUser.value = name;
      pwCurrent.el.hidden = true;
    }
  }

  function go(next: View, opener: HTMLElement | null): void {
    if (opener) returnTo.set(next, opener);
    resetPanel(next);
    showView(next);
    const panel = next === 'home' ? null : panels[next];
    const focusTarget = panel?.querySelector<HTMLElement>('.acct-heading');
    focusTarget?.focus({ preventScroll: true });
    panel?.scrollIntoView?.({ block: 'start' });
  }

  function goHome(focus: HTMLElement | null = null): void {
    const from = view;
    showView('home');
    render();
    const back = focus ?? returnTo.get(from) ?? null;
    if (back && !back.closest('[hidden]')) back.focus({ preventScroll: false });
    else title?.focus({ preventScroll: true });
  }

  function say(text: string): void {
    setText(notice, text);
    notice.hidden = text === '';
    if (text) ctx.announce(text);
  }

  // ── drawing ─────────────────────────────────────────────────────────────────────────────────
  function render(): void {
    const who = accounts.status();
    const s: SyncStatus | null = sync.status();
    const local = deps.localOnly();
    const line = statusLine({ account: who, sync: s, localOnly: local, now: clock.now(), garden: store.get() });
    setText(statusText, line.text);
    status.dataset.tone = line.tone;
    status.dataset.key = line.key;
    reloadBtn.hidden = line.action !== 'reload';
    // the live region speaks a change of state, not the minutes ticking on
    if (sheet.isOpen() && line.key !== lastLiveKey) setText(live, line.text);
    lastLiveKey = line.key;

    const removed = !who.signedIn && s?.state === 'paused' && s.reason === 'device-removed';
    const waiting = who.signedIn && s?.state === 'paused' && (s.reason === 'unlinked' || s.reason === 'replaced');
    renderMeet(waiting && s?.state === 'paused' ? (s.reason as Meeting) : null);
    signedInAs.hidden = !(who.signedIn && who.claimed && who.username);
    setText(signedInAs, who.username ? `Signed in as ${who.username}.` : '');

    claimSection.hidden = who.claimed || removed;
    openSection.hidden = who.claimed;
    setText(openLead, removed ? 'Sign in again with your garden’s name and password.' : 'Named your garden on another device? Open it here with its name and password.');
    setText(openBtn, removed ? 'Sign in again' : 'Sign in');
    devicesSection.hidden = !who.claimed;
    secretsSection.hidden = !who.claimed;
    leaveSection.hidden = !who.signedIn || !who.claimed;
    localSection.hidden = who.claimed;
    if (!who.signedIn) {
      setText(localLead, local ? 'Your garden stays on this device, and nothing is sent.' : 'Nothing is sent from this device unless you name your garden or keep a safe copy.');
      setText(localBtn, local ? 'Keep a safe copy again' : 'Keep my garden on this device only');
    } else {
      setText(localLead, 'Rather not keep a copy online? It can stay on this device alone.');
      setText(localBtn, 'Keep my garden on this device only');
    }
    if (who.claimed && devices === null && sheet.isOpen()) void loadDevices();
    sheet.el.dataset.account = who.claimed ? 'named' : who.signedIn ? 'unnamed' : 'none';
    sheet.el.dataset.waiting = waiting ? 'true' : 'false';
    entry.render();
  }

  function renderDevices(): void {
    const list = devices ?? [];
    const now = clock.now();
    deviceList.replaceChildren(
      ...list.map((d) => {
        const meta = d.current ? 'this device' : seenText(d.lastSeenAt, now);
        const out = d.current ? null : h('button.quiet.acct-device-out', { type: 'button', 'aria-label': `Sign out ${d.name}`, onclick: () => void signOutDevice(d) }, 'Sign out');
        return h('li.acct-device', { 'data-current': d.current ? 'true' : 'false' }, h('span.acct-device-name', {}, d.name), h('span.acct-device-meta', {}, meta), out);
      }),
    );
    othersRow.hidden = list.filter((d) => !d.current).length < 2;
  }

  async function loadDevices(): Promise<void> {
    devices = devices ?? [];
    const r = await api.devices();
    if (failed(r)) {
      devices = null;
      setText(devicesError, failureText(r, 'devices').text);
      return;
    }
    setText(devicesError, '');
    devices = r.value;
    renderDevices();
    entry.render();
  }

  // ── flows ───────────────────────────────────────────────────────────────────────────────────
  function toggleKey(f: FormParts, pw: FieldParts, key: FieldParts, toggle: HTMLButtonElement): void {
    const useKey = key.el.hidden;
    clearError(f);
    pw.el.hidden = useKey;
    key.el.hidden = !useKey;
    setText(toggle, useKey ? 'Use my password instead' : 'Use my garden key instead');
    (useKey ? key : pw).input.focus();
  }

  function checkName(f: FormParts, raw: string): boolean {
    const p = nameProblem(raw);
    if (p !== null) showError(f, { text: NAME_TEXT[p], field: 'name' });
    return p === null;
  }

  function checkPassword(f: FormParts, raw: string, name?: string): boolean {
    const p = passwordProblem(raw, name);
    if (p !== null) showError(f, { text: PASSWORD_TEXT[p], field: 'password' });
    return p === null;
  }

  function fail(f: FormParts, r: ApiFailure, action: Action, input: { name?: string; password?: string } = {}): void {
    showError(f, failureText(r, action, input));
    render();
  }

  async function doClaim(): Promise<void> {
    clearError(claim);
    const name = claimName.input.value;
    const pw = claimPassword.input.value;
    if (!checkName(claim, name) || !checkPassword(claim, pw, name)) return;
    if (!accounts.status().signedIn) {
      const made = await api.createAccount(deps.deviceName);
      if (failed(made)) return fail(claim, made, 'claim');
      accounts.set({ ...made.value, claimed: false });
    }
    const r = await api.claim(name, pw);
    if (failed(r)) {
      if (r.kind === 'error' && r.code === 'already_named') void refreshMe();
      return fail(claim, r, 'claim', { name, password: pw });
    }
    deps.setLocalOnly(false);
    accounts.update({ claimed: true, username: r.value.username });
    claimPassword.input.value = '';
    showKey(r.value.gardenKey, 'Your garden has a name. It is kept safe on every device you open it on.');
    void sync.sync();
  }

  async function refreshMe(): Promise<void> {
    const me = await api.me();
    if (me.kind === 'ok') accounts.update({ claimed: me.value.named, ...(me.value.username === null ? {} : { username: me.value.username }) });
  }

  /** After a sign-in: an empty device takes the account's garden; one with its own meets it (U11). */
  async function adopt(record: { accountId: string; deviceId: string; token: string; username: string }): Promise<void> {
    devices = null;
    meetState = null;
    await deps.lifecycle.signedIn({ accountId: record.accountId, deviceId: record.deviceId, token: record.token, claimed: true, username: record.username });
  }

  async function doSignIn(): Promise<void> {
    clearError(signIn);
    const name = signInName.input.value;
    const useKey = !signInKey.el.hidden;
    const secret = useKey ? signInKey.input.value : signInPassword.input.value;
    if (nameProblem(name) === 'empty') return showError(signIn, { text: 'Enter your sign-in name.', field: 'name' });
    if (secret.trim() === '') return showError(signIn, { text: useKey ? 'Enter your garden key.' : 'Enter your password.', field: useKey ? 'key' : 'password' });
    const r = await api.signIn(name, useKey ? { gardenKey: secret } : { password: secret }, deps.deviceName);
    if (failed(r)) return fail(signIn, r, useKey ? 'signInKey' : 'signIn', { name });
    await adopt(r.value);
    signInPassword.input.value = '';
    signInKey.input.value = '';
    goHome();
    if (!meet.hidden) meet.querySelector<HTMLElement>('.acct-heading')?.focus({ preventScroll: false }); // two gardens: the choice is next
    say(hasProgress(store.get()) && sync.status().state === 'paused' ? 'Signed in.' : 'Signed in. Your garden is here.');
  }

  async function doRecover(): Promise<void> {
    clearError(recover);
    const name = recoverName.input.value;
    const key = recoverKey.input.value;
    const pw = recoverPassword.input.value;
    if (nameProblem(name) === 'empty') return showError(recover, { text: 'Enter your sign-in name.', field: 'name' });
    if (key.trim() === '') return showError(recover, { text: 'Enter your garden key.', field: 'key' });
    if (!checkPassword(recover, pw, nameProblem(name) === null ? name : undefined)) return;
    const r = await api.recover(name, key, pw, deps.deviceName);
    if (failed(r)) return fail(recover, r, 'recover', { name, password: pw });
    await adopt(r.value);
    recoverKey.input.value = '';
    recoverPassword.input.value = '';
    showKey(r.value.gardenKey, 'Your garden is open here, with your new password.');
  }

  async function doChangePassword(): Promise<void> {
    clearError(password);
    const next = pwNext.input.value;
    if (!checkPassword(password, next, accounts.status().username ?? undefined)) return;
    const current = pwCurrent.el.hidden ? undefined : pwCurrent.input.value;
    if (current !== undefined && current === '') return showError(password, { text: 'Enter your current password.', field: 'current' });
    const r = await api.changePassword({ next, ...(current === undefined ? {} : { current }), signOutOthers: true });
    if (failed(r)) {
      if (r.kind === 'error' && r.code === 'current_password_required') {
        pwCurrent.el.hidden = false;
        return showError(password, { text: 'Enter your current password to change it.', field: 'current' });
      }
      return fail(password, r, 'password', { password: next });
    }
    pwNext.input.value = '';
    pwCurrent.input.value = '';
    devices = null;
    goHome(passwordBtn);
    const n = r.value.signedOut;
    say(`Your password is changed.${n === 0 ? '' : n === 1 ? ' Your other device was signed out.' : ` ${n} other devices were signed out.`}`);
  }

  async function doNewKey(): Promise<void> {
    clearError(newKey);
    const pw = nkPassword.input.value;
    if (pw === '') return showError(newKey, { text: 'Enter your password.', field: 'password' });
    const r = await api.newGardenKey(pw);
    if (failed(r)) return fail(newKey, r, 'newKey');
    nkPassword.input.value = '';
    showKey(r.value.gardenKey, 'Your new garden key is in place; the old one no longer opens your garden.');
  }

  function showKey(key: string, announce: string): void {
    pendingKey = { key, then: 'home', announce };
    keyBox.replaceChildren(...keyWords(key).flatMap((w, i) => [i ? ' ' : '', h('span.acct-key-word', {}, w)]));
    setText(keyStatus, '');
    go('key', null);
  }

  async function copyKey(): Promise<void> {
    if (!pendingKey) return;
    const ok = await deps.copy(pendingKey.key);
    if (!ok) {
      const range = document.createRange();
      range.selectNodeContents(keyBox);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    setText(keyStatus, ok ? 'Copied.' : 'The words are selected: copy them from here.');
  }

  function saveKey(): void {
    if (!pendingKey) return;
    deps.download(KEY_FILE_NAME, keyFileText(accounts.status().username, pendingKey.key));
    setText(keyStatus, `Saved as ${KEY_FILE_NAME}.`);
  }

  function keyKept(): void {
    const kept = pendingKey;
    pendingKey = null;
    keyBox.replaceChildren();
    goHome();
    if (kept) say(kept.announce);
  }

  async function signOutDevice(d: DeviceInfo): Promise<void> {
    const r = await api.removeDevice(d.id);
    if (failed(r) && !(r.kind === 'error' && r.code === 'no_such_device')) {
      setText(devicesError, failureText(r, 'removeDevice').text);
      return render();
    }
    devices = null;
    await loadDevices();
    say(`${d.name} is signed out.`);
    title?.focus({ preventScroll: true });
  }

  async function signOutOthers(): Promise<void> {
    const r = await api.removeOtherDevices();
    if (failed(r)) {
      setText(devicesError, failureText(r, 'removeDevice').text);
      return render();
    }
    devices = null;
    await loadDevices();
    say(r.value.signedOut === 1 ? 'Your other device is signed out.' : `${r.value.signedOut} other devices are signed out.`);
    title?.focus({ preventScroll: true });
  }

  /** Removes the engine's backups of the garden that is leaving this device. */
  function dropBackups(): void {
    if (!deps.storage) return;
    for (const key of backupKeys(deps.storage)) deps.storage.removeItem(key);
  }

  async function doSignOut(anyway: boolean): Promise<void> {
    if (!anyway) {
      signOutActions.hidden = true;
      setText(signOutNote, 'Saving a last copy…');
      const s = await sync.sync();
      setText(signOutNote, '');
      if (s.leader && (s.unsynced || s.state !== 'idle')) {
        unsynced.hidden = false;
        waitBtn.focus({ preventScroll: true });
        return;
      }
    }
    const who = accounts.status();
    const garden = store.get();
    dropBackups();
    if (anyway && deps.storage) keepBackup(deps.storage, garden, clock.now());
    await api.signOut(); // this device leaves whatever the answer: the garden must not stay on a shared computer
    accounts.clear();
    if (who.accountId) await deps.forget(who.accountId);
    store.dispatch({ type: 'state/reset', now: clock.now() });
    devices = null;
    goHome(title);
    say('Signed out. Your garden is safe for your other devices; this one starts fresh.');
  }

  async function doDelete(): Promise<void> {
    clearError(deleteForm);
    const useKey = !deleteKey.el.hidden;
    const secret = useKey ? deleteKey.input.value : deletePassword.input.value;
    if (secret.trim() === '') return showError(deleteForm, { text: useKey ? 'Enter your garden key.' : 'Enter your password.', field: useKey ? 'key' : 'password' });
    const who = accounts.status();
    const r = await api.deleteAccount(useKey ? { gardenKey: secret } : { password: secret });
    if (failed(r)) return fail(deleteForm, r, useKey ? 'deleteKey' : 'delete');
    deletePassword.input.value = '';
    deleteKey.input.value = '';
    deleteFold.open = false;
    accounts.clear();
    if (who.accountId) await deps.forget(who.accountId);
    deps.setLocalOnly(true);
    devices = null;
    go('deleted', null);
    ctx.announce('Your garden is gone from the server.');
  }

  function afterDelete(keep: boolean): void {
    if (!keep) {
      dropBackups();
      store.dispatch({ type: 'state/reset', now: clock.now() });
    }
    goHome(title);
    say(keep ? 'Your garden stays here, only on this device.' : 'This device has a fresh garden, only on this device.');
  }

  function closeLocalConfirm(): void {
    localConfirm.hidden = true;
    localBtn.focus({ preventScroll: true });
  }

  async function localOnlyClicked(): Promise<void> {
    setText(localError, '');
    const who = accounts.status();
    if (who.signedIn) {
      localConfirm.hidden = false;
      localYes.focus({ preventScroll: true });
      return;
    }
    if (!deps.localOnly()) {
      deps.setLocalOnly(true);
      render();
      say('Your garden stays on this device only.');
      return;
    }
    const made = await api.createAccount(deps.deviceName);
    if (failed(made)) {
      setText(localError, failureText(made, 'backup').text);
      return;
    }
    deps.setLocalOnly(false);
    accounts.set({ ...made.value, claimed: false });
    render();
    say('A safe copy is being kept.');
    void sync.sync();
  }

  async function keepLocalOnly(): Promise<void> {
    const who = accounts.status();
    const r = await api.deleteAccount({});
    if (failed(r) && !(r.kind === 'error' && (r.code === 'unknown_device' || r.code === 'unauthorized'))) {
      setText(localError, failureText(r, 'localOnly').text);
      return;
    }
    accounts.clear();
    if (who.accountId) await deps.forget(who.accountId);
    deps.setLocalOnly(true);
    localConfirm.hidden = true;
    render();
    localBtn.focus({ preventScroll: true });
    say('Your garden stays on this device only.');
  }

  // ── two gardens meeting ───────────────────────────────────────────────────────────────────────
  type ChooseState = { kind: 'choose'; meeting: Meeting; preview: Preview | null; loading: boolean; failed: boolean; confirming: Choice | null; busy: boolean; error: string };
  /** `seen`: the engine's status when the choice was made; a later pause is a new meeting */
  type MeetState = ChooseState | { kind: 'done'; meeting: Meeting; choice: 'combine' | 'remote' | 'local'; result: ChoiceResult; name: string | null; seen: SyncStatus };
  let meetState: MeetState | null = null;
  let meetShown = '';

  const redraw = (): void => {
    meetShown = '';
    render();
  };

  function saveFile(name: string, text: string, note: HTMLElement): void {
    deps.download(name, text);
    setText(note, `Saved as ${name}.`);
  }

  function loadPreview(state: ChooseState): void {
    state.loading = true;
    void deps.lifecycle.preview().then((p) => {
      if (meetState !== state) return;
      state.loading = false;
      state.preview = p;
      state.failed = p === null;
      redraw();
    });
  }

  function choose(state: ChooseState, choice: Choice): void {
    if (state.busy) return;
    state.busy = true;
    state.error = '';
    redraw();
    const name = state.preview?.name ?? accounts.status().username;
    void deps.lifecycle.choose(choice).then((result) => {
      state.busy = false;
      if (choice === 'leave') {
        meetState = null;
        redraw();
        say('Signed out. This device’s garden stays as it was.');
        title?.focus({ preventScroll: true });
        return;
      }
      if (!result.ok) {
        state.error = result.status.state === 'offline' ? UNREACHABLE : 'That didn’t work just now. Nothing has changed — please try again.';
        state.confirming = null;
        redraw();
        meet.querySelector<HTMLElement>('.acct-error')?.focus();
        return;
      }
      meetState = { kind: 'done', meeting: state.meeting, choice, result, name, seen: sync.status() };
      redraw();
      const line = meet.querySelector<HTMLElement>('.acct-meet-result');
      line?.focus({ preventScroll: true });
      if (line) ctx.announce(line.textContent ?? '');
    });
  }

  function choiceBlock(state: ChooseState, c: ReturnType<typeof meetCopy>['choices'][number], first: boolean): HTMLElement {
    const confirming = state.confirming === c.choice;
    const busy = state.busy ? 'true' : undefined;
    const btn = h(
      first ? 'button.seal' : 'button.quiet.ink',
      {
        type: 'button',
        'data-choice': c.choice,
        'aria-disabled': busy,
        'aria-expanded': c.confirm ? String(confirming) : undefined,
        onclick: () => {
          if (state.busy) return;
          if (!c.confirm || confirming) return choose(state, c.choice);
          state.confirming = c.choice;
          redraw();
          queueMicrotask(() => meet.querySelector<HTMLElement>(`[data-confirm="${c.choice}"] .seal`)?.focus({ preventScroll: true }));
        },
      },
      c.label,
    );
    const block = h('div.acct-choice', { 'data-choice-block': c.choice }, h('div.acct-actions', {}, btn), h('p.acct-choice-text', {}, c.text));
    if (c.confirm && confirming) {
      const yes = h('button.seal', { type: 'button', 'aria-disabled': busy, onclick: () => choose(state, c.choice) }, c.label);
      const back = h(
        'button.quiet',
        {
          type: 'button',
          onclick: () => {
            state.confirming = null;
            redraw();
            meet.querySelector<HTMLElement>(`[data-choice="${c.choice}"]`)?.focus({ preventScroll: true });
          },
        },
        'Back',
      );
      block.append(h('div.confirm.acct-confirm', { role: 'group', 'data-confirm': c.choice }, h('p', {}, c.confirm), h('div.acct-actions', {}, yes, back)));
    }
    return block;
  }

  function renderMeet(waitingFor: Meeting | null): void {
    const fresh = !(meetState?.kind === 'done' && meetState.seen === sync.status());
    if (waitingFor && fresh && (meetState?.kind !== 'choose' || meetState.meeting !== waitingFor)) {
      meetState = { kind: 'choose', meeting: waitingFor, preview: null, loading: false, failed: false, confirming: null, busy: false, error: '' };
      meetShown = '';
    }
    if (!waitingFor && meetState?.kind === 'choose' && !meetState.busy) meetState = null;
    const state = meetState;
    const appearing = meet.hidden && state !== null;
    meet.hidden = state === null;
    // e.g. after an import further down: bring the choice into view without moving focus
    if (appearing && sheet.isOpen()) queueMicrotask(() => meet.scrollIntoView?.({ block: 'nearest' }));
    if (state === null) {
      meetShown = '';
      meet.replaceChildren();
      return;
    }
    if (state.kind === 'choose' && !state.preview && !state.loading && !state.failed && sheet.isOpen()) loadPreview(state);
    // redrawn only when something the person sees changed, so focus stays where it is
    const key = JSON.stringify(state.kind === 'choose' ? [state.meeting, state.preview, state.loading, state.failed, state.confirming, state.busy, state.error] : [state.choice]);
    if (key === meetShown) return;
    meetShown = key;
    // a redraw keeps focus on the same control (the numbers arrive while the heading has it)
    const had = document.activeElement instanceof HTMLElement && meet.contains(document.activeElement) ? document.activeElement : null;
    const again = had?.dataset.choice ? `[data-choice="${had.dataset.choice}"]` : had?.classList.contains('acct-heading') ? '.acct-heading' : null;
    if (again) queueMicrotask(() => meet.querySelector<HTMLElement>(again)?.focus({ preventScroll: true }));
    const note = h('p.acct-status-note', { role: 'status' });
    if (state.kind === 'done') {
      const { result, choice, meeting, name } = state;
      const lines = choice === 'combine' ? noteLines(result.notes, 'did') : [];
      const file = result.backupKey ? deps.lifecycle.backupFile(result.backupKey) : null;
      meet.removeAttribute('aria-busy');
      meet.replaceChildren(
        h('h3.acct-heading', { id: meetHeadingId }, 'Your garden'),
        h('p.acct-lead.acct-meet-result', { tabindex: -1 }, resultLine(choice, meeting, name, result.after)),
        lines.length ? h('ul.acct-meet-notes', { role: 'list' }, ...lines.map((l) => h('li', {}, l))) : '',
        file ? h('p.acct-lead.acct-soft', {}, RESULT_BACKUP[choice]) : '',
        file ? h('div.acct-actions', {}, h('button.quiet.ink', { type: 'button', onclick: () => saveFile(file.name, file.text, note) }, 'Save the copy as a file')) : '',
        note,
      );
      return;
    }
    const p = state.preview;
    const copy = meetCopy(state.meeting, p?.name ?? accounts.status().username, p?.here ?? null, p?.there ?? null);
    const table = p
      ? h(
          'table.acct-meet-table',
          {},
          h('caption.visually-hidden', {}, copy.caption),
          h('thead', {}, h('tr', {}, h('td', {}), ...copy.columns.map((c) => h('th', { scope: 'col' }, c)))),
          h('tbody', {}, ...meetRows(p.here, p.there, p.together).map((r) => h('tr', {}, h('th', { scope: 'row' }, r.label), ...r.cells.map((c) => h('td', {}, c))))),
        )
      : h('p.acct-lead.acct-soft', {}, state.failed ? 'The numbers need a connection; they show here once it is back.' : 'Counting both gardens…');
    const ahead = p ? noteLines(p.notes, 'will') : [];
    const saveHere = h('button.quiet.ink', { type: 'button', onclick: () => saveFile(exportFileName(clock.now()), exportState(store.get(), clock.now()), note) }, 'Save a copy as a file');
    meet.toggleAttribute('aria-busy', state.busy);
    meet.replaceChildren(
      h('h3.acct-heading', { id: meetHeadingId, tabindex: -1 }, copy.heading),
      h('p.acct-lead', {}, copy.lead),
      table,
      ahead.length ? h('ul.acct-meet-notes', { role: 'list', 'aria-label': 'If you bring them together' }, ...ahead.map((l) => h('li', {}, l))) : '',
      h('div.acct-choices', {}, ...copy.choices.map((c, i) => choiceBlock(state, c, i === 0))),
      h('p.acct-error', { role: 'alert', tabindex: -1 }, state.error),
      h('div.acct-meet-backup', {}, h('p.acct-lead.acct-soft', {}, copy.backup), h('div.acct-actions', {}, saveHere)),
      note,
    );
  }

  // ── wiring ──────────────────────────────────────────────────────────────────────────────────
  function open(opener: HTMLButtonElement): void {
    deps.lifecycle.tipFollowed(); // the naming tip led here: it has done its work
    host.reset();
    if (meetState?.kind === 'done') meetState = null;
    if (view !== 'key' || !pendingKey) {
      showView('home');
      localConfirm.hidden = true;
      say('');
    }
    devices = null;
    lastLiveKey = '';
    sheet.open(opener);
    render();
    if (view === 'key') keyHeading.focus({ preventScroll: true });
  }

  entry.set({
    name: ENTRY_NAME,
    note: () => entryNote(accounts.status(), sync.status(), devices?.length ?? null),
    run: (b) => open(b),
  });
  const offAccounts = accounts.subscribe(() => {
    devices = null;
    render();
  });
  const offSync = sync.subscribe(() => render());
  render();
  if (accounts.status().claimed) void loadDevices(); // the entry's "in step on N devices"

  return {
    view: () => view,
    refresh: () => render(),
    dispose() {
      offAccounts();
      offSync();
      entry.set(null);
      sheet.body.replaceChildren(...dataRows);
      sheet.el.classList.remove('sheet-account');
      if (title) setText(title, originalTitle);
    },
  };
}

/** Grows the sheet inside the Garden data sheet once the UI has offered it (the link at the end of `garden-data.ts`). */
export function attachAccountSheet(deps: AccountSheetDeps): Promise<AccountSheet> {
  return new Promise((resolve) => void whenHosts((data, entry) => resolve(createAccountSheet(data, entry, deps))));
}
