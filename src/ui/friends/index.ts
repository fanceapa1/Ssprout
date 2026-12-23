import './friends.css';
import type { FriendsState } from '../../account/friends';
import type { AccountDeps, AccountShell } from '../account/shell';
import { createDialog } from '../kit';
import { createFriendsDialog, type FriendsUiDeps } from './dialog';
import { createInviteDialog } from './invite';
import { mountProfile, type ProfilePanel } from './profile';

/** Friends plug into the account shell here (docs/systems/friends.md › The dialogs). */
export function attachFriends(shell: AccountShell, deps: AccountDeps): void {
  const { friends, clock } = deps;
  const share = typeof navigator.share === 'function' ? (url: string) => navigator.share({ title: 'Study Sprout', url }) : null;
  const ui: FriendsUiDeps = { shell, friends, clock, copy: deps.copy, reload: deps.reload, share };
  const profiles: ProfilePanel[] = [];
  const mount = (el: HTMLElement): void => void profiles.push(mountProfile(el, { shell, friends, reload: deps.reload }));
  // until Settings exists (devlog 266): then this is `shell.openSettings('profile', opener)`
  const profile = createDialog(shell.host, { name: 'profile', title: 'Profile', width: 560 });
  mount(profile.body.appendChild(document.createElement('div')));
  const dialog = createFriendsDialog({ ...ui, editProfile: (opener) => profile.open(opener) });
  const invite = createInviteDialog(ui);

  const entry = shell.addMenuItem({
    id: 'friends',
    label: 'Friends',
    order: 30,
    get badge() {
      return friends.state().pending;
    },
    visible: () => shell.user().signedIn,
    run: (opener) => dialog.open(opener),
  });
  shell.addMenuItem({
    id: 'invite',
    label: 'Open friend invite',
    order: 3,
    badge: '!',
    visible: () => friends.state().invite,
    attention: () => friends.state().invite,
    run: (opener) => invite.open(opener),
  });
  shell.addSettingsTab({ id: 'profile', label: 'Profile', order: 10, mount });

  const render = (state: FriendsState): void => {
    if (state.loaded) shell.setDisplayName(state.me?.displayName ?? null);
    shell.setRequests(state.pending);
    entry.render();
    dialog.render(state);
    invite.render(state);
    for (const p of profiles) p.render(state);
    if (state.phase === 'signed-out') profile.close();
  };
  friends.subscribe(render);
  render(friends.state());
  if (friends.state().invite && !shell.busyStudying() && shell.host.ctx.openDialogs().length === 0) invite.open();
}
