# ADR 0402: Schema v5, pressed flower ids, `activeSince` and `unplaced`

- Status: accepted
- Date: 2026-12-08
- Amends: ADR 0033 (persistence format), ADR 0034 (validation), ADR 0150 (at most three in
  progress), ADR 0240 (schema v4)

## Context
Phase 16 syncs one garden across devices with a 3-way merge per record
(`docs/research/user-gardens.md` §5.3, U3). Three things the merge needs were missing from v4:
- **Pressed flowers had no identity.** Two devices that each pressed a flower cannot tell "the
  same flower" from "two flowers" without a key.
- **Nothing said which session became active last.** When both devices changed sessions, the merge
  must pick one active session and pause the others where `session/start` or `session/switch`
  would have paused them.
- **Two devices can plant in one spot.** A seedling that finds no free compatible spot after a
  merge must keep growing and counting without holding a spot.
A merge must also never end a session, so it may leave more than three in progress.

## Decision
- **`PressedFlower.id: string`**, unique within `pressed`.
  - On press it is the pressed plant's id (a session id). If it is already taken (only possible in
    hand-made documents), `uniquePressedId` adds `-2`, `-3` …
  - The v4 → v5 migration gives `pressed-<speciesId>-<seed>-<removedAt>` (`legacyPressedId`), then
    `-2`, `-3` … in list order on a collision. Every device holding the same list derives the same
    ids. v4 allowed the same flower twice; both copies are kept with different ids.
- **`ActiveSession.activeSince: number`**, when the session last became the active one.
  - `session/start` sets it on the new session, `session/switch` on the session switched to,
    `session/resume` on the active one. Pause leaves it; a session pushed into `waiting` keeps its
    own. With a clock that never goes back, the active session therefore has the latest value.
  - Migration: a waiting session gets `startedAt`. The active one gets `startedAt + pausedTotalMs`,
    at most `pausedAt ?? now`, **then raised to the latest waiting session's `startedAt`**
    (`derivedActiveSince`). The plan's rule (§8.2) did not have the raise: without it, a session
    started, left waiting, and then switched away from (A, start B, switch to A) gives B a later
    value than the active A, and the merge would make B active and pause A in the past. With a
    monotonic clock the raised value is still at most `pausedAt ?? now`, because the active
    session became active after every waiting one started.
  - Migrations take an optional context, `(doc, { now? })`; `migrate`, `loadState` and
    `importState` pass the time they run at. Without `now` a running session is not capped.
- **`ActiveSession.unplaced?: true`**, set only by a merge (no reducer sets it).
  - It holds no spot: `heldSlotIds` leaves it out, so another session may start in that spot, and
    validation counts only placed seedlings for "one seedling per spot".
  - On `session/complete` no plant is made: its flower goes straight to `pressed` (id = the session
    id, `plantedAt = startedAt`, `removedAt = now`), the spot's plant stays, and the log and stats
    count it as usual. Cancel works as for any session.
- **Up to nine sessions in progress** (`MAX_IN_PROGRESS = MAX_SESSIONS * 3`) pass validation.
  `canStartSession` still needs fewer than `MAX_SESSIONS`, so a merged garden starts nothing new
  until the gardener has ended enough of them.
- **Validation** (ADR 0034): pressed ids must be non-empty strings and unique; `activeSince` a
  finite number; `unplaced` `true` when present. Absent, both new fields are **derived as the
  migration does**, like an absent `sceneryId`. This keeps dev `setState` patches and hand-written
  documents working; the migration is still the step that writes them for stored gardens.
- `STATE_VERSION = 5`. The storage key stays `studysprout:v1`. v1–v4 documents chain to v5, and a
  v4 export file still imports.

## Consequences
- The migration only adds fields: a test checks on every fixture (v1, v2, v3, a v3 export and a v4
  export made with the v4 reducer) and on 1000 seeded random reducer-built gardens that, with the
  new fields removed, the migrated garden equals the v4 document read as it was, record for record.
- Export then import of a v5 garden is byte-equal; migrating a v5 document returns it unchanged.
- A reducer completion that would press an id already in `pressed` gets a suffix instead of an
  invalid state.
- **Readers outside core do not yet skip `unplaced` sessions.** None can meet one until the merge
  (U3) and sync (U7) land. Before that, the plant system, the camera, motes and plant cards must
  not draw or frame an unplaced seedling, and the controller's completion must emit its events
  without a finished plant (today `complete()` returns false for it and emits nothing).
- Ties in `activeSince` (two activations in the same millisecond, or a migrated active session
  raised to a waiting one's start) are possible; the merge needs a tie-break.

### Rejected
- **Leaving `activeSince` optional in the type.** Every reader and the merge would need a fallback;
  one derivation in the migration (and the reader) is simpler.
- **Random pressed ids at migration.** Two devices migrating the same v4 garden would disagree, and
  the merge would double every flower.
- **Rejecting documents without the new fields.** The dev `setState` patches in e2e specs and
  hand-written documents leave them out; deriving them costs nothing.
