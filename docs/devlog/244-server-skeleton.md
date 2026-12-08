# 244 · U2: Server skeleton

## What
`server/`: a running, tested API process with a real Postgres engine and no Docker. Only the
health route exists; U4 and U5 add routes. Nothing under `src/` changed. Reference:
`docs/systems/server.md`, ADR 0405.

- `npm run server:dev` (tsx watch, `pglite:./.data/dev`, port 8787), `npm run server:build`
  (esbuild, one file `server/dist/server.mjs`, 1.7 MB, migrations embedded) and
  `npm run server:start`. `GET /v1/health` answers `{ ok: true, version }` from both.
- `buildApp({ db, config })` (Fastify 5, `inject()`-ready), `loadConfig` (`PORT`, `DATABASE_URL`,
  `ALLOWED_ORIGINS`, plus `HOST`, `NODE_ENV`, `LOG_LEVEL`; bad values fail fast), the `Db` interface
  with `pgDb(url)` and `pgliteDb(dir?)`, `migrate()` with `000-init.sql`, `ApiError` and the
  `{ error, message }` shape, CORS with an allow-list.
- `typecheck` also runs `tsc -p server`; Vitest includes `server/**/*.test.ts`; CI builds the bundle.

## Packages (exact versions, `npm view` checked: real repositories, no install script)
| Package | Version | Unpacked | Where |
|---|---|---|---|
| `fastify` | 5.12.8 | 3.0 MB | runtime, bundled |
| `@fastify/cors` | 11.4.3 | 127 kB | runtime, bundled |
| `pg` | 8.23.1 | 103 kB | runtime, bundled (`pg-native` external, unused) |
| `@electric-sql/pglite` | 0.6.2 | 27 MB (WASM) | dev; not in the bundle |
| `@types/pg` | 8.23.1 | 20 kB | dev |
| `esbuild` | 0.28.2 | already in the lockfile through `tsx`; now declared | dev |

64 packages were added to the lockfile in all. `esbuild` and `fsevents` already had install scripts
before this task; nothing new has one. The bundler is esbuild (plan) rather than Vite's rolldown:
it is the smaller change and only needed declaring.

## Measurements
- **PGlite start, cold** (`PGlite.create()`: WASM compile plus `initdb`): 1.3 to 1.5 s on an idle
  laptop, 1.5 to 2.0 s with the other agents running, one fresh process per test file. Over the 1.5 s
  budget of the plan.
- **From a cached data directory** (`openTestDb()`: gzip dump of an initialised, migrated database,
  kept in the temp folder under a key of the PGlite version and the migrations): 0.4 to 0.6 s per
  file. Every file uses it except `db.test.ts › keeps its data across a restart`, which starts two
  cold instances (about 2.3 s) to prove `pglite:<folder>`.
- **Server tests:** 4 files, 45 tests, about 6.7 s in one worker under load (most of it the restart
  test); the first run after a migration change adds one cold start to build the cache.
- **Whole suite after the last rebase:** `npm test`, 298 files, 3211 tests, all passed (410 s with
  one worker under load; the four server files are about 7 s of it).
- **Site bundle:** `src/` is identical to `main` (`git diff main -- src` is empty), so the site is
  unchanged. `npm run build` gives `dist` 16,540 kB, 279 files, `main` chunk 230.63 kB (84.42 kB
  gzip). The main checkout's `dist` is from 6 December and older than `main`, so it is no
  comparison (16,376 kB).
- **CI time added** (estimate from local timings, the runner is about twice as slow): the
  server's `tsc` 0.7 s, `server:build` 0.5 s, four test files about 10 s, and `npm ci` for 64 more
  packages (PGlite is 27 MB) about 5 to 10 s: about 20 to 30 s in the check job. The e2e jobs
  and the Pages deploy are untouched.
- **`src/core` without DOM:** see below.

## `src/core` is not DOM-free at the type level (reported, core untouched)
Compiling `src/core` with `lib: ["ES2022"]` and Node types gave no error inside `src/core` itself.
The failures are in the modules core reaches through **type-only imports**: `src/plants/types.ts`
(imports `Painter` from `src/paint`) and `src/scene/geometry.ts` (imports `src/render/viewport`,
`src/scenery/types`), which in turn pull in `src/paint/{canvas,index,persist,wet}.ts`,
`src/ambience/{cast,lighting,plate-cache,sky-layout}.ts`, `src/scene/background.ts`,
`src/scenery/types.ts` and `src/render/viewport.ts`. They use 17 browser names:
`CanvasRenderingContext2D`, `OffscreenCanvasRenderingContext2D`, `CanvasImageSource`, `Path2D`,
`location`, `ImageBitmap`, `OffscreenCanvas`, `indexedDB`, `IDBRequest`, `IDBTransaction`,
`IDBTransactionMode`, `requestIdleCallback`, `GlobalCompositeOperation`, `document`,
`HTMLCanvasElement`, `createImageBitmap`, `CanvasRenderingContext2DSettings`. Runtime is not
affected (type imports are erased, and Vitest already runs core in Node). Core's own `*.test.ts`
use `import.meta.glob` (Vite only) and `plants/registry`, so they are excluded from the server check.

To keep the lib at ES2022 and `typecheck` green without editing core, `server/src/dom-shim.d.ts`
declares those names loosely. Server code using any other browser name still fails. The proper fix
is in core: stop `plants/types` and `scene/geometry` importing the painter and view types (move the
data-only types to a module that imports nothing browser-shaped); then delete the shim.

## Decisions beyond the plan
- `HOST` defaults to `127.0.0.1`, and to `0.0.0.0` only when `NODE_ENV=production` (a container needs it).
- CORS allows `localhost` as well as `127.0.0.1` outside production (Vite prints `localhost`), and a
  disallowed origin gets a `403` JSON error rather than a missing header; `ETag` and `Retry-After`
  are exposed to scripts (U5 and the rate limits need them).
- `Db.query` without parameters may hold several statements (migrations): PGlite's extended
  protocol refuses them, so that adapter uses `exec`.
- `tx` inside `tx` is a savepoint; the pg adapter parses `int8` like PGlite (number when safe,
  else bigint).
- The migration runner takes an advisory lock per file so two starting instances apply each file once.
- The bundle embeds the migrations (`__MIGRATIONS__`, like `__PAINT_VERSION__`), so "one file" holds.
- PGlite is loaded with a dynamic import and left out of the bundle.

## Tests
`server/src/{config,db,migrate,app}.test.ts` (rows SV1.1 to SV1.6 in `docs/TESTING.md`). The `pg`
adapter is only built and closed; there is no Postgres anywhere.

## Left / for others
- **U4 and U5:** add `routes/<area>.ts` and register it in `buildApp`; migrations `001-…` onwards;
  routes read `app.db` and `app.config`. Use `ApiError` for every failure. Use `db.tx` for
  anything multi-statement and the inner `db` inside it. Behind a proxy Fastify needs `trustProxy`
  before U4's per-IP limits work. Request logs hold the URL (no headers, no bodies), so keep
  secrets out of URLs and query strings. Fastify does not decompress `Content-Encoding: gzip`
  request bodies: U5 does that itself, with its own size cap (the default `bodyLimit` is 1 MiB).
- Remove `dom-shim.d.ts` once core stops importing painter types.
- Nothing starts the bundle in e2e yet (U8). The `pg` adapter has never met a real Postgres: the
  first deploy is its first connection.
