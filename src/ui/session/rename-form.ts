import { MAX_TASK_NAME, normalizeTaskName } from '../../core/session';
import { h } from '../dom';

/** The name of a session in progress, edited in place: in the timer block and in the Sessions panel. */
export interface RenameForm {
  readonly el: HTMLFormElement;
  open(name: string): void;
}

let count = 0;

export function createRenameForm(on: { save(name: string): void; cancel(): void }): RenameForm {
  const id = `rename-${++count}`;
  const input = h('input.field-input', { id, type: 'text', maxlength: MAX_TASK_NAME, autocomplete: 'off', 'aria-describedby': `${id}-hint` });
  const el = h(
    'form.rename',
    {
      onsubmit: (e: Event) => {
        e.preventDefault();
        on.save(normalizeTaskName(input.value));
      },
      onkeydown: (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        on.cancel();
      },
    },
    h('label.visually-hidden', { for: id }, 'Session name'),
    input,
    h('span.rename-acts', {}, h('button.btn', { type: 'submit' }, 'Save'), h('button.btn', { type: 'button', onclick: () => on.cancel() }, 'Cancel')),
    h('span.rename-hint.t-small', { id: `${id}-hint` }, 'Up to 40 letters.'),
  );
  return {
    el,
    open(name) {
      input.value = name;
      input.focus({ preventScroll: true });
      input.select();
    },
  };
}
