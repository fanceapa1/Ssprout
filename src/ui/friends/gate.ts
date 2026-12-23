import type { Friends, FriendsState } from '../../account/friends';
import { h, setText, show } from '../dom';
import { dialogView, loadProblem, LOADING, NAME_LEAD, type DialogView } from './model';
import { createNameForm, type NameForm } from './name-form';

export interface Gate {
  readonly el: HTMLElement;
  readonly name: NameForm;
  /** returns what shows; `tabs` means the caller's own part does */
  render(state: FriendsState): DialogView;
}

/** What comes before anything social, in both dialogs: loading, a failed load, the display name. */
export function createGate(deps: { friends: Friends; reload(): void; named(): void }): Gate {
  const loading = h('p.friends-loading', { role: 'status' }, LOADING);
  const problem = h('p', { role: 'alert' });
  const again = h('button.quiet.ink', { type: 'button' });
  const failed = h('div.friends-failed', {}, problem, again);
  let act: () => void = () => undefined;
  again.addEventListener('click', () => act());
  const name = createNameForm({ friends: deps.friends, reload: deps.reload, submit: 'Continue', busy: 'Saving…', saved: deps.named });
  const naming = h('div.friends-naming', {}, h('p', {}, NAME_LEAD), name.form.el);
  return {
    el: h('div.friends-gate', {}, loading, failed, naming),
    name,
    render(state) {
      const view = dialogView(state);
      show(loading, view === 'loading');
      show(failed, view === 'failed');
      show(naming, view === 'name');
      if (view === 'failed' && state.error) {
        const p = loadProblem(state.error);
        setText(problem, p.text);
        setText(again, p.action === 'reload' ? 'Reload' : 'Try again');
        act = p.action === 'reload' ? deps.reload : () => void deps.friends.refresh();
      }
      return view;
    },
  };
}
