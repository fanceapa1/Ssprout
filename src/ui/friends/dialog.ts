import type { Friends, FriendsState } from '../../account/friends';
import type { Clock } from '../../core/clock';
import type { AccountShell } from '../account/shell';
import { h, setText, show } from '../dom';
import { createDialog, createTabs } from '../kit';
import { createAddPanel } from './add';
import { createGate } from './gate';
import { createFriendsPanel, createRequestsPanel } from './lists';
import { firstTab, loadProblem, NAME_TITLE, seenAsText, type DialogView } from './model';

export interface FriendsUiDeps {
  shell: AccountShell;
  friends: Friends;
  clock: Clock;
  copy(text: string): Promise<boolean>;
  reload(): void;
  share: ((url: string) => Promise<void>) | null;
}

export interface FriendsDialog {
  open(opener?: HTMLElement | null): void;
  render(state: FriendsState): void;
}

/** The Friends dialog (docs/research/accounts-ux.md §8): friends, requests, and adding someone. */
export function createFriendsDialog(deps: FriendsUiDeps & { editProfile(opener: HTMLElement): void }): FriendsDialog {
  const { shell, friends } = deps;
  const dialog = createDialog(shell.host, { name: 'friends', title: 'Friends', width: 620 });
  let view: DialogView | null = null;
  /** the lists at opening may be old: the tab is chosen again when the fresh ones land, unless the person got there first */
  let choosing = false;

  const lost = (): void => tabs.el.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  const panelDeps = { shell, friends, clock: deps.clock, lost };
  const add = createAddPanel(deps);
  const people = createFriendsPanel({
    ...panelDeps,
    close: () => dialog.close(),
    add: () => {
      tabs.show('add');
      add.focus();
    },
  });
  const requests = createRequestsPanel(panelDeps);
  const panels = { friends: people, requests, add };
  const tabs = createTabs({
    label: 'Friends',
    tabs: [
      { id: 'friends', label: 'Friends', panel: people.el },
      { id: 'requests', label: 'Requests', panel: requests.el },
      { id: 'add', label: 'Add friend', panel: add.el },
    ],
  });

  const gate = createGate({ friends, reload: deps.reload, named: () => dialog.focusFirst() });
  const staleText = h('p');
  const staleAct = h('button.quiet.kit-link', { type: 'button' });
  let act: () => void = () => undefined;
  staleAct.addEventListener('click', () => act());
  const stale = h('div.friends-stale', { role: 'status', hidden: true }, staleText, staleAct);
  const seenAs = h('span');
  const edit = h('button.quiet.kit-link', { type: 'button', onclick: () => deps.editProfile(edit) }, 'Edit profile');
  const main = h('div', {}, stale, tabs.el, h('p.friends-me', {}, seenAs, ' ', edit));
  dialog.body.append(gate.el, main);
  for (const event of ['pointerdown', 'keydown'] as const) dialog.el.addEventListener(event, () => (choosing = false), true);

  function render(state: FriendsState): void {
    if (!dialog.isOpen()) return;
    if (state.phase === 'signed-out') return dialog.close();
    const next = gate.render(state);
    const arrived = next !== view;
    const wasLoading = view === 'loading';
    const wasInPanel = tabs.el.contains(document.activeElement);
    view = next;
    show(gate.el, next !== 'tabs');
    show(main, next === 'tabs');
    dialog.setTitle(next === 'name' ? NAME_TITLE : 'Friends');
    if (next === 'tabs') {
      for (const panel of Object.values(panels)) panel.render(state);
      setText(seenAs, seenAsText(state.me?.displayName ?? null));
      tabs.setCount('friends', state.friends.length);
      tabs.setCount('requests', state.incoming.length);
      const problem = state.error && !state.refreshing ? loadProblem(state.error, true) : null;
      show(stale, problem !== null);
      if (problem) {
        setText(staleText, problem.text);
        setText(staleAct, problem.action === 'reload' ? 'Reload' : 'Try again');
        act = problem.action === 'reload' ? deps.reload : () => void friends.refresh();
      }
      if (arrived || choosing) {
        const moved = tabs.current() !== firstTab(state);
        tabs.show(firstTab(state));
        if (moved && !arrived && wasInPanel) dialog.focusFirst();
      }
      if (!state.refreshing) choosing = false;
    }
    // the parts that were waited for arrive under the title, which still has the focus
    if (arrived && wasLoading && !dialog.body.contains(document.activeElement)) dialog.focusFirst();
  }

  return {
    open(opener) {
      view = null;
      choosing = true;
      for (const panel of Object.values(panels)) panel.reset();
      gate.name.field.value = '';
      void friends.refresh();
      dialog.open(opener);
      render(friends.state());
      dialog.focusFirst();
    },
    render,
  };
}
