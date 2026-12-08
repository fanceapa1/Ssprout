export const NAME_MIN = 3;
export const NAME_MAX = 32;

/** Kept for the service itself, compared with separators removed. */
const RESERVED = new Set([
  'admin', 'administrator', 'root', 'system', 'sysadmin', 'support', 'help', 'helpdesk', 'moderator', 'mod', 'mods',
  'staff', 'team', 'official', 'owner', 'security', 'abuse', 'privacy', 'legal', 'api', 'www', 'mail', 'postmaster',
  'webmaster', 'hostmaster', 'noreply', 'null', 'undefined', 'nobody', 'anonymous', 'guest', 'everyone', 'all', 'me',
  'you', 'account', 'accounts', 'settings', 'login', 'signin', 'signup', 'logout', 'signout', 'register', 'password',
  'garden', 'gardens', 'friends', 'friend', 'visit', 'sprout', 'studysprout', 'ssprout', 'test', 'demo', 'example',
]);
const RESERVED_PREFIXES = ['admin', 'studysprout', 'moderator', 'support'];

const SHAPE = /^[a-z0-9](?:[._-]?[a-z0-9])+$/;

export type NameCheck = { ok: true; name: string } | { ok: false; reason: 'shape' | 'reserved' };

/**
 * The canonical sign-in name: NFKC, lower case, ASCII letters and digits joined by single dots,
 * dashes or underscores, 3 to 32 characters, at least one letter, not reserved (ADR 0406).
 */
export function checkName(raw: string): NameCheck {
  if (raw.length > 4 * NAME_MAX) return { ok: false, reason: 'shape' };
  const name = raw.normalize('NFKC').trim().toLowerCase();
  if (name.length < NAME_MIN || name.length > NAME_MAX || !SHAPE.test(name) || !/[a-z]/.test(name)) return { ok: false, reason: 'shape' };
  const bare = name.replace(/[._-]/g, '');
  if (RESERVED.has(bare) || RESERVED_PREFIXES.some((p) => bare.startsWith(p))) return { ok: false, reason: 'reserved' };
  return { ok: true, name };
}

/** The key a name's sign-in attempts are counted under, whether or not it is a valid name. */
export function nameLimitKey(raw: string): string {
  const check = checkName(raw);
  return check.ok ? check.name : `~${raw.normalize('NFKC').trim().toLowerCase().slice(0, NAME_MAX * 2)}`;
}
