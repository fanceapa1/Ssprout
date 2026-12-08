# ADR 0403: Merge rules

- Status: accepted
- Date: 2026-12-08
- Builds on: ADR 0401 (sync model), ADR 0402 (schema v5)
- Detail: `docs/systems/sync.md` › The merge

## Context
`mergeGardens(base, local, remote, world)` turns two devices' copies of one garden into one. The
promise to the gardener is that study time is never lost and never counted twice. The plan's rules
table (`docs/research/user-gardens.md` §5.3) left some cases open, and one of its rules double
counted.

## Decision
The rules are the plan's table, 3-way per field and per id, pure and deterministic, with these
decisions where it was open or could not hold:
- **Stats are what the merged log accounts for, plus the 3-way part the log does not explain.**
  The table's `base + (local − base) + (remote − base)` counts a session twice when both devices
  ended it (the common case: a running session synced to two devices completes on both when they
  next open). With consistent documents the new rule equals the table's, less those sessions. The
  part outside the log is history from before the log existed. With `base` null it is added,
  unless both gardens have the same `createdAt` (the same garden combined with a copy of itself),
  when it is counted once.
- **One session ended on both sides: completed beats cancelled**, then more focused minutes, then
  the earlier end. Focused minutes per session never shrink.
- **Task names are one 3-way merge per session id** across its log entry, plant and session in
  progress, so a rename on one device survives the session ending on the other.
- **Sessions in progress, both changed:** the timing fields of the copy with the later
  `activeSince` (same: running, else the later pause, else a fixed order), and a pause on the
  other copy after that activation still applies (the latest event). Placement is 3-way (local
  winning), the name as above. The table took one whole copy, which drops a rename made on the
  other device.
- **Ties in `activeSince`** (ADR 0402): the active session of a side that changed its sessions
  (local first), then the other side's, then running, then the later start, then the id. When the
  merged sessions are exactly one side's, that side's arrangement is kept as it is.
- **More than nine in progress** (four or more devices each starting sessions offline) cannot be
  held by a valid garden: the merge throws `MergeOverflowError` and changes nothing. The device
  keeps its copy and retries once sessions have ended.
- **Two seedlings in one spot:** the later-started moves to the first compatible spot with no
  plant and no seedling (a spot with a plant is not free: moving there would press a plant nobody
  chose), its `displacedPlantId` cleared; if there is none, it is `unplaced`. **A plant and a
  seedling in one spot** both stay; the bloom presses the plant, as on one device.
- **Plants:** a side that holds a pressed flower with a plant's id instead of the plant has
  pressed it, whatever the base says (this keeps a combine with an older copy of the same garden
  from bringing plants back). Same id on both sides: the earlier `completedAt`.
- **Schedules, both changed:** field by field (local winning a field both changed, length and plan
  as one field), falling back to local's rule if the combination is invalid; notes per date.
  **Removed on one side and edited on the other: kept**, since a removal can be repeated and a
  lost edit cannot be recovered.
- **List order is 3-way too:** when both sides hold the same records, remote's order is taken if
  local kept base's, so devices never trade orders back and forth.

## Consequences
- 500 seeded scenarios (about 16,000 merges) of two or three devices syncing through a
  compare-and-swap server hold every invariant: output valid, no log id or pressed id lost,
  focused minutes never shrink, stats equal base plus deltas less double-ended sessions and match
  the log, nothing in progress lost unless ended, one plant and one placed seedling per spot,
  convergence, and the same log ids, stats, plants and pressed ids in two merge orders.
- **What the rules still cannot keep:** a session cancelled on one device and resumed later on
  another before they synced ends as cancelled, and the second device's study after the cancel is
  not counted. Keeping it would mean taking a cancelled entry out of the log. Seedling spots and a
  pressed-by-merge flower's `removedAt` can depend on the order of merges; nothing is lost either
  way.
- Readers outside core must handle `unplaced` sessions before the sync engine applies merges
  (ADR 0402).

### Rejected
- **The table's stats sum**: doubles sessions ended on both devices.
- **Un-cancelling a session resumed after its cancel on another device**: keeps those minutes, but
  breaks "every log id is kept" and the grow-only log that makes convergence simple.
- **Ending sessions over the cap of nine**: loses a session in progress.
