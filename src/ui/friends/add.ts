import type { FriendInvite, Friends, FriendsState } from '../../account/friends';
import { h, setText, show } from '../dom';
import { confirmRow, createField, createForm } from '../kit';
import type { Panel } from './lists';
import { CODE_EMPTY, COPY_FAILED, failureText, LINK_LEAD, NEW_CODE_ASK, nowFriends, REQUEST_SENT, UPDATED } from './model';

/** answers about the code itself, said at the field */
const AT_FIELD = ['no_such_code', 'own_code', 'already_friends', 'already_requested'];

export interface AddDeps {
  friends: Friends;
  copy(text: string): Promise<boolean>;
  reload(): void;
  /** null where the browser cannot share */
  share: ((url: string) => Promise<void>) | null;
}

export function createAddPanel({ friends, copy, reload, share }: AddDeps): Panel & { focus(): void } {
  // ── a friend's code ────────────────────────────────────────────────────────────────────────
  const sent = h('p.friends-said', { role: 'status' });
  const field = createField({ label: "Friend's code", name: 'code', autocomplete: 'off' });
  const form = createForm({
    name: 'friend-code',
    submit: 'Send request',
    busy: 'Sending…',
    fields: [field],
    async onSubmit() {
      setText(sent, '');
      const code = field.value.trim();
      if (code === '') return field.setError(CODE_EMPTY);
      const result = await friends.sendRequest(code);
      if (result.kind === 'ok') {
        field.value = '';
        setText(sent, result.value.status === 'friends' ? nowFriends(result.value.friend.displayName) : REQUEST_SENT);
        return;
      }
      const text = failureText(result);
      if (result.kind === 'error' && AT_FIELD.includes(result.code)) field.setError(text);
      else form.setError(text, text === UPDATED ? { label: 'Reload', run: reload } : undefined);
    },
  });
  form.foot.append(sent);
  field.input.addEventListener('input', () => setText(sent, ''));

  // ── my code ────────────────────────────────────────────────────────────────────────────────
  const code = h('output.friends-code', { 'data-ui': 'friend-code' });
  const codeNote = h('p.friends-note', { role: 'status' });
  const say = (el: HTMLElement, text: string, wrong = false): void => {
    el.classList.toggle('is-wrong', wrong);
    setText(el, text);
  };
  const copyCode = h('button.quiet.ink', { type: 'button', 'aria-label': 'Copy your code' }, 'Copy');
  copyCode.addEventListener('click', async () => {
    const copied = await copy(code.textContent ?? '');
    if (!copied) getSelection()?.selectAllChildren(code);
    say(codeNote, copied ? 'Copied' : COPY_FAILED, !copied);
  });
  const newCode = h('button.quiet.kit-link', { type: 'button' }, 'Get a new code');
  const codeAsk = h('div');
  newCode.addEventListener('click', () => {
    say(codeNote, '');
    codeAsk.replaceChildren(
      confirmRow({
        text: NEW_CODE_ASK,
        yes: 'Get new code',
        async onYes() {
          const result = await friends.newCode();
          if (result.kind === 'ok') say(codeNote, 'This is your new code.');
          else say(codeNote, failureText(result), true);
        },
      }),
    );
  });

  // ── an invite link ─────────────────────────────────────────────────────────────────────────
  let link: FriendInvite | null = null;
  let making = false;
  const url = h('input.kit-input.friends-url', { type: 'text', readonly: true, 'aria-label': 'Invite link', 'data-ui': 'invite-link', onfocus: () => url.select() });
  const linkNote = h('p.friends-note', { role: 'status' });
  const make = h('button.quiet.ink', { type: 'button', onclick: () => void create(make) }, 'Create invite link');
  const again = h('button.quiet.kit-link', { type: 'button', onclick: () => void create(again) }, 'Create another link');
  const copyLink = h('button.quiet.ink', { type: 'button', 'aria-label': 'Copy the invite link' }, 'Copy');
  copyLink.addEventListener('click', async () => {
    const copied = await copy(url.value);
    if (!copied) url.focus();
    say(linkNote, copied ? 'Copied' : COPY_FAILED, !copied);
  });
  const shareLink = share && h('button.quiet.ink', { type: 'button', 'aria-label': 'Share the invite link', onclick: () => void share(url.value).catch(() => undefined) }, 'Share');
  const linkBox = h('div.friends-link', { hidden: true }, url, h('div.kit-actions', {}, copyLink, shareLink || null, again));

  async function create(button: HTMLButtonElement): Promise<void> {
    if (making) return;
    making = true;
    const label = button.textContent ?? '';
    say(linkNote, '');
    setText(button, 'Creating link…');
    button.setAttribute('aria-disabled', 'true');
    const result = await friends.createInvite();
    making = false;
    setText(button, label);
    button.removeAttribute('aria-disabled');
    if (result.kind !== 'ok') return say(linkNote, failureText(result), true);
    link = result.value;
    url.value = link.url;
    drawLink();
    say(linkNote, 'Your link is ready.');
    copyLink.focus({ preventScroll: true });
  }
  function drawLink(): void {
    show(linkBox, link !== null);
    show(make, link === null);
  }

  return {
    el: h(
      'div.friends-panel',
      {},
      form.el,
      h('section.friends-part', {}, h('h3', {}, 'Your code'), h('div.friends-mine', {}, code, copyCode, newCode), codeNote, codeAsk),
      h('section.friends-part', {}, h('p', {}, LINK_LEAD), linkNote, make, linkBox),
    ),
    render(state: FriendsState) {
      setText(code, state.me?.friendCode ?? '');
      // used, deleted or expired: a link that no longer works is not offered
      if (link && !state.refreshing && !state.invites.some((i) => i.id === link!.id)) {
        link = null;
        say(linkNote, '');
        drawLink();
      }
    },
    reset() {
      field.value = '';
      form.setError(null);
      setText(sent, '');
      say(codeNote, '');
      say(linkNote, '');
      codeAsk.replaceChildren();
    },
    focus: () => field.input.focus({ preventScroll: true }),
  };
}
