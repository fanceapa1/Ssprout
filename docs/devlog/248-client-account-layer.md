# 248: U6, the client account layer

## What
`src/account/`: the small, flag-guarded foundation in the browser for the sync engine (U7) and the
sheet (U9). No UI, no syncing, and nothing creates an account unless a test or `sprout.account`
asks.

- `flags.ts`: `accountsBuilt` (a non-empty `VITE_API_URL` at build time), `accountsOn(location)`
  (built and `?accounts`; `ACCOUNTS_RELEASED` is the release switch), `apiBase(location)`.
- `api.ts` + `wire.ts`: a typed client for every account, session, device and garden route that
  exists. Results are `ok | error (typed by code) | outdated | unreachable`; nothing throws or
  retries. Gzip for garden bodies, an 8 s timeout through `AbortController`.
- `account-store.ts`: the record under `studysprout:account`, a never-throwing reader, a copy of
  unreadable data, change notification without the token.
- `debug.ts`: `sprout.account` under `?dev&accounts`.
- `csp.ts` and a `vite.config.ts` hook: a CSP `<meta>` only in builds that have `VITE_API_URL`.
- `main.ts`: an import and one line (3 lines in the diff).
- ADR 0408 (flags), ADR 0407 (CSP, client half), docs in `docs/systems/accounts.md › Client`,
  `docs/ARCHITECTURE.md › Account layer`, matrix rows AC1.1 to AC5.1.

## No-change proof
`main` (ff36656) and the branch were built with no `VITE_API_URL` (`vite build`, outputs in a
scratch folder, compared, then deleted):

- **All 153 non-source-map files are byte-identical**: `index.html`, `studio.html`, `sw.js` (with
  its precache list and version), the entry chunk (`main-CvPDnn2q.js`, 230,631 bytes, 84.4 kB
  gzipped, same hash) and every lazy chunk. The same 279 asset files, no `account` or `flags`
  chunk, no `studysprout:account` string, no `Content-Security-Policy` in either page.
  Only the `.map` files differ (their paths embed the folder the build ran in).
- The first attempt did not hold: with `if (accountsOn(location))` the bundler kept the dynamic
  import (the flag is a function in another module, which it does not fold across chunks), and the
  default build grew an `account` chunk, a `flags` chunk and a different entry hash. The fix is the
  literal env test in `main.ts` (`import.meta.env.VITE_API_URL && accountsOn(location)`): Vite makes
  it `undefined`, the branch and the import go, and the output above results.
- `tests/e2e/smoke.spec.ts` on the default build: 3 of 3 pass (10 s).

## CSP
A build with `VITE_API_URL=http://127.0.0.1:8794` (an `account` chunk and the `<meta>` in both
pages) was served with `vite preview` next to the real API (`DATABASE_URL=pglite:memory`, port
8794) and driven in headless Chrome: start a session through the planting sheet, six more plants
(sprite workers), the timer's blob worker, the widget card in its iframe harness, the calendar and
Gardens sections, the service worker's registration, `sprout.account` create, claim, push, pull and
`me` against the API, a reload under the service worker, and `studio.html` (`studio.settle()`).
`securitypolicyviolation` events and console messages were collected: **none**. A control `fetch`
to another origin was blocked. Policy and reasons: ADR 0407. The localStorage keys after the run:
`studysprout:account` and `studysprout:v1` only; `sprout.account.status()` showed `hasToken: true` and no token.

## Why these choices
- **Types kept from drifting:** the server returns inline objects and exports no wire types, and
  `server/` must not import `src/account`. So the client writes them once (`wire.ts`) and
  `wire.test.ts` checks them against the running server: every error code in the server's
  sources is in the client's list and none is unused, and each real answer has exactly the keys
  its reader requires. The garden document uses the core's `GardenState` and `STATE_VERSION`.
- **Debug hook shows `hasToken`, never the token;** `claim()` does return the garden key (it is
  shown once to the user anyway, and e2e needs it for the sign-in-by-key flows).
- **No retries, no clearing on `unknown_device`:** both belong to the sync engine.

## Server contract: gaps and surprises
- No exported wire types (see above); a type-level check needs the server to export them.
- `412` and `422` bodies carry `revision/schemaVersion/doc` and `path` beside `error`/`message`;
  the client reads both.
- Sign-out when the server is unreachable leaves the token live on the server; the debug hook
  keeps the local record then. U9 decides how to word that.

## Left / for the next tasks
- U7: `start()` returns `{ api, accounts }`; call `accounts.clear()` on `unknown_device`; on
  `outdated` (client) stop syncing; `putGarden`'s `clientOutdated` says the server migrated up.
- U8: build the e2e site with `VITE_API_URL=http://127.0.0.1:<port>` (the CSP allows exactly that
  origin) and open `?dev&accounts`.
- U9: read `accounts.status()` and `subscribe`; the token is not in it.
