/** Invite links (`?friend=<token>`). The token is kept in memory only (docs/research/accounts-ux.md §8). */
export const INVITE_PARAM = 'friend';
const TOKEN_MAX = 200;

/** Takes the token out of the address bar (and this history entry); other parameters stay as typed. */
export function takeInviteParam(
  location: { pathname: string; search: string; hash: string },
  history: Pick<History, 'replaceState' | 'state'>,
): string | null {
  const token = new URLSearchParams(location.search).get(INVITE_PARAM);
  if (token === null) return null;
  const rest = location.search
    .slice(1)
    .split('&')
    .filter((part) => part !== '' && !new URLSearchParams(part).has(INVITE_PARAM))
    .join('&');
  history.replaceState(history.state, '', `${location.pathname}${rest === '' ? '' : `?${rest}`}${location.hash}`);
  return token === '' || token.length > TOKEN_MAX ? null : token;
}

export function inviteLink(location: { origin: string; pathname: string }, token: string, released: boolean): string {
  return `${location.origin}${location.pathname}?${released ? '' : 'accounts&'}${INVITE_PARAM}=${encodeURIComponent(token)}`;
}
