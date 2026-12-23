# ADR 0411: Signing in on a device with its own garden: combine by default, always a backup

- Status: accepted; "The choice is in the sheet", the second confirmation and the words superseded by 0425
- Date: 2026-12-08
- Builds on: ADR 0403, ADR 0409, ADR 0412
- Amends: ADR 0412 (the device's own unnamed account is no longer signed out before the sign-in)

## Context
Two gardens meet in two ways. A device with its own garden signs in to an account that has one: the
engine pauses `unlinked` (no common history). Or the garden on a signed-in device is replaced by an
import or a reset: the engine pauses `replaced`. The plan (§2.6) asks for "Bring it into my garden"
by default, "Use only my garden" with a backup, and nothing replaced silently. U9 held both states
with a note and no choice. This is where minutes could be lost or doubled.

## Decision
- **The choice is in the sheet, never elsewhere.** The holding note becomes a part of the sheet's
  home (`data-part="meet"`): a heading, one line, the numbers, the choices, and the copy kept.
  Nothing on the stage, no dialog; the timer never waits.
- **The numbers come from the real merge, not applied.** `lifecycle.preview()` pulls the account's
  garden (`GET /v1/garden`), reads it with the core, and runs `mergeGardens(null, local, remote,
  world)`, the same call `link('combine')` makes. It shows plants, pressed flowers, time studied,
  sessions (and sessions growing, when any) for *Here*, the account's garden (its sign-in name) and
  *Together*, plus what combining will do that a person would notice (the merge's `notes`, counted).
- **Choices, a sign-in (`unlinked`):** *Bring them together* (default, the seal; no second step:
  nothing is lost), *Use only <name>* (asks once more with this device's plants and minutes), *Keep
  this garden as it is, and sign out*. **A replaced garden:** *Bring them together*, *Keep this
  one, on every device* (asks once more), *Put back the garden from your other devices* (asks once
  more). For an unnamed account the words are "kept safe" instead of "your other devices".
- **A copy before every change, and the person is told where it is.** Before choosing, *Save a copy
  as a file* downloads the current garden as the ordinary export. Choosing keeps a backup
  (`studysprout:backup:<ts>`, the engine's, the last 3): this device's garden for combine and
  remote, the account's garden for local. The result offers it as the export file (*Save the copy
  as a file*), and the words say it stays here "for a while" (the cap of three) and that *Import a
  garden* brings it back. A combine that changes nothing here still keeps a copy, as promised.
- **After combining**, one line says what is true (*Your gardens are together: 59 plants, 13 h 40 min
  studied.*), then only the notes that would otherwise puzzle: a plant pressed because both gardens
  had one in its spot, a seedling moved to a free spot, a seedling with no free spot (it grows out
  of sight and goes to the herbarium), a session paused because another became active.
- **The device's own unnamed account is held, not dropped, until the person chooses.**
  `lifecycle.signedIn(record)` remembers it (in memory) and sets the new record. An empty device
  takes the account's garden at once (`link('remote')`), and a device whose garden is the same
  garden (same `createdAt`) merges by itself; then, after a sync of the new account, the old unnamed
  account is signed out on the server (which deletes it) and its base forgotten. With a meeting, it
  is dropped after *Bring them together* or *Use only*, and *Keep this garden as it is* signs out of
  the named account and puts the old record back (the engine resumes with its base), or turns "this
  device only" back on if that was the choice before.
- **A replacement goes everywhere only when asked.** *Keep this one, on every device* is a new
  engine choice, `link('local')`: it keeps the account's garden as a backup and pushes this garden
  over the server's revision. A device in step that then pulls a garden that replaced its base
  (`replacedSince(base, remote)`) takes it whole when it has nothing unsent (with a backup), and
  otherwise pauses `replaced` and asks the same three questions there (ADR 0409, amendment
  2026-12-08).

## Consequences
- No path changes a garden without a copy on the device and a file offered; a failed choice
  (offline, refused) changes nothing and the choice stays.
- A reload during the choice loses the held unnamed record: that account is left to the idle rule
  (13 months) and the device stays paused with the choice.
- *Keep this one, on every device* overrides what another device pushed between the preview and the
  choice; that device's garden is kept there as a backup, and if it had unsent study it is asked.
