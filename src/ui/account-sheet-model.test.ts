import { describe, expect, it } from 'vitest';
import { badUsername, weakPassword } from '../../server/src/auth/answers';
import { checkName } from '../../server/src/auth/names';
import { normalisePassword, passwordProblem as serverPasswordProblem } from '../../server/src/auth/passwords';
import type { AccountStatus } from '../account/account-store';
import type { ApiFailure } from '../account/api';
import type { SyncStatus } from '../account/sync';
import type { MergeNote } from '../core/merge';
import { API_ERROR_CODES } from '../account/wire';
import { createRng } from '../core/rng';
import { createDefaultState, type GardenState } from '../core/state';
import {
  meetCopy,
  meetRows,
  noteLines,
  plantsText,
  RESULT_BACKUP,
  resultLine,
  ago,
  deviceLabel,
  entryNote,
  failureText,
  hasProgress,
  keyFileText,
  keyWords,
  NAME_HINT,
  NAME_TEXT,
  nameProblem,
  ownGardenLine,
  PASSWORD_TEXT,
  passwordProblem,
  seenText,
  shortMinutes,
  statusLine,
  WEAK_COMMON,
  type Action,
} from './account-sheet-model';

/**
 * The account sheet's words and rules (ADR 0412). The rules are checked against the real server's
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
  it('a name the sheet accepts is one the server accepts, unless reserved; one it refuses, the server refuses', () => {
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

  it('a password the sheet refuses, the server refuses; one it lets through is refused only as too common', () => {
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

  it('says what the server says, word for word', () => {
    expect(NAME_TEXT.shape).toBe(badUsername('shape').message);
    expect(NAME_TEXT.reserved).toBe(badUsername('reserved').message);
    expect(PASSWORD_TEXT.short).toBe(weakPassword('short').message);
    expect(PASSWORD_TEXT.long).toBe(weakPassword('long').message);
    expect(PASSWORD_TEXT.name).toBe(weakPassword('name').message);
    expect(WEAK_COMMON).toBe(weakPassword('common').message);
    expect(NAME_HINT).toMatch(/3 to 32/);
  });
});

const ACTIONS: Action[] = ['claim', 'signIn', 'signInKey', 'recover', 'password', 'newKey', 'delete', 'deleteKey', 'devices', 'removeDevice', 'signOut', 'backup', 'localOnly'];
const JARGON = /\b(account|sync|syncing|token|server|error|invalid|request|status)\b/i;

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
  it('has the sheet’s own words for every answer the client can get, in every flow', () => {
    for (const action of ACTIONS) {
      for (const f of failures()) {
        const p = failureText(f, action, { name: 'mika', password: 'lantern pond willow' });
        expect(p.text.length, `${action} ${JSON.stringify(f)}`).toBeGreaterThan(10);
        expect(p.text).not.toMatch(JARGON);
        expect(p.text).not.toContain('!');
        expect(p.text).not.toContain('server words');
        expect(p.text).toMatch(/[.]$/);
      }
    }
  });

  it('a wrong password and an unknown name read the same; four 401s are told apart by code', () => {
    const e = (code: string) => ({ kind: 'error', status: 401, message: '', code }) as ApiFailure;
    expect(failureText(e('bad_credentials'), 'signIn')).toEqual({ text: "That name and password don't open a garden.", field: 'password' });
    expect(failureText(e('bad_credentials'), 'signInKey').text).toBe("That name and garden key don't open a garden.");
    expect(failureText(e('bad_credentials'), 'password')).toEqual({ text: "That password doesn't match.", field: 'current' });
    expect(failureText(e('bad_credentials'), 'deleteKey')).toEqual({ text: "That garden key doesn't match.", field: 'key' });
    expect(failureText(e('current_password_required'), 'password').field).toBe('current');
    expect(failureText(e('unknown_device'), 'devices').text).toBe('This device was signed out. Sign in to keep it in step.');
    expect(failureText(e('unauthorized'), 'claim').text).toBe('This device was signed out. Sign in to keep it in step.');
  });

  it('names a taken name and a refused one at the name, a weak password at the password', () => {
    const e = (code: string) => ({ kind: 'error', status: 409, message: '', code }) as ApiFailure;
    expect(failureText(e('username_taken'), 'claim')).toEqual({ text: 'That name is already taken. Try another.', field: 'name' });
    expect(failureText(e('bad_username'), 'claim', { name: 'admin' })).toEqual({ text: NAME_TEXT.reserved, field: 'name' });
    expect(failureText(e('bad_username'), 'claim', { name: 'a' }).text).toBe(NAME_TEXT.shape);
    expect(failureText(e('weak_password'), 'claim', { name: 'mika', password: 'password' }).text).toBe(WEAK_COMMON);
    expect(failureText(e('weak_password'), 'claim', { name: 'mika', password: 'mika1234' }).text).toBe(PASSWORD_TEXT.name);
    expect(failureText(e('too_many_requests'), 'signIn').text).toBe('Too many tries. Try again in a few minutes.');
  });
});

const NOW = new Date(2026, 11, 8, 15, 0).getTime();
const signedOut: AccountStatus = { signedIn: false, accountId: null, deviceId: null, claimed: false, username: null };
const unnamed: AccountStatus = { signedIn: true, accountId: 'a', deviceId: 'd', claimed: false, username: null };
const named: AccountStatus = { ...unnamed, claimed: true, username: 'mika' };
const base: SyncStatus = { state: 'idle', reason: null, leader: true, lastSyncedAt: NOW - 90_000, nextAttemptAt: null, unsynced: false, skewMs: 0, notes: [] };
const st = (patch: Partial<SyncStatus>) => ({ ...base, ...patch }) as SyncStatus;
const garden = (plants = 0, minutes = 0): GardenState => {
  const g = createDefaultState(NOW);
  return { ...g, plants: Array.from({ length: plants }, () => ({}) as GardenState['plants'][number]), stats: { ...g.stats, totalMinutes: minutes } };
};

describe('the status line', () => {
  const line = (account: AccountStatus, sync: SyncStatus | null, localOnly = false, g = garden()) => statusLine({ account, sync, localOnly, now: NOW, garden: g });

  it('one sentence for each state', () => {
    expect(line(signedOut, st({ state: 'paused', reason: 'signed-out' })).text).toBe('Only on this device for now.');
    expect(line(signedOut, null, true).text).toBe('Only on this device, as you chose.');
    expect(line(unnamed, base).text).toBe('Kept safe · a minute ago · only this device can open it.');
    expect(line(named, base).text).toBe('Kept safe · in step · a minute ago.');
    expect(line(named, st({ state: 'syncing', reason: null })).text).toBe('Kept safe · in step · a minute ago.');
    expect(line(named, st({ state: 'offline', reason: 'network' })).text).toBe('Waiting for a connection — your garden is safe on this device.');
    expect(line(named, st({ state: 'error', reason: 'rate-limited' })).tone).toBe('wait');
    expect(line(named, st({ state: 'error', reason: 'overflow' })).text).toMatch(/catch up/);
    expect(line(named, st({ state: 'paused', reason: 'client-outdated' }))).toMatchObject({ action: 'reload', text: 'A newer Study Sprout is ready — reload to keep your devices in step.' });
    expect(line(signedOut, st({ state: 'paused', reason: 'device-removed' })).text).toBe('This device was signed out. Sign in to keep it in step.');
    expect(line(named, st({ state: 'paused', reason: 'unlinked' }), false, garden(12, 580)).text).toBe('This device has its own garden: 12 plants, 9 h 40 min studied.');
    expect(line(named, st({ state: 'paused', reason: 'replaced' })).text).toBe('This garden is not the one kept for you — nothing is replaced until you choose.');
    expect(line(named, st({ lastSyncedAt: null, state: 'syncing', reason: null })).tone).toBe('wait');
  });

  it('says when this device’s clock is off by more than five minutes, and which way', () => {
    expect(line(named, st({ skewMs: 4 * 60_000 })).key).toBe('kept');
    expect(line(named, st({ skewMs: 12 * 60_000 })).text).toMatch(/clock is 12 minutes slow/);
    expect(line(named, st({ skewMs: -3 * 3_600_000 })).text).toMatch(/clock is 3 hours fast/);
  });

  it('keeps the same key while only the time moves, so the live region stays quiet', () => {
    expect(statusLine({ account: named, sync: base, localOnly: false, now: NOW + 600_000, garden: garden() }).key).toBe(line(named, base).key);
  });

  it('never uses jargon or an exclamation mark', () => {
    const states: Array<[AccountStatus, SyncStatus | null]> = [
      [signedOut, null],
      [unnamed, base],
      [named, base],
      ...(['network', 'timeout'] as const).map((reason): [AccountStatus, SyncStatus] => [named, st({ state: 'offline', reason })]),
      ...(['overflow', 'conflict', 'server-outdated', 'rate-limited', 'rejected', 'bad-remote'] as const).map((reason): [AccountStatus, SyncStatus] => [named, st({ state: 'error', reason })]),
      ...(['signed-out', 'device-removed', 'client-outdated', 'replaced', 'unlinked'] as const).map((reason): [AccountStatus, SyncStatus] => [named, st({ state: 'paused', reason })]),
    ];
    for (const [a, s] of states) {
      const l = line(a, s);
      expect(l.text).not.toMatch(JARGON);
      expect(l.text).not.toContain('!');
      expect(entryNote(a, s, 2)).not.toMatch(JARGON);
    }
  });

  it('the entry’s note follows the plan', () => {
    expect(entryNote(signedOut, null, null)).toBe('Only on this device — name it to keep it everywhere.');
    expect(entryNote(named, base, 2)).toBe('Kept safe · in step on 2 devices.');
    expect(entryNote(named, base, 1)).toBe('Kept safe · in step.');
  });
});

describe('small words', () => {
  it('counts time in calendar days', () => {
    expect(ago(NOW - 20_000, NOW)).toBe('just now');
    expect(ago(NOW - 65_000, NOW)).toBe('a minute ago');
    expect(ago(NOW - 25 * 60_000, NOW)).toBe('25 minutes ago');
    expect(ago(NOW - 3 * 3_600_000, NOW)).toBe('3 hours ago');
    expect(ago(new Date(2026, 11, 7, 23, 0).getTime(), new Date(2026, 11, 8, 0, 30).getTime())).toBe('yesterday');
    expect(ago(NOW - 3 * 86_400_000, NOW)).toBe('3 days ago');
    expect(ago(new Date(2026, 10, 2, 12).getTime(), NOW)).toBe('on 2 November');
    expect(seenText(new Date(NOW - 3_600_000).toISOString(), NOW)).toBe('seen today');
    expect(seenText(new Date(2026, 11, 7, 9).toISOString(), NOW)).toBe('seen yesterday');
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

  it('the key file says what the key is for', () => {
    const text = keyFileText('mika', 'moss wren plum stone kite river');
    expect(text).toContain('Garden key: moss wren plum stone kite river');
    expect(text).toContain('Sign-in name: mika');
    expect(text).toMatch(/forget your password/);
    expect(keyWords(' moss  wren ')).toEqual(['moss', 'wren']);
  });

  it('progress, minutes and the holding line', () => {
    expect(hasProgress(garden())).toBe(false);
    expect(hasProgress(garden(1))).toBe(true);
    expect(shortMinutes(25)).toBe('25 min');
    expect(shortMinutes(120)).toBe('2 h');
    expect(ownGardenLine(garden(1, 61))).toBe('This device has its own garden: one plant, 1 h 1 min studied.');
  });
});

describe('two gardens meeting (ADR 0411)', () => {
  const c = (plants: number, minutes: number, sessions: number, growing = 0) => ({ plants, pressed: 0, minutes, sessions, growing });

  it('the numbers, plain: here, the account’s, together', () => {
    expect(meetRows(c(42, 580, 31), c(17, 240, 12), c(59, 820, 43))).toEqual([
      { label: 'Plants', cells: ['42', '17', '59'] },
      { label: 'Pressed flowers', cells: ['0', '0', '0'] },
      { label: 'Time studied', cells: ['9 h 40 min', '4 h', '13 h 40 min'] },
      { label: 'Sessions', cells: ['31', '12', '43'] },
    ]);
    expect(meetRows(c(1, 25, 1, 1), c(0, 0, 0), null).at(-1)).toEqual({ label: 'Growing now', cells: ['1', '0', '—'] });
  });

  it('a sign-in: combine first, then use only the account’s (asked twice), then stay as before', () => {
    const m = meetCopy('unlinked', 'moss', c(42, 580, 31), c(17, 240, 12));
    expect(m.choices.map((x) => [x.choice, x.label, x.confirm !== null])).toEqual([
      ['combine', 'Bring them together', false],
      ['remote', 'Use only moss', true],
      ['leave', 'Keep this garden as it is, and sign out', false],
    ]);
    expect(m.columns).toEqual(['Here', 'moss', 'Together']);
    expect(m.choices[1]!.confirm).toBe('This device’s 42 plants and 9 h 40 min studied go into a copy, and moss takes their place here.');
  });

  it('a replaced garden: combine, keep this one everywhere, or put the other back; unnamed words differ', () => {
    expect(meetCopy('replaced', 'moss', null, null).choices.map((x) => x.choice)).toEqual(['combine', 'local', 'remote']);
    const unnamed = meetCopy('replaced', null, c(1, 25, 1), c(3, 75, 3));
    expect(unnamed.choices.map((x) => x.label)).toEqual(['Bring them together', 'Keep this one safe instead', 'Put back the copy kept safe']);
    expect(unnamed.choices[1]!.confirm).toBe('The 3 plants and 1 h 15 min studied kept safe go into a copy, and this garden takes their place.');
  });

  it('the product’s voice: no exclamation marks, none of the words a person need not know', () => {
    const all = [
      ...(['unlinked', 'replaced'] as const).flatMap((k) => [meetCopy(k, 'moss', c(2, 50, 2), c(1, 25, 1)), meetCopy(k, null, null, null)]).flatMap((m) => [m.heading, m.lead, m.backup, m.caption, ...m.choices.flatMap((x) => [x.label, x.text, x.confirm ?? ''])]),
      ...Object.values(RESULT_BACKUP),
      ...(['combine', 'remote', 'local'] as const).flatMap((ch) => [resultLine(ch, 'unlinked', 'moss', c(2, 50, 2)), resultLine(ch, 'replaced', null, c(2, 50, 2))]),
      ...noteLines(NOTES, 'will'),
      ...noteLines(NOTES, 'did'),
    ];
    for (const text of all) {
      expect(text).not.toMatch(/!/);
      expect(text).not.toMatch(/\b(account|sync|merge|server|cloud|backup)\b/i);
    }
  });

  it('what a combine did, counted, only where a person would be puzzled', () => {
    expect(noteLines(NOTES, 'did')).toEqual([
      '2 plants went to your herbarium: both gardens had a plant in their spots, and the newer one stays.',
      'One seedling moved to a free spot: both gardens had one growing in the same place.',
      'One seedling found no free spot: it keeps growing out of sight, and goes to your herbarium when it blooms.',
      'One session growing on another device was paused; it waits for you in Study.',
    ]);
    expect(noteLines(NOTES, 'will')[0]).toBe('2 plants go to your herbarium: both gardens have a plant in their spots, and the newer one stays.');
    expect(noteLines([], 'did')).toEqual([]);
    expect(resultLine('combine', 'unlinked', 'moss', c(59, 820, 43))).toBe('Your gardens are together: 59 plants, 13\u00a0h\u00a040\u00a0min studied.');
    expect(plantsText(1)).toBe('one plant');
  });
});

const NOTES: MergeNote[] = [
  { kind: 'pressedByMerge', plantId: 'a', flowerId: 'a', sceneryId: 'japanese-garden', slotId: 'm1', keptPlantId: 'b' },
  { kind: 'pressedByMerge', plantId: 'c', flowerId: 'c', sceneryId: 'japanese-garden', slotId: 'm2', keptPlantId: 'd' },
  { kind: 'rehomed', sessionId: 's', sceneryId: 'japanese-garden', from: 'm1', to: 'm3' },
  { kind: 'unplaced', sessionId: 'u', sceneryId: 'japanese-garden', slotId: 'p1' },
  { kind: 'pausedByMerge', sessionId: 'p', at: 1, activeId: 's' },
];
