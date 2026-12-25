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
- **`devices.signed_in_at`** is when this device last proved the password or the key. It is shown in the
  export and allows nothing: a password change always takes the current password (ADR 0422).
- **Changes that meet:** sign-in, recovery, a new key and a password change write only while the hash they
  checked is still the stored one, so an old password or key cannot slip in beside a change.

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
  const device = await requireDevice(app, req); // { id, accountId, named }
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

## The upkeep

`deleteIdleUnnamedAccounts(db, now, batch = 500)` (`server/src/auth/cleanup.ts`) deletes unnamed
accounts whose `last_seen_at` is more than 13 calendar months before `now` (Postgres interval
arithmetic), in batches, and returns the count. `deleteIdleDevices` does the same for devices of named
accounts. `runUpkeep(db, now)` (`server/src/upkeep.ts`) runs both, with `deleteExpiredInvites` and
`deleteEndedWindows`; `main.ts` calls it at the start and every 12 hours.

# Client (`src/account/`, phase 16, U6)

The browser half: the API client, the device's account record, the sync engine (U7) and the
first-run lifecycle (U11); the account UI (A1) builds on them. Decisions: ADR 0408 (flags), ADR 0407
(the CSP), ADR 0409 (the engine), ADRs 0400, 0411 and 0414 (the lifecycle). Signed out, no request
is sent and nothing is synced **until the first finished session**, when the lifecycle creates an
unnamed account in the background (see The lifecycle). Once the device holds an account record,
the engine syncs the garden by itself (see Syncing).

## Invisible until released

| Switch | What | Where |
|---|---|---|
| Build | `VITE_API_URL` non-empty: the layer is built (its own chunk) and the CSP `<meta>` is added. Without it the dynamic import is dropped and the site is the same as before | `flags.ts › accountsBuilt`, `vite.config.ts` |
| Run | `?accounts` (until released). `ACCOUNTS_RELEASED = true` is the release | `flags.ts › accountsOn(location)` |
| Dev | `?dev&api=<url>` overrides the API origin, with a loopback address only (not under the CSP of a build for another origin) | `flags.ts › apiBase(location)` |

`main.ts` has one import (`flags.ts`) and one line: `if (accountsOn(location)) void
import('./account').then((m) => m.start({ store, clock, dev }))`. `start` makes the client, the
account store and the sync engine, wires the browser's events and returns `{ api, accounts, sync }`.

## Files

| File | Role |
|---|---|
| `flags.ts` | the switches above |
| `wire.ts` | `API_ERROR_CODES`, the request and answer types, hand-written readers (`null` for anything not the documented shape) |
| `api.ts` | `createApi({ base, token, fetch?, timeoutMs? })`: one method per route that exists today |
| `friends.ts`, `friend-invite.ts` | the Friends store and the `?friend=` invite link (docs/systems/friends.md › Client) |
| `account-store.ts` | the record under `studysprout:account`, its reader, change notification |
| `debug.ts` | `sprout.account` (`?dev` only) |
| `csp.ts` | `buildCsp(apiUrl)` for `vite.config.ts`; not in the bundle |
| `sync.ts` | the sync engine: the loop, triggers, backoff, backups, tabs, status (docs/systems/sync.md) |
| `sync-meta.ts` | the engine's memory per account (the base and its revision) in IndexedDB `studysprout-sync` |
| `lifecycle.ts` | the first-run flows (U11): the silent account, the naming tip's facts, re-registration after `unknown_device`, a sign-in that holds the device's own account, the preview and the choices when two gardens meet |
| `index.ts` | `start()`: the chunk's entry; wires the engine and the lifecycle, `storage`, `online`, `visibilitychange`, `pagehide`; offers the tip facts to the UI (`offerTipFacts`); returns `{ api, accounts, sync, localOnly, setLocalOnly, forget, lifecycle }` and loads the account UI (`src/ui/account/attach.ts`), then friends and visits |
| `testing.ts`, `sync-testing.ts` | tests only: routes the client's `fetch` into a server `app.inject()`; devices, tabs, timers and locks around the engine |

## The API client

Every call resolves (never throws, never retries: the sync engine owns backoff) to one of:

| `kind` | Meaning | Detail |
|---|---|---|
| `ok` | the documented answer | `status`, `value` (`undefined` for 204) |
| `error` | the server refused | `code` (see `API_ERROR_CODES`, or `unknown` for a code this client has never heard of), `status`, `message`; `precondition_failed` has `current` (`{ revision, schemaVersion, doc }`, all null when the account has no garden); `invalid` has `path`; `too_many_requests` has `retryAfterSeconds` |
| `outdated` | `409 client_outdated` (`side: 'client'`: the stored garden is newer than this app, stop syncing, ask the service worker for an update) or `409 server_outdated` (`side: 'server'`: back off and retry later) | |
| `unreachable` | `reason`: `network` (offline, DNS, refused), `timeout` (8 s by default, covers the body), `server` (any 5xx), `bad-answer` (a 2xx that is not the documented shape, such as a captive portal) | |

- **Branch on `code`, never on `status` alone**: four different errors are `401` (`unauthorized`,
  `unknown_device`, `bad_credentials`, `current_password_required`). An unknown name, an impossible
  name and a wrong password are one result (`bad_credentials`, one message).
- **A signed-out call is not sent.** With no token, an authenticated method answers
  `{ kind: 'error', code: 'unauthorized', status: 0 }` at once.
- **`unknown_device`** means the server no longer knows this token (signed out elsewhere, deleted,
  idle-deleted): the sync engine clears the record and shows the signed-out state. The client does
  not clear it by itself.
- **Garden:** `getGarden(known?)` answers `{ changed: true, revision, schemaVersion, doc }` or, for
  a matching `known` revision (`If-None-Match`), `{ changed: false, revision }`. `doc` is `unknown`:
  the sync engine migrates it with the core before merging. `putGarden(ifMatch, doc,
  schemaVersion = STATE_VERSION)` takes the held revision or `'*'` (the first write), sends gzip when
  `CompressionStream` exists, and answers `{ revision, schemaVersion, clientOutdated }`:
  `clientOutdated` is true when the answer's `schemaVersion` is higher than the one sent (the
  server migrated the document up; this app must update before it writes again).
- **Requests** carry `Authorization: Bearer <token>` only on authenticated routes, `credentials:
  'omit'`, `cache: 'no-store'` and `referrerPolicy: 'no-referrer'`. The token is not in any result
  or message, and the client never logs.
- **Methods:** `createAccount`, `claim`, `me`, `changePassword`, `newGardenKey`, `deleteAccount`,
  `exportAccount`, `signIn` (password or garden key), `recover`, `signOut`, `devices`,
  `removeDevice`, `removeOtherDevices`, `getGarden`, `putGarden`, and the friends methods
  (docs/systems/friends.md › Client). Pairing comes with its routes.

## Keeping the client and the server from drifting

The server's routes return inline objects and export no wire types, and `server/` must not import
from `src/account`, so the client writes the types once (`wire.ts`) and **checks them against the
running server in `wire.test.ts`**: (1) every `error` code the server's sources can send is in
`API_ERROR_CODES` and no listed code is unused; (2) for each answer, the real server is called
and the keys of its answer equal the keys the client's reader requires, and the reader accepts it.
A server change that adds, renames or drops a field or code fails that test. The garden document
is the core's own `GardenState` and `STATE_VERSION`, shared by both sides. (A type-level check
needs the server to export its answer types; until it does the runtime check is the guard.)

## The account store

`createAccountStore(storage, { clock, onRecovered?, onError? })` (`storage` is `localStorage` or
null, which keeps the record in memory for the page).

- **Key `studysprout:account`**, value `{ version: 1, accountId, deviceId, token, claimed,
  username? }`. Nothing else: no garden, no document, no revision (the sync engine keeps its base in
  IndexedDB). The garden's key `studysprout:v1` is never read or written here, and the account
  record is not in the garden export.
- **Reader:** `readAccountRecord(raw)` never throws. Absent is signed out; the first, unversioned
  shape is accepted; bad JSON, a missing or oversize field or a newer `version` is unreadable.
  An unreadable value is copied to `studysprout:account:corrupt:<now>` (from the `Clock`), the key
  is cleared and the device is signed out; if the copy cannot be written the original stays.
- **API:** `status()` (`{ signedIn, accountId, deviceId, claimed, username }`, no token), `token()`
  (for the API client), `set`, `update`, `clear`, `reload()` (read again after another tab wrote:
  `start()` calls it on the `storage` event), `subscribe(fn)` (called with the status on a change).
- **The token** is never logged, never in an error, never on `window`; `sprout.account.status()`
  has `hasToken`.

## `sprout.account` (`?dev&accounts`)

`status()`, `create(deviceName?)` (an unnamed account), `claim(name, password)` (answers the garden
key, shown once), `signIn(name, password | { gardenKey }, deviceName?)`, `signOut()` (clears the
record unless the server was unreachable), `me()`, `pullGarden()` (remembers the revision),
`pushGarden(ifMatch?)` (writes `sprout.state()` over the remembered revision, `'*'` before any).
`sync()` runs the engine now (also during a backoff) and answers its status, `syncStatus()` reads
it, `settled()` resolves once no sync runs (with the status), `link('combine' | 'remote')` runs the
engine with that choice; `devices()`, `changePassword(next, current?, signOutOthers?)`,
`newGardenKey(password)` and `deleteAccount(proof?)` (clears the record on success);
`lifecycle.status()`, `settled()` (no account being made), `namingOffered()`, `preview()`,
`choose(choice)`, `backups()`; `friends` is the Friends store itself. Results are the client's, with tokens removed. The first methods are thin on purpose: no merging,
no retry; the engine does that.

## The lifecycle (`lifecycle.ts`, U11; ADRs 0400, 0411, 0414)

```ts
createLifecycle({ store, clock, api, apiWith(token), accounts, sync, storage, world, localOnly, setLocalOnly, forget, deviceName, timers?, locks?, silent? }): Lifecycle
// start() stop() status() subscribe(fn) whenIdle() onOnline() onVisible() localOnlyChanged(on)
// tipFacts() tipFollowed() signedIn(record) preview() choose(choice) backupFile(key)
```

Nothing here waits in front of the timer: every call runs in the background, a failure only
schedules another try, and nothing is shown outside the account UI.

| Moment | What happens |
|---|---|
| a session completes in this tab (`session/complete` raising `stats.completed`), no account, not "this device only", not signed out elsewhere | `studysprout:account-wanted` = `'1'`; `POST /v1/accounts` under the Web Lock `studysprout-account-create`; the unnamed record is set and the engine's first push follows. Unreachable or refused: tried again after 5 s, 10 s … 5 min (or `Retry-After`), on `online`, on visible, at the next start, at the next finished session |
| `SILENT_ACCOUNTS = false` | none of the above: signing up is the only way an account is made (ADR 0400) |
| the engine pauses `device-removed` after an **unnamed** record | the old base is forgotten and a new unnamed account made at once; the engine pushes the whole garden (`If-Match: *`) |
| … after a **named** record | nothing: the garden stays, the person is told and can log in again, no account is made in its place |
| a login or a reset (`signedIn(record)`) | the device's own record and its "this device only" choice are held; the new record is set; an empty device takes the account's garden (`link('remote')`), otherwise a sync: the same garden merges by itself, another one pauses `unlinked`. After a sync of the new account, the held unnamed account is signed out on the server (deleting it) and its base forgotten |
| two gardens meet (`unlinked`, `replaced`) | `preview()` pulls the account's garden and counts *here*, *there* and `mergeGardens(null, local, remote)` *together* (with its notes) without applying anything; `choose('combine' \| 'remote' \| 'local')` runs `sync.link(…)` and returns the backup key (one is kept even when nothing changed here), the notes and the garden after; `choose('leave')` signs out of the named account and puts the held record back (or "this device only") |
| a kept copy as a file | `backupFile(key)`: the backup as the ordinary export (`study-sprout-garden-<date>.json`); *Import a garden…* brings it back |

**The sign-up tip** (`name-garden`, ADRs 0400, 0425): `tipFacts()` is `{ accounts: true, naming }`, with
`naming` true while the garden is unnamed, not "this device only" and not signed out elsewhere. The
core adds: no active session, and 3 finished sessions or 60 focused minutes. The lifecycle retires
it when a session starts while it was relevant, when the garden is named (the record's `claimed`),
when "this device only" is chosen, and when a sign-up or login dialog or the guest menu opens while it is relevant (`tipFollowed`).

## Syncing

Decisions and details: ADR 0409, `docs/systems/sync.md › The engine`. The garden on the device stays
the working copy: nothing in the app waits for the network, and a signed-out device never sends.

**When.** The tab holding the Web Lock `studysprout-sync` syncs (the others take in what it saves);
without Web Locks every tab syncs. A sync starts: at `start()` (once the garden has painted), 5 s
after the first local change (later changes do not move it), when the page becomes visible, on
`online`, every 30 minutes while visible, and after a failure on the backoff (5 s, 10 s … 5 min, or
the server's `Retry-After`). On `pagehide` a changed garden under 60 KB is sent with `keepalive`.
A sync pulls (`If-None-Match`), merges with the garden as it is after the answer, applies the result
(`sync/apply`, saved at once), saves its base and pushes with `If-Match`; a lost race merges again.

**Status** (`sync.status()`, for the sheet; no token, no document): `state` is `idle` (in step; "Kept
safe"), `syncing`, `offline` (`network`, `timeout`, `server`, `bad-answer`; "Waiting for a
connection"), `error` (`overflow`, `conflict`, `server-outdated`, `rate-limited`, `too-large`, `rejected`,
`bad-remote`; retried on the backoff) or `paused`. A pause waits for a person or a reload: `signed-out`,
`device-removed` (the server forgot this device; the record is cleared, the garden stays),
`client-outdated` (the server's garden is newer than this app), `replaced` (an import or reset
replaced the garden) and `unlinked` (another garden is on the server, and this one has no history
with it); `link('combine' | 'remote')` is the way out of the last two. Also `leader` (this tab
syncs), `lastSyncedAt`, `nextAttemptAt`, `failingSince`, `unsynced` (changes the server may not hold), `skewMs`
(the server's clock minus this one, read from the `Date` header; reported, never corrected) and
`notes` (what the last merge did that a person might notice).

**What stays on the device.** The garden on view (`scenery`) and `settings.notifications` never
leave it (they go out as neutral values and a merge keeps the device's own). The account record
(token, ids) is in `studysprout:account`, the engine's base in IndexedDB, backups before risky
merges in `studysprout:backup:<ts>` (the last 3). The server holds the garden: plants, pressed
flowers, sessions, the log, schedules, settings and tips. Other tabs of the browser share one
document (`studysprout:v1`) and keep each other's changes (docs/systems/sync.md › Several tabs).

## The account UI (A1, ADR 0425)

What a person sees, with every word, is `docs/research/accounts-ux.md`. This is how it is built.
Without `?accounts` (or a build without an API URL) nothing of it exists: Garden data and the corner
are as they always were.

| File (`src/ui/account/`) | Role |
|---|---|
| `attach.ts` | `attachAccount(deps)`: waits for the UI's host, makes the shell and every dialog, answers imports and what the engine reports |
| `shell.ts` | the account button, its menu, `AccountShell` (what friends and visits build on) |
| `status.ts` | pure: the sync line's words, when a choice is waiting, the button's name |
| `model.ts` | pure: the server's name and password rules, the words for every failure, devices, the code file, the two gardens' table, choices and notes |
| `auth.ts` | sign up, log in, reset password: three dialogs that swap in place |
| `code.ts` | "Save your recovery code" (the API's `gardenKey`) |
| `choose.ts` | two gardens, one choice |
| `settings.ts` | Settings with its tabs; change password and new code as views inside it |
| `leave.ts` | log out, delete account |
| `backup.ts` | *Automatic backup*, a guest's row at the end of Garden data |
| `room.ts` | the button's room beside the tools before the chunk loads (in the entry chunk) |

- **Host.** `ui/index.ts` offers an `AccountHost` behind a literal `VITE_API_URL` test (the end of
  `garden-data.ts`). `addDialog` is the only way to add a dialog: it gives it the page lock and the
  focus return.
- **Person or guest.** `shell.user().signedIn` means *has a username*. The silent account is a guest's
  backup and is never called an account.
- **After a login** the dialog stays busy until `lifecycle.signedIn` resolves, so the garden is there
  when it closes. If two gardens meet, the choice opens next; `openAuth`'s `then` runs once that dialog
  has closed and the person is still logged in. With a `then` there is no toast: the next dialog would hold
  it back until it is stale.
- **The code** stays in memory until its box is ticked; the menu then has *Save your recovery code* and
  the avatar an *!*. A reload or a log out forgets it.
- **Settings comes back** after a new code and after a cancelled delete: one dialog is open at a time, so
  opening either closes it. A new code closed without the tick does not: the *!* must be in view.
- **Two gardens** (ADR 0411's numbers, choices and backups). It opens by itself only after the
  person's own login or import, else it waits behind the *!*. A **guest** is never asked: after their
  import `choose('local')`, and for any other reason their backup stopped `choose('combine')`, which
  loses nothing.
- **Logged out elsewhere:** the username stays in the page for the login field; the toast waits for the
  end of a session. The server often refuses the device before the UI's chunk is here, so `start()` passes on
  who the page opened as (`startedAs`).
- **Rules shown before sending** are checked against the server's own validators
  (`model.test.ts`, a table and 2,000 seeded strings each). Reserved names and common passwords stay the
  server's to refuse. Server text is never shown.
- **Password managers:** real forms, `username`, `new-password`, `current-password`, a hidden read-only
  `username` beside a lone password, no blocked paste; the recovery code is `autocomplete="off"`.
- **Device names** are coarse: "Chrome on Mac" from the user agent (`deviceLabel`), never more.

## CSP

See ADR 0407. A build with `VITE_API_URL` gets a `<meta http-equiv="Content-Security-Policy">` in
`index.html` and `studio.html` (same origin, same storage): `connect-src` allows `'self'` and exactly
the API origin. The default build has none.
