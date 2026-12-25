# ADR 0406: Auth: sign-in names, Argon2id, per-device bearer tokens, the garden key, no email

- Status: accepted; amended by ADR 0422 (password change, name limits)
- Date: 2026-12-08
- Builds on: ADR 0400 (the silent device account), ADR 0405 (server stack)

## Context
Every garden with a finished session gets a silent, unnamed account (plan §2). Naming it gives it a
sign-in name and a password, which open it on other devices. There is no email, so the only
recovery is a *garden key* shown at the claim. Some users are minors. The plan (§5.5 to §5.9) sets
the shape; this ADR fixes the details it left open and records where U4 chose a stricter option.

## Decision

### Sign-in names
- **Canonical form:** NFKC, trimmed, lower-cased; then ASCII `a-z` and `0-9`, joined by single
  `.`, `-` or `_` (not at either end), 3 to 32 characters, **at least one letter**. Lookups and
  the unique index use the canonical form, so `Fern.Hollow`, `fern.hollow` and full-width
  `ｆｅｒｎ.ｈｏｌｌｏｗ` are one name.
- **Why ASCII only:** NFKC folds width and compatibility forms; restricting to ASCII after it
  removes every cross-script confusable (Cyrillic `о` against Latin `o`) without a confusables
  table. Names are never shown to other users (display names are U13's), so no skeleton matching
  inside ASCII (`0`/`o`) is needed. Requiring a letter refuses phone numbers as names.
- **Reserved:** a short list (`admin`, `support`, `root`, `null`, `garden`, `studysprout`, …)
  compared with separators removed, plus anything starting with `admin`, `studysprout`,
  `moderator` or `support`. Answer: `422 bad_username` with its own message.
- Separators are significant (`moss.wren` and `mosswren` are two names).

### Passwords
- 8 to 128 characters counted in code points, after **NFKC** (NIST SP 800-63B: length, not
  composition; normalise Unicode). No composition rules, no trimming.
- Refused (`422 weak_password`, a reason in the message): a short list of very common passwords
  and their bases (trailing digits and symbols stripped), one repeated character, keyboard and
  alphabet runs, the sign-in name itself, or a password that is the name plus fewer than eight
  other characters. The list is small on purpose; a larger one (for example a top-100k list) is
  U19's call.

### Hashing: Argon2id, Node's built-in
- **`crypto.argon2` of Node itself** (added in Node 24.7.0; CI runs the latest 24.x, 24.23.0 on
  2026-12-08; the laptop 26.8.1). No package, no native build. Checked in a test against the
  RFC 9106 §5.3 Argon2id test vector. `buildApp` fails at start on a Node without it.
- **Cost:** OWASP's floor, m = 19,456 KiB, t = 2, p = 1 (checked on the live Password Storage
  Cheat Sheet, 2026-12-08), about 26 ms a hash on the laptop. `ARGON2_MEMORY_KIB`,
  `ARGON2_PASSES` and `ARGON2_PARALLELISM` may only raise it (config refuses lower values; caps at
  1 GiB, 20 passes, 16 lanes). Tests inject a weak test-only cost through `buildApp`; with
  `NODE_ENV=production` a cost below the floor throws at start.
- **Stored as a PHC string** (`$argon2id$v=19$m=…,t=…,p=…$salt$hash`), 16-byte salt from the
  injected random source, 32-byte tag. Each hash carries its own cost; a successful sign-in with a
  hash below the current cost stores a new one (password or key, whichever was used).
- **Comparison** with `crypto.timingSafeEqual` on the derived tag. Secrets never reach SQL: only
  hashes go into a query.
- **No pepper** for now: there is no secret store yet, and a pepper can never be rotated without
  every password. Possible later with the host's secrets.

### No user enumeration
- Sign-in and recovery answer `401 bad_credentials` with one message per secret kind (password or
  key), the same body and headers for a wrong secret, an unknown name and a name that cannot
  exist. An unknown or impossible name is verified against a dummy hash of the current cost, so
  every failure costs one Argon2id run (a test asserts exactly one `verify` per attempt).
- The per-name limit counts the name *string*, whether or not an account has it, so a locked-out
  name looks the same as a locked-out unknown one (`429`, same `Retry-After`).
- A hash still at an older cost takes a different time until its first sign-in upgrades it.
- Claiming necessarily tells whether a name is taken; it is limited per account and per address.

### Per-device bearer tokens
- 256 bits from `crypto.randomBytes` (injectable), base64url (43 characters), shown once in the
  answer. The database keeps `sha256(token)` as hex in `devices.token_hash` (unique). A request's
  token is hashed and looked up by that hash; application code never compares tokens.
- `Authorization: Bearer <43 base64url characters>` exactly; anything else is `401 unauthorized`,
  a well-formed unknown token `401 unknown_device` (one code for revoked, deleted and idle-deleted:
  the client knows whether its account was named).
- Tokens never expire while used; they end with sign-out, being signed out from another device,
  a password change (others signed out by default), recovery (every other device signed out) or
  deletion. `last_seen_at` of the device and the account moves at most once an hour.

### The garden key
- Six words drawn independently from a 1,024-word list (`server/src/words.ts`): 60 bits. Drawn by
  rejection sampling from the random source (no bias for any list size). Typed back
  case-insensitively with any separators (`canonicalGardenKey`), hashed with Argon2id like a
  password. Shown once at the claim, on `POST /v1/me/garden-key` (needs the password) and after a
  recovery (the old key stops working).

### Recovery, password change, deletion (stricter than the plan where it was silent)
- **Recovery** (`name + key + new password`) sets the password, replaces the key and **signs every
  other device out**: whoever holds the key is now the only device, as after a password reset.
- **Password change** needs the current password unless this device proved a secret (sign-in,
  claim, recovery or a checked change) less than 24 hours ago (plan §2.9, read literally). A
  change without the current password does not renew that window.
- **Deleting a named account** needs the password or the key (never a fresh device alone). An
  unnamed account is deleted with its token alone (plan §2.6 deletes it after a combine).
- **An unnamed account whose last device signs out is deleted at once**: nothing could reach it
  again, so keeping it 13 months would only keep data.
- Checks of a password on a signed-in device (change, new key, delete) are limited to 10 per 15
  minutes per account, so a stolen token cannot guess the password quickly.

### Errors
Codes are snake_case like the skeleton's (`origin_not_allowed`), not the plan's kebab-case:
`username_taken`, `already_named`, `bad_credentials`, `unknown_device`, … (full list in
`docs/systems/server.md`).

### Scope of the accounts table
Migration 001 has only what U4 uses (`accounts`, `devices`). `display_name`, `friend_code` and
`visibility` from the plan's table are U13's to add in its own migration, with the friend code
drawn from the same word list.

## Consequences
- No dependency was added; the server needs Node ≥ 24.7 (CI's `node-version: 24` resolves to the
  latest 24.x).
- Raising the cost later is a configuration change; hashes upgrade as people sign in.
- A forgotten password with no key and no signed-in device (or one signed in more than a day ago
  without the password) cannot be recovered; the claim says so (plan §2.9).
- Anyone who knows a name can lock it out of new sign-ins for 15 minutes at a time; devices already
  signed in are not affected. Accepted for v1.
- U19 reviews all of this before release.
