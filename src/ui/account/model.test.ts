import { describe, expect, it } from 'vitest';
import { checkName } from '../../../server/src/auth/names';
import { normalisePassword, passwordProblem as serverPasswordProblem } from '../../../server/src/auth/passwords';
import type { ApiFailure } from '../../account/api';
import { API_ERROR_CODES } from '../../account/wire';
import type { MergeNote } from '../../core/merge';
import { createRng } from '../../core/rng';
import { createDefaultState, type GardenState } from '../../core/state';
import {
  ago,
  CODE_EMPTY,
  codeFileText,
  codeWords,
  deviceLabel,
  devicesOut,
  failureText,
  hasProgress,
  meetCopy,
  meetRows,
  NAME_TEXT,
  nameProblem,
  noteLines,
  PASSWORD_TEXT,
  passwordProblem,
  resultText,
  seenText,
  shortMinutes,
  tooMany,
  WEAK_COMMON,
  type Action,
} from './model';

/**
 * The account dialogs' words and rules (ADR 0425). The rules are checked against the real server's
 * validators, so a hint shown before sending never disagrees with the answer after it.
 */

const NAMES = [
  '', ' ', 'ab', 'abc', 'a.b', 'a..b', '.ab', 'ab.', 'a-b_c', '123', '12a', 'A'.repeat(32), 'a'.repeat(33), 'Mika', ' mika ',
  'mika reads', 'mika!', 'ｍｉｋａ', 'émile', 'admin', 'admin2', 'support-desk', 'studysprout_fan', 'garden', 'g.a.r.d.e.n', 'tea.pot',
  'x_', 'x__y', 'a-', '-a', 'm1', 'zz9', '日本',
];
const PASSWORDS = [
  '', 'short', 'seven77', 'eight888', 'password', 'password1', 'Password!!', 'qwertyuiop', 'aaaaaaaa', 'abcdefgh', 'lantern pond willow',
  'mika1234', 'mikamika', 'mikareads', 'mika.reads99', 'x'.repeat(128), 'x'.repeat(129), 'ｌａｎｔｅｒｎ ｐｏｎｄ', 'correct horse battery',
  'garden2024', 'sunshine!!', 'moss wren plum', '12345678', '87654321',
];

const randomText = (rng: ReturnType<typeof createRng>, alphabet: string, max: number): string =>
  Array.from({ length: Math.floor(rng.next() * max) }, () => alphabet[Math.floor(rng.next() * alphabet.length)]).join('');

describe('the hints match the server', () => {
  it('a name the form accepts is one the server accepts, unless reserved; one it refuses, the server refuses', () => {
    const rng = createRng(11);
    const cases = [...NAMES, ...Array.from({ length: 2000 }, () => randomText(rng, 'abz019._- AÉ', 14))];
    for (const raw of cases) {
      const server = checkName(raw);
      const local = nameProblem(raw);
      if (local === null) expect(server.ok || server.reason === 'reserved', raw).toBe(true);
      else expect(server.ok, raw).toBe(false);
      if (!server.ok && server.reason === 'shape') expect(local, raw).not.toBeNull();
    }
  });

  it('a password the form refuses, the server refuses; one it lets through is refused only as too common', () => {
    const rng = createRng(12);
    const names = ['mika', 'mika.reads', 'tea-pot', undefined];
    const cases = [...PASSWORDS, ...Array.from({ length: 2000 }, () => randomText(rng, 'abmikq12 ._-!', 16))];
    for (const raw of cases) {
      for (const name of names) {
        const canonical = name === undefined ? undefined : (checkName(name) as { name: string }).name;
        const server = serverPasswordProblem(normalisePassword(raw), canonical);
        const local = passwordProblem(raw, name);
        if (local === null) expect(server === null || server === 'common', `${raw} / ${name}`).toBe(true);
        else if (local !== 'empty') expect(server, `${raw} / ${name}`).not.toBeNull();
        if (server === 'short' || server === 'long') expect(local, raw).toBe(raw === '' ? 'empty' : server);
      }
    }
  });
});

const ACTIONS: Action[] = ['sign-up', 'log-in', 'reset', 'password', 'new-code', 'delete', 'other'];
/** old names and words a person need not know (docs/research/accounts-ux.md §2) */
const JARGON = /\b(token|server|invalid|request|sign in|signed in|sign out|garden key|sign-in name)\b/i;

function failures(): ApiFailure[] {
  const codes = [...API_ERROR_CODES.filter((c) => c !== 'client_outdated' && c !== 'server_outdated' && c !== 'internal'), 'unknown'] as const;
  return [
    ...codes.map((code) => {
      const base = { kind: 'error' as const, status: 400, message: '<b>server words</b>' };
      if (code === 'precondition_failed') return { ...base, code, current: null };
      if (code === 'invalid') return { ...base, code, path: '/x' };
      if (code === 'too_many_requests') return { ...base, code, retryAfterSeconds: 60 };
      return { ...base, code };
    }),
    { kind: 'outdated', side: 'client', message: '' },
    { kind: 'outdated', side: 'server', message: '' },
    ...(['network', 'timeout', 'server', 'bad-answer'] as const).map((reason) => ({ kind: 'unreachable' as const, reason })),
  ] as ApiFailure[];
}

describe('what went wrong', () => {
  it('has its own words for every answer the client can get, in every flow', () => {
    for (const action of ACTIONS) {
      for (const f of failures()) {
        const p = failureText(f, action, { username: 'mika', password: 'lantern pond willow' });
        expect(p.text.length, `${action} ${JSON.stringify(f)}`).toBeGreaterThan(10);
        expect(p.text).not.toMatch(JARGON);
        expect(p.text).not.toMatch(/!|server words/);
        expect(p.text).toMatch(/[.]$/);
      }
    }
  });

  const e = (code: string, more = {}) => ({ kind: 'error', status: 401, message: '', code, ...more }) as ApiFailure;

  it('a wrong password and an unknown username read the same; four 401s are told apart by code', () => {
    expect(failureText(e('bad_credentials'), 'log-in')).toEqual({ text: 'Wrong username or password.', place: 'form' });
    expect(failureText(e('bad_credentials'), 'reset')).toEqual({ text: "That username and recovery code don't match.", place: 'form' });
    expect(failureText(e('bad_credentials'), 'password')).toEqual({ text: "That password isn't right.", place: 'current' });
    expect(failureText(e('bad_credentials'), 'delete')).toEqual({ text: "That password isn't right.", place: 'password' });
    expect(failureText(e('bad_credentials'), 'delete', { withCode: true })).toEqual({ text: "That recovery code isn't right.", place: 'code' });
    expect(failureText(e('current_password_required'), 'password').place).toBe('current');
    expect(failureText(e('unknown_device'), 'other').text).toBe('You were logged out on this device. Log in again.');
  });

  it('puts a refused name at the username and a weak password at the password', () => {
    expect(failureText(e('username_taken'), 'sign-up')).toEqual({ text: 'That username is taken. Try another.', place: 'username' });
    expect(failureText(e('bad_username'), 'sign-up', { username: 'admin' })).toEqual({ text: NAME_TEXT.reserved, place: 'username' });
    expect(failureText(e('bad_username'), 'sign-up', { username: 'a' }).text).toBe(NAME_TEXT.shape);
    expect(failureText(e('weak_password'), 'sign-up', { username: 'mika', password: 'password' }).text).toBe(WEAK_COMMON);
    expect(failureText(e('weak_password'), 'sign-up', { username: 'mika', password: 'mika1234' }).text).toBe(PASSWORD_TEXT.name);
  });

  it('says how long to wait, rounded up', () => {
    expect([null, 5, 60, 61, 240, 5400, 7300].map(tooMany).map((t) => t.replace('Too many attempts. Try again in ', ''))).toEqual(['a few minutes.', '1 minute.', '1 minute.', '2 minutes.', '4 minutes.', '2 hours.', '3 hours.']);
  });
});

const NOW = new Date(2026, 11, 8, 15, 0).getTime();
const garden = (plants = 0, minutes = 0): GardenState => {
  const g = createDefaultState(NOW);
  return { ...g, plants: Array.from({ length: plants }, () => ({}) as GardenState['plants'][number]), stats: { ...g.stats, totalMinutes: minutes } };
};

describe('small words', () => {
  it('counts time in calendar days', () => {
    expect(ago(NOW - 20_000, NOW)).toBe('just now');
    expect(ago(NOW - 65_000, NOW)).toBe('a minute ago');
    expect(ago(NOW - 25 * 60_000, NOW)).toBe('25 minutes ago');
    expect(ago(NOW - 3 * 3_600_000, NOW)).toBe('3 hours ago');
    expect(ago(new Date(2026, 11, 7, 23, 0).getTime(), new Date(2026, 11, 8, 0, 30).getTime())).toBe('yesterday');
    expect(ago(NOW - 3 * 86_400_000, NOW)).toBe('3 days ago');
    expect(ago(new Date(2026, 10, 2, 12).getTime(), NOW)).toBe('on 2 November');
    expect(seenText(new Date(NOW - 3_600_000).toISOString(), NOW)).toBe('Last active today');
    expect(seenText(new Date(2026, 11, 7, 9).toISOString(), NOW)).toBe('Last active yesterday');
    expect(seenText('nonsense', NOW)).toBe('');
  });

  it('names a device by its browser and system only', () => {
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toBe('Chrome on Mac');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows');
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox on Linux');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBe('Chrome on Android');
    expect(deviceLabel('')).toBe('A browser');
  });

  it('the code file says what the code is for', () => {
    const text = codeFileText('mika', 'moss wren plum stone kite river');
    expect(text).toContain('Username: mika\nRecovery code: moss wren plum stone kite river');
    expect(text).toMatch(/forget your password/);
    expect(codeWords(' moss  wren ')).toEqual(['moss', 'wren']);
    expect([0, 1, 3].map(devicesOut)).toEqual(['', '1 other device was logged out.', '3 other devices were logged out.']);
  });

  it('progress and minutes', () => {
    expect(hasProgress(garden())).toBe(false);
    expect(hasProgress(garden(1))).toBe(true);
    expect(shortMinutes(25)).toBe('25 min');
    expect(shortMinutes(120)).toBe('2 h');
  });
});

describe('two gardens meeting (ADRs 0411, 0425)', () => {
  const c = (plants: number, minutes: number, growing = 0, pressed = 0) => ({ plants, pressed, minutes, sessions: plants, growing });
  const plain = (rows: ReturnType<typeof meetRows>) => rows.map((r) => [r.label, ...r.cells].join(' | ').replace(/\u00a0/g, ' '));

  it('shows the numbers that say something', () => {
    expect(plain(meetRows(c(12, 580), c(42, 1860), c(54, 2440)))).toEqual(['Plants | 12 | 42 | 54', 'Time studied | 9 h 40 min | 31 h | 40 h 40 min']);
    expect(plain(meetRows(c(1, 25, 1), c(1, 0), null))).toEqual(['Plants | 1 | 1 | —', 'Time studied | 25 min | 0 min | —', 'Sessions in progress | 1 | 0 | —']);
    expect(plain(meetRows(c(1, 25), c(1, 25), c(1, 50, 0, 1)))[1]).toBe('Pressed flowers | 0 | 0 | 1');
  });

  it('offers three choices each time, combining first', () => {
    expect(meetCopy('unlinked').choices.map((x) => x.choice)).toEqual(['combine', 'remote', 'leave']);
    expect(meetCopy('replaced').choices.map((x) => x.choice)).toEqual(['combine', 'local', 'remote']);
  });

  it('says what combining will do, counted, only where a person would be puzzled', () => {
    expect(noteLines(NOTES)).toEqual([
      '2 plants will move to your pressed flowers, because both gardens use the same spots.',
      '1 seedling will move to a free spot.',
      '1 seedling has no free spot and will go to your pressed flowers when finished.',
      '1 session from your other devices will be paused.',
    ]);
    expect(noteLines([])).toEqual([]);
    expect(resultText('combine', c(1, 25))).toBe('Gardens combined: 1 plant.');
  });

  it('uses no old names and no exclamation marks anywhere', () => {
    const all = [
      ...(['unlinked', 'replaced'] as const).map(meetCopy).flatMap((m) => [m.title, m.lead, ...m.choices.flatMap((x) => [x.label, x.text])]),
      ...noteLines(NOTES),
      ...(['combine', 'remote', 'local'] as const).map((x) => resultText(x, c(2, 50))),
      ...Object.values(NAME_TEXT),
      ...Object.values(PASSWORD_TEXT),
      CODE_EMPTY,
    ];
    for (const text of all) expect(text).not.toMatch(new RegExp(`${JARGON.source}|!`, 'i'));
  });
});

const NOTES: MergeNote[] = [
  { kind: 'pressedByMerge', plantId: 'a', flowerId: 'a', sceneryId: 'japanese-garden', slotId: 'm1', keptPlantId: 'b' },
  { kind: 'pressedByMerge', plantId: 'c', flowerId: 'c', sceneryId: 'japanese-garden', slotId: 'm2', keptPlantId: 'd' },
  { kind: 'rehomed', sessionId: 's', sceneryId: 'japanese-garden', from: 'm1', to: 'm3' },
  { kind: 'unplaced', sessionId: 'u', sceneryId: 'japanese-garden', slotId: 'p1' },
  { kind: 'pausedByMerge', sessionId: 'p', at: 1, activeId: 's' },
];
