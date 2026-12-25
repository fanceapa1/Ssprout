# ADR 0405: Server stack: Fastify, hand-written SQL, Postgres in production, PGlite in tests

- Status: accepted; amended by ADR 0420
- Date: 2026-12-08
- Builds on: ADR 0401

## Context
User gardens need an API process (phase 16, `docs/research/user-gardens.md` §5.4). The owner's
laptop is short on disk and CPU, so tests must not need Docker or a Postgres service, but the SQL
that runs in tests should be the SQL that runs in production. The process must be deployable as
one file with a connection string.

## Decision
- **Fastify 5** with `@fastify/cors`, one `buildApp({ db, config })` that tests call through
  `inject()`. **No ORM**: hand-written SQL behind a three-method `Db` interface (`query`, `tx`,
  `close`).
- **Postgres in production** through `pg` (a pool). **PGlite** (Postgres compiled to WASM,
  in-process) for tests and local development, behind the same interface. `DATABASE_URL` picks:
  `pglite:memory`, `pglite:<folder>` or `postgres://…`.
- **Migrations** are numbered `.sql` files applied by a small runner, each in a transaction,
  recorded in `schema_migrations`, guarded by an advisory lock. They are embedded in the bundle.
- **One bundled file** with esbuild (`server/dist/server.mjs`). `pg` and Fastify are bundled; PGlite
  is a dev dependency, left out of the bundle and loaded only for a `pglite:` URL. esbuild was
  already in the lockfile through `tsx`; it is now declared as a dev dependency at the same version.
- **Tests** open one PGlite per file, from a cached initialised data directory (about 0.4 s
  against 1.3 to 2 s cold).
- **CORS** by an exact allow-list (`ALLOWED_ORIGINS`) plus loopback origins outside production. A
  disallowed `Origin` gets a `403` JSON error, not a silent missing header.
- **Errors** are `{ error, message }` everywhere; a server error never carries detail.
- The server type-checks with no DOM library and includes `src/core`. Core's type imports reach
  browser types, so `server/src/dom-shim.d.ts` declares the few names involved until core stops
  importing them.

## Consequences
- A server task adds a route file and a migration, and tests it with `inject()` against an
  in-memory database. No service to start.
- PGlite has one connection, so tests do not exercise Postgres's own concurrency. Routes that rely
  on compare-and-swap (ADR 0401) must be correct by their SQL, which both engines run alike.
- `pg` is only compiled and constructed in CI, never connected. The first real connection is the
  owner's hosting step; its failure shows up at start as a migration error.
- Supply chain: `fastify`, `@fastify/cors` and `pg` at runtime; `@electric-sql/pglite` (27 MB
  unpacked, WASM) and `@types/pg` in development: 64 packages added to the lockfile in all, none
  with an install script. The versions are exact (`--save-exact`).
