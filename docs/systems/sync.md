# Sync

One garden on several devices (phase 16, `docs/research/user-gardens.md` §5.3). The server keeps
the whole garden document with a revision and only does compare-and-swap; each device keeps the
last document it agreed with the server on (its *base*) and merges in the client (ADR 0401).
This page covers the merge (`src/core/merge.ts`, U3), the server half of sync (U5) and the sync
engine in the browser (`src/account/sync.ts`, U7).

## The server half: `GET` and `PUT /v1/garden`

Details and every status are in `docs/systems/server.md` (The garden routes); ADR 0410 has the
version rules. What the client engine can rely on:

1. **Pull:** `GET /v1/garden` with `If-None-Match: "<revision>"`. `304`: nothing changed. `200`:
   `{ revision, schemaVersion, doc }`. `404 no_garden`: nothing saved yet, push with `If-Match: *`.
2. **Push:** `PUT /v1/garden` with `If-Match: "<revision>"` and `{ schemaVersion, doc }`, where
   `schemaVersion` is the client's `STATE_VERSION` and equals `doc.version`. `200 { revision,
   schemaVersion }`: that revision is now the base's. Gzip the body (`Content-Encoding: gzip`).
3. **Lost the race:** `412` answers with the current `{ revision, schemaVersion, doc }`: merge and
   push again (at most 3 times).
4. **Versions:** `409 client_outdated` means the stored document is newer than this app: stop
   syncing, keep working locally, ask for an update. `409 server_outdated` means the server is
   older than this app (it should not happen; release the server first): back off and retry later.
   A `schemaVersion` below the server's is accepted and stored migrated: the answer's
   `schemaVersion` is the server's, so the client treats itself as outdated from then on.
5. **Other answers:** `422 invalid` with `path` is a bug in the client's document, not a conflict;
   `413` over 4 MiB raw or 1 MiB gzipped; `428` a missing `If-Match`; `401 unknown_device` signed out; `429`
   `Retry-After`.
6. **Size:** a heavy garden (2,000 log entries, 1,000 pressed flowers) is 887 KiB raw and 69 KiB
   gzipped (devlog 247), against the plan's 512 KB gzipped stop line.

## The merge

```ts
mergeGardens(base: GardenState | null, local: GardenState, remote: GardenState, world: MergeWorld):
  { state: GardenState; changed: { local: boolean; remote: boolean }; notes: MergeNote[] }
type MergeWorld = Pick<ReducerWorld, 'getSpecies' | 'getSlot'> & { slotsOf(sceneryId): PlacementSlot[] }
```

- **Pure and deterministic.** No clock, no randomness, no I/O: the same three documents give the
  same result on every device. Time only comes from the values in the documents.
- **3-way** per field and per id: "changed" means different from `base`. `base` null means two
  independent gardens are combined (the "combine" flow): an empty garden is the base.
- **Inputs** must all be at `STATE_VERSION` (migrate first); otherwise it throws
  `MergeVersionError`.
- **The result always passes `validateState`**, unchanged by it.
- **`changed.local`**: the result differs from `local` (apply it). **`changed.remote`**: it
  differs from `remote` apart from the device-local fields (push it).
- **Where the rules say "local wins"** it is on purpose: the device that loses the server race
  merges again, so every device ends with the same document. Everything else does not depend on
  which side is called local (tested for log, stats, plants and pressed flowers).

### Rules (ADR 0403)

| Part | Key | Rule |
|---|---|---|
| `log` | id | Union of both sides. One session ended on both: **completed beats cancelled**, then more `focusedMinutes`, then the earlier `endedAt`. Order: oldest end first, each side's own order kept |
| task names | session id | One 3-way merge per id across the log entry, the plant and the session in progress (a side's name for an id is whichever of the three it holds). Both renamed: local's. A rename on one side survives the session ending on the other |
| sessions in progress (`session` + `waiting`) | id | Dropped where either side ended it (its id is in a log or is a plant: terminal beats in progress), or where one side removed it and the other did not change it. Both changed: the *timing* (`pausedAt`, `pausedTotalMs`, `skippedMs`, `activeSince`, `waterings`, `focusWaterings`) of the copy with the later `activeSince` (same: running, else the later pause, else a fixed order); if that copy is running and the other was paused after its `activeSince`, it is paused then (the latest event). The *placement* (`slotId`, `unplaced`, `displacedPlantId`) 3-way, local winning; the name as above |
| the active session | — | If the merged sessions are exactly one side's, that side's `session`/`waiting` stay as they are (remote's first when local kept base's). Otherwise the latest `activeSince` is active. **Ties**: the active session of a side that changed its sessions (local first), then the other side's active one, then running, then the later start, then the id. Every other running session is paused at the active one's `activeSince` (note `pausedByMerge`), as `session/start` and `session/switch` do |
| more than 3 in progress | — | Kept (never ended for being over the cap); up to 9 validate (ADR 0402) and `canStartSession` is false until fewer than 3 remain. **More than 9** cannot be held: the merge throws `MergeOverflowError` and nothing changes (see Limits) |
| two seedlings in one spot | — | The earlier-started keeps it (ties: id order). The later moves to the first spot of that garden (`world.slotsOf` order) that is compatible with its species and holds no plant and no seedling, with `displacedPlantId: null` (note `rehomed`). None: it is marked `unplaced` (note `unplaced`): it keeps growing and counting, holds no spot, is not drawn, and blooms straight into the herbarium |
| a plant and a seedling in one spot | — | Both stay. The seedling's bloom presses the plant, as on one device when a seedling is planted over a plant |
| `plants` | id | 3-way: added on either side kept, gone where pressed on either side, also where a side holds a pressed flower with that id instead of the plant (this keeps a combine with an older copy of the same garden from bringing pressed plants back). Same id on both: the side that changed it, else the earlier `completedAt`. Then one plant per spot: the newest `completedAt` stays (ties: the larger id), each other is pressed with `removedAt` = the kept plant's `completedAt` and id `uniquePressedId(plant id)` (note `pressedByMerge`) |
| `pressed` | id | Union; never deleted. Same id on both: the earlier `removedAt`, then a fixed order |
| `stats` | each counter | What the merged log accounts for (completed: `focusedMinutes` and 1, cancelled: 1) plus the 3-way part the log does not explain (history from before the log). A session ended on both sides is counted once. With consistent inputs this is `base + (local − base) + (remote − base)` less the sessions ended on both. `base` null: that part is added, except when both gardens have the same `createdAt` (the same garden), when it is counted once |
| `faunaSeen`, `tips` | value / key | Union |
| `schedules` | id | 3-way by id. Both changed: each rule field 3-way (`lengthMinutes` and `planId` as one), local winning a field both changed; `notes` per date, local winning a date both changed; notes on dates the merged rule no longer has are dropped, as `schedule/update` does. A combination the rule forbids (e.g. `until` before the new `date`) falls back to local's rule. **Removed on one side and edited on the other: kept, with the edit** |
| `settings` | each field | 3-way, local winning a field both changed. `notifications` is device-local |
| `scenery` | — | Device-local: always local's (ADR 0404) |
| `createdAt` | — | The earlier |
| `version` | — | All must be `STATE_VERSION`, or `MergeVersionError` |

Lists keep a stable order so devices never trade orders back and forth: when one side holds every
merged record, its order is used (both do: remote's if local kept base's order); otherwise local's
order with remote's newcomers after it (the log interleaves them by `endedAt`).

### Notes

`notes` lists what a person might notice, for the UI to mention (or not):

| `kind` | Fields | When |
|---|---|---|
| `rehomed` | `sessionId`, `sceneryId`, `from`, `to` | a seedling moved to another spot |
| `unplaced` | `sessionId`, `sceneryId`, `slotId` | a seedling found no free spot; it is not drawn |
| `pressedByMerge` | `plantId`, `flowerId`, `sceneryId`, `slotId`, `keptPlantId` | a plant went to the herbarium because another device's newer plant bloomed in its spot |
| `pausedByMerge` | `sessionId`, `at`, `activeId` | a running session was paused because another became active later on another device |

Only what the merge itself did is noted; a change simply taken from the other side is not.

### For the sync engine (U7) and the UI

- Catch `MergeOverflowError`: keep the local document, do not push, and retry after sessions
  end (the cap is reached only with four or more devices that each started sessions offline).
  `MergeVersionError` is a programming error (migrate the pulled document first).
- `unplaced` sessions can now occur. Before U7 applies a merge, the plant system, the camera,
  motes and plant cards must skip them, and `controller.complete()` must emit its events for one
  (today it returns false and emits nothing; devlog 242, ADR 0402).
- Ties in `activeSince` are resolved as above; nothing else needs to break them.
- `state/reset` and an import that replaces the garden are not edits the merge can carry: the
  log and pressed flowers are unions, so a reset garden would get its history back. The account
  flows (U11) treat them as a new garden or a combine (`base` null).
- After a merge with `changed.local`, apply with `sync/apply`; keep a backup when it changes
  sessions in progress or removes plants (§5.3).

### Limits (what the rules cannot keep)

- **A session cancelled on one device and resumed later on another before they synced** ends as
  cancelled: the log entry keeps the minutes focused up to the cancel, and the study on the
  second device after it is not counted. Terminal beats in progress (the table); keeping it would
  mean taking an entry out of the log.
- **Seedling spots depend on the order of merges** when three devices clash on one spot; every
  seedling keeps growing either way, and the log, stats, plants and pressed flower ids do not
  depend on the order (tested).
- **Pressed-by-merge `removedAt`** can differ by the order of merges when three plants clash on
  one spot; the devices converge on the earlier one.
- **Duplicate flower ids from hand-made documents** (a suffix taken on one device and not the
  other) give two flowers for one plant; reducer-made documents cannot.

### Tests

- `src/core/merge.test.ts`: every row above as an example, including the decided cases, plus the
  algebra: `merge(b, x, x) = x` (also with `base` null or empty), `merge(b, b, r) = r` and
  `merge(b, l, b) = l` apart from device-local fields, with the `changed` flags.
- `src/core/merge.property.test.ts`: 500 seeded scenarios. Each builds a base with the real
  reducer (0–30 actions), then two or three devices take 1–30 random actions each (start, switch,
  pause, resume, water, focus watering, skip break, complete by time, cancel, rename, schedule
  add/update/remove/note/split, settings, tips, fauna, garden switch; starting over a plant presses
  it), with clock skews, interleaved with syncs through a compare-and-swap server: each device
  keeps its own base, races are lost (another device pushes first, sometimes while the gardener
  acts), and the loser merges again. Then the devices diverge offline and sync in two different
  orders. Every merge (about 16,000) is checked: the output validates unchanged; every log id and
  pressed id of both inputs is kept; focused minutes per id never shrink; stats equal base plus
  both deltas less the sessions ended on both, and match the log; nothing in progress is lost
  unless a side ended it, nothing invented; the active session is the latest activation; one plant
  and at most one placed seedling per spot; no plant vanishes without a pressed flower; notes match
  the state; the merge is deterministic and, sampled, symmetric for log, stats, plants and pressed
  (names aside) and obeys the algebra. Every device converges on the server's document, and both
  orders give the same log ids, stats, plants and pressed ids. A failure names its run (`ONLY`
  replays it).

## Unplaced sessions in the app

A merge marks a session `unplaced` when its spot is taken and the garden has no free compatible
spot for it (ADR 0402, 0403). It is real study time: it keeps growing, counts and is logged. It has
no place in the garden, and when it completes its plant goes straight to the herbarium (ADR 0424).
Every reader of an in-progress session that needs a position skips it; the rest treat it as normal.

| Reader | With an unplaced session |
|---|---|
| `src/core` (`heldSlotIds`, one session per spot, `session/complete`) | holds no spot; completes into `pressed` (ADR 0402) |
| `controller.complete()` | emits `session:complete { sessionId, plant: null, unplaced: true, pressed }`; no `plant:placed`, no `plant:swapped` |
| plant system: `gardenOnView` (seedlings, displaced plants, `plants.state().seedlings`) | skipped: no seedling; the placed seedling or plant in the spot is the only one drawn |
| camera follow (`session:start` and `session:switch` in `stage-camera.ts`), plant cards, the nearest-plant key, `camera.openCard` | skipped: no glide, no card (`plantStory` is null) |
| scenery host (an active session brings its garden into view) | skipped: the garden on view stays |
| pill "growing in another garden: Go" | skipped: no seedling to go to |
| motes (`moteEmitters`) | no emitter for it; the plant in its spot emits as usual |
| fauna, plant labels, finished-plant hit tests | read finished plants only: nothing to change |
| audio (`session:complete` phrase, `plant:placed` chime) | the completion phrase plays; the bloom chime does not (no plant) |
| ambience weather, fauna liveliness, wind (`state.session`) | the active session's weather and activity, as for any session |
| timer, pill, session list, "Your plant" view, dock guide, calendar, statistics, widget | normal: it is a session |
| notification, tab title | *Your Violet was pressed and kept.*; an unseen one is `Done · Study Sprout`, as any other |
| completion line (`ui/index.ts`, `format.ts › completionLine`) | *Your Violet for “Latin” went into your herbarium — the garden had no free spot for it.* (U11) |
| herbarium | the pressed flower, like any other |
| wayfinding path | dock sections only: no session positions |

The event carries `sessionId`, `pressed` (its `id`, `speciesId`, `sceneryId`, `taskName`) and
`unplaced: true`; the completion line, the notification and the tab title read it (U11). The
floating widget's card still says the plant "has bloomed" (it remembers the session, not the event).

## The engine (`src/account/sync.ts`, U7, ADR 0409)

The device's garden stays the working copy: the timer, planting and every local feature never wait
for the network. The engine runs only with the account layer (ADR 0408) and only talks to the
server when the device is signed in.

```ts
createSyncEngine({ store, clock, api, accounts, meta, world, storage, apiBase, timers?, locks?, visible?, send? }): SyncEngine
// start() stop() status() subscribe(fn) sync() link('combine' | 'remote') whenIdle()
// onVisible() onTouch() onHide() onOnline() onStorage(key, newValue) onPageHide() noteServerDate(header)
```

`start()` in `src/account/index.ts` makes it with the IndexedDB record store, the merge world of
the app's species and spots (`?fixtures` included), `localStorage`, `navigator.locks` and the
`Date` header observer, wires `storage`, `online`, `visibilitychange`, `pagehide`, `pointerdown`, `keydown` and `focus`, and returns
`{ api, accounts, sync }`.

### One sync

| Step | What happens | Written |
|---|---|---|
| check | signed in? the record for this account (`sync-meta.ts`); the local garden replaced since the base? → `paused: replaced` | — |
| pull | `GET /v1/garden` with `If-None-Match: "<revision>"`. `304`: the remote is the base. `404 no_garden`: the first write. A document equal to the record's `pushed` is our own push whose answer was lost: it becomes the base | — |
| `pulled` | `mergeGardens(base, local, remote, world)`, `local` read now (not before the request), so edits made while waiting are merged, never overwritten. No base: same `createdAt` → merge with `base` null; another garden → `paused: unlinked` | — |
| apply | if `changed.local`: a backup when risky, `sync/apply`, then `saveState` at once | local |
| `applied` | the record: `{ base: remote, revision, pushed: changed.remote ? outgoing : null }` | base |
| `based` | `PUT /v1/garden` with `If-Match` (`*` for the first write) when `changed.remote` | server |
| `pushed` | `200`: the record `{ base: outgoing, revision, pushed: null }`; `412`: merge again with the returned garden over the same base, up to 3 more pushes, then `error: conflict` and the backoff | base |

`outgoing` is the merged garden with the device-local fields set to neutral values (the default
garden on view, `notifications: 'unasked'`), so they never leave the device; the merge keeps each
device's own (ADR 0404).

### Crash safety

The step names are where a crash test stops the engine (`SyncDeps.step`, tests only). Local is
saved before the base moves, the base before the push, the push's answer last.

| Killed after | Next start | Cost |
|---|---|---|
| `pulled` | pulls again | one request |
| `applied` | the record still has the older base: merges again from it (a common ancestor of both sides; records are kept by id and stats come from the log, so nothing doubles) | one merge; see Limits |
| `based` | `304`; the merge of the base with itself is the local garden; pushes | none |
| `pushed` (the server took it) | the pulled document equals `pushed`, so it is the base; nothing to push | none |

### When

| Trigger | When |
|---|---|
| boot | at `start()`, which `main.ts` calls after the garden has painted (once this tab holds the lock) |
| a store change | 5 s after the first change; later changes do not move it, so a busy garden still syncs |
| visible | at once (not during a backoff) |
| hidden (a locked phone, another app) | at once if something waits: the `keepalive` push, or a normal sync when the garden is too big for it; not when the server asked to wait (ADR 0423) |
| a tap, a key, the window's focus | at once if the last sync is over 5 minutes old (not during a backoff) |
| `online` | at once, and the backoff is cleared |
| while visible | every 30 minutes after a sync (ADR 0420) |
| failure | 5 s, 10 s, 20 s … 5 min; after a `429` its `Retry-After`, but 15 minutes at most; 30 minutes when the garden is too large. Changes do not shorten the wait |
| `sync()` / `link()` | at once, also during a backoff (a run in progress finishes first) |

Server merges (`sync/apply` from the engine) are not changes; a merge taken in from another tab is
(the syncing tab pushes it). Time comes from `Clock`; `timers` is injected (tests use fake timers
on a manual clock: nothing sleeps).

### Status

`status()` and `subscribe(fn)`: `{ state, reason, leader, lastSyncedAt, nextAttemptAt, failingSince,
unsynced, skewMs, notes }`, with no token and no document.

| `state` | `reason` | Meaning, and what resumes it |
|---|---|---|
| `idle` | — | in step (or nothing to do) |
| `syncing` | — | a run is going |
| `offline` | `network`, `timeout`, `server`, `bad-answer` | the API cannot be reached; backoff |
| `error` | `overflow` | over nine sessions in progress: local kept, nothing pushed; retried with the backoff until sessions end |
| `error` | `conflict` | four lost races in a row; backoff |
| `error` | `server-outdated`, `rate-limited`, `rejected`, `bad-remote` | `409 server_outdated`; `429`; `422` or another refusal; a pulled garden that does not read. Backoff |
| `error` | `too-large` | `413`: this garden is not taken; others' changes still come in; tried again every 30 minutes |
| `paused` | `signed-out` | no account record; resumes on sign-in |
| `paused` | `device-removed` | `401 unknown_device` (or `unauthorized` with a token): the record is cleared, the garden stays; resumes on sign-in |
| `paused` | `client-outdated` | the server's garden is newer than this app: no more requests until a reload |
| `paused` | `replaced` | an import or reset replaced the garden (below); `link()` |
| `paused` | `unlinked` | no base and another garden on the server (a device signing in with its own garden); `link()` |

`failingSince` is when the present row of failures began; the sync line mentions a busy server only after 30 minutes of it.
`leader` is true in the tab that syncs. `unsynced` is true after a change until a sync finds the
server holding it (a change to a device-local field counts until then); it only means something in
the syncing tab. `skewMs` is the server's `Date` minus this device's clock (1 s resolution; the API exposes `Date` to other
origins, ADR 0407); nothing is corrected; the sync
line has a note above 5 minutes. Under `?dev` it stays null: that clock is sped up or moved, not wrong. `notes` are the last applied merge's notes.

**`link(choice)`** (for U11): `combine` merges the local garden into the account's with no base
(both histories kept: the plan's "Bring it into my garden"); `remote` takes the account's garden;
both keep a backup of the local garden first. `local` keeps a backup of the account's garden and
pushes this one over it, unmerged (an import made the garden on every device; ADR 0409 amendment).

**A garden replaced on another device.** A pulled garden that replaced the base (`replacedSince(base,
remote)`; merges never do that, only `link('local')`) is taken whole, with a backup, when this
device has nothing unsent; otherwise the engine pauses `replaced` and the person chooses here too.

**Replaced** means the base's `createdAt` is earlier than the local one (a reset, or an import of
a younger garden), or a log entry or pressed flower of the base is missing locally (both only
grow). An import of a newer copy of the same garden is not detected: it merges like an edit. The
check runs before any request.

### Backups

Before applying a server merge that changes the sessions in progress (any field) or removes a
plant, and before `link()`, the local garden is kept as `studysprout:backup:<ts>` (the clock's time;
the next free millisecond if taken). The last 3 are kept; when storage is full the oldest is
dropped to make room, and if that is not enough the merge is applied without one.
`keepBackup(storage, state, now)` and `backupKeys(storage)` are exported for U11. A tab adopting
another tab's garden keeps one only when a plant or a session in progress would go without a trace
(a whole-garden replacement), since ordinary adoptions change sessions all the time.

### The `pagehide` push

Also tried when the page is only hidden (`onHide`): a phone often ends a hidden page without `pagehide`.

Only in the syncing tab, not during a run, not paused, with a base and a local change: `PUT` with
`keepalive: true` over the base's revision (the local garden descends from it), uncompressed (the
compression stream is asynchronous and the page is leaving), only if the body is under 60 KB
(`KEEPALIVE_MAX_BYTES`). Otherwise the next open pushes; the local copy is already saved. If the
page lives on (the back/forward cache), the answer moves the base like any push.

### Several tabs

- Only the tab holding the Web Lock `studysprout-sync` talks to the server; when it closes, the
  next tab takes the lock and syncs. Without `navigator.locks` every tab syncs (still correct).
- **One line of writes.** Every tab with the account layer on writes the document through at each
  change of its own (a microtask after the change, so a burst is one write; the saver's later write
  of the same state changes nothing), and before it writes it reads the newest document in
  `studysprout:v1` and merges it in. So the documents in storage form one line, each a merge of the
  one before, and the base of a merge, the document this tab last wrote or took in, is always an
  ancestor of both sides. Other tabs' writes are taken in the same way (on the `storage` event, at
  start, and before every server merge); the event only says "look", the newest document in storage
  is what is read, and one this tab wrote or already took in is skipped. A tab with no edit of its
  own just takes the newest document, so a conflict is only ever settled in the tab that makes the
  second change, "local wins" there, and everyone then takes that result: all tabs end with the
  same document, and no change is undone (the tie of two edits to one field is last writer wins).
- On top, the base loses the plants and sessions the incoming document neither holds nor ended:
  absence is never read as a removal (a real one leaves a pressed flower or a log entry).
- A tab keeps its own device-local fields. An incoming garden with another `createdAt` (a reset or
  an import of another garden in the other tab) is taken whole, with a backup.
- Assumption: a `storage` event reaches a tab before that tab's saver (300 ms) rewrites the
  document. A tab that was blocked for longer can overwrite a newer document with its older one
  (its state is what the saver holds); the other tabs keep their own copy and the next write by any
  tab puts it back, but a reload in between would show the older one. Tabs of the same origin
  without the account layer (no `?accounts`) do not merge before they write.

### Limits

- **A crash right after saving local** (before the base is saved: milliseconds) makes the next
  sync merge from the older base. Every record and minute is kept; a session changed on two devices
  without a new activation (a watering, a skipped break) is then decided by the merge's fixed tie
  order instead of by the base.
- **Imports, resets and other gardens are never merged by guess.** The person decides in the sheet
  (U11, ADR 0411) with `link()`.
- **Several tabs:** a touch in a tab that does not hold the lock asks nobody; the syncing tab does so when it is seen or after its 30 minutes.
- **No IndexedDB** (some private modes): the base lasts for the page; after a reload the same garden
  merges with no base, so a schedule removed on another device can come back.

### Tests

- `src/account/sync.test.ts` (the real server on PGlite; devices each with their own store, account
  record, base and engine; fake timers on a manual clock): convergence and the first write; both
  offline, then either order; a lost race; a `412` after `*`; three lost races then the backoff;
  unreachable then back (the backoff sequence, changes do not hurry it, `online`); each crash point
  against an uninterrupted reference; backups (when, content, the cap); overflow; outdated (pull,
  push answer, `server_outdated`); `429`; a revoked device; signed out; an import and
  `link('remote')`; a reset and `link('combine')`; `unlinked`; device-local fields; the triggers'
  timing and visibility; the clock skew; the `pagehide` push and its size rule; two tabs (only the
  lock holder syncs, adoption keeps newer unsaved work and device-local fields, no back and forth,
  the lock passes on); a field changed in two tabs at once ends the same in both; three tabs keep
  each other's settings and records; a reset in the other tab; the helpers.
- `src/account/sync.property.test.ts`: 120 seeded scenarios built with the merge property test's
  action builder (copied into `sync-testing.ts › randomAction`): two or three devices, half of the
  two-device runs with a second and sometimes a third tab, random actions, syncs, races (concurrent, and forced between
  pull and push), lost connections, crashes at a random step and the engines' own timers. Then
  every device and every tab holds the server's garden, and every log
  entry, minute, session in progress, plant and pressed flower seen anywhere is kept; stats equal
  the log. A failure names its seed (`ONLY` replays it). About 7 s. A second test runs 100 seeded
  runs of two to four tabs of one device, each tab changing its own fields (the mute and the volume,
  the last goal, one schedule's name, creatures seen and tips retired): all tabs and the server end
  with every tab's last value. The harness delivers `storage` events before each timer fires
  (the assumption above).
- `src/account/sync-meta.test.ts`: the IndexedDB adapter against a small in-memory stand-in (open
  and upgrade, get, put, delete, a second page), the memory fallback and the record reader.
