# 243 · U3: The merge

## What
`mergeGardens(base, local, remote, world)` in `src/core/merge.ts`: two devices' copies of one
garden become one, pure and deterministic, with `changed.local`/`changed.remote` and `notes`
(`rehomed`, `unplaced`, `pressedByMerge`, `pausedByMerge`). Also exported: `MergeWorld`,
`MergeNote`, `MergeVersionError`, `MergeOverflowError`, `logStats`, `deepEqual`,
`withoutDeviceLocal`. Rules in `docs/systems/sync.md` › The merge; ADRs 0401 (sync model), 0403
(merge rules), 0404 (device-local fields). Nothing visible changes; nothing calls it yet (U7).

## Why / decisions (ADR 0403)
Every row of the plan's table is implemented; where it was open or could not hold:
- **Stats** are what the merged log accounts for plus the 3-way rest. The table's sum counted a
  session twice when both devices completed it, which is the common case for a running session
  synced to two devices.
- **Completed beats cancelled** for a session ended on both sides; then more focus, then the
  earlier end.
- **Names** are one 3-way merge per session id across log, plant and session in progress: a rename
  survives the session ending on the other device.
- **Both-changed sessions** take the later activation's timing, a later pause on the other copy
  still applies, and the name and placement are merged apart.
- **`activeSince` ties** keep the changed side's active session (the migrated tie from ADR 0402
  stays as it was).
- **Over nine in progress** throws `MergeOverflowError` (four or more devices each starting
  sessions offline).
- **Re-homing** skips spots with a plant. **A plant and a seedling in one spot** both stay.
- **A pressed flower with a plant's id** on a side that lacks the plant removes it, so a combine
  with an older copy of the same garden brings nothing back.
- **Schedules** merge field by field, and an edit beats a removal.
- **List order is 3-way.** The first property run found two devices trading the order of
  `faunaSeen` back and forth forever.

## Tests
- `src/core/merge.test.ts`: 36 examples, one or more per table row and per decision, plus the
  algebra and the `changed` flags.
- `src/core/merge.property.test.ts`: 500 seeded scenarios of two or three devices (real reducer,
  1–30 random actions each, clock skews) syncing through a compare-and-swap server, each with its
  own base, losing races and merging again, then diverging offline and syncing in two orders.
  16,399 merges, every one checked (see sync.md › Tests). The runs reach 707 `pausedByMerge`,
  98 `rehomed`, 123 `unplaced` and 27 `pressedByMerge` notes, 1,016 sessions ended on both sides,
  1,445 lost races and 7 sessions in progress at once.
- `src/core/testing.ts`: `MERGE_SLOTS`, `mergeWorld` (few spots, so devices clash).
- Run: the merge suite in about 5 s with one worker under `nice`.

## Left / for others
- **U7 (sync engine):** catch `MergeOverflowError` (keep local, do not push, retry later);
  migrate pulled documents before merging. Push only on `changed.remote`. Keep a backup before
  applying a merge that changes sessions or removes plants. `state/reset` and a replacing import
  are not mergeable (unions bring history back): U11 treats them as a new garden or a combine.
- **Before U7 applies merges:** the plant system, the camera, motes and plant cards must skip
  `unplaced` sessions, and `controller.complete()` must emit its events for one (devlog 242).
- **The UI** may mention the notes. `unplaced` seedlings are not drawn and bloom into the
  herbarium; a `pressedByMerge` plant is in the herbarium.
- **Cannot be kept by these rules:** study on a second device after the session was cancelled on
  the first, when the second resumed it before they synced (terminal beats in progress).
- **U12:** ARCHITECTURE (the merge contract) and `docs/systems/core.md` (the file table) are
  outside this task's paths.
