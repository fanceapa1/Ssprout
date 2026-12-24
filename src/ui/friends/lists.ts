import type { Friends, FriendsState, ListedFriend, OutgoingRequest } from '../../account/friends';
import type { BlockedPerson, IncomingRequest, Invite } from '../../account/wire';
import type { Clock } from '../../core/clock';
import type { AccountShell } from '../account/shell';
import { h, setText, show } from '../dom';
import { confirmRow, type MenuItem } from '../kit';
import { askFor, blockedTitle, inviteText, NO_FRIENDS, NO_REQUESTS, nameOf, nowFriends, sentText, sinceText, wantsText, type FriendAction } from './model';
import { createRow, hushRows, keyedRows, moreButton, type Row, type RowParts } from './rows';

export interface PanelDeps {
  shell: AccountShell;
  friends: Friends;
  clock: Clock;
  /** the focus has nowhere to go in the list */
  lost(): void;
}

export interface Panel {
  readonly el: HTMLElement;
  render(state: FriendsState): void;
  /** clears what the last visit to the dialog said */
  reset(): void;
}

const said = () => h('p.friends-said', { role: 'status' });

/** *Block* and *Report name*, and *Remove friend* for a friend: each asks in the row first. */
function personMenu(deps: PanelDeps, row: RowParts, who: () => { accountId: string; displayName: string | null }, friend: boolean, tell: (text: string) => void): MenuItem[] {
  const { friends } = deps;
  const ask = (action: FriendAction): void => {
    const { accountId, displayName } = who();
    row.below.querySelector('.kit-confirm')?.remove();
    row.say('');
    row.below.append(
      confirmRow({
        ...askFor(action, displayName),
        danger: action !== 'report',
        onYes: () => {
          if (action === 'remove') return row.run(() => friends.remove(accountId), () => tell(`${nameOf(displayName)} was removed.`));
          if (action === 'block') return row.run(() => friends.block(accountId), () => tell(`${nameOf(displayName)} was blocked.`));
          return row.run(() => friends.report(accountId), () => row.say("Thank you. We'll review it."));
        },
      }),
    );
  };
  return [
    ...(friend ? [{ id: 'remove', label: 'Remove friend', run: () => ask('remove') }] : []),
    { id: 'block', label: 'Block', run: () => ask('block') },
    { id: 'report', label: 'Report name', run: () => ask('report') },
  ];
}

export function createFriendsPanel(deps: PanelDeps & { add(): void; close(): void }): Panel {
  const { friends, shell, clock } = deps;
  const status = said();
  const tell = (text: string): void => setText(status, text);
  const empty = h('div.friends-empty', {}, h('p', {}, NO_FRIENDS), h('button.quiet.ink', { type: 'button', onclick: () => deps.add() }, 'Add friend'));
  const list = h('ul.friends-list', { 'aria-label': 'Friends' });
  const blockedList = h('ul.friends-list', { 'aria-label': 'Blocked people' });
  const summary = h('summary');
  const blocked = h('details.friends-blocked', {}, summary, blockedList);

  const friendRow = (first: ListedFriend): Row<ListedFriend> => {
    let friend = first;
    const row = createRow('data-friend-id', first.id);
    const visit = h('button.quiet.ink', { type: 'button' }, 'Visit');
    let loading = false;
    const label = (): void => {
      setText(visit, loading ? 'Loading…' : 'Visit');
      visit.setAttribute('aria-label', `${loading ? 'Loading' : 'Visit'} ${nameOf(friend.displayName)}`);
      if (loading) visit.setAttribute('aria-disabled', 'true');
      else visit.removeAttribute('aria-disabled');
    };
    visit.addEventListener('click', () => {
      const handler = shell.visit.current();
      if (!handler || loading) return;
      loading = true;
      row.say('');
      label();
      void handler.visit({ id: friend.id, displayName: friend.displayName }).then((r) => {
        loading = false;
        label();
        if (r.ok) deps.close();
        else row.say(r.text, true);
      });
    });
    const more = moreButton(
      () => friend.displayName,
      () => personMenu(deps, row, () => ({ accountId: friend.id, displayName: friend.displayName }), true, tell),
    );
    row.actions.append(visit, more.el);
    return {
      el: row.el,
      busy: row.busy,
      update(next) {
        friend = next;
        row.set(nameOf(next.displayName), sinceText(next.since, clock.now()), { name: next.displayName, seed: next.id });
        show(visit, shell.visit.current() !== null);
        label();
        more.render();
      },
    };
  };

  const blockedRow = (first: BlockedPerson): Row<BlockedPerson> => {
    let person = first;
    const row = createRow('data-blocked-id', first.id);
    const unblock = h('button.quiet.ink', { type: 'button', onclick: () => void row.run(() => friends.unblock(person.id), () => tell(`${nameOf(person.displayName)} was unblocked.`)) }, 'Unblock');
    row.actions.append(unblock);
    return {
      el: row.el,
      busy: row.busy,
      update(next) {
        person = next;
        row.set(nameOf(next.displayName), '');
        unblock.setAttribute('aria-label', `Unblock ${nameOf(next.displayName)}`);
      },
    };
  };

  const fill = keyedRows(list, friendRow, deps.lost);
  const fillBlocked = keyedRows(blockedList, blockedRow, deps.lost);
  return {
    el: h('div.friends-panel', {}, status, empty, list, blocked),
    render(state) {
      fill(state.friends);
      fillBlocked(state.blocked);
      show(empty, state.friends.length === 0);
      show(list, state.friends.length > 0);
      show(blocked, state.blocked.length > 0);
      setText(summary, blockedTitle(state.blocked.length));
    },
    reset() {
      tell('');
      hushRows(list);
      hushRows(blockedList);
    },
  };
}

export function createRequestsPanel(deps: PanelDeps): Panel {
  const { friends, clock } = deps;
  const status = said();
  const tell = (text: string): void => setText(status, text);
  const empty = h('p.friends-empty', {}, NO_REQUESTS);
  const part = (title: string) => {
    const list = h('ul.friends-list', { 'aria-label': title });
    return { list, el: h('section.friends-part', {}, h('h3', {}, title), list) };
  };
  const received = part('Received');
  const sent = part('Sent');
  const links = part('Invite links');

  const receivedRow = (first: IncomingRequest): Row<IncomingRequest> => {
    let request = first;
    const row = createRow('data-request-id', first.id);
    const who = (): string => nameOf(request.displayName);
    const accept = h(
      'button.quiet.ink',
      { type: 'button', onclick: () => void row.run(() => friends.accept(request.id), (v) => tell(nowFriends(v ? v.friend.displayName : request.displayName))) },
      'Accept',
    );
    const decline = h('button.quiet', { type: 'button', onclick: () => void row.run(() => friends.decline(request.id), () => tell('Request declined.')) }, 'Decline');
    const more = moreButton(
      () => request.displayName,
      () => personMenu(deps, row, () => ({ accountId: request.accountId, displayName: request.displayName }), false, tell),
    );
    row.actions.append(accept, decline, more.el);
    return {
      el: row.el,
      busy: row.busy,
      update(next) {
        request = next;
        row.set(wantsText(next.displayName), '', { name: next.displayName, seed: next.accountId });
        accept.setAttribute('aria-label', `Accept ${who()}`);
        decline.setAttribute('aria-label', `Decline ${who()}`);
        more.render();
      },
    };
  };

  const sentRow = (first: OutgoingRequest): Row<OutgoingRequest> => {
    const row = createRow('data-request-id', first.id);
    const cancel = h('button.quiet', { type: 'button', onclick: () => void row.run(() => friends.withdraw(first.id), () => tell('Request cancelled.')) }, 'Cancel');
    row.actions.append(cancel);
    return {
      el: row.el,
      busy: row.busy,
      update(next) {
        row.set(sentText(next, clock.now()), '');
        cancel.setAttribute('aria-label', `Cancel the request to ${next.code ?? 'a friend'}`);
      },
    };
  };

  const linkRow = (first: Invite): Row<Invite> => {
    const row = createRow('data-invite-id', first.id);
    const remove = h('button.quiet', { type: 'button', onclick: () => void row.run(() => friends.withdrawInvite(first.id), () => tell('Invite link deleted.')) }, 'Delete');
    row.actions.append(remove);
    return {
      el: row.el,
      busy: row.busy,
      update(next) {
        const text = inviteText(next.expiresAt, clock.now());
        row.set(text, '');
        remove.setAttribute('aria-label', `Delete the invite link. ${text}`);
      },
    };
  };

  const fillReceived = keyedRows(received.list, receivedRow, deps.lost);
  const fillSent = keyedRows(sent.list, sentRow, deps.lost);
  const fillLinks = keyedRows(links.list, linkRow, deps.lost);
  return {
    el: h('div.friends-panel', {}, status, empty, received.el, sent.el, links.el),
    render(state) {
      fillReceived(state.incoming);
      fillSent(state.outgoing);
      fillLinks(state.invites);
      show(received.el, state.incoming.length > 0);
      show(sent.el, state.outgoing.length > 0);
      show(links.el, state.invites.length > 0);
      show(empty, state.incoming.length + state.outgoing.length + state.invites.length === 0);
    },
    reset() {
      tell('');
      for (const { list } of [received, sent, links]) hushRows(list);
    },
  };
}
