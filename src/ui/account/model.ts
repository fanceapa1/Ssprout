import { APP_NAME } from '../../core/app-name';
import type { ApiFailure } from '../../account/api';
import type { Choice, GardenCounts, Meeting } from '../../account/lifecycle';
import type { MergeNote } from '../../core/merge';
import type { GardenState } from '../../core/state';

/**
 * The account dialogs' words and rules (docs/research/accounts-ux.md §2, §4 and §5, ADR 0425):
 * pure, so every line and rule is tested. The sync line is in `status.ts`.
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

export const NAME_HINT = '3–32 letters or numbers. You can use . - _ between them.';
export const PASSWORD_HINT = 'At least 8 characters.';

export const NAME_TEXT: Record<'empty' | 'shape' | 'reserved', string> = {
  empty: 'Enter a username.',
  shape: 'Use 3–32 letters or numbers, with at least one letter. You can use . - _ between them.',
  reserved: "That username isn't available. Try another.",
};
export const PASSWORD_TEXT: Record<PasswordProblem, string> = {
  empty: 'Enter a password.',
  short: 'Use at least 8 characters.',
  long: 'Use 128 characters or fewer.',
  name: "Don't use your username as your password.",
};
export const WEAK_COMMON = 'That password is too common. Try three unrelated words.';
export const CODE_EMPTY = 'Enter your recovery code.';

// ── what went wrong, and what to do next ────────────────────────────────────────────────────

/** What was being done: the same code reads differently at login and inside Settings. */
export type Action = 'sign-up' | 'log-in' | 'reset' | 'password' | 'new-code' | 'delete' | 'other';

/** Where the answer is shown: at a field, or above the button. */
export type Place = 'username' | 'password' | 'current' | 'code' | 'form';

export interface Problem {
  text: string;
  place: Place;
  action?: 'reload';
}

export const UNREACHABLE = "Can't connect. Check your internet connection and try again.";
export const WENT_WRONG = 'Something went wrong. Please try again.';
export const OUTDATED = `${APP_NAME} has been updated. Reload the page to continue.`;
export const LOGGED_OUT = 'You were logged out on this device. Log in again.';

/** "Too many attempts. Try again in 4 minutes.", rounded up. */
export function tooMany(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds === null) return 'Too many attempts. Try again in a few minutes.';
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  if (minutes >= 90) return `Too many attempts. Try again in ${Math.ceil(minutes / 60)} hours.`;
  return `Too many attempts. Try again in ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.`;
}

/**
 * The words for every way a call can fail. Branches on the code, never on the status (four
 * different 401s). Server text is never shown. The friends calls have their own table.
 */
export function failureText(result: ApiFailure, action: Action, input: { username?: string; password?: string; withCode?: boolean } = {}): Problem {
  const form = (text: string): Problem => ({ text, place: 'form' });
  if (result.kind === 'unreachable') return form(UNREACHABLE);
  if (result.kind === 'outdated') return result.side === 'client' ? { text: OUTDATED, place: 'form', action: 'reload' } : form(WENT_WRONG);
  switch (result.code) {
    case 'unauthorized':
    case 'unknown_device':
      return form(LOGGED_OUT);
    case 'bad_credentials':
      if (action === 'log-in') return form('Wrong username or password.');
      if (action === 'reset') return form("That username and recovery code don't match.");
      if (input.withCode) return { text: "That recovery code isn't right.", place: 'code' };
      return { text: "That password isn't right.", place: action === 'password' ? 'current' : 'password' };
    case 'current_password_required':
      return { text: 'Enter your current password to continue.', place: 'current' };
    case 'username_taken':
      return { text: 'That username is taken. Try another.', place: 'username' };
    case 'bad_username':
      return { text: NAME_TEXT[nameProblem(input.username ?? '') ?? 'reserved'], place: 'username' };
    case 'weak_password': {
      const local = passwordProblem(input.password ?? '', input.username);
      return { text: local === null ? WEAK_COMMON : PASSWORD_TEXT[local], place: 'password' };
    }
    case 'too_many_requests':
      return form(tooMany(result.retryAfterSeconds));
    default:
      return form(WENT_WRONG);
  }
}

// ── times and amounts ────────────────────────────────────────────────────────────────────────

/** The skew above which the sync line mentions the clock (docs/systems/sync.md › Status). */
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

/** "Last active today", "… yesterday", "… 3 days ago", "… on 2 December". */
export function seenText(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const days = dayIndex(now) - dayIndex(at);
  if (days <= 0) return 'Last active today';
  if (days === 1) return 'Last active yesterday';
  if (days < 7) return `Last active ${days} days ago`;
  return `Last active on ${dayMonth(at)}`;
}

/** "2 other devices were logged out." */
export const devicesOut = (n: number): string => (n === 0 ? '' : n === 1 ? '1 other device was logged out.' : `${n} other devices were logged out.`);

// ── the recovery code (the API's `gardenKey`) ─────────────────────────────────────────────────

export const CODE_FILE_NAME = 'study-sprout-recovery-code.txt';

export function codeFileText(username: string | null, code: string): string {
  return [
    `${APP_NAME} recovery code`,
    '',
    ...(username ? [`Username: ${username}`] : []),
    `Recovery code: ${code}`,
    '',
    'If you forget your password, this code is the only way back into your account.',
    'Keep it somewhere safe, and only for you.',
    '',
  ].join('\n');
}

/** The code's words, for showing one by one. */
export const codeWords = (code: string): string[] => code.split(/\s+/).filter((w) => w !== '');

// ── two gardens meeting (ADRs 0411, 0425) ─────────────────────────────────────────────────────

export const plantsText = (n: number): string => (n === 1 ? '1 plant' : `${n} plants`);

/** The table's rows: a label and its three cells; what neither garden has is left out. */
export function meetRows(here: GardenCounts, there: GardenCounts, together: GardenCounts | null): Array<{ label: string; cells: [string, string, string] }> {
  const row = (label: string, f: (c: GardenCounts) => string) => ({ label, cells: [f(here), f(there), together ? f(together) : '—'] as [string, string, string] });
  const rows = [row('Plants', (c) => String(c.plants))];
  if (here.pressed + there.pressed + (together?.pressed ?? 0) > 0) rows.push(row('Pressed flowers', (c) => String(c.pressed)));
  rows.push(row('Time studied', (c) => shortMinutes(c.minutes).replace(/ (?=h|min)/g, '\u00a0')));
  if (here.growing + there.growing > 0) rows.push(row('Sessions in progress', (c) => String(c.growing)));
  return rows;
}

export interface MeetCopy {
  title: string;
  lead: string;
  columns: [string, string, string];
  /** in order; the first is the default */
  choices: Array<{ choice: Choice; label: string; text: string }>;
}

export function meetCopy(meeting: Meeting): MeetCopy {
  const combine = { choice: 'combine' as const, label: 'Combine both (recommended)', text: 'Keeps your plants and all your study time.' };
  const columns: MeetCopy['columns'] = ['This browser', 'Your account', 'Combined'];
  if (meeting === 'unlinked') {
    return {
      title: 'You have two gardens',
      lead: 'This browser has a garden and so does your account. Which do you want to keep?',
      columns,
      choices: [
        combine,
        { choice: 'remote', label: "Use my account's garden", text: "We keep a backup of this browser's garden for you to download." },
        { choice: 'leave', label: "Keep this browser's garden and log out", text: "Your account doesn't change." },
      ],
    };
  }
  return {
    title: 'Your garden was replaced',
    lead: 'The garden in this browser is different from the one in your account. Which do you want to keep?',
    columns,
    choices: [
      combine,
      { choice: 'local', label: 'Use this garden on all my devices', text: "We keep a backup of your account's garden for you to download." },
      { choice: 'remote', label: "Restore my account's garden", text: "We keep a backup of this browser's garden for you to download." },
    ],
  };
}

/** What combining will do that would otherwise puzzle. */
export function noteLines(notes: readonly MergeNote[]): string[] {
  const n = (kind: MergeNote['kind']) => notes.filter((x) => x.kind === kind).length;
  const lines: string[] = [];
  const pressed = n('pressedByMerge');
  if (pressed > 0) lines.push(`${plantsText(pressed)} will move to your pressed flowers, because both gardens use the same ${pressed === 1 ? 'spot' : 'spots'}.`);
  const moved = n('rehomed');
  if (moved > 0) lines.push(`${moved === 1 ? '1 seedling' : `${moved} seedlings`} will move to a free spot.`);
  const unplaced = n('unplaced');
  if (unplaced > 0) lines.push(`${unplaced === 1 ? '1 seedling has' : `${unplaced} seedlings have`} no free spot and will go to your pressed flowers when finished.`);
  const paused = n('pausedByMerge');
  if (paused > 0) lines.push(`${paused === 1 ? '1 session' : `${paused} sessions`} from your other devices will be paused.`);
  return lines;
}

/** The toast after a choice. */
export function resultText(choice: 'combine' | 'remote' | 'local', after: GardenCounts): string {
  if (choice === 'combine') return `Gardens combined: ${plantsText(after.plants)}.`;
  return choice === 'remote' ? "You're now using your account's garden." : 'All your devices will use this garden.';
}
