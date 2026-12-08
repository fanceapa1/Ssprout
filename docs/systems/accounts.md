# Accounts (server)

The account lifecycle on the API server (phase 16, U4): silent device accounts, naming them,
signing in on other devices, recovery with the garden key, signed-in devices, deletion and the idle
rule. Plan: `docs/research/user-gardens.md` §2 and §5.5–5.9. Decisions: ADR 0406 (auth) and ADR
0407 (CORS and rate limits). Routes, error codes and settings are listed in `docs/systems/server.md`.
The client side (`src/account/`) is U6's.

## Lifecycle

```
POST /v1/accounts ──► unnamed account + device A (token A)
        │  (first finished session; nothing shown to the user)
        ▼
POST /v1/accounts/claim {username, password} ──► named; garden key shown once
        │
        ├─ POST /v1/sessions {username, password | gardenKey} ──► device B (token B)
        ├─ GET /v1/devices · DELETE /v1/devices/:id · DELETE /v1/devices/others
        ├─ PUT /v1/me/password ──► other devices signed out (default)
        ├─ POST /v1/me/garden-key {password} ──► a new key; the old one stops
        ├─ POST /v1/sessions/recover {username, gardenKey, newPassword} ──► only this device; new key
        ├─ DELETE /v1/sessions/current ──► this device out
        └─ DELETE /v1/me {password | gardenKey} ──► everything gone at once
```

- **Unnamed account:** one row in `accounts` with no name or hashes, one in `devices`. It can be
  deleted with its token alone. When its only device signs out it is deleted at once (nothing could
  reach it again). Otherwise, if not seen for 13 calendar months, `deleteIdleUnnamedAccounts` removes
  it; the device then gets `401 unknown_device` and creates a new account (plan §2.11).
- **Named account:** `username`, `password_hash`, `key_hash` and `claimed_at` are set together (a
  check constraint). Never deleted for inactivity.
- **Fresh device:** `devices.signed_in_at` is when this device last proved the password or the key
  (claim, sign-in, recovery, a password change that gave the current password). Within 24 hours it
  may change the password without the current one.

## Data (`server/migrations/001-accounts.sql`)

| Table | Columns | Notes |
|---|---|---|
| `accounts` | `id` uuid, `created_at`, `last_seen_at`, `claimed_at`, `username`, `password_hash`, `key_hash` | `username` canonical and unique where set (partial unique index); `accounts_unclaimed_idle` index on `last_seen_at` for the cleanup |
| `devices` | `id` uuid, `account_id` → accounts **on delete cascade**, `token_hash` (SHA-256 hex, unique), `name` (1–64 chars), `created_at`, `last_seen_at`, `signed_in_at` | indexed by account |

Every table another task adds for an account (`gardens`, pairings, friends) must reference
`accounts` with `ON DELETE CASCADE` (or `SET NULL` where the plan says so): deleting the row in
`accounts` is the whole deletion. `lifecycle.test.ts` scans **every** table for the deleted id, so a
table that forgets the cascade fails it.

All times are written from the injected clock (`app.auth.now()`), never `now()` in SQL, so tests
are deterministic.

## Secrets

| Secret | Made by | Kept as | Shown |
|---|---|---|---|
| device token | 32 random bytes, base64url | SHA-256 hex | once, in the answer that creates the device |
| password | the user (NFKC) | Argon2id PHC string | never |
| garden key | 6 words of `server/src/words.ts` | Argon2id PHC string of the canonical form | once, at claim, new key and recovery |

Argon2id is Node's built-in `crypto.argon2` at OWASP's floor (m=19456 KiB, t=2, p=1), raised by
`ARGON2_*`. A hash below the current cost is replaced at the next successful sign-in with it.

## Names and passwords

- **Sign-in name:** NFKC, lower case; `a-z`, `0-9`, single `.`/`-`/`_` between them; 3–32; a letter;
  not reserved (`server/src/auth/names.ts`). Only the owner ever sees it.
- **Password:** 8–128 code points after NFKC, not common, not a run, not (mostly) the name
  (`server/src/auth/passwords.ts`).
- **Garden key:** six words, typed back in any case with any separators.

## The word list (`server/src/words.ts`)

1,024 words (6 × 10 bits = 60 bits a key), 3 to 7 letters, sorted. Garden and everyday words chosen
by hand from candidate lists, then filtered by a script and checked by `words.test.ts`:

- lower-case `a-z` only, each word once, **unique first four letters** (a typed prefix of four
  letters names one word);
- no plural or `-s` twin of another word;
- no word of a homophone pair or with two spellings (rose/rows, sea/see, pear/pair, harbor/harbour,
  paw/pour, stork/stalk, moor/more …; the list in the test);
- no unkind, frightening or rude word, including garden words with a second meaning (hoe, tit,
  booby, pansy, weed, pot, …).

U13 draws friend codes from the same list.

## Using it from other routes (U5, U10, U13)

```ts
import { requireDevice } from '../auth/device.ts';
app.get('/v1/garden', async (req) => {
  const device = await requireDevice(app, req); // { id, accountId, named, signedInAt }
  …
});
```

- `requireDevice` answers `401 unauthorized` / `401 unknown_device`, counts the per-device limit and
  refreshes `last_seen_at` (at most hourly). Use it on every device route.
- Add your part of the export: `app.exportParts.set('garden', (db, accountId) => …)` in your route
  function; `GET /v1/me/export` includes it under that key.
- Rate limits: `enforce(app.auth.rates, app.auth.now(), [[name, rule, key]])` with a rule from
  `app.auth.rules` (add yours to `DEFAULT_RULES` in `server/src/ratelimit.ts`).
- Tests: `authApp(db, seed)` (`server/src/auth/test-app.ts`) gives an app with a fake clock, a
  seeded random source and the test-only hash cost; `newAccount(app)` and
  `namedAccount(app, name, password)` make devices; `bearer(token)` makes the header.
- Pairing (U10) creates a device for an existing account: insert into `devices` with
  `newId`, `newToken`, `tokenHash` (`server/src/auth/secrets.ts`) inside a `tx`, set `signed_in_at`
  only if the approval proved a secret (it does not: leave it null).

## The idle job

`deleteIdleUnnamedAccounts(db, now, batch = 500)` (`server/src/auth/cleanup.ts`) deletes unnamed
accounts whose `last_seen_at` is more than 13 calendar months before `now` (Postgres interval
arithmetic), in batches, and returns the count. Nothing schedules it yet: the deploy task (U20)
runs it nightly, or a later task adds a timer to `main.ts`.
