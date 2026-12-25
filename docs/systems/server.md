# Server

The API process for user gardens (phase 16, `docs/research/user-gardens.md` §5.4, ADR 0405). It
lives in `server/`, is built into one file and never ships to the browser. The site does not
import it and nothing under `src/` depends on it. This page covers the skeleton (U2): the process,
the database layer, migrations and CORS, and lists every route. The account lifecycle is in
`docs/systems/accounts.md` (U4); the garden routes (U5) are described below, the sync client in
`docs/systems/sync.md`, the friends and visit routes (U13, U14) in `docs/systems/friends.md`.

## Run it

```sh
npm run server:dev       # tsx watch; DATABASE_URL defaults to pglite:./.data/dev (gitignored), port 8787
npm run server:build     # one bundled file: server/dist/server.mjs (gitignored)
npm run server:start     # node server/dist/server.mjs
PORT=8791 DATABASE_URL=pglite:memory npm run server:dev    # another port, nothing kept
curl http://127.0.0.1:8787/v1/health                       # {"ok":true,"version":"0.1.0"}
```

The bundle needs only Node 24 and its environment: the migrations are inside it, `pg` and Fastify
are bundled. `@electric-sql/pglite` is a dev dependency, kept out of the bundle and loaded only for
a `pglite:` URL, so a production install never needs it.

The other entry, `server/dist/function/index.mjs` (`server/src/neon.ts`), answers one `fetch(request)` for hosts that call
instead of connect: `docs/systems/deploy.md`. It alone reads `CLIENT_ADDRESS`. The version ends in the build's commit (`0.1.0+abc1234`).

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | 1 to 65535 |
| `DATABASE_URL` | `pglite:memory` (required when `NODE_ENV=production`) | `pglite:memory`, `pglite:<folder>` or `postgres://user:password@host/db` (`postgresql://` too). `?sslmode=require` turns TLS on, always with the certificate checked; production refuses a public host without it, and `no-verify` or `prefer` anywhere |
| `DATABASE_CA_CERT` | none | a PEM root certificate, for a database host that signs its own |
| `DATABASE_POOL_MAX` | `5` | connections per process, 1 to 50 |
| `DATABASE_MAX_MB` | none | above this size new accounts and gardens answer `503 storage_full` (ADR 0422) |
| `TRAFFIC_DAY_MB` | none | what reading gardens may take of the host's traffic in a day, all clients together; past it `429` (ADR 0423) |
| `ALLOWED_ORIGINS` | none (required when `NODE_ENV=production`) | comma-separated origins, each exactly as a browser sends it: `https://<owner>.github.io` (no path, no trailing slash) |
| `HOST` | `127.0.0.1`; `0.0.0.0` when `NODE_ENV=production` | the address to bind |
| `NODE_ENV` | unset | `production` turns on the stricter defaults above and drops the loopback CORS origins |
| `LOG_LEVEL` | `info` | `fatal` to `trace`, or `silent` |
| `TRUST_PROXY` | off | how to find the client address behind a proxy: a hop count (`1` to `10`) or comma-separated proxy IPs/CIDRs. Never `true` (refused). Off means the socket address and `X-Forwarded-For` ignored (ADR 0407). `main.ts` in production wants it said: a hop count, or `false` |
| `ARGON2_CONCURRENCY` | `2` | hashes at once in one process, 1 to 64; each takes `ARGON2_MEMORY_KIB` |
| `ARGON2_MEMORY_KIB`, `ARGON2_PASSES`, `ARGON2_PARALLELISM` | `19456`, `2`, `1` (OWASP's floor) | Argon2id cost for new hashes; may only be raised (at most 1048576 KiB, 20, 16). Older hashes upgrade at the next sign-in (ADR 0406) |

A bad value stops the process before it listens, with a message that names the variable and never
repeats the database URL (`Configuration error: PORT must be …`, exit code 1).

## CORS

An `Origin` header is allowed when it is in `ALLOWED_ORIGINS`, or, outside production, when it is
`http://127.0.0.1:<port>` or `http://localhost:<port>`. Any other origin gets `403` with
`{ error: 'origin_not_allowed' }`, for a preflight and for a real request. A request with no
`Origin` (curl, another server) is served. Methods GET, PUT, POST, PATCH, DELETE; request headers
`Authorization`, `Content-Type`, `Content-Encoding`, `If-Match`, `If-None-Match`; response headers
`ETag`, `Retry-After` and `Date` are exposed to scripts (the client reads `Date` for the clock skew); preflights are cached for 7200 s.

## Routes

All under `/v1`, JSON in and out. "device" means `Authorization: Bearer <token>`; auth routes take
at most 4 KiB, refuse unknown fields (`400`) and non-JSON bodies (`415`), and answer with
`Cache-Control: no-store`. Times are ISO strings.

| Route | Auth | Body → answer | Errors |
|---|---|---|---|
| `GET /health` | — | → `{ ok, version }` | — |
| `POST /accounts` | — | `{ deviceName }` → `201 { accountId, deviceId, token }` (unnamed) | 400, 429 |
| `POST /accounts/claim` | device | `{ username, password }` → `{ username, gardenKey }` | 409 `already_named`, 409 `username_taken`, 422 `bad_username`, 422 `weak_password`, 429 |
| `GET /me` | device | → `{ accountId, named, username, createdAt, claimedAt }` | — |
| `PUT /me/password` | device (named) | `{ current?, next, signOutOthers? = true }` → `{ signedOut }` | 401 `current_password_required` (no `current`), 401 `bad_credentials`, 409 `not_named`, 422 `weak_password`, 429 |
| `POST /me/garden-key` | device (named) | `{ password }` → `{ gardenKey }` (replaces the old key) | 401 `bad_credentials`, 409 `not_named`, 429 |
| `DELETE /me` | device | named: `{ password }` or `{ gardenKey }`; unnamed: no body → `204` | 401 `current_password_required`, 401 `bad_credentials`, 429 |
| `GET /me/export` | device | → `{ exportedAt, account, devices, …parts }` (no hashes; other areas add parts) | — |
| `POST /sessions` | — | `{ username, password }` or `{ username, gardenKey }`, plus `deviceName` → `201 { accountId, username, deviceId, token }` | 401 `bad_credentials` (one answer for unknown name and wrong secret), 429 |
| `POST /sessions/recover` | — | `{ username, gardenKey, newPassword, deviceName }` → `201 { accountId, username, deviceId, token, gardenKey }`; every other device is signed out | 401 `bad_credentials`, 422 `weak_password`, 429 |
| `DELETE /sessions/current` | device | → `204` (an unnamed account with no device left is deleted) | — |
| `GET /devices` | device | → `{ devices: [{ id, name, createdAt, lastSeenAt, current }] }` | — |
| `DELETE /devices/:id` | device | → `204` | 404 `no_such_device` (unknown, malformed or another account's) |
| `DELETE /devices/others` | device | → `{ signedOut }` | — |

| `GET /garden` | device | `If-None-Match: <rev>` → `200 { revision, schemaVersion, doc }` + `ETag`, or `304` | 404 `no_garden` |
| `PUT /garden` | device | `If-Match: <rev>` or `*`, `{ schemaVersion, doc }` (gzip allowed) → `200 { revision, schemaVersion }` + `ETag` | 400, 409 `client_outdated`, 409 `server_outdated`, 412, 413, 415, 422 `invalid`, 428 |
| `GET /friends` | device (named) | → `{ me, friends, incoming, outgoing, invites, blocked }` (`docs/systems/friends.md`) | 409 `not_named` |
| `GET /friends/:id/garden` | device (named) | → `{ displayName, snapshot: { v: 1, gardens: [{ sceneryId, plants: [{ speciesId, slotId, seed, bloomed: 'YYYY-MM' }] }] } }`; an open garden with no plants has `gardens: []` (types `VisitAnswer`, `VisitSnapshot` in `src/core/visit.ts`) | 403 `resting` (one answer: only me, not friends, blocked, unknown or malformed id), 409 `not_named` |
| `PATCH /friends/me` | device (named) | `{ displayName?, visibility?, newFriendCode?: true }` → `{ displayName, friendCode, visibility }` | 409 `no_display_name`, 422 `bad_display_name`, 429 |
| `POST /friends/requests` | device (named) | `{ code }` → `201 { status: 'requested', request }` or `201 { status: 'friends', friend }` | 404 `no_such_code`, 409 `own_code` / `already_requested` / `already_friends` / `no_display_name`, 422 `request_limit` / `friend_limit`, 429 (30 an hour per account, 300 per address) |
| `POST /friends/requests/:id/accept` · `DELETE /friends/requests/:id` | device (named) | accept → `{ friend }`; withdraw or decline (silent) → `204` | 404 `no_such_request`, 409 `no_display_name`, 422 `friend_limit` |
| `POST /friends/invites` · `DELETE /friends/invites/:id` | device (named) | → `201 { id, token, expiresAt }` (7 days, single use); withdraw → `204` | 404 `no_such_invite`, 409 `no_display_name`, 422 `invite_limit`, 429 (10 a day) |
| `POST /friends/invites/accept` | device (named) | `{ token }` → `{ friend }` | 410 `invite_gone` (one answer), 409 `own_invite` / `already_friends` / `no_display_name`, 422 `friend_limit`, 429 |
| `DELETE /friends/:id` | device (named) | remove a friend (silent) → `204` | 404 `no_such_friend` |
| `POST /friends/blocks` · `DELETE /friends/blocks/:id` | device (named) | `{ accountId }` → `204`; unblock → `204` | 404 `no_such_person` / `no_such_block` |
| `POST /friends/reports` | device (named) | `{ accountId }` → `204` (the name as it was is kept for the owner) | 404 `no_such_person` |

Every device route can also answer `401 unauthorized` (no or malformed `Authorization`),
`401 unknown_device` (signed out, deleted, or idle-deleted) and `429` (300 a minute per device). Every
route but the health check answers `429` past 1,200 requests a minute from one address. An address is an IPv4 address or
an IPv6 /64; the /48 around it counts too, with 16 times each budget (`perAddress`).

Every answer carries `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none';
frame-ancestors 'none'`, `Referrer-Policy: no-referrer` and, in production, HSTS for a year.

## Errors

Every error is `{ error: <code>, message: <text> }`. A route throws `new ApiError(status, code,
message)` (`server/src/errors.ts`). Fastify's own client errors (bad JSON, too large) map by
status (`bad_request`, `payload_too_large`, …). A server error is logged and answered as
`500 { error: 'internal', message: 'Something went wrong.' }` with no detail. An unknown route is
`404 { error: 'not_found' }`.

Fastify's own client errors carry a fixed message (`"That request couldn't be read."`), never the
parser's, which can quote the body. Every `429` has `Retry-After` in seconds.

| Code | Status | Meaning |
|---|---|---|
| `bad_request` | 400 | malformed JSON, unknown field, wrong type, missing field, bad `deviceName` |
| `unauthorized` | 401 | no bearer token, or not 43 base64url characters |
| `unknown_device` | 401 | no device has this token (signed out, account deleted or idle-deleted) |
| `bad_credentials` | 401 | wrong password or key, or no such name (one answer) |
| `current_password_required` | 401 | the action needs the password (or key) |
| `origin_not_allowed` | 403 | CORS |
| `resting` | 403 | a friend's garden that is not open to you, whatever the reason |
| `not_found` / `no_such_device` | 404 | no route / not one of this account's devices |
| `already_named` / `username_taken` / `not_named` | 409 | claim twice / name in use / needs a named account |
| `payload_too_large` | 413 | over the route's body limit (4 KiB on auth routes; 4 MiB of raw JSON and 1 MiB gzipped on the garden) |
| `unsupported_media_type` | 415 | not JSON |
| `bad_username` / `weak_password` | 422 | name or password rules (the message says which) |
| `no_garden` | 404 | `GET /garden` before the first write |
| `client_outdated` | 409 | the client's `schemaVersion` is older than the stored document's |
| `server_outdated` | 409 | the client's `schemaVersion` is newer than the server's `STATE_VERSION` |
| `precondition_failed` | 412 | `If-Match` is not the current revision; the body also carries `revision`, `schemaVersion` and `doc` |
| `precondition_required` | 428 | `PUT /garden` without `If-Match` |
| `invalid` | 422 | the document fails the core's validation; the body also carries `path` |
| `own_code` / `own_invite` | 409 | your own friend code or invite |
| `already_friends` / `already_requested` | 409 | already friends / your request already waits (also when it was silently declined) |
| `no_display_name` | 409 | choose a display name before a friend-making action |
| `bad_display_name` | 422 | display-name rules (the message says which) |
| `friend_limit` / `request_limit` / `invite_limit` | 422 | 50 friends (either side) / 20 outgoing requests / 10 waiting invites |
| `no_such_code` / `no_such_request` / `no_such_friend` / `no_such_person` / `no_such_block` / `no_such_invite` | 404 | the friends routes' unknowns (one answer each, whatever the reason) |
| `invite_gone` | 410 | an invite unknown, used, withdrawn, expired or across a block (one answer) |
| `too_many_requests` | 429 | a rate limit (ADR 0407) |
| `busy` | 503 | too many passwords are being checked; `Retry-After: 5` |
| `unavailable` | 503 | the database is asleep, full or out of its hours (ADR 0420); `Retry-After: 30` |
| `storage_full` | 503 | the database is over `DATABASE_MAX_MB`; `Retry-After: 3600` |
| `internal` | 500 | anything else; logged, no detail answered |

## The garden routes (U5, ADR 0410)

One row per account in `gardens` (`002-gardens.sql`): `revision` (starts at 1), `schema_version`,
`doc` (jsonb), `snapshot` (jsonb, nullable), `size_bytes`, `updated_at`; `ON DELETE CASCADE` from
`accounts`. The server compares and swaps; it never merges (ADR 0401).

- **Order of checks:** the device (`401`, per-device rate limit) and `If-Match` (`428`, `400`) come
  first, in an `onRequest` hook, before any body is read or inflated. Then the body (`413`, `415`,
  `400`), `schemaVersion` (`400`, `409 server_outdated`), the document (`422`), then the database.
- **`GET`:** `200` with the whole document and the revision as a strong `ETag` (`"3"`). `If-None-Match`
  takes quoted or bare revisions, a list, weak forms or `*`; a match is `304` with no body (the first
  query reads only revision, version and size; the document is a second one, after its bytes are paid for). No row is `404 no_garden`.
- **`PUT` compare-and-swap:** `UPDATE gardens SET revision = revision + 1, ... WHERE account_id = $1
  AND revision = $7 AND schema_version <= $8 RETURNING revision`, one statement. The first write
  (`If-Match: *`) is `INSERT ... ON CONFLICT (account_id) DO NOTHING RETURNING revision`. No row
  returned means the write lost: a second query reads the current row for the answer. `*` means
  "create": with a garden present it is a `412`, not a match.
- **`412`** carries `{ error, message, revision, schemaVersion, doc }` and an `ETag`, so the client
  merges and retries without another request. A revision named for an account with no garden is a
  `412` with `revision`, `schemaVersion` and `doc` all `null`. Nothing is written.
- **`422 invalid`** carries `path`: the core's own (`plants[1].id`), `version` for a document whose
  `version` is not the declared `schemaVersion`, `$` for the whole document. The message is capped
  and never quotes the document.
- **What is stored:** the document as the core normalises it (`validateState` after `migrate`):
  unknown keys dropped, defaults filled, at the server's `STATE_VERSION`. A valid current document
  comes back unchanged. A string holding a null character is refused (`jsonb` cannot store it).
- **Bodies:** `application/json` only. `Content-Encoding: gzip` is inflated with
  `maxOutputLength` of 4 MiB (an inflation past it is `413`, so a small body cannot grow without
  limit); an unknown encoding is `415`, broken gzip `400`. The wire limit is 4 MiB + 64 KiB; the
  raw JSON cap is 4 MiB, and what is stored may gzip to 1 MiB (`GARDEN_PACKED_MAX`), however it was sent. A response over 1 KiB is gzipped when `Accept-Encoding` allows (`Vary:
  Accept-Encoding`); the `ETag` names the revision, not the encoding.
- **Limits:** 300 requests a minute per device, 60 writes a minute per account.
- **Growth (ADR 0423):** a garden may always grow by 64 KB a day; beyond that by 8 MB a day per account and 128 MB
  per address. A save that is refused or loses the race gives its share back (`take`).
- **Bytes read (ADR 0423, `traffic.ts`):** `GET /garden`, the `412`, the export, visits and the friends list pay size × 1.5 (gzipped) or
  × 2.5 (plain) before the document leaves the database: 20 MB an hour and 40 a day per account, 60 and 100 per address,
  `TRAFFIC_DAY_MB` a day for all. Past one it is `429`. A `304` and a save pay nothing. A new route that sends a garden calls `spendGarden` first.
- **Export:** `GET /me/export` has `garden: null` or `{ revision, schemaVersion, updatedAt, doc }`.
- **Logs:** request logs carry the method and the route pattern only (`/v1/friends/:id/garden`); a document never reaches them
  (`garden.test.ts` logs test).
- **Visit snapshot (ADR 0417):** each write stores `gardenSnapshot(state, visit_salt)` (`garden-snapshot.ts`) in
  `snapshot`. A row saved before that has `null`: `storedOrDerived` (`garden-snapshot.ts`) derives it from
  the document on the first visit or friends list and stores it over that revision only.
- **Concurrency:** under Postgres the second of two writers over one revision waits on the row lock
  and re-checks `revision` after the first commits (READ COMMITTED), so it updates no row. PGlite
  runs statements one at a time, which gives the same answer; the test proves the outcome, and
  real parallelism is Postgres's row lock.

## Logs

Request logs carry the method, URL, status and time only: no headers, no body, no client address
(`loggerOptions` in `app.ts`). Database error `params` and `detail` are redacted. Keep secrets out
of URLs; auth routes take them only in bodies. `lifecycle.test.ts › logs` checks this at `trace`.

## Layout

```
server/src/main.ts       read config, open the database, migrate, listen, close on SIGINT/SIGTERM
server/src/app.ts        buildApp({ db, config }) -> Fastify instance (use app.inject() in tests)
server/src/config.ts     loadConfig(env), ConfigError
server/src/db.ts         the Db interface and its adapters
server/src/migrate.ts    migrate(db, migrations), loadMigrations(), bundledMigrations()
server/src/errors.ts     ApiError
server/src/routes/*.ts   one file per area: health, accounts (/accounts, /me), sessions (/sessions, /devices), garden (/garden), friends (/friends), visit (/friends/:id/garden)
server/src/garden*.ts    garden.ts (limits, checkGardenDoc), garden-http.ts (gzip in and out), garden-snapshot.ts (the visit snapshot of older rows)
server/src/auth/         hash (Argon2id), secrets (tokens, ids, garden keys), names, passwords, device (requireDevice),
                         context (createAuth), answers (error answers), cleanup (idle accounts), testing + test-app (tests)
server/src/ratelimit.ts  RateLimitStore, MemoryRateLimitStore, DEFAULT_RULES, enforce(), enforcePerAddress(), take()
server/src/traffic.ts    what reading a garden costs, and its budgets
server/src/validate.ts   readBody and field readers
server/src/words.ts      the 1,024 garden words and the friend-code format
server/src/friends/      names (display names), codes (friend codes, invite tokens), limits, store (SQL, friendTx)
server/src/test/helpers.ts   testConfig(), openTestDb()
server/migrations/NNN-*.sql
server/build.mjs         the esbuild bundle
server/tsconfig.json     Node types, no DOM; includes server/src and src/core
```

`buildApp({ db, config, auth?, logStream? })` decorates the instance with `app.db`, `app.config`,
`app.auth` (clock, random source, hasher, rate store and rules; tests inject them through `auth`)
and `app.exportParts`. A route file exports a function
that takes the instance and registers its routes; `buildApp` calls it.

## The `Db` contract

```ts
interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
```

- Hand-written SQL with `$1` placeholders. No ORM.
- **Without `params`, a call may hold several statements** (a migration file does) and returns the
  rows of the last. With `params`, one statement.
- **`tx`** runs `fn` in a transaction: it commits when `fn` returns and rolls back everything when
  it throws. The `db` passed to `fn` is bound to that transaction: use it, never the outer one
  (on PGlite the outer one waits for the transaction to end, so it would never return). A `tx` on
  that inner `db` is a savepoint, so an inner failure rolls back only itself. `close()` is not
  available inside.
- **Row types are the same on both adapters**: `int8` is a `number` when it is a safe integer and
  a `bigint` otherwise (PGlite's behaviour; the `pg` adapter is set to match), `numeric` is a
  string, `timestamptz` a `Date`, `jsonb` a parsed value. Binary columns differ (`Buffer` and
  `Uint8Array`): keep bytes in `text` (hex or base64) or convert.
- `pgDb(url, { tls, ca, max })`: a `pg` `Pool` (5 from the configuration), 5 s to connect, 30 s for a
  statement, idle clients dropped after 30 s. It connects on first use.
- `pgliteDb(dir?)`: PGlite, Postgres compiled to WASM, in-process: in memory without `dir`, in a
  folder with it. One connection: transactions and queries queue behind each other, which is fine
  for tests and local work, not for production load. Starting a fresh instance takes about 1.5 s
  (WASM compile plus `initdb`).
- Tests that run concurrent requests rely on the same queueing, so a test of a race passes on
  PGlite for a different reason than on Postgres. Rely on `UPDATE … WHERE revision = $n`, not on
  the engine's locking, and prove it in the route's own test.

## Migrations

`server/migrations/NNN-words-with-dashes.sql`, applied in file-name order by `migrate()`. Each file
runs in its own transaction with its row in `schema_migrations(id, applied_at)`. `id` is the file
name without `.sql`. A failing file rolls back completely and stops the start. A transaction-level
advisory lock makes two instances starting together apply each file once. `000-init.sql` creates
`schema_migrations`; the runner treats a missing table as "nothing applied". Never edit an applied
file: add a new one. Statements that cannot run in a transaction (`CREATE INDEX CONCURRENTLY`) do
not fit this runner.

The bundle carries the migrations: `server/build.mjs` reads the folder and embeds it as
`__MIGRATIONS__`; under `tsx` and Vitest the same call reads the folder from disk.

## Tests

`npx vitest run server` (the root `npm test` includes `server/**/*.test.ts`).

- Each test file opens **one** PGlite and closes it in `afterAll`; never one per test.
- `openTestDb(migrations?)` starts it from a cached copy of an initialised data directory, kept in
  the temp folder under a key made of the PGlite version and the migrations. That is 0.4 to 0.6 s
  per file against 1.3 to 2 s for a cold `pgliteDb()` (a cold start is measured again in
  `db.test.ts › keeps its data across a restart`). The cache rebuilds itself when a migration
  changes. Call `openTestDb([])` for a database with no migrations applied.
- Routes are tested through `app.inject()` with `buildApp({ db, config: testConfig({ … }) })`.
- A test that takes more than about 5 s on the laptop gets a `60_000` ms timeout (the CI runner is
  about twice as slow); hooks that start PGlite have it too.
- **On a real Postgres:** with `DATABASE_URL=postgres://…` the same tests use the `pg` adapter, each file in
  a schema of its own that is dropped at the end. The CI job `postgres` runs them on every push, so row locks,
  races and the adapter are proven there.
- `authApp` gives each app its own limits (`copyOf` makes two apps share them, as copies of one server do), and
  turns off the ones that only shed load, because a fake clock can stand still.

## `src/core` in the server

`server/tsconfig.json` has no DOM library and includes `server/src` and `src/core`, so the server
can validate and migrate documents with the core. For that to compile, everything the compiler
reaches from core's imports (type-only ones too) must be free of browser names. Core's data types
live in pure modules for this reason: `src/plants/species-data.ts` (species data without the
painter), `src/render/points.ts` (`Pt`, `Rect`), and `src/scene/geometry.ts` and `src/scene/slots.ts`
(which import only those). The browser modules re-export them (`plants/types`, `render/viewport`).

The check is `npm run typecheck` (the `-p server` half, also run by CI), with no shim: a file that
core reaches and that uses `document`, `OffscreenCanvas` or any other browser name fails it. The
unit test `src/core/dom-free.test.ts` walks the same import graph and names the stray file; to let
core reach a new file outside `src/core`, it must be pure, and then it goes in that test's list.
Core's own tests are not part of the check: Vitest runs them.
