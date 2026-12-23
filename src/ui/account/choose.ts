import type { Choice, Meeting, Preview } from '../../account/lifecycle';
import { h, setText } from '../dom';
import { createDialog, createForm } from '../kit';
import { meetCopy, meetRows, noteLines, resultText, UNREACHABLE } from './model';
import type { AccountDeps, AccountShell } from './shell';
import { choiceWaiting } from './status';

export interface ChooseGarden {
  /** `then` runs when the dialog closes, whatever was chosen */
  open(opener?: HTMLElement, then?: () => void): void;
}

const FAILED = "That didn't work, and nothing has changed. Please try again.";

/** Two gardens, one choice (accounts-ux.md §4; ADR 0411's numbers, choices and backups). */
export function createChooseGarden(shell: AccountShell, deps: AccountDeps): ChooseGarden {
  const { accounts, sync, lifecycle } = deps;
  let meeting: Meeting = 'unlinked';
  let choice: Choice = 'combine';
  let preview: Preview | null = null;
  let turn = 0;
  let then: (() => void) | null = null;

  const lead = h('p');
  const numbers = h('div.account-meet', { 'aria-live': 'polite' });
  const options = h('fieldset.account-choices', { 'aria-label': 'Which garden to keep' });
  const form = createForm({ name: 'choose-garden', submit: 'Continue', busy: 'Working…', fields: [numbers, options], onSubmit: () => choose() });
  const dialog = createDialog(shell.host, {
    name: 'choose-garden',
    title: '',
    width: 600,
    dismissOutside: false,
    onClose: () => {
      turn++;
      const next = then;
      then = null;
      next?.();
    },
  });
  dialog.body.append(lead, form.el);

  function drawNumbers(state: 'loading' | 'failed' | 'ready'): void {
    if (state !== 'ready' || !preview) return numbers.replaceChildren(h('p.account-note', {}, state === 'loading' ? 'Comparing gardens…' : "Can't compare right now."));
    const { here, there, together } = preview;
    numbers.replaceChildren(
      h(
        'table',
        {},
        h('caption.visually-hidden', {}, 'The two gardens in numbers'),
        h('thead', {}, h('tr', {}, h('td', {}), ...meetCopy(meeting).columns.map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, ...meetRows(here, there, together).map((r) => h('tr', {}, h('th', { scope: 'row' }, r.label), ...r.cells.map((c) => h('td', {}, c))))),
      ),
    );
  }

  function drawChoices(): void {
    const notes = preview ? noteLines(preview.notes) : [];
    options.replaceChildren(
      ...meetCopy(meeting).choices.map((c) => {
        const id = `choose-${c.choice}`;
        const input = h('input', { type: 'radio', name: 'garden', value: c.choice, 'aria-describedby': `${id}-text`, onchange: () => (choice = c.choice) });
        input.checked = c.choice === choice;
        return h(
          'label.kit-check',
          {},
          input,
          h('span', {}, h('b', {}, c.label), h('span.account-choice-text', { id: `${id}-text` }, c.text, ...(c.choice === 'combine' ? notes.map((n) => h('span.account-choice-note', {}, n)) : []))),
        );
      }),
    );
  }

  async function load(): Promise<void> {
    const mine = ++turn;
    preview = null;
    drawNumbers('loading');
    const p = await lifecycle.preview();
    if (mine !== turn) return;
    preview = p;
    drawNumbers(p ? 'ready' : 'failed');
    if (p?.notes.length) drawChoices();
  }

  async function choose(): Promise<void> {
    const chosen = choice;
    const r = await lifecycle.choose(chosen);
    if (!r.ok) {
      form.setError(r.status.state === 'offline' ? UNREACHABLE : FAILED);
      return;
    }
    dialog.close();
    if (chosen === 'leave') return shell.toast({ text: "You're logged out. This browser's garden hasn't changed." });
    const file = r.backupKey ? lifecycle.backupFile(r.backupKey) : null;
    shell.toast({
      text: resultText(chosen, r.after),
      ...(file ? { stay: true, action: { label: 'Download backup', run: () => deps.download(file.name, file.text) } } : {}),
    });
  }

  // settled elsewhere (another tab) while the question is open
  sync.subscribe(() => {
    if (dialog.isOpen() && !form.busy() && !choiceWaiting(accounts.status(), sync.status())) dialog.close();
  });

  return {
    open(opener, after) {
      const reason = sync.status().reason;
      if (reason !== 'unlinked' && reason !== 'replaced') return after?.();
      meeting = reason;
      choice = 'combine';
      preview = null;
      then = after ?? null;
      const copy = meetCopy(meeting);
      dialog.setTitle(copy.title);
      setText(lead, copy.lead);
      form.setError(null);
      drawChoices();
      dialog.open(opener);
      void load();
    },
  };
}
