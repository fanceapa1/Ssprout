# 245 · U4: The accounts and auth API

## What
The server half of accounts (plan §2, §5.5–5.9): silent unnamed accounts, naming them with a
sign-in name and password, the garden key, signing in on another device (password or key),
recovery with the key, signed-in devices (list, sign one out, sign the others out, sign this one
out), password change, a new garden key, deletion, export and rate limits; the idle-account rule as
a function. Server only: nothing under `src/` changed, no UI. Reference: `docs/systems/accounts.md`
(lifecycle), `docs/systems/server.md` (routes, codes, settings), ADRs 0406 and 0407.

- `server/migrations/001-accounts.sql`: `accounts`, `devices` (cascade).
- `server/src/auth/`: Argon2id hashing (`hash`), tokens, ids and garden keys (`secrets`), names,
  passwords, `requireDevice`, `createAuth` (injected clock, random source, cost, rate store),
  error answers, the idle cleanup, test helpers.
- `server/src/routes/{accounts,sessions}.ts`, `server/src/ratelimit.ts`, `server/src/validate.ts`,
  `server/src/words.ts` (1,024 garden words).
- `app.ts`: `buildApp({ db, config, auth?, logStream? })`, `trustProxy`, request logs without
  headers, bodies or addresses, fixed messages for Fastify's client errors, `Retry-After` on 429,
  `no-store` and JSON-only bodies on the auth routes. `config.ts`: `TRUST_PROXY`, `ARGON2_*`.

## Why / decisions (ADR 0406, 0407)
- **Argon2id from Node itself** (`crypto.argon2`, Node ≥ 24.7.0; CI's 24.x line is at 24.23.0):
  no package added. Checked against the RFC 9106 test vector. Cost at OWASP's floor (19 MiB, t 2,
  p 1; read on the live cheat sheet today), stored per hash, upgraded at sign-in, raised only by
  configuration; tests inject a weak cost that production refuses.
- **Names:** NFKC, lower case, ASCII letters and digits with single `.`/`-`/`_`, 3–32, a letter,
  a reserved list. ASCII-only removes cross-script confusables without a table.
- **Passwords:** 8–128 code points after NFKC, a small common list, runs, not the name.
- **No enumeration:** one answer and one Argon2id run for wrong secret, unknown name and impossible
  name; the per-name limit counts the name string whether it exists or not.
- **Stricter than the plan:** recovery signs every other device out; deleting a named account
  always needs the password or key; an unnamed account with no device left is deleted at once;
  password checks on a signed-in device are limited per account; unknown tokens are limited per
  address; `TRUST_PROXY` off by default and never `true`; logs drop client addresses (the plan
  keeps none).
- **Beyond the plan's routes:** `GET /v1/me` (named or not; U13 adds its fields), `DELETE
  /v1/devices/others`; sign-in and recovery answer the canonical `username`.
- **Error codes in snake_case** like the skeleton's, not the plan's kebab-case.
- **Migration 001 holds only accounts and devices.** `display_name`, `friend_code` and
  `visibility` are U13's.
- **Body readers by hand** (`validate.ts`), not Fastify's JSON schema: the same style as core's
  persistence readers, and one place for the device-name rules.

## External facts checked (2026-12-08)
- OWASP Password Storage Cheat Sheet: Argon2id minimum m=19456 (19 MiB), t=2, p=1, or the listed
  equivalents; PHC format; rehash at login.
- Node docs (`latest-v24.x/api/crypto.json`): `crypto.argon2` and `argon2Sync` added in v24.7.0;
  `memory` in KiB, `nonce` ≥ 8 bytes. Node's release index: latest 24.x is 24.23.0.
- RFC 9106 §5.3 Argon2id vector reproduced by the built-in (`hash.test.ts`).

## The word list
Written by hand from garden, weather, bird, plant, kitchen and household words, then filtered by a
script: a-z only, 3–7 letters, unique first four letters, no plural twins, a blocklist of homophone
pairs and spelling variants (US/UK), and of unkind or double-meaning words; the excluded words
were read one by one. `words.test.ts` keeps those properties.

## Tests
`server/src/{auth/hash,auth/rules,auth/lifecycle,routes/accounts,routes/sessions,ratelimit,validate,words}.test.ts`
and new cases in `config.test.ts`: 146 new tests, server 191 in 12 files, about 7 s with one
worker (rows SV2.1 to SV2.7 in `docs/TESTING.md`). Highlights: the lifecycle story ending with no
row in any table that mentions the account; wrong password, unknown name and impossible name give
identical answers with one hash run each; a locked-out real name and a locked-out unknown name give
identical sequences; two simultaneous claims of one name, exactly one wins through the unique
index; a hash upgrade on sign-in; tokens of signed-out and deleted devices fail at once; the idle
job at exactly 13 months; logs at `trace` free of every secret.

Smoke test of the bundle (`node server/dist/server.mjs`, `pglite:memory`, port 8792, real cost):
health, create, claim, sign-in, a wrong password and an unknown name (same answer), devices,
delete, then `unknown_device`.

## Left / for others
- **U5:** use `requireDevice(app, req)`; reference `accounts` with `ON DELETE CASCADE` (the
  lifecycle test scans every table); add the garden to the export with `app.exportParts`.
- **U6:** store the token; branch on `error` codes, not statuses (`401` is `unauthorized`,
  `unknown_device`, `bad_credentials` or `current_password_required`); show the garden key from
  claim, new key and recovery once; `PUT /v1/me/password` without `current` works only within a
  day of this device's sign-in; sign-in and recovery answer `username`; `429` has `Retry-After`.
- **U10:** pairing creates a device with `newId`/`newToken`/`tokenHash` in a `tx`, `signed_in_at`
  null; add its limits to `DEFAULT_RULES`.
- **U13:** add `display_name`, `friend_code`, `visibility` in migration 004, extend `GET /v1/me`
  and the export; friend codes from `WORDS`.
- **U19, look first at:** the fresh-device password change (24 h), the name lockout as a denial of
  sign-in, the small common-password list, the in-memory limits (per instance, lost on restart),
  `TRUST_PROXY` for the chosen host, older-cost hashes timing differently until upgraded.
- **U20:** schedule `deleteIdleUnnamedAccounts` nightly; set `TRUST_PROXY` for the host.
