# ADR 0408: The account layer is invisible until released: `VITE_API_URL` and `?accounts`

- Status: accepted
- Date: 2026-12-08
- Builds on: ADR 0400, ADR 0405, ADR 0407

## Context
Accounts, sync, friends and visits (phase 16) take many tasks to build, and the public site must not
change until the owner releases them. The site is a static build on GitHub Pages, cached by a
service worker, so "not released" has to hold for what is built and for what runs. The plan (§6.2)
asks for two switches. This records the client's half.

## Decision
- **Build time: `VITE_API_URL`.** `accountsBuilt` in `src/account/flags.ts` is true only when
  `import.meta.env.VITE_API_URL` is a non-empty string. Vite replaces the variable with a literal,
  so with none set `accountsBuilt` is `false`, the one dynamic `import('./account')` in `main.ts`
  sits behind it, and the bundler drops the branch: no account chunk is emitted. The default build
  (no variable, as on Pages today) has no new request, no new storage key, no policy `<meta>` and no
  account code.
- **Run time: `?accounts`.** `accountsOn(location)` is `accountsBuilt && (ACCOUNTS_RELEASED ||
  has('accounts'))`. `ACCOUNTS_RELEASED` is `false`; setting it to `true` is the whole release (the
  same pattern as a scenery's `available()`). The owner can try a built site with `?accounts`; e2e
  uses `?dev&accounts` with a build whose `VITE_API_URL` is the test server.
- **`apiBase(location)`** is the built URL without a trailing slash; under `?dev`, `&api=<url>`
  overrides it (the content-security policy of a build allows only its own API origin, so an
  override needs a build for that origin or a page without the policy, such as `vite dev`).
- **One entry.** `main.ts` imports only `flags.ts` (a few lines) and, behind `accountsOn`, the
  chunk `src/account/index.ts`: `start({ store, clock, dev })` makes the account store and the API
  client and, under `?dev`, `sprout.account`. It creates no account and sends no request by itself.
- **Nothing in the garden changes.** The account record has its own `localStorage` key
  (`studysprout:account`); the garden's key and document are untouched, and the account layer never
  writes to the garden.
- The CSP `<meta>` follows the same switch: only in a build with `VITE_API_URL` (ADR 0407).

## Consequences
- The proof that the public site did not change is a build comparison: the entry chunk and
  `index.html` of the default build with and without this change (devlog 248).
- A build with `VITE_API_URL` but no `?accounts` still ships the account chunk (cached by the
  service worker) and the policy `<meta>`, but runs none of it.
- Turning accounts off again after a release is `ACCOUNTS_RELEASED = false` plus an empty
  `VITE_API_URL`; every device keeps its full local garden (plan §6.3).
- `vite.config.ts` reads `VITE_API_URL` with `loadEnv`, so a `.env` file works as well as the
  process environment.
