# Sync

One garden on several devices (phase 16, `docs/research/user-gardens.md` §5.3). The server keeps
the whole garden document with a revision and only does compare-and-swap; each device keeps the
last document it agreed with the server on (its *base*) and merges in the client (ADR 0401).
This page covers the merge (`src/core/merge.ts`, U3) and the server half of sync (U5). The sync
engine (U7) adds its own section.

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
   `413` over 4 MiB raw; `428` a missing `If-Match`; `401 unknown_device` signed out; `429`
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
| timer, pill, session list, "Your plant" view, dock guide, calendar, statistics, widget, tab title, notifications | normal: it is a session |
| completion line (`ui/index.ts`) | the same line, from the pressed flower's species and task; the words that tell the person where the plant went are a later task |
| herbarium | the pressed flower, like any other |
| wayfinding path | dock sections only: no session positions |

For the UI task that words this: the event carries `sessionId`, `pressed` (its `id`, `speciesId`,
`sceneryId`, `taskName`) and `unplaced: true`. The notification text still says the plant "has
bloomed".
