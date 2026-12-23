import { h, setText } from '../dom';

let uid = 0;

export interface FieldOptions {
  label: string;
  name: string;
  /** default `text` */
  type?: string;
  autocomplete: string;
  hint?: string;
  /** a *Show* / *Hide* button, for passwords */
  reveal?: boolean;
}

export interface Field {
  readonly el: HTMLElement;
  readonly input: HTMLInputElement;
  value: string;
  /** null clears it; typing clears it too */
  setError(text: string | null): void;
  hasError(): boolean;
}

/** A labelled box: label above, the hint below; an error takes the hint's place. Both are read with the field. */
export function createField(opts: FieldOptions): Field {
  const id = `kit-${opts.name}-${++uid}`;
  const hint = opts.hint ? h('p.kit-hint', { id: `${id}-hint` }, opts.hint) : null;
  const error = h('p.kit-error', { id: `${id}-error`, hidden: true });
  const input = h('input.kit-input', {
    id,
    name: opts.name,
    type: opts.type ?? 'text',
    autocomplete: opts.autocomplete,
    autocapitalize: 'none',
    spellcheck: 'false',
  });
  const describe = (): void => {
    const ids = error.hidden ? hint?.id : error.id;
    if (ids) input.setAttribute('aria-describedby', ids);
    else input.removeAttribute('aria-describedby');
  };
  const setError = (text: string | null): void => {
    setText(error, text ?? '');
    error.hidden = !text;
    if (hint) hint.hidden = !!text;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    describe();
  };
  let reveal: HTMLButtonElement | null = null;
  if (opts.reveal) {
    const what = opts.label.toLowerCase();
    const button = h(
      'button.kit-reveal',
      {
        type: 'button',
        'aria-label': `Show ${what}`,
        onclick: () => {
          const showing = input.type === 'text';
          input.type = showing ? 'password' : 'text';
          setText(button, showing ? 'Show' : 'Hide');
          button.setAttribute('aria-label', `${showing ? 'Show' : 'Hide'} ${what}`);
        },
      },
      'Show',
    );
    reveal = button;
  }
  input.addEventListener('input', () => setError(null));
  describe();
  return {
    el: h('div.kit-field', { 'data-field': opts.name }, h('label.kit-label', { for: id }, opts.label), h('div.kit-box', {}, input, reveal), hint, error),
    input,
    get value() {
      return input.value;
    },
    set value(v) {
      input.value = v;
      setError(null);
    },
    setError,
    hasError: () => !error.hidden,
  };
}

let pressed = false;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => (pressed = true), true);
  for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, () => setTimeout(() => (pressed = false)), true);
}

/**
 * Checks a field when it is left with something in it. While a button is being pressed the check
 * waits for the click: an error line appearing in between would move the button away from it.
 */
export function checkOnLeave(field: Field, problem: () => string | null): void {
  const check = (): void => {
    if (field.value !== '') field.setError(problem());
  };
  field.input.addEventListener('blur', () => {
    if (!pressed) return check();
    const after = (): void => {
      if (field.input.isConnected && document.activeElement !== field.input) check();
    };
    document.addEventListener('pointerup', () => setTimeout(after), { capture: true, once: true });
  });
}

export interface FormAction {
  label: string;
  run(): void;
}

export interface FormOptions {
  /** `data-form` */
  name: string;
  submit: string;
  /** the button's words while `onSubmit` runs */
  busy: string;
  /** fields and anything between them, in order */
  fields: ReadonlyArray<Field | Node>;
  danger?: boolean;
  /** validate here (`setError` on a field): the first wrong field gets the focus afterwards */
  onSubmit(): Promise<void>;
}

export interface Form {
  readonly el: HTMLFormElement;
  /** an error above the button, with one thing to do about it if there is one */
  setError(text: string | null, action?: FormAction): void;
  /** below the button: links to the other forms */
  readonly foot: HTMLElement;
  readonly submit: HTMLButtonElement;
  busy(): boolean;
}

const isField = (f: Field | Node): f is Field => 'setError' in f;

/** A real form: Enter submits, nothing is disabled, and a second press while sending does nothing. */
export function createForm(opts: FormOptions): Form {
  const fields = opts.fields.filter(isField);
  const error = h('p.kit-form-error', { role: 'alert' });
  const submit = h(`button.seal${opts.danger ? '.kit-danger-seal' : ''}`, { type: 'submit' }, opts.submit);
  const foot = h('div.kit-foot');
  let busy = false;

  const setError = (text: string | null, action?: FormAction): void => {
    error.replaceChildren(...(text ? [document.createTextNode(text)] : []), ...(text && action ? [' ', h('button.quiet.kit-link', { type: 'button', onclick: () => action.run() }, action.label)] : []));
  };
  const setBusy = (on: boolean): void => {
    busy = on;
    setText(submit, on ? opts.busy : opts.submit);
    if (on) {
      el.setAttribute('aria-busy', 'true');
      submit.setAttribute('aria-disabled', 'true');
    } else {
      el.removeAttribute('aria-busy');
      submit.removeAttribute('aria-disabled');
    }
  };
  const el: HTMLFormElement = h(
    'form.kit-form',
    {
      'data-form': opts.name,
      novalidate: true,
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (busy) return;
        setError(null);
        setBusy(true);
        void opts.onSubmit().finally(() => {
          setBusy(false);
          const wrong = fields.find((f) => f.hasError() && !f.el.hidden);
          if (wrong && el.isConnected) wrong.input.focus();
        });
      },
    },
    ...opts.fields.map((f) => (isField(f) ? f.el : f)),
    error,
    h('div.kit-actions', {}, submit),
    foot,
  );
  el.addEventListener('input', () => busy || setError(null));
  return { el, setError, foot, submit, busy: () => busy };
}
