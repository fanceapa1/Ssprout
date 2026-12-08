# 251 · U8: The end-to-end harness for accounts

## What
Account features can now be tested in a real browser against the real API, with two devices and
two users. Details and the commands are in `docs/TESTING.md › Account specs`.

- `playwright.config.ts`: `E2E_ACCOUNTS=1` swaps the project list and servers. Unset (every
  existing run), the `chromium` project ignores `accounts-*.spec.ts` and the one default server runs
  as before. Set (`npm run e2e:accounts`), the `accounts` project matches only those specs and
  Playwright starts the API (`server:build`, `node server/dist/server.mjs`, in-memory PGlite,
  production mode with the site's exact origin allowed) and a second build of the site
  (`VITE_API_URL` = the API, output in `dist-accounts/`, gitignored) with `vite preview`. Both are
  ready when their URL answers. New ports: `E2E_ACCOUNTS_PORT` (4174), `E2E_API_PORT` (8788).
- `tests/e2e/accounts-helpers.ts`: `test` with `device()` (a fresh browser context on the accounts
  site, `?dev&fixtures&accounts`, calmed motion, closes after the test and fails on page errors),
  `newUser()`, `Device` methods for every `sprout.account` call plus `study`, `garden`, `adopt`,
  `pullAndAdopt`, `token`, and `ok`, `summarise`.
- `tests/e2e/accounts-harness.spec.ts` (7 tests) and `tests/e2e/default-build-no-accounts.spec.ts`
  (1 test, a default-run spec).
- `ci.yml`: the accounts run is a step of shard 3; both reports and trace folders upload.

## Decisions
- **No server reset.** The API has no reset route and none was added. Every test derives its users
  from its own id and retry number, so nothing collides in one process.
- **Rate limits.** All browsers reach the API from 127.0.0.1, which would share 60 account
  creations an hour and 30 sign-ins per 15 minutes across all specs. The API runs with
  `TRUST_PROXY=1` and each device's context adds `X-Forwarded-For` to its API requests through
  `context.route`. `extraHTTPHeaders` does not work: the header joins the CORS preflight, which the
  server does not allow. No server change.
- **The sync engine (devlog 249, merged while this was written) runs in every device**: it pushes
  at sign-in and after changes, which raced the hook-level `push` (a `412` on the first write).
  `device({ manual: true })` holds the engine's Web Lock (`studysprout-sync`) from a second page of
  the context, so the engine never leads and the test alone talks to the server. One test runs it
  for real and waits on `sprout.account.sync()`.
- **The API is not reused** with `E2E_REUSE=1` (memory state, fixed user names per test id).
- **`sprout.account` appears after boot** (a dynamic import), so `device()` waits for it; there is
  no `settled()` yet.
- **A pulled garden is not applied by the hook.** `pullGarden` only reads. `adopt` puts the
  document in with `sprout.importState`, standing in for the sync engine's merge.
- **The default-build check is a default-run spec**, because the accounts run serves only the
  accounts build; building a second (default) site there would double its build for one assertion.

## CI choice
Numbers from the last green CI run (47980328188): every e2e job spends about 28 s on checkout,
setup, `npm ci` and the Chromium download before its tests, plus job start and upload; the site
build is 3 s and the server build under 1 s. Shards ran 14.7, 10.5 and 12.7 minutes. A fourth job
would add about 0.5 minutes of setup to the account tests and bill them as their own job (rounded up
to a minute each); a step in shard 3 adds only the two builds and the tests (50 s locally on one
worker including both builds, on a loaded laptop) and keeps shard 3 (10.5 min) under shard 2 (14.7 min), so the wall clock does not
move. Chosen: the step in shard 3, about +1 runner minute in total, against about +2 for a fourth job.
If the shards rebalance, move the `matrix.shard == 3` condition to the shortest one. The deploy
(`pages.yml`) waits for the whole CI run, so it still waits for this step.

## Tests
`npm run e2e:accounts` on ports 4393, 4394, 8795, one worker: 7 passed (1.0 min including both builds, on a loaded laptop). `smoke`, `session-rules` and
`default-build-no-accounts` in the default project: 9 passed (the accounts spec is not picked up there). `npm run typecheck` clean.

## Left / for the next specs
- A second device that signs in with its own garden pauses the engine as `unlinked`; the hook has
  no `link('combine' | 'remote')`, so specs for it (U11) need that added, and `pullAndAdopt` stays
  the way for a manual device to take the account's garden. A settled signal that also waits for
  the sync lock and the boot sync would replace `sync()`'s "run now".
- Not in the hook: the device list, `signOut` of other devices, password change, garden key,
  recovery, delete, export (the sheet, pairing and first-run specs call the API through the sheet's
  own UI; specs that need the server's state directly can use `request` with `token()`).
- Pairing and friends specs need more than one address per user only if they test limits.
- Specs that need a time of day must pin it as the others do (`E2E_CLOCK` is not applied here).
