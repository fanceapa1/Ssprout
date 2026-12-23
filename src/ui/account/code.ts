import { h, setText, show } from '../dom';
import { createDialog, createForm } from '../kit';
import { CODE_FILE_NAME, codeFileText, codeWords } from './model';
import type { AccountDeps, AccountShell } from './shell';

export interface RecoveryCode {
  /** a new code to keep; `then` runs once, when the dialog first closes */
  show(code: string, opener: HTMLElement | undefined, then: () => void): void;
  /** the dialog was closed before the box was ticked: the code is kept in memory */
  waiting(): boolean;
  reopen(opener: HTMLElement): void;
}

/** "Save your recovery code": shown after sign-up, a reset or a new code (accounts-ux.md §4). */
export function createRecoveryCode(shell: AccountShell, deps: AccountDeps, changed: () => void): RecoveryCode {
  let code: string | null = null;
  let then: (() => void) | null = null;

  const words = h('p.account-code', { 'aria-label': 'Your recovery code' });
  const status = h('p.account-note', { role: 'status' });
  const kept = h('input', { type: 'checkbox', name: 'saved', onchange: () => show(unticked, false) });
  const unticked = h('p.kit-error', { id: 'recovery-code-unticked', role: 'alert', hidden: true }, "Tick the box once you've saved your code.");
  kept.setAttribute('aria-describedby', unticked.id);
  const copy = h('button.quiet.ink', { type: 'button', onclick: () => void doCopy() }, 'Copy');
  const download = h('button.quiet.ink', { type: 'button', onclick: () => doDownload() }, 'Download');
  const form = createForm({
    name: 'recovery-code',
    submit: 'Continue',
    busy: 'Continue',
    fields: [words, h('div.kit-actions.account-code-actions', {}, copy, download, status), h('label.kit-check', {}, kept, h('span', {}, "I've saved my recovery code")), unticked],
    onSubmit: async () => {
      if (!kept.checked) {
        show(unticked, true);
        kept.focus();
        return;
      }
      code = null;
      changed();
      dialog.close();
    },
  });
  const dialog = createDialog(shell.host, {
    name: 'recovery-code',
    title: 'Save your recovery code',
    width: 540,
    dismissOutside: false,
    onClose: () => {
      if (code === null) words.replaceChildren();
      changed();
      const next = then;
      then = null;
      next?.();
    },
  });
  dialog.body.append(h('p', {}, 'If you forget your password, this code is the only way back into your account.'), form.el);

  async function doCopy(): Promise<void> {
    if (code === null) return;
    if (await deps.copy(code)) return setText(status, 'Copied');
    const range = document.createRange();
    range.selectNodeContents(words);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    setText(status, 'Select and copy the words above.');
  }
  function doDownload(): void {
    if (code === null) return;
    deps.download(CODE_FILE_NAME, codeFileText(shell.user().username, code));
    setText(status, 'Downloaded');
  }
  function open(opener?: HTMLElement): void {
    kept.checked = false;
    show(unticked, false);
    setText(status, '');
    dialog.open(opener);
  }
  shell.onUser(() => {
    if (!shell.user().signedIn) code = null;
  });
  return {
    show(next, opener, after) {
      code = next;
      then = after;
      words.replaceChildren(...codeWords(next).flatMap((w, i) => [i ? ' ' : '', h('span', {}, w)]));
      open(opener);
      changed();
    },
    waiting: () => code !== null && !dialog.isOpen(),
    reopen: (opener) => open(opener),
  };
}
