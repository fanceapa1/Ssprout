# 242 · U1: Schema v5 for sync

## What
State schema v5 (ADR 0402), the three additions the merge of two devices' gardens (U3) needs.
Nothing visible changes.
- **`PressedFlower.id`**: the pressed plant's id on press (`uniquePressedId` adds `-2`, `-3` … if it
  is taken). The v4 → v5 migration gives `pressed-<speciesId>-<seed>-<removedAt>`
  (`legacyPressedId`), then `-2`, `-3` … in list order on a collision. Unique in `pressed`, validated.
- **`ActiveSession.activeSince`**: set by `session/start` (the new session), `session/switch` (the
  one switched to) and `session/resume`. Pause leaves it, and a session pushed into `waiting` keeps
  its own, so the active session always has the latest. Migration: waiting sessions get
  `startedAt`, the active one `derivedActiveSince` (see below).
- **`ActiveSession.unplaced?: true`**: read, written and validated. It holds no spot
  (`heldSlotIds` and the one-seedling-per-spot check leave it out) and on completion its flower goes
  straight to `pressed` while the spot's plant stays. No reducer sets it.
- **`MAX_IN_PROGRESS = 9`** sessions in progress validate; `canStartSession` still needs fewer than
  `MAX_SESSIONS` (3).
- `STATE_VERSION = 5`, `MIGRATIONS[4] = migrateV4toV5`. Migrations take an optional `{ now }`, which
  `migrate`, `loadState` and `importState` pass. The key stays `studysprout:v1`.
- Docs: ARCHITECTURE › State and Persistence (the stale two-id `SceneryId` line now lists all four
  ids), `docs/systems/core.md`, TESTING rows 9.4–9.6, ADR 0402 and the index.

## Why / decisions (ADR 0402)
- **The active session's migrated `activeSince` is raised to the latest waiting session's start.**
  The plan's rule was `startedAt + pausedTotalMs`, capped at `pausedAt ?? now`. For "start A, start B,
  switch back to A", that gives the waiting B a later value than the active A, and the merge's rule
  "the latest `activeSince` is active, any other running one is paused at that moment" would make B
  active and pause A in the past, losing study time. With a clock that never goes back the raised
  value is still at most `pausedAt ?? now`.
- **Absent new fields are derived on read**, the way an absent `sceneryId` is. Two e2e specs
  (`gardens`, `sceneries`) seed pressed flowers without ids through `sprout.setState`; rejecting
  them would have meant editing UI specs for no gain. Present values must be valid.
- **The migration always overwrites a pressed `id` key** in a v4 document, so every device derives
  the same ids from the same list.

## Tests
- `src/core/migration-v5.test.ts` (new):
  - every fixture in `src/core/fixtures/` (v1 ×2, v2, v3, a v3 export, and the new
    `garden-v4-export.json`, made with the v4 reducer and `exportState` before this change):
    migrated and validated, then compared record by record with the v4 document read as it was,
    the new fields removed;
  - a property run over 1000 seeded gardens built by the real reducer from random actions (start,
    pause, resume, switch, water, skip, cancel, complete, rename, view, focus watering), stored as
    v4 (new fields stripped, sometimes a pressed flower stored twice): plants, pressed, log, stats,
    sessions and the rest are otherwise equal; pressed ids unique and derived from the flower;
    waiting `activeSince` = start; the active one the latest and never after `pausedAt ?? now`. The
    v5 originals validate, export then import byte-equal, and do not migrate. The run reaches 730
    pressed flowers, 1980 sessions in progress and 144 id collisions, in about 0.4 s;
  - collisions in list order, including a legacy id equal to another's `-2`; the `activeSince` caps;
    malformed parts left for validation; a stored v4 garden loads as `migrated` and is saved as v5;
    a v4 export file imports; v1 chains to v5; a v5 document does not migrate; validation of the
    new fields; derived fields with and without `now`; 4 and 9 in progress validate, 10 do not.
- `src/core/parallel.test.ts`: `activeSince` across start, switch, pause and resume; more than three
  in progress after a merge (`canStartSession` false, start a no-op, switch and complete work);
  the unplaced session (holds no spot, completes into the herbarium, cancels, never set by the
  reducer); pressed ids on press with suffixes.
- Updated for v5: `migration-v2/-v3/-v4` (compare without the new fields; chains end at v5),
  `reducer` and `controller` (pressed flowers carry the plant's id), `testing.ts` (`makeSession`
  sets `activeSince`, `makePressed` an id from its fields; `withoutV5`, `withoutActiveSince`).
- Run: typecheck clean; `npm test` 291 files, 3121 tests passed (after the rebase on `main`); e2e
  (production build, one worker): `smoke` (all), `garden-import` (all), `sound-mixer` › a saved v2
  garden migrates…, `session-rules` › a session that ended while the app was closed…, `gardens` ›
  the herbarium is one book… (pressed flowers set without ids): 8 passed.

## Readers and writers outside core, checked
| Where | What it does with the state | Change |
|---|---|---|
| `src/main.ts` | `loadState(storage, now)`, `createSaver`; lists species of sessions and pressed flowers | none (`now` already passed, so a running session is capped by it) |
| `src/ui/garden-data.ts` | export envelope (`exportState`), import (`importState` with `now`), summary counts | none; the envelope's `schemaVersion` is now 5 |
| `src/dev/core-debug.ts` | `setState` (validated), `exportState`, `importState`, `addPlants` (plants only) | `DebugStatePatch.pressed` may leave out `id` (type only) |
| `src/widget/*` | reads sessions through the controller's `status()`, never the stored shape | none |
| `src/ui/herbarium.ts`, `src/ui/plant-card.ts` | read pressed flowers by species, seed, `removedAt` | none |
| `src/plants/system.ts`, `src/ui/stage-camera.ts`, `src/ambience/motes.ts` | read sessions in progress by slot | none now; see Left |
| `src/ui/calendar-model.ts` | lists sessions in progress on the calendar | none |
| `tests/e2e/smoke`, `garden-import`, `sound-mixer` | assert the stored and live `version` | 4 → 5 |
| `tests/e2e/session-rules` | edits a stored session's `startedAt` before boot | none (`activeSince` may then be after `startedAt`, which is valid) |
| `tests/e2e/gardens`, `sceneries` | `setState({ pressed })` without ids | none (derived on read) |
| `tests/e2e/core-loop` | stores a corrupt v1 document | none |
| test literals in `src/ambience/motes.test.ts`, `src/audio/garden-audio.test.ts`, `src/plants/system.test.ts` | build `ActiveSession` objects | `activeSince` added (one line each, to typecheck) |

## Left / for others
- **Before anything can set `unplaced` (U3, U7):** the plant system, the camera, motes and plant
  cards read sessions by slot and would draw or frame an unplaced seedling in a spot it does not
  hold. `controller.complete()` finds no plant for it, returns false and emits no
  `session:complete`, so the UI would not notice the bloom. Both need a change in their owners'
  paths; I did not make them.
- **For U3:** `activeSince` can tie (two activations in one millisecond, or a migrated active
  session raised to a waiting one's start); the merge needs a tie-break. Pressing during a merge
  should use `uniquePressedId` with the plant's id, as the reducer does.
- `AGENTS.md` (Known pitfalls) and `docs/SPEC.md` §9 still say schema v4; they are outside this
  task's paths.
