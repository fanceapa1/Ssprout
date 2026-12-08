# Server

The API process for user gardens (phase 16, `docs/research/user-gardens.md` §5.4, ADR 0405). It
lives in `server/`, is built into one file and never ships to the browser. The site does not
import it and nothing under `src/` depends on it. This page covers the skeleton (U2): the process,
the database layer, migrations and CORS, and lists every route. The account lifecycle is in
`docs/systems/accounts.md` (U4); gardens arrive with U5.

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

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | 1 to 65535 |
| `DATABASE_URL` | `pglite:memory` (required when `NODE_ENV=production`) | `pglite:memory`, `pglite:<folder>` or `postgres://user:password@host/db` (`postgresql://` too; `?sslmode=require` is read by `pg`) |
| `ALLOWED_ORIGINS` | none (required when `NODE_ENV=production`) | comma-separated origins, each exactly as a browser sends it: `https://<owner>.github.io` (no path, no trailing slash) |
| `HOST` | `127.0.0.1`; `0.0.0.0` when `NODE_ENV=production` | the address to bind |
| `NODE_ENV` | unset | `production` turns on the stricter defaults above and drops the loopback CORS origins |
| `LOG_LEVEL` | `info` | `fatal` to `trace`, or `silent` |
| `TRUST_PROXY` | off | how to find the client address behind a proxy: a hop count (`1` to `10`) or comma-separated proxy IPs/CIDRs. Never `true` (refused). Off means the socket address and `X-Forwarded-For` ignored (ADR 0407) |
| `ARGON2_MEMORY_KIB`, `ARGON2_PASSES`, `ARGON2_PARALLELISM` | `19456`, `2`, `1` (OWASP's floor) | Argon2id cost for new hashes; may only be raised (at most 1048576 KiB, 20, 16). Older hashes upgrade at the next sign-in (ADR 0406) |

A bad value stops the process before it listens, with a message that names the variable and never
repeats the database URL (`Configuration error: PORT must be …`, exit code 1).

## CORS

An `Origin` header is allowed when it is in `ALLOWED_ORIGINS`, or, outside production, when it is
`http://127.0.0.1:<port>` or `http://localhost:<port>`. Any other origin gets `403` with
`{ error: 'origin_not_allowed' }`, for a preflight and for a real request. A request with no
`Origin` (curl, another server) is served. Methods GET, PUT, POST, PATCH, DELETE; request headers
`Authorization`, `Content-Type`, `Content-Encoding`, `If-Match`, `If-None-Match`; response headers
`ETag` and `Retry-After` are exposed to scripts; preflights are cached for 7200 s.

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
| `PUT /me/password` | device (named) | `{ current?, next, signOutOthers? = true }` → `{ signedOut }` | 401 `current_password_required` (no `current` and this device did not sign in within 24 h), 401 `bad_credentials`, 409 `not_named`, 422 `weak_password`, 429 |
| `POST /me/garden-key` | device (named) | `{ password }` → `{ gardenKey }` (replaces the old key) | 401 `bad_credentials`, 409 `not_named`, 429 |
| `DELETE /me` | device | named: `{ password }` or `{ gardenKey }`; unnamed: no body → `204` | 401 `current_password_required`, 401 `bad_credentials`, 429 |
| `GET /me/export` | device | → `{ exportedAt, account, devices, …parts }` (no hashes; other areas add parts) | — |
| `POST /sessions` | — | `{ username, password }` or `{ username, gardenKey }`, plus `deviceName` → `201 { accountId, username, deviceId, token }` | 401 `bad_credentials` (one answer for unknown name and wrong secret), 429 |
| `POST /sessions/recover` | — | `{ username, gardenKey, newPassword, deviceName }` → `201 { accountId, username, deviceId, token, gardenKey }`; every other device is signed out | 401 `bad_credentials`, 422 `weak_password`, 429 |
| `DELETE /sessions/current` | device | → `204` (an unnamed account with no device left is deleted) | — |
| `GET /devices` | device | → `{ devices: [{ id, name, createdAt, lastSeenAt, current }] }` | — |
| `DELETE /devices/:id` | device | → `204` | 404 `no_such_device` (unknown, malformed or another account's) |
| `DELETE /devices/others` | device | → `{ signedOut }` | — |

Every device route can also answer `401 unauthorized` (no or malformed `Authorization`),
`401 unknown_device` (signed out, deleted, or idle-deleted) and `429` (300 a minute per device).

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
| `not_found` / `no_such_device` | 404 | no route / not one of this account's devices |
| `already_named` / `username_taken` / `not_named` | 409 | claim twice / name in use / needs a named account |
| `payload_too_large` | 413 | over the route's body limit (4 KiB on auth routes) |
| `unsupported_media_type` | 415 | not JSON |
| `bad_username` / `weak_password` | 422 | name or password rules (the message says which) |
| `too_many_requests` | 429 | a rate limit (ADR 0407) |
| `internal` | 500 | anything else; logged, no detail answered |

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
server/src/routes/*.ts   one file per area: health, accounts (/accounts, /me), sessions (/sessions, /devices)
server/src/auth/         hash (Argon2id), secrets (tokens, ids, garden keys), names, passwords, device (requireDevice),
                         context (createAuth), answers (error answers), cleanup (idle accounts), testing + test-app (tests)
server/src/ratelimit.ts  RateLimitStore, MemoryRateLimitStore, DEFAULT_RULES, enforce()
server/src/validate.ts   readBody and field readers
server/src/words.ts      the 1,024 garden words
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
- `pgDb(url)`: a `pg` `Pool` of 10, 10 s to connect, idle clients dropped after 30 s. It connects
  on first use.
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
- The `pg` adapter is only constructed and closed in tests (no Postgres in CI). Its SQL is the same
  as PGlite's, and the adapter itself is type-checked.

## `src/core` in the server

`server/tsconfig.json` has no DOM library and includes `server/src` and `src/core`, so the server
can validate and migrate documents with the core. The core files themselves use no browser name,
but they import types from `src/plants/types` and `src/scene/geometry`, which lead to
`src/paint` and `src/ambience` (canvas, IndexedDB). So `server/src/dom-shim.d.ts` declares the 17
browser names those files mention, loosely, and nothing else: server code that uses any other
browser name (`window`, `localStorage`, …) still fails to compile. Delete the shim when core stops importing the
painter types (a task for whoever owns `src/core` and `src/plants/types`). Core tests are not part
of this check: Vitest runs them.
