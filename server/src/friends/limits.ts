import type { RateRule } from '../ratelimit.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Kept as CHECK constraints in migration 004; these copies are for messages and tests. */
export const FRIEND_LIMIT = 50;
export const OUTGOING_LIMIT = 20;
export const WAITING_INVITE_LIMIT = 10;
export const INVITE_LIFETIME_MS = 7 * DAY;

/** The plan's table (§5.7) for friends, plus the per-address and name rules ADR 0415 adds. */
export const FRIEND_RULES = {
  codeLookupPerAccount: { limit: 30, windowMs: HOUR },
  codeLookupPerIp: { limit: 300, windowMs: HOUR },
  invitesPerAccount: { limit: 10, windowMs: DAY },
  profilePerAccount: { limit: 10, windowMs: HOUR },
} satisfies Record<string, RateRule>;
