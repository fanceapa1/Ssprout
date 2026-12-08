# 247 · U5: The garden API

## What
`GET /v1/garden` and `PUT /v1/garden` (plan §5.3, §5.5, §5.6): a device reads and writes its
account's garden document; the server compares and swaps and never merges. Server only: nothing
under `src/` changed. Reference: `docs/systems/server.md` (The garden routes), `docs/systems/sync.md`
(the server half), ADR 0410.

- `server/migrations/002-gardens.sql`: `gardens` (one row per account, `ON DELETE CASCADE`).
- `server/src/routes/garden.ts`, `garden.ts` (limits, `checkGardenDoc`), `garden-http.ts` (gzip in
  and out), `garden-snapshot.ts` (`deriveVisitSnapshot`, returns `null`).
- `app.ts` registers the routes (two lines); the garden joins `app.exportParts`.

## Why / decisions (beyond the plan)
- **Compare-and-swap is one statement:** `UPDATE ... WHERE account_id = $1 AND revision = $7 AND
  schema_version <= $8 RETURNING revision`; the first write is `INSERT ... ON CONFLICT DO NOTHING`
  (`If-Match: *`, create-only). A lost write reads the current row only to answer.
- **Proof by concurrency:** five writers over one revision through `Promise.all`, six rounds: always
  exactly one `200` and four `412`, and the stored document is the winner's. PGlite serialises
  statements, so this proves the outcome of the statement; under Postgres the row lock and the
  READ COMMITTED re-check give the same result. No live Postgres is available here.
- **Stored normalised, at the server's version.** The server runs `migrate` then `validateState`
  and stores the result, so unknown keys never accumulate and old clients' documents arrive
  migrated. The answer to a `PUT` carries `schemaVersion` for this reason.
- **Error answers the plan lacked:** `server_outdated` (409) for a document newer than the server;
  `no_garden` (404) with a body; `412` for `*` over an existing garden and, with null fields, for a
  revision named where no garden exists; `precondition_required` (428). Codes are snake_case.
- **`client_outdated` wins over a stale revision** and carries no document.
- **Auth and `If-Match` before the body** (`onRequest`), so an unauthenticated request never gets
  its body read or inflated.
- **Wire limit 4 MiB + 64 KiB, raw cap 4 MiB**, inflation capped at 4 MiB (`maxOutputLength`).
- **`304` without reading the document** (a `CASE` in the select).
- **Null character in a string is `422`**: `jsonb` cannot store `\u0000` and would be a `500`.
- **The snapshot column is nullable** (the plan's table says `not null`) until U14.
- Species ids are not checked (the server has no registry), as the client keeps unknown species.
- Error bodies are written by the route (not `ApiError`) for `412` and `422`, which carry data; the
  shared error handler is unchanged.

## Sizes
A heavy garden built with the core's `buildHistory`/`withHistory`: 2,000 log entries plus 1,000
pressed flowers (what three-plus years of two sessions a day would leave): **907,784 bytes raw
(887 KiB), 70,674 bytes gzipped (69 KiB)**, against the 512 KB gzipped stop line: about 7 times
under, and about 4.6 times under the 4 MiB raw cap. The stored `size_bytes` is the raw length.
The plan's estimate (900 KB raw, 100 KB gzipped) was right on raw and pessimistic on gzip.
The stop condition (§8.4 risk 3) is not triggered.

## Tests
`server/src/routes/garden.test.ts`: 47 tests (rows SV3.1 to SV3.7 in `docs/TESTING.md`), and two
existing files extended: `lifecycle.test.ts` (a gardens row exists before deletion, none after)
and `accounts.test.ts` (the export test uses another part name and expects `garden: null`).
`VITEST_WORKERS=1 npx vitest run server`: 238 tests in 13 files, about 9 s.

Smoke test of the bundle (`node server/dist/server.mjs`, `pglite:memory`, port 8793): create an
account, `404`, a gzipped v4 document with `If-Match: *` (`200`, revision 1, stored migrated), `304`
on `If-None-Match`, a gzipped `GET`, a stale `PUT` (`412`).

## Left / for others
- **U6 (client API layer):** branch on `error`: `no_garden`, `precondition_failed` (body has the
  current `{ revision, schemaVersion, doc }`), `precondition_required`, `client_outdated`,
  `server_outdated`, `invalid` (`path`), `payload_too_large`, `unknown_device`, `too_many_requests`.
  Send `If-Match` as `"<rev>"` or `<rev>` (or `*` first), `Content-Encoding: gzip` with
  `CompressionStream`, `Content-Type: application/json`. Responses over 1 KiB are gzipped when you
  accept it (the browser does that by itself). Read `ETag`; the body also has `revision`.
- **U7 (sync engine):** the `PUT` answer's `schemaVersion` can exceed what you sent (an older
  client's document is stored migrated): treat it as outdated. Never send a `doc` whose `version`
  differs from `schemaVersion`. On `404 no_garden` push with `*`; on a `412` after `*`, merge with the
  returned document. The server drops unknown keys, so `base` may differ from what you pushed only
  if your document was not already normal (the reducer's output is).
- **U14 (visit snapshot):** fill `deriveVisitSnapshot(state)` in `server/src/garden-snapshot.ts`
  (called once in `routes/garden.ts`, with the normalised state, inside the same statement as the
  write); the column is `snapshot jsonb`, nullable, set on every write. Backfill rows written
  before U14 with a migration or a lazy derive.
- **U12:** record the release order (server first) in ARCHITECTURE; ADR 0410 has the rules.
- **U19, look at:** the garden body path is the biggest unauthenticated-adjacent surface (it is
  device-authenticated first); one concurrent PUT of up to 4 MiB per request is held in memory.
