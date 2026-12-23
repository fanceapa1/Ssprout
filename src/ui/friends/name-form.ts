import type { Friends } from '../../account/friends';
import { checkOnLeave, createField, createForm, type Field, type Form } from '../kit';
import { displayNameProblem, failureText, NAME_HINT, UPDATED } from './model';

export interface NameForm {
  readonly form: Form;
  readonly field: Field;
}

/** The display name, asked before anything social and changed in Settings: one field, one set of rules. */
export function createNameForm(deps: { friends: Friends; reload(): void; submit: string; busy: string; saved(): void }): NameForm {
  const field = createField({ label: 'Display name', name: 'display-name', autocomplete: 'nickname', hint: NAME_HINT });
  field.input.setAttribute('autocapitalize', 'words');
  const form = createForm({
    name: 'display-name',
    submit: deps.submit,
    busy: deps.busy,
    fields: [field],
    async onSubmit() {
      const problem = displayNameProblem(field.value);
      if (problem) return field.setError(problem);
      const result = await deps.friends.setName(field.value);
      if (result.kind === 'ok') return deps.saved();
      if (result.kind === 'error' && result.code === 'bad_display_name') return field.setError(failureText(result));
      const text = failureText(result);
      form.setError(text, text === UPDATED ? { label: 'Reload', run: deps.reload } : undefined);
    },
  });
  checkOnLeave(field, () => displayNameProblem(field.value));
  return { form, field };
}
