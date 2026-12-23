import type { Friends, FriendsState } from '../../account/friends';
import type { Visibility } from '../../account/wire';
import type { AccountShell } from '../account/shell';
import { h, setText, show } from '../dom';
import { createAvatar } from '../kit';
import { failureText, loadProblem, LOADING_PROFILE, NAME_LEAD } from './model';
import { createNameForm } from './name-form';

const CHOICES: ReadonlyArray<[Visibility, string]> = [
  ['friends', 'Friends'],
  ['private', 'Only me'],
];

/** Settings › Profile: the display name, and who can visit. */
export function mountProfile(el: HTMLElement, deps: { shell: AccountShell; friends: Friends; reload(): void }): { render(state: FriendsState): void } {
  const { shell, friends } = deps;
  const avatar = createAvatar({ size: 56 });
  const saved = h('p.friends-note', { role: 'status' });
  const name = createNameForm({ friends, reload: deps.reload, submit: 'Save', busy: 'Saving…', saved: () => setText(saved, 'Saved.') });
  name.form.el.classList.add('friends-inline-form');
  name.field.input.addEventListener('input', () => setText(saved, ''));

  const note = h('p.friends-note', { role: 'status' });
  let asked: Visibility | null = null;
  const radios = CHOICES.map(([value, label]) => {
    const input = h('input', { type: 'radio', name: 'visibility', value, onchange: () => void choose(value) });
    return { value, input, el: h('label.friends-radio', {}, input, h('span', {}, label)) };
  });
  async function choose(value: Visibility): Promise<void> {
    asked = value;
    setText(note, '');
    const result = await friends.setVisibility(value);
    if (asked !== value) return; // a later choice is on its way
    asked = null;
    note.classList.toggle('is-wrong', result.kind !== 'ok');
    setText(note, result.kind === 'ok' ? 'Saved.' : failureText(result));
    render(friends.state());
  }

  const wait = h('p', { role: 'status' });
  const again = h('button.quiet.ink', { type: 'button', onclick: () => void friends.refresh() }, 'Try again');
  const waiting = h('div', {}, wait, again);
  const body = h(
    'div.friends-profile',
    {},
    avatar.el,
    h(
      'div',
      {},
      h('p.friends-lead', {}, NAME_LEAD),
      name.form.el,
      saved,
      h('fieldset.friends-visibility', {}, h('legend', {}, 'Who can visit my garden'), h('div.friends-radios', {}, ...radios.map((r) => r.el)), note),
    ),
  );
  el.replaceChildren(waiting, body);

  let filled: string | null = null;
  function render(state: FriendsState): void {
    const me = state.me;
    show(waiting, me === null);
    show(body, me !== null);
    if (me === null) {
      const failed = state.error !== null && !state.refreshing;
      setText(wait, failed ? loadProblem(state.error!).text : LOADING_PROFILE);
      show(again, failed);
      return;
    }
    const who = shell.user();
    avatar.set({ name: me.displayName ?? who.username, seed: who.accountId });
    // what the person is typing is never written over
    if (filled === null || (name.field.value === filled && filled !== me.displayName)) name.field.value = me.displayName ?? '';
    filled = me.displayName ?? '';
    if (asked === null) for (const r of radios) r.input.checked = r.value === me.visibility;
  }
  // Settings keeps the tab between openings: what was said or typed and not saved goes with the dialog
  document.addEventListener(
    'close',
    (e) => {
      if (!(e.target instanceof Node) || !e.target.contains(el)) return;
      setText(saved, '');
      setText(note, '');
      name.field.value = filled ?? '';
    },
    true,
  );
  render(friends.state());
  if (friends.state().phase === 'idle') void friends.refresh();
  return { render };
}
