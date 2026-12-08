# 249: U7, the sync engine

## What
`src/account/sync.ts` keeps a device's garden and the server's copy in step, offline-first: the
local garden stays the working copy, the engine pulls, merges with `mergeGardens`, applies with
the new core action `sync/apply` and pushes with compare-and-swap. `src/account/sync-meta.ts`
keeps its memory (the base and its revision, per account) in IndexedDB. Decisions: ADR 0409.
Contract and details: `docs/systems/sync.md › The engine`, `docs/ARCHITECTURE.md › Account layer`.

- **Core:** `sync/apply` (`state.ts`), the same reducer case as `state/replace`; only the engine
  dispatches it, always with a validated garden.
- **The loop:** pull with `If-None-Match`, merge with the local garden read after the answer,
  apply and save local in one task, save the base, push with `If-Match` (`*` first), save the
  base; a `412` merges again (3 more pushes, then the backoff).
- **When:** at start, 5 s after a change, visible, `online`, every 2 min while visible; backoff
  5 s → 5 min or `Retry-After`; a `keepalive` push on `pagehide` under 60 KB.
- **Safety:** the crash-safe order with its four crash points tested; backups
  (`studysprout:backup:<ts>`, the last 3) before merges that change sessions in progress or remove
  plants; pauses instead of guesses (`replaced`, `unlinked`, `client-outdated`, `device-removed`,
  `signed-out`); `error: overflow` keeps the local garden and pushes nothing.
- **Tabs:** the Web Lock `studysprout-sync` picks the syncing tab; every tab adopts other tabs'
  saves with the merge (only with the account layer on).
- **Status** without token or document; `sprout.account.sync()` and `syncStatus()`.
- **Wiring:** `src/account/index.ts` (no `main.ts` change): the IndexedDB store, the merge world
  from the app's species and spots, Web Locks, the `Date` observer, the window events;
  `start()` now returns `{ api, accounts, sync }`.

## Decisions beyond the plan
- **Save local, then the base, then push, then the base.** The base never runs ahead of the
  local garden. A push whose answer was lost is recognised: the record keeps the outgoing garden
  as `pushed`, and a pulled garden equal to it becomes the base.
- **The local garden is read after the pull answers,** in the same task as the dispatch: nothing
  the gardener does while a request is out is overwritten.
- **Device-local fields leave as neutral values** (the default garden on view, `notifications:
  'unasked'`): they stay valid for the server's validation and mean nothing.
- **A change starts a 5 s wait that later changes do not move,** so a busy garden still syncs.
  Changes during a backoff do not shorten it; `online` clears it.
- **The `pagehide` push is uncompressed:** compression is asynchronous and the page is leaving.
- **No base:** the same garden (`createdAt`) merges with `base` null (what a lost IndexedDB
  record or a sign-in of a fresh copy looks like); another garden pauses as `unlinked`.
- **`link('combine' | 'remote')`** for U11, both with a backup first.
- **Tab adoption's base is the document the tab last adopted, not its own last save,** and the
  base loses the plants and sessions the incoming garden neither holds nor ended. The plan's "last
  adopted or saved" lets a race between two tabs' saves read missing records as removals (a new
  plant or a running session could vanish). Tabs write nothing back by themselves (writing back
  made two tabs trade a conflicting value forever).
- **Tab adoptions keep a backup only when a plant or session would vanish without a trace** (a
  whole-garden replacement); ordinary adoptions change sessions all the time.

## How an import or reset is detected
Before any request: the base's `createdAt` is earlier than the local garden's (a reset or a
younger garden), or a log entry or pressed flower of the base is missing locally. Both lists only
grow on every device, so an edit never trips it, nor do `sprout.addPlants` and the other dev
helpers that replace the state with more. An import of a newer copy of the same garden is not
detected and merges like an edit (nothing is lost). A tab that sees another tab's garden with a
different `createdAt` takes it whole, with a backup, and the syncing tab then pauses.

## Tests
43 new: `sync.test.ts` 34 (the real server on PGlite, devices with their own store, account
record, base and engine; fake timers on a manual clock; nothing sleeps), `sync-meta.test.ts` 5 (the
IndexedDB adapter against an in-memory stand-in, the memory fallback, the reader),
`sync.property.test.ts` 1, `debug.test.ts` 1, `state.test.ts` 2. Matrix rows AC6.1–AC6.8.

The property test runs **120 seeded scenarios** (two or three devices; 28 runs with a second tab)
with the merge property test's action builder: 669 syncs, 379 races (62 lost with a `412`), 112
crashes at a random step, 298 lost or regained connections, 280 storage events between tabs, the
engines' own timers. Every run holds: each syncing device equals the server's garden, which
validates unchanged; every log entry seen anywhere is kept and its minutes never shrink; stats
equal the log (nothing counted twice); every session in progress seen is in progress or logged;
every plant seen is a plant or pressed; every pressed flower is kept. A second tab holds every
record too; in 8 of the 28 runs it kept its own value of a field both tabs changed at the same
instant (which session is active, a name). The whole sync suite takes about 10 s with one worker.

## Can study time be lost or doubled?
Not in any test. The cases I know of, however unlikely:
- **Doubled:** no path found. Stats are rebuilt from the merged log, so a re-merge from an older
  base cannot count a session twice.
- **Lost, by design of the merge:** study on a second device after the session was cancelled on
  the first (devlog 243). Unchanged here.
- **Changed, not lost:** a crash in the milliseconds between saving local and saving the base makes
  the next sync merge from the older base. A session changed on two devices without a new
  activation (a watering, a skipped break) is then decided by the merge's tie order.
- **Three or more tabs:** a tab's base may hold a third tab's change that the saving tab has not
  seen; a schedule edit or setting from that third tab can then be undone (absence is guarded only
  for plants and sessions, which a real removal always records). Two tabs cannot hit this.
- **Not synced yet:** a garden over 60 KB whose page closes within 5 s of a change waits for the
  next open (the local copy is safe). Without IndexedDB, a schedule removed on another device can
  come back after a reload.

## Tab adoption for everyone?
Not yet. It is safe for study time: every record converges, and the guards make an absent plant
or session never count as a removal. But a field changed in two tabs at once stays apart in the
tab that does not sync until it changes or reloads, and with accounts off there is no syncing tab
to settle it. Before turning it on for all, decide that rule (for example, the tab holding the lock
writes the garden back after each adoption and the others yield to its saves, which needs the lock
holder to mark its writes) and run the property test without an account.

## Default build
No account code in it (no `studysprout-sync`, `studysprout:backup`, `keepalive` or sync chunk; the
same 153 files). Built from one folder, `main` (184f684) against `main` plus this branch: the entry
chunk is the same 230,921 bytes apart from the name of the chunk it imports; the shared core chunk
(`sky-light-*`) grows 17 bytes (the `case "sync/apply":` label) and its paint version changes,
because `src/core` is hashed into it (ADR 0227): visitors repaint the landscape once after this
deploys. `index.html`, `studio.html` and `sw.js` differ only in chunk names and the service worker
version.

## Gaps
- **Server (`server/src/app.ts`):** CORS `exposedHeaders` is `ETag, Retry-After`; a browser cannot
  read `Date` cross-origin, so `skewMs` stays null in production until `Date` is exposed.
- **Core, not mine:** `controller.ts` emits `settings:changed` on `state/replace` and `state/reset`
  only, so a `muted` or soundscape change from another device reaches the store but not the audio
  until the next settings event. Add `sync/apply` there.
- **Docs, not mine:** `docs/systems/accounts.md › Client` still says nothing is synced unless asked
  and that `start()` returns `{ api, accounts }`.
- **Tests:** the action builder is copied from `merge.property.test.ts` into `sync-testing.ts`;
  moving it to `src/core/testing.ts` would let both share it.

## For the next tasks
- **U8 (e2e):** with a signed-in record the engine syncs by itself (at start, 5 s after changes);
  `await sprout.account.sync()` is the readiness signal and returns the status. Two browser
  contexts are two devices (separate storage, separate locks); two pages in one context are two
  tabs (one syncs). `?speed` speeds the clock, not the engine's timers. `sprout.reset()` pauses
  sync as `replaced`; `addPlants` does not. A real IndexedDB is only exercised there.
- **U9 (the sheet):** `sync.status()` / `subscribe`: `state`, `reason`, `lastSyncedAt` (also after a
  reload, from the record), `unsynced`, `skewMs` (note above 5 min), `leader` (other tabs' status
  is not the syncing tab's). The plan's lines map: `idle` → "Kept safe", `offline` → "Waiting for a
  connection", `client-outdated` → "A newer Study Sprout is ready", `device-removed` → "This device
  was signed out".
- **U11 (first-run flows):** after `accounts.set(...)` the engine syncs at once (the first write
  with `*`). `paused: unlinked` and `paused: replaced` wait for `sync.link('combine' | 'remote')`.
  `keepBackup` and `backupKeys` share the 3-backup cap. For "sign out with unsynced changes",
  `await sync.sync()` and read `unsynced`. `device-removed` already cleared the record.
