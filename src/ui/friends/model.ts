import { APP_NAME } from '../../core/app-name';
import type { ApiFailure } from '../../account/api';
import type { FriendsState, OutgoingRequest } from '../../account/friends';

/**
 * The words and rules of the Friends dialog, the invite dialog and the Profile tab
 * (docs/research/accounts-ux.md §8). Pure: no DOM, no clock of its own.
 */

export type FriendsTab = 'friends' | 'requests' | 'add';

export const NAME_MAX = 24;
export const NAME_TITLE = 'Choose a display name';
export const NAME_LEAD = 'Friends will see this name. Your username stays private.';
export const NAME_HINT = 'Up to 24 letters, numbers and spaces.';
export const NAME_EMPTY = 'Enter a display name.';
export const NAME_LONG = `Use ${NAME_MAX} characters or fewer.`;
export const NAME_REFUSED = "That name can't be used. Try letters, numbers and spaces.";

export const LOADING = 'Loading friends…';
export const LOADING_PROFILE = 'Loading your profile…';
export const CANT_LOAD = "Can't load your friends. Check your internet connection.";
/** a failed refresh above lists that are here */
export const CANT_REFRESH = "Can't update this list. Check your internet connection.";
export const NO_FRIENDS = 'No friends yet. Share your code or send an invite link.';
export const NO_REQUESTS = 'No requests.';
export const CODE_EMPTY = "Enter your friend's code.";
export const REQUEST_SENT = 'Request sent.';
export const NEW_CODE_ASK = 'Your current code will stop working.';
export const LINK_LEAD = 'Or send a link anyone can use once, for 7 days.';
export const COPY_FAILED = "Couldn't copy. Select the text and copy it yourself.";

export const CANT_CONNECT = "Can't connect. Check your internet connection and try again.";
export const WENT_WRONG = 'Something went wrong. Please try again.';
export const UPDATED = `${APP_NAME} has been updated. Reload the page to continue.`;

export const INVITE_GUEST = 'A friend invited you. Sign up or log in to accept.';
export const INVITE_ASK = "Accept this invite? You'll be friends and can visit each other's gardens. Only accept invites from people you know.";

/** A reset or reported name is null. */
export const nameOf = (displayName: string | null): string => displayName ?? 'A gardener';
/** The same inside a sentence that does not start with it. */
const inside = (displayName: string | null): string => displayName ?? 'a gardener';

/** The quick rules; scripts and unkind words are the server's to refuse (`bad_display_name`). */
export function displayNameProblem(raw: string): string | null {
  const name = raw.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  if (name === '') return NAME_EMPTY;
  return [...name].length > NAME_MAX ? NAME_LONG : null;
}

/** The tab the dialog opens on, once the lists are here. */
export function firstTab(state: Pick<FriendsState, 'friends' | 'incoming'>): FriendsTab {
  if (state.incoming.length > 0) return 'requests';
  return state.friends.length === 0 ? 'add' : 'friends';
}

export type DialogView = 'loading' | 'failed' | 'name' | 'tabs';

/** What fills the dialog: a refresh or a failed refresh keeps the last lists. */
export function dialogView(state: Pick<FriendsState, 'loaded' | 'error' | 'refreshing' | 'me'>): DialogView {
  if (!state.loaded) return state.error !== null && !state.refreshing ? 'failed' : 'loading';
  return state.me?.displayName == null ? 'name' : 'tabs';
}

export interface Problem {
  text: string;
  /** what the button beside it does; none: the person presses the same button again */
  action: 'retry' | 'reload' | null;
}

export function loadProblem(error: ApiFailure, shown = false): Problem {
  if (error.kind === 'unreachable') return { text: shown ? CANT_REFRESH : CANT_LOAD, action: 'retry' };
  if (error.kind === 'outdated' && error.side === 'client') return { text: UPDATED, action: 'reload' };
  return { text: failureText(error), action: 'retry' };
}

const CODES: Readonly<Record<string, string>> = {
  bad_display_name: NAME_REFUSED,
  no_such_code: 'No one has that code. Check it and try again.',
  own_code: "That's your own code.",
  already_friends: "You're already friends.",
  already_requested: "You've already sent a request.",
  friend_limit: 'You or they have reached the limit of 50 friends.',
  request_limit: 'You have 20 requests waiting. Cancel one first.',
  invite_limit: 'You have 10 unused links. Delete one first.',
  no_such_request: 'That request is no longer there.',
  invite_gone: 'This link has expired or was already used. Ask your friend for a new one.',
  own_invite: 'This is your own link. Send it to a friend.',
  no_display_name: 'Choose a display name first.',
};

/** Why an action did not work. Branches on the code; the server's own text is never shown. */
export function failureText(result: ApiFailure): string {
  if (result.kind === 'unreachable') return CANT_CONNECT;
  if (result.kind === 'outdated') return result.side === 'client' ? UPDATED : WENT_WRONG;
  if (result.code === 'too_many_requests') return tooMany('retryAfterSeconds' in result ? result.retryAfterSeconds : null);
  return CODES[result.code] ?? WENT_WRONG;
}

export function tooMany(seconds: number | null): string {
  if (seconds === null) return 'Too many attempts. Try again in a few minutes.';
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
  const hours = Math.ceil(minutes / 60);
  return `Too many attempts. Try again in ${hours} hour${hours === 1 ? '' : 's'}.`;
}

/** The thing was already undone (another tab or device): the list is right, nothing to report. */
export const alreadyDone = (result: ApiFailure): boolean =>
  result.kind === 'error' && ['no_such_friend', 'no_such_block', 'no_such_invite'].includes(result.code);

/** An invite these answers end can never work: no *Accept* any more. */
export const inviteOver = (result: ApiFailure): boolean =>
  result.kind === 'error' && ['invite_gone', 'own_invite', 'already_friends'].includes(result.code);

// ── rows ────────────────────────────────────────────────────────────────────────────────────

const DAY = 24 * 60 * 60_000;
const midnight = (ms: number): number => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

/** "3 December", with the year when it is another one. */
export function dayText(iso: string, now: number): string {
  const at = new Date(iso);
  const other = at.getFullYear() !== new Date(now).getFullYear();
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(other ? { year: 'numeric' } : {}) });
}

/** "today", "yesterday", "2 days ago", "3 December": calendar days, not 24-hour steps. */
export function daysAgo(iso: string, now: number): string {
  const days = Math.round((midnight(now) - midnight(Date.parse(iso))) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return days < 30 ? `${days} days ago` : dayText(iso, now);
}

export const sinceText = (iso: string, now: number): string => `Friends since ${dayText(iso, now)}`;
export const wantsText = (displayName: string | null): string => `${nameOf(displayName)} wants to be friends`;
export const sentText = (r: Pick<OutgoingRequest, 'code' | 'sentAt'>, now: number): string => `${r.code ?? 'Friend request'} · ${daysAgo(r.sentAt, now)}`;
export const inviteText = (expiresAt: string, now: number): string => `Expires ${dayText(expiresAt, now)} · not used yet`;
export const blockedTitle = (n: number): string => `Blocked people (${n})`;
export const nowFriends = (displayName: string | null): string => `You and ${inside(displayName)} are now friends.`;
export const seenAsText = (displayName: string | null): string => `Friends see you as ${nameOf(displayName)}.`;
export const moreLabel = (displayName: string | null): string => `More options for ${inside(displayName)}`;
export const visitDone = (displayName: string | null): string => (displayName === null ? 'Visit the garden' : `Visit ${displayName}'s garden`);

export type FriendAction = 'remove' | 'block' | 'report';
export interface Ask {
  text: string;
  yes: string;
}
/** Asked in the row before anything is sent; *Cancel* has the focus. */
export function askFor(action: FriendAction, displayName: string | null): Ask {
  const who = inside(displayName);
  const They = displayName ?? 'They';
  if (action === 'remove') return { text: `Remove ${who}? You won't be able to visit each other. ${They} won't be told.`, yes: 'Remove' };
  if (action === 'block') return { text: `Block ${who}? They'll be removed and can't send you requests. They won't be told.`, yes: 'Block' };
  return { text: "Report this name? You'll stop seeing it, and we'll review it.", yes: 'Report' };
}
