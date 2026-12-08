# Server

The API process for user gardens (phase 16, `docs/research/user-gardens.md` §5.4, ADR 0405). It
lives in `server/`, is built into one file and never ships to the browser. The site does not
import it and nothing under `src/` depends on it. This page covers the skeleton (U2): the process,
the database layer, migrations and CORS. Routes arrive with U4 (accounts) and U5 (gardens).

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

A bad value stops the process before it listens, with a message that names the variable and never
repeats the database URL (`Configuration error: PORT must be …`, exit code 1).

## CORS

An `Origin` header is allowed when it is in `ALLOWED_ORIGINS`, or, outside production, when it is
`http://127.0.0.1:<port>` or `http://localhost:<port>`. Any other origin gets `403` with
`{ error: 'origin_not_allowed' }`, for a preflight and for a real request. A request with no
`Origin` (curl, another server) is served. Methods GET, PUT, POST, PATCH, DELETE; request headers
`Authorization`, `Content-Type`, `Content-Encoding`, `If-Match`, `If-None-Match`; response headers
`ETag` and `Retry-After` are exposed to scripts; preflights are cached for 7200 s.

## Errors

Every error is `{ error: <code>, message: <text> }`. A route throws `new ApiError(status, code,
message)` (`server/src/errors.ts`). Fastify's own client errors (bad JSON, too large) map by
status (`bad_request`, `payload_too_large`, …). A server error is logged and answered as
`500 { error: 'internal', message: 'Something went wrong.' }` with no detail. An unknown route is
`404 { error: 'not_found' }`.

## Layout

```
server/src/main.ts       read config, open the database, migrate, listen, close on SIGINT/SIGTERM
server/src/app.ts        buildApp({ db, config }) -> Fastify instance (use app.inject() in tests)
server/src/config.ts     loadConfig(env), ConfigError
server/src/db.ts         the Db interface and its adapters
server/src/migrate.ts    migrate(db, migrations), loadMigrations(), bundledMigrations()
server/src/errors.ts     ApiError
server/src/routes/*.ts   one file per area; health.ts for now
server/src/test/helpers.ts   testConfig(), openTestDb()
server/migrations/NNN-*.sql
server/build.mjs         the esbuild bundle
server/tsconfig.json     Node types, no DOM; includes server/src and src/core
```

`buildApp` decorates the instance with `app.db` and `app.config`. A route file exports a function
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
