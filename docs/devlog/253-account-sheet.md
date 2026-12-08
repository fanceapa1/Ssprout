# 253 · U9: The "Garden & sign-in" sheet

## What
The first thing a person sees of accounts. With accounts on, the Garden tools entry "Garden data"
becomes **Garden & sign-in** and its sheet grows the account's parts around today's export and
import rows. Details: `docs/systems/accounts.md › The sheet`; decisions: ADR 0412.

- `src/ui/account-sheet-model.ts`: the server's name and password rules as hints, the sheet's own
  words for every answer the client can get, the status line, the entry's note, coarse device names
  ("Chrome on Mac"), relative times in calendar days, the garden key file.
- `src/ui/account-sheet.ts` (+ `account-sheet.css`): the home (status line, name your garden, open
  my garden here, signed-in devices, password and garden key, garden data, sign out, the delete
  fold, this device only) and its panels (sign in with password or key, recovery, the key shown
  once, change password, a new key, sign out, after deleting).
- The link (end of `garden-data.ts`): the Garden data sheet and `tools.ts` offer their sheet and
  entry, each behind a literal `if (import.meta.env.VITE_API_URL)`.
- `src/account/index.ts`: loads the sheet's chunk; the layer gains `localOnly`, `setLocalOnly`
  (`studysprout:local-only`) and `forget` (drops a sync base). `debug.ts`: `settled`, `link`,
  `devices`, `changePassword`, `newGardenKey`, `deleteAccount`.

## Copy changed from the plan
- *"Only on this device"* (status) became **"Only on this device for now."**, and **"Only on this
  device, as you chose."** after "keep on this device only": the two states read differently.
- *"Kept safe · a minute ago"* became **"Kept safe · in step · a minute ago."** for a named garden
  and **"Kept safe · a minute ago · only this device can open it."** for an unnamed one (the plan
  had one line for both).
- The unnamed entry note **"Kept safe here — name it to keep it everywhere."** (the plan's "Only on
  this device …" would be untrue once a copy is kept).
- Added lines the plan did not have: the claim lead ("No email, nothing else to fill in."), the
  holding note under the plan's §2.6 line ("Nothing is replaced: it stays here as it is, and is not
  kept in step for now."), the clock note, the error line, the sign-out explanation, and
  "It is shown only this once …" under the key.

## Default build
`vite build` of `main` and of this branch without `VITE_API_URL`: **all 153 non-source-map files
are byte-identical** (entry chunk, every lazy chunk, `index.html`, `studio.html`, `sw.js`, assets).
No `Garden & sign-in`, `acct-` or `local-only` string in any of them; only the entry's `.map`
carries the new source lines.

## Tests
- Unit: `account-sheet-model.test.ts` (15: rule parity with the real server validators over a
  table and 2,000 seeded strings each, the server's own words, every code × every flow, status
  lines, small words), `account-sheet.test.ts` (15, jsdom, scripted client: every flow and state),
  `debug.test.ts` (+1). Full suite after the last rebase: 320 files, 3,558 tests pass.
- `tests/e2e/accounts-sheet.spec.ts`: 12 tests, all pass, with the 7 of `accounts-harness` (20 of
  20 with the shot run). Default project: `smoke`, `default-build-no-accounts` (+1 test: Garden
  data unchanged) and `garden-import`: 7 of 7.
- Found on the way: the dev clock moves on when a test studies, so a device that studied shows the
  clock note (now asserted); a separate link module became an `account-sheet-link-*.js` chunk
  fetched by the accounts build without `?accounts` (the harness caught it; the link now lives in
  `garden-data.ts`).

## Gaps worked around
- **`unlinked` on an empty device.** A fresh device signing in has its own empty garden with
  another `createdAt`, so the engine pauses `unlinked`. The sheet takes the account's garden with
  `link('remote')` when the device has no progress (keeps a backup).
- **No way to tell "account deleted" from "signed out elsewhere"**: both are `401 unknown_device`.
- **`unsynced` is known only in the syncing tab**: a sign-out from another tab does not ask.
- **The device's own unnamed account** is signed out on the server before signing into another
  (no "keep both" until U11's combine).

## Seams left
- **U10:** *Add a device* goes into the named home between "Signed-in devices" and "Password and
  garden key" (a new section in `account-sheet.ts`'s home); the fresh device's "Open my garden
  here" section gets the code as its default.
- **U11:** the silent account reads `localOnly()`; the combine choice replaces the holding note
  (`.acct-holding`); `401 unknown_device` re-registration and the naming tip are not here.
- `src/main.ts` is not touched: the sheet is loaded by `start()` in `src/account/index.ts`.

## Shots
Looked at against the planting sheet at 390×844 and 1470×752: status (only here, kept, offline, the
clock note), the claim form empty and with an error, the key, signed-in devices, the delete fold.
After the first look: padding under the status line, input lines closer to their labels, a
placeholder name in the planting sheet's italic, the key slip only as wide as its words, "Sign in"
instead of a second "Open my garden here". Least happy with the delete fold on a phone: the fold
body's rule and the password line make a narrow column.
