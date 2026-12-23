import { describe, expect, it } from 'vitest';
import { checkDisplayName } from '../../../server/src/friends/names';
import { API_ERROR_CODES } from '../../account/wire';
import {
  alreadyDone,
  askFor,
  CANT_CONNECT,
  CANT_LOAD,
  dayText,
  daysAgo,
  dialogView,
  displayNameProblem,
  failureText,
  firstTab,
  inviteOver,
  inviteText,
  loadProblem,
  moreLabel,
  NAME_EMPTY,
  NAME_LONG,
  NAME_REFUSED,
  nameOf,
  nowFriends,
  sentText,
  sinceText,
  tooMany,
  UPDATED,
  visitDone,
  wantsText,
  WENT_WRONG,
} from './model';

const NOW = new Date(2026, 11, 23, 0, 30).getTime();
const iso = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString();
const err = (code: string, extra = {}) => ({ kind: 'error', status: 400, message: '<i>server</i>', code, ...extra }) as never;
const offline = { kind: 'unreachable', reason: 'network' } as const;

describe('display names', () => {
  it('refuses the empty and the long, as the server does', () => {
    for (const raw of ['', '  \n ']) {
      expect(displayNameProblem(raw)).toBe(NAME_EMPTY);
      expect(checkDisplayName(raw)).toMatchObject({ problem: 'empty' });
    }
    expect(displayNameProblem('x'.repeat(25))).toBe(NAME_LONG);
    expect(checkDisplayName('x'.repeat(25))).toMatchObject({ problem: 'long' });
  });

  it('never refuses a name the server takes', () => {
    for (const raw of ['Mika', '  Mika   Rose  ', 'x'.repeat(24), '花'.repeat(24), 'Zoë', `${'x'.repeat(12)}     ${'y'.repeat(11)}`]) {
      expect(checkDisplayName(raw).ok, raw).toBe(true);
      expect(displayNameProblem(raw), raw).toBeNull();
    }
  });

  it('reads a missing name as a gardener', () => {
    expect(nameOf(null)).toBe('A gardener');
    expect(wantsText(null)).toBe('A gardener wants to be friends');
    expect(nowFriends(null)).toBe('You and a gardener are now friends.');
    expect(moreLabel(null)).toBe('More options for a gardener');
    expect(visitDone(null)).toBe('Visit the garden');
  });
});

describe('what the dialog shows', () => {
  const someone = [{}] as never;
  it('opens on requests, then on add with no friends, else on friends', () => {
    expect(firstTab({ friends: someone, incoming: someone })).toBe('requests');
    expect(firstTab({ friends: [], incoming: [] })).toBe('add');
    expect(firstTab({ friends: someone, incoming: [] })).toBe('friends');
  });

  it('keeps the last lists through a refresh and a failed refresh', () => {
    const me = { displayName: 'Mika', friendCode: 'a-b-c-10', visibility: 'friends' } as const;
    expect(dialogView({ loaded: false, error: null, refreshing: false, me: null })).toBe('loading');
    expect(dialogView({ loaded: false, error: offline, refreshing: false, me: null })).toBe('failed');
    expect(dialogView({ loaded: false, error: offline, refreshing: true, me: null })).toBe('loading');
    expect(dialogView({ loaded: true, error: null, refreshing: true, me })).toBe('tabs');
    expect(dialogView({ loaded: true, error: offline, refreshing: false, me })).toBe('tabs');
    expect(dialogView({ loaded: true, error: null, refreshing: false, me: { ...me, displayName: null } })).toBe('name');
  });

  it('says what to do when the lists cannot be loaded', () => {
    expect(loadProblem(offline)).toEqual({ text: CANT_LOAD, action: 'retry' });
    expect(loadProblem({ kind: 'outdated', side: 'client', message: '' })).toEqual({ text: UPDATED, action: 'reload' });
    expect(loadProblem(err('unknown'))).toEqual({ text: WENT_WRONG, action: 'retry' });
  });
});

describe('failures', () => {
  it('has its own words for every code of the friends routes', () => {
    const routes = API_ERROR_CODES.slice(API_ERROR_CODES.indexOf('no_display_name'), API_ERROR_CODES.indexOf('too_many_requests'));
    const silent = routes.filter((code) => alreadyDone(err(code)));
    expect(silent).toEqual(['no_such_friend', 'no_such_block', 'no_such_invite']);
    for (const code of routes) if (!silent.includes(code) && code !== 'no_such_person') expect(failureText(err(code)), code).not.toBe(WENT_WRONG);
    expect(failureText(err('bad_display_name'))).toBe(NAME_REFUSED);
  });

  it("never shows the server's text", () => {
    for (const code of [...API_ERROR_CODES, 'unknown']) expect(failureText(err(code)), code).not.toContain('<i>');
    expect(failureText(offline)).toBe(CANT_CONNECT);
    expect(failureText({ kind: 'outdated', side: 'server', message: '' })).toBe(WENT_WRONG);
  });

  it('rounds the wait up', () => {
    expect(tooMany(null)).toBe('Too many attempts. Try again in a few minutes.');
    expect(tooMany(10)).toBe('Too many attempts. Try again in 1 minute.');
    expect(tooMany(181)).toBe('Too many attempts. Try again in 4 minutes.');
    expect(tooMany(3601)).toBe('Too many attempts. Try again in 2 hours.');
    expect(failureText(err('too_many_requests', { retryAfterSeconds: 61 }))).toBe(tooMany(61));
  });

  it('knows when an invite is over', () => {
    expect(['invite_gone', 'own_invite', 'already_friends'].every((c) => inviteOver(err(c)))).toBe(true);
    expect(inviteOver(err('friend_limit'))).toBe(false);
    expect(inviteOver(offline)).toBe(false);
  });
});

describe('rows', () => {
  it('writes days as calendar days, with the year when it is another', () => {
    expect(sinceText(iso(2026, 11, 3), NOW)).toBe('Friends since 3 December');
    expect(dayText(iso(2025, 11, 9), NOW)).toBe('9 December 2025');
    expect(daysAgo(iso(2026, 11, 23, 0), NOW)).toBe('today');
    expect(daysAgo(iso(2026, 11, 22, 23), NOW)).toBe('yesterday');
    expect(daysAgo(iso(2026, 11, 21), NOW)).toBe('2 days ago');
    expect(daysAgo(iso(2026, 9, 1), NOW)).toBe('1 October');
    expect(inviteText(iso(2026, 11, 30), NOW)).toBe('Expires 30 December · not used yet');
  });

  it('names a sent request by the code typed here, else not at all', () => {
    expect(sentText({ code: 'plum-wren-moss-73', sentAt: iso(2026, 11, 21) }, NOW)).toBe('plum-wren-moss-73 · 2 days ago');
    expect(sentText({ code: null, sentAt: iso(2026, 11, 23, 0) }, NOW)).toBe('Friend request · today');
  });

  it('asks before removing, blocking and reporting', () => {
    expect(askFor('remove', 'Mika')).toEqual({ text: "Remove Mika? You won't be able to visit each other. Mika won't be told.", yes: 'Remove' });
    expect(askFor('block', 'Mika')).toEqual({ text: "Block Mika? They'll be removed and can't send you requests. They won't be told.", yes: 'Block' });
    expect(askFor('report', 'Mika')).toEqual({ text: "Report this name? You'll stop seeing it, and we'll review it.", yes: 'Report' });
    expect(askFor('remove', null).text).toBe("Remove a gardener? You won't be able to visit each other. They won't be told.");
  });
});
