import type { FriendsState } from '../../account/friends';
import type { Friend } from '../../account/wire';
import { h, setText, show } from '../dom';
import { createDialog } from '../kit';
import type { FriendsUiDeps } from './dialog';
import { createGate } from './gate';
import { failureText, INVITE_ASK, INVITE_GUEST, inviteOver, NAME_TITLE, nowFriends, UPDATED, visitDone } from './model';

export interface InviteDialog {
  open(opener?: HTMLElement | null): void;
  render(state: FriendsState): void;
}

const TITLE = 'Friend invite';

/** An opened invite link: sign up or log in, a display name, then *Accept* (accounts-ux.md §8). */
export function createInviteDialog(deps: FriendsUiDeps): InviteDialog {
  const { shell, friends } = deps;
  const dialog = createDialog(shell.host, { name: 'friend-invite', title: TITLE });
  /** set once the invite is used up: by us, or by an answer that ends it */
  let outcome: { friend: Friend } | { text: string } | null = null;
  let busy = false;
  let shown = '';

  const auth = (mode: 'sign-up' | 'log-in'): void => {
    dialog.close();
    shell.openAuth(mode, { then: () => void (friends.state().invite && open()) });
  };
  const guest = h(
    'div',
    {},
    h('p', {}, INVITE_GUEST),
    h(
      'div.kit-actions',
      {},
      h('button.btn.btn-main', { type: 'button', onclick: () => auth('sign-up') }, 'Sign up'),
      h('button.btn', { type: 'button', onclick: () => auth('log-in') }, 'Log in'),
    ),
  );

  const gate = createGate({ friends, reload: deps.reload, named: () => dialog.focusFirst() });

  const wrong = h('p.kit-form-error', { role: 'alert' });
  const accept = h('button.btn.btn-main', { type: 'button', onclick: () => void redeem() }, 'Accept');
  const later = h(
    'button.btn',
    {
      type: 'button',
      onclick: () => {
        if (busy) return;
        friends.dismissInvite();
        dialog.close();
      },
    },
    'Not now',
  );
  const ask = h('div', {}, h('p', {}, INVITE_ASK), wrong, h('div.kit-actions', {}, accept, later));

  const result = h('p', { role: 'status', tabindex: -1 });
  const visitError = h('p.kit-form-error', { role: 'alert' });
  const visit = h('button.btn.btn-main', { type: 'button', onclick: () => void goVisit() });
  const done = h('button.btn', { type: 'button', onclick: () => dialog.close() }, 'Done');
  const over = h('div', {}, result, visitError, h('div.kit-actions', {}, visit, done));
  dialog.body.append(guest, gate.el, ask, over);

  const setBusy = (button: HTMLElement, on: boolean, label: string): void => {
    busy = on;
    setText(button, label);
    if (on) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  };

  async function redeem(): Promise<void> {
    if (busy) return;
    setText(wrong, '');
    setBusy(accept, true, 'Accepting…');
    const answer = await friends.redeemInvite();
    setBusy(accept, false, 'Accept');
    if (answer === null) outcome = { text: 'This invite is no longer waiting. Open the link again.' };
    else if (answer.kind === 'ok') outcome = { friend: answer.value.friend };
    else if (inviteOver(answer)) outcome = { text: failureText(answer) };
    else {
      const text = failureText(answer);
      wrong.replaceChildren(text, ...(text === UPDATED ? [' ', h('button.btn.btn-text', { type: 'button', onclick: () => deps.reload() }, 'Reload')] : []));
    }
    render(friends.state());
  }

  async function goVisit(): Promise<void> {
    const handler = shell.visit.current();
    if (busy || !handler || !outcome || !('friend' in outcome)) return;
    const { id, displayName } = outcome.friend;
    setText(visitError, '');
    setBusy(visit, true, 'Loading…');
    const answer = await handler.visit({ id, displayName });
    setBusy(visit, false, visitDone(displayName));
    if (answer.ok) dialog.close();
    else setText(visitError, answer.text);
  }

  function render(state: FriendsState): void {
    if (!dialog.isOpen() || busy) return;
    let view: string;
    if (outcome) view = 'over';
    else if (state.phase === 'signed-out') view = 'guest';
    else if (!state.invite) return dialog.close(); // used or let go elsewhere
    else view = gate.render(state);
    show(guest, view === 'guest');
    show(gate.el, view === 'loading' || view === 'failed' || view === 'name');
    show(ask, view === 'tabs');
    show(over, view === 'over');
    dialog.setTitle(view === 'name' ? NAME_TITLE : TITLE);
    if (outcome) {
      const friend = 'friend' in outcome ? outcome.friend : null;
      setText(result, 'friend' in outcome ? nowFriends(outcome.friend.displayName) : outcome.text);
      show(visit, friend !== null && shell.visit.current() !== null);
      if (friend) setText(visit, visitDone(friend.displayName));
    }
    if (view === shown) return;
    shown = view;
    if (view === 'over') result.focus({ preventScroll: true });
    else if (!dialog.body.contains(document.activeElement)) dialog.focusFirst();
  }

  function open(opener?: HTMLElement | null): void {
    if (dialog.isOpen()) return;
    outcome = null;
    shown = '';
    setText(wrong, '');
    setText(visitError, '');
    gate.name.field.value = '';
    void friends.refresh();
    dialog.open(opener);
    render(friends.state());
    dialog.focusFirst();
  }

  return { open, render };
}
