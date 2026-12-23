import type { AccountStatus } from '../account/account-store';
import type { ApiFailure } from '../account/api';
import type { GardenCounts, Meeting } from '../account/lifecycle';
import type { SyncStatus } from '../account/sync';
import type { MergeNote } from '../core/merge';
import type { GardenState } from '../core/state';

/**
 * The "Garden & sign-in" sheet's words and rules (docs/systems/accounts.md › The sheet, ADR 0412):
 * pure, so every line and rule is tested. The sheet itself is `account-sheet.ts`.
 */

// ── the server's rules, shown before anything is sent ─────────────────────────────────────────

export const NAME_MIN = 3;
export const NAME_MAX = 32;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

const NAME_SHAPE = /^[a-z0-9](?:[._-]?[a-z0-9])+$/;

/** The canonical name, as the server makes it (NFKC, trimmed, lower case). */
export const canonicalName = (raw: string): string => raw.normalize('NFKC').trim().toLowerCase();

/** The server's shape rule (`server/src/auth/names.ts`); reserved names are the server's to refuse. */
export function nameProblem(raw: string): 'empty' | 'shape' | null {
  const name = canonicalName(raw);
  if (name === '') return 'empty';
  if (name.length < NAME_MIN || name.length > NAME_MAX || !NAME_SHAPE.test(name) || !/[a-z]/.test(name)) return 'shape';
  return null;
}

export type PasswordProblem = 'empty' | 'short' | 'long' | 'name';

/**
 * The server's length and name rules (`server/src/auth/passwords.ts`). The common-password list
 * stays on the server: its answer for that is `weak_password`, shown as `WEAK_COMMON`.
 */
export function passwordProblem(raw: string, name?: string): PasswordProblem | null {
  if (raw === '') return 'empty';
  const password = raw.normalize('NFKC');
  const length = [...password].length;
  if (length < PASSWORD_MIN) return 'short';
  if (length > PASSWORD_MAX) return 'long';
  if (name !== undefined && nameProblem(name) === null) {
    const compact = password.toLowerCase().replace(/[\s._-]+/g, '');
    const base = compact.replace(/[^a-z]+$/, '');
    const bareName = canonicalName(name).replace(/[._-]/g, '');
    if (base === bareName || compact.replace(bareName, '').length < PASSWORD_MIN) return 'name';
  }
  return null;
}

export const NAME_LABEL = 'A sign-in name (only you see it)';
export const NAME_HINT = '3 to 32 letters or numbers, at least one a letter. A single dot, dash or underscore may join them.';
export const PASSWORD_LABEL = 'A password (eight letters or more; three words work well)';
export const PASSWORD_HINT = 'Not your sign-in name, and nothing easy to guess.';

export const NAME_TEXT: Record<'empty' | 'shape' | 'reserved', string> = {
  empty: 'Choose a sign-in name.',
  shape: 'A sign-in name is 3 to 32 letters or numbers, with at least one letter; single dots, dashes or underscores may join them.',
  reserved: 'That name is kept for the garden itself. Try another.',
};
export const PASSWORD_TEXT: Record<PasswordProblem, string> = {
  empty: 'Choose a password.',
  short: 'A password needs eight letters or more. Three words work well.',
  long: 'A password can be at most 128 characters.',
  name: 'A password needs more than your sign-in name.',
};
export const WEAK_COMMON = 'That password is too easy to guess. Three unrelated words work well.';

// ── what went wrong, and what to do next ────────────────────────────────────────────────────

export type Action =
  | 'claim'
  | 'signIn'
  | 'signInKey'
  | 'recover'
  | 'password'
  | 'newKey'
  | 'delete'
  | 'deleteKey'
  | 'devices'
  | 'removeDevice'
  | 'signOut'
  | 'backup'
  | 'localOnly';

/** The field an answer is about, for `aria-invalid` and focus. */
export type Field = 'name' | 'password' | 'current' | 'key' | null;

export const UNREACHABLE = "Couldn't connect just now. Your garden is safe on this device — try again when you're online.";
export const OUTDATED = 'A newer Study Sprout is ready — reload, then try again.';
export const TOO_MANY = 'Too many tries. Try again in a few minutes.';
export const SIGNED_OUT_HERE = 'This device was signed out. Sign in to keep it in step.';
const AGAIN = "That didn't work just now. Your garden is safe on this device — please try again.";

export interface Problem {
  text: string;
  field: Field;
}

const usesKey = (action: Action): boolean => action === 'signInKey' || action === 'recover' || action === 'deleteKey';

/**
 * The sheet's words for every way a call can fail. Branches on the code, never on the status
 * (four different 401s). Server text is never shown: these lines are the sheet's own.
 */
export function failureText(result: ApiFailure, action: Action, input: { name?: string; password?: string } = {}): Problem {
  if (result.kind === 'unreachable') return { text: UNREACHABLE, field: null };
  if (result.kind === 'outdated') return { text: result.side === 'client' ? OUTDATED : AGAIN, field: null };
  switch (result.code) {
    case 'unauthorized':
    case 'unknown_device':
      return { text: SIGNED_OUT_HERE, field: null };
    case 'bad_credentials':
      if (action === 'signIn') return { text: "That name and password don't open a garden.", field: 'password' };
      if (usesKey(action)) return { text: action === 'deleteKey' ? "That garden key doesn't match." : "That name and garden key don't open a garden.", field: 'key' };
      return { text: "That password doesn't match.", field: action === 'password' ? 'current' : 'password' };
    case 'current_password_required':
      return { text: 'Enter your current password to do this.', field: 'current' };
    case 'username_taken':
      return { text: 'That name is already taken. Try another.', field: 'name' };
    case 'already_named':
      return { text: 'This garden already has a name.', field: null };
    case 'not_named':
      return { text: 'Name your garden first.', field: null };
    case 'bad_username': {
      const local = nameProblem(input.name ?? '');
      return { text: NAME_TEXT[local ?? 'reserved'], field: 'name' };
    }
    case 'weak_password': {
      const local = passwordProblem(input.password ?? '', action === 'claim' ? input.name : undefined);
      return { text: local === null ? WEAK_COMMON : PASSWORD_TEXT[local], field: 'password' };
    }
    case 'no_such_device':
      return { text: 'That device was already signed out.', field: null };
    case 'too_many_requests':
      return { text: TOO_MANY, field: null };
    case 'origin_not_allowed':
      return { text: 'This copy of Study Sprout cannot keep gardens in step. Open it from its usual address.', field: null };
    case 'bad_request':
    case 'forbidden':
    case 'not_found':
    case 'method_not_allowed':
    case 'conflict':
    case 'no_garden':
    case 'precondition_failed':
    case 'precondition_required':
    case 'payload_too_large':
    case 'unsupported_media_type':
    case 'invalid':
    case 'unknown':
      return { text: AGAIN, field: null };
    // the friends routes' codes: none of this sheet's calls can return them
    case 'resting':
    case 'no_display_name':
    case 'bad_display_name':
    case 'no_such_code':
    case 'own_code':
    case 'already_friends':
    case 'already_requested':
    case 'no_such_request':
    case 'no_such_friend':
    case 'no_such_person':
    case 'no_such_block':
    case 'no_such_invite':
    case 'invite_gone':
    case 'own_invite':
    case 'friend_limit':
    case 'request_limit':
    case 'invite_limit':
      return { text: AGAIN, field: null };
  }
}

// ── the status line ──────────────────────────────────────────────────────────────────────────

export type Tone = 'calm' | 'wait' | 'note';
export interface StatusLine {
  text: string;
  /** the kind of line, without its time: what the live region speaks a change of */
  key: string;
  /** calm: kept safe; wait: it will catch up by itself; note: something for the person to know */
  tone: Tone;
  /** the one thing the line offers to do */
  action?: 'reload';
}

export interface StatusInput {
  account: AccountStatus;
  sync: SyncStatus | null;
  localOnly: boolean;
  now: number;
  garden: GardenState;
}

/** The skew above which the line mentions the clock (docs/systems/sync.md › Status). */
export const SKEW_NOTE_MS = 5 * 60_000;

const DAY = 24 * 60 * 60_000;

function dayIndex(ms: number): number {
  const d = new Date(ms);
  return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY);
}

const dayMonth = (ms: number): string => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

/** "just now", "a minute ago", "3 hours ago", "yesterday", "on 2 December" (calendar days). */
export function ago(at: number, now: number): string {
  const ms = Math.max(0, now - at);
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes === 1) return 'a minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  const days = dayIndex(now) - dayIndex(at);
  if (days <= 0) {
    const hours = Math.floor(minutes / 60);
    return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  }
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return `on ${dayMonth(at)}`;
}

/** "9 h 40 min", "25 min", "2 h". */
export function shortMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest} min`;
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
}

/** Something on this device worth keeping: plants, pressed flowers, history or a session growing. */
export function hasProgress(s: GardenState): boolean {
  return s.plants.length > 0 || s.pressed.length > 0 || s.log.length > 0 || s.session !== null || s.waiting.length > 0;
}

/** The plan's holding message (§2.6). */
export function ownGardenLine(s: GardenState): string {
  const n = s.plants.length;
  return `This device has its own garden: ${n === 1 ? 'one plant' : `${n} plants`}, ${shortMinutes(s.stats.totalMinutes)} studied.`;
}

function clockNote(skewMs: number | null): string | null {
  if (skewMs === null || Math.abs(skewMs) <= SKEW_NOTE_MS) return null;
  const minutes = Math.round(Math.abs(skewMs) / 60_000);
  const size = minutes >= 120 ? `${Math.round(minutes / 60)} hours` : `${minutes} minutes`;
  // the skew is the server's time minus this device's: positive means this clock is behind
  return `Kept safe, but this device's clock is ${size} ${skewMs > 0 ? 'slow' : 'fast'} — set it right to keep times true on every device.`;
}

/** One quiet sentence for the garden's state. Never a spinner: syncing keeps the last line. */
export function statusLine({ account, sync, localOnly, now, garden }: StatusInput): StatusLine {
  if (sync?.state === 'paused' && sync.reason === 'client-outdated') {
    return { key: 'outdated', text: 'A newer Study Sprout is ready — reload to keep your devices in step.', tone: 'note', action: 'reload' };
  }
  if (!account.signedIn) {
    if (sync?.state === 'paused' && sync.reason === 'device-removed') return { key: 'removed', text: SIGNED_OUT_HERE, tone: 'note' };
    return localOnly ? { key: 'local-chosen', text: 'Only on this device, as you chose.', tone: 'calm' } : { key: 'local', text: 'Only on this device for now.', tone: 'calm' };
  }
  if (sync === null) return { key: 'kept-here', text: 'Kept on this device.', tone: 'calm' };
  if (sync.state === 'paused' && sync.reason === 'unlinked') return { key: 'own-garden', text: ownGardenLine(garden), tone: 'note' };
  if (sync.state === 'paused' && sync.reason === 'replaced') {
    return { key: 'replaced', text: 'This garden is not the one kept for you — nothing is replaced until you choose.', tone: 'note' };
  }
  if (sync.state === 'offline') return { key: 'offline', text: 'Waiting for a connection — your garden is safe on this device.', tone: 'wait' };
  if (sync.state === 'error') {
    if (sync.reason === 'overflow') return { key: 'overflow', text: 'Many sessions are growing at once — your devices catch up as soon as one ends.', tone: 'wait' };
    return { key: 'error', text: 'Not in step just now — your garden is safe on this device, and it tries again by itself.', tone: 'wait' };
  }
  if (sync.lastSyncedAt === null) return { key: 'first', text: 'Keeping your garden safe — this takes a moment.', tone: 'wait' };
  const skew = clockNote(sync.skewMs);
  if (skew !== null) return { key: 'clock', text: skew, tone: 'note' };
  const when = ago(sync.lastSyncedAt, now);
  if (!account.claimed) return { key: 'kept-unnamed', text: `Kept safe · ${when} · only this device can open it.`, tone: 'calm' };
  return { key: 'kept', text: `Kept safe · in step · ${when}.`, tone: 'calm' };
}

/** The Garden tools entry's note (plan §2.4). */
export function entryNote(account: AccountStatus, sync: SyncStatus | null, devices: number | null): string {
  if (sync?.state === 'paused' && sync.reason === 'client-outdated') return 'A newer Study Sprout is ready.';
  if (!account.signedIn) {
    if (sync?.state === 'paused' && sync.reason === 'device-removed') return 'This device was signed out.';
    return 'Only on this device — name it to keep it everywhere.';
  }
  if (sync?.state === 'offline') return 'Waiting for a connection — safe on this device.';
  if (!account.claimed) return 'Kept safe here — name it to keep it everywhere.';
  if (sync?.state === 'paused' && (sync.reason === 'unlinked' || sync.reason === 'replaced')) return 'Signed in · this garden is waiting.';
  return devices !== null && devices > 1 ? `Kept safe · in step on ${devices} devices.` : 'Kept safe · in step.';
}

// ── devices ──────────────────────────────────────────────────────────────────────────────────

/** A coarse device name for the server ("Chrome on Mac"): never more than a browser and a system. */
export function deviceLabel(ua: string): string {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\/|FxiOS/.test(ua)
        ? 'Firefox'
        : /Chrome\/|CriOS/.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  const system = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /CrOS/.test(ua)
          ? 'Chromebook'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Windows/.test(ua)
              ? 'Windows'
              : /Linux/.test(ua)
                ? 'Linux'
                : null;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? (system ? `A browser on ${system}` : 'A browser');
}

/** "seen today", "seen yesterday", "seen 3 days ago", "seen on 2 December". */
export function seenText(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const days = dayIndex(now) - dayIndex(at);
  if (days <= 0) return 'seen today';
  if (days === 1) return 'seen yesterday';
  if (days < 7) return `seen ${days} days ago`;
  return `seen on ${dayMonth(at)}`;
}

// ── the garden key ───────────────────────────────────────────────────────────────────────────

export const KEY_FILE_NAME = 'study-sprout-garden-key.txt';

export function keyFileText(username: string | null, key: string): string {
  return [
    'Study Sprout — your garden key',
    '',
    ...(username ? [`Sign-in name: ${username}`] : []),
    `Garden key: ${key}`,
    '',
    'If you ever forget your password, this key opens your garden.',
    'Keep it somewhere safe, and only for you.',
    '',
  ].join('\n');
}

/** The key's words, for showing one by one. */
export const keyWords = (key: string): string[] => key.split(/\s+/).filter((w) => w !== '');

// ── two gardens meeting (U11, ADR 0411) ──────────────────────────────────────────────────────

const count = (n: number, one: string, many: string, none = `no ${many}`): string => (n === 0 ? none : n === 1 ? `one ${one}` : `${n} ${many}`);
export const plantsText = (n: number): string => count(n, 'plant', 'plants');

/** "Plants: 42 here, 17 in moss; 59 together." as a table's rows: label and the three cells. */
export function meetRows(here: GardenCounts, there: GardenCounts, together: GardenCounts | null): Array<{ label: string; cells: [string, string, string] }> {
  const t = (f: (c: GardenCounts) => string): string => (together ? f(together) : '—');
  const rows: Array<{ label: string; cells: [string, string, string] }> = [
    { label: 'Plants', cells: [String(here.plants), String(there.plants), t((c) => String(c.plants))] },
    { label: 'Pressed flowers', cells: [String(here.pressed), String(there.pressed), t((c) => String(c.pressed))] },
    { label: 'Time studied', cells: [shortMinutes(here.minutes), shortMinutes(there.minutes), t((c) => shortMinutes(c.minutes))] },
    { label: 'Sessions', cells: [String(here.sessions), String(there.sessions), t((c) => String(c.sessions))] },
  ];
  if (here.growing + there.growing > 0) rows.push({ label: 'Growing now', cells: [String(here.growing), String(there.growing), t((c) => String(c.growing))] });
  return rows;
}

export interface ChoiceCopy {
  label: string;
  text: string;
  /** asked before a garden is put aside (null: no second step) */
  confirm: string | null;
}

export interface MeetCopy {
  heading: string;
  lead: string;
  /** the table's column names: here, the account's, together */
  columns: [string, string, string];
  caption: string;
  /** in order; the first is the default */
  choices: Array<{ choice: 'combine' | 'remote' | 'local' | 'leave' } & ChoiceCopy>;
  backup: string;
}

const COMBINE_TEXT = 'Every plant and every minute from both. Where both have a plant in one spot, the newer one stays and the older is pressed into your herbarium.';
const ASIDE_TEXT = 'it is put aside as a copy, which you can save as a file and bring back with Import a garden.';

/** The words for the meeting of this device's garden and the account's (plan §2.6, ADR 0411). */
export function meetCopy(meeting: Meeting, name: string | null, here: GardenCounts | null, there: GardenCounts | null): MeetCopy {
  const amount = (c: GardenCounts | null): string => (c ? `${plantsText(c.plants)} and ${shortMinutes(c.minutes)} studied` : 'its plants and minutes');
  const combine = { choice: 'combine' as const, label: 'Bring them together', text: COMBINE_TEXT, confirm: null };
  if (meeting === 'unlinked') {
    const n = name ?? 'your garden';
    return {
      heading: 'This device has its own garden',
      lead: `Your garden named ${n} has its own too. Nothing changes until you choose how they meet.`,
      columns: ['Here', n, 'Together'],
      caption: `This device’s garden, the garden named ${n}, and both together`,
      choices: [
        combine,
        { choice: 'remote', label: `Use only ${n}`, text: `This device’s garden is not lost: ${ASIDE_TEXT}`, confirm: `This device’s ${amount(here)} go into a copy, and ${n} takes their place here.` },
        { choice: 'leave', label: 'Keep this garden as it is, and sign out', text: `Nothing changes here, and ${n} stays as it is on your other devices.`, confirm: null },
      ],
      backup: 'Before anything changes, a copy of this device’s garden is kept here for a while. To keep it for good, save it as a file.',
    };
  }
  return {
    heading: 'Two versions of your garden',
    lead: name
      ? `The garden here is not the one your other devices keep — a garden from a file, or a fresh start, does this. Nothing changes until you choose.`
      : 'The garden here is not the copy kept safe — a garden from a file, or a fresh start, does this. Nothing changes until you choose.',
    columns: ['Here', name ?? 'Kept safe', 'Together'],
    caption: name ? `This device’s garden, the one your other devices keep, and both together` : 'This device’s garden, the copy kept safe, and both together',
    choices: [
      combine,
      {
        choice: 'local',
        label: name ? 'Keep this one, on every device' : 'Keep this one safe instead',
        text: `The garden ${name ? 'your other devices keep' : 'kept safe'} is not lost: ${ASIDE_TEXT}`,
        confirm: `${name ? `The ${amount(there)} your other devices keep go` : `The ${amount(there)} kept safe go`} into a copy, and this garden takes their place${name ? ' on every device' : ''}.`,
      },
      {
        choice: 'remote',
        label: name ? 'Put back the garden from your other devices' : 'Put back the copy kept safe',
        text: `This garden is not lost: ${ASIDE_TEXT}`,
        confirm: `This garden’s ${amount(here)} go into a copy, and ${name ? 'the one from your other devices' : 'the copy kept safe'} takes their place here.`,
      },
    ],
    backup: 'Before anything changes, a copy of the garden that is put aside is kept here for a while. To keep this one for good, save it as a file.',
  };
}

/** What a merge did, or will do, in the product's words; only what would otherwise puzzle. */
export function noteLines(notes: readonly MergeNote[], tense: 'will' | 'did'): string[] {
  const n = (kind: MergeNote['kind']) => notes.filter((x) => x.kind === kind).length;
  const will = tense === 'will';
  const lines: string[] = [];
  const pressed = n('pressedByMerge');
  if (pressed > 0) {
    const what = pressed === 1 ? 'One plant' : `${pressed} plants`;
    lines.push(`${what} ${will ? (pressed === 1 ? 'goes' : 'go') : 'went'} to your herbarium: both gardens ${will ? 'have' : 'had'} a plant in ${pressed === 1 ? 'its spot' : 'their spots'}, and the newer one stays.`);
  }
  const moved = n('rehomed');
  if (moved > 0) {
    const what = moved === 1 ? 'One seedling' : `${moved} seedlings`;
    lines.push(`${what} ${will ? (moved === 1 ? 'moves' : 'move') : 'moved'} to ${moved === 1 ? 'a free spot' : 'free spots'}: both gardens ${will ? 'have' : 'had'} one growing in the same place.`);
  }
  const unplaced = n('unplaced');
  if (unplaced > 0) {
    const what = unplaced === 1 ? 'One seedling' : `${unplaced} seedlings`;
    lines.push(`${what} ${will ? (unplaced === 1 ? 'has' : 'have') : 'found'} no free spot: ${unplaced === 1 ? 'it keeps' : 'they keep'} growing out of sight, and ${unplaced === 1 ? 'goes' : 'go'} to your herbarium when ${unplaced === 1 ? 'it blooms' : 'they bloom'}.`);
  }
  const paused = n('pausedByMerge');
  if (paused > 0) {
    const what = paused === 1 ? 'One session' : `${paused} sessions`;
    lines.push(`${what} growing on another device ${will ? (paused === 1 ? 'is' : 'are') + ' paused, to wait' : (paused === 1 ? 'was' : 'were') + ' paused; ' + (paused === 1 ? 'it waits' : 'they wait')} for you in Study.`);
  }
  return lines;
}

/** The line after a choice. */
export function resultLine(choice: 'combine' | 'remote' | 'local', meeting: Meeting, name: string | null, after: GardenCounts): string {
  // the minutes never break across lines ("1 h / 15 min")
  if (choice === 'combine') return `Your gardens are together: ${plantsText(after.plants)}, ${shortMinutes(after.minutes).replace(/ /g, '\u00a0')} studied.`;
  if (choice === 'remote') {
    if (meeting === 'unlinked') return `This device now has your garden named ${name ?? 'from your other devices'}.`;
    return name ? 'This device has the garden from your other devices again.' : 'This device has the copy kept safe again.';
  }
  return name ? 'Every device now takes this garden.' : 'This garden is the one kept safe now.';
}

export const RESULT_BACKUP: Record<'combine' | 'remote' | 'local', string> = {
  combine: 'This device’s garden as it was is kept as a copy here for a while. Save it as a file to keep it for good; Import a garden brings it back.',
  remote: 'The garden that was here is kept as a copy for a while. Save it as a file to keep it for good; Import a garden brings it back.',
  local: 'The garden it replaced is kept as a copy here for a while. Save it as a file to keep it for good; Import a garden brings it back.',
};
