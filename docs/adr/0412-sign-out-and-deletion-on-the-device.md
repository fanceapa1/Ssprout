# ADR 0412: Signing out and deleting the account on the device; the sheet grows inside Garden data

- Status: accepted; "The sheet grows inside the Garden data sheet" and the words superseded by 0425
- Date: 2026-12-08
- Builds on: ADR 0406, ADR 0408, ADR 0409

## Context
The "Garden & sign-in" sheet (U9, plan §2) is where a person names a garden, opens it on another
device, signs out and deletes it. The server already does each of these (ADR 0406); what was left
open is what happens **on the device**: what stays in storage after signing out or deleting, how the
person is protected from losing study time that has not reached the server, and how the sheet joins
a UI that was built before the lazy account chunk loaded, without changing the default build.

## Decision
- **Signing out removes the garden from this device** (plan §2.8, a shared or school computer).
  The sheet runs one sync first (`sync.sync()`). If this tab syncs and the result is not `idle` or
  still `unsynced`, it asks: *"Some study time hasn't reached your other devices yet."* with *Wait*
  (the default, focused) and *Sign out anyway*. Then, in order: the engine's backups
  (`studysprout:backup:*`) are removed, one new backup is kept **only** with *Sign out anyway*,
  `DELETE /v1/sessions/current` is sent (its answer does not matter: the device leaves either way),
  the account record is cleared, the sync base for that account is forgotten (IndexedDB), and the
  garden is reset (`state/reset`) to a fresh one. The flag "this device only" is left as it was.
- **Deleting needs the password or the garden key** (the server's rule), typed in a quiet fold
  under the devices. On success the record is cleared, the base forgotten and **"this device only"
  is turned on** (plan §2.10: nothing is created again until the person asks). The sheet then asks
  *"Keep this garden here, unnamed?"*: *Keep it here* is the default; *Clear it from this device*
  resets the garden and removes the backups.
- **"Keep my garden on this device only"** is a device choice under its own key,
  `studysprout:local-only` (`'1'`), read through the account layer (`localOnly()` /
  `setLocalOnly()`), never in the garden or its export. For an unnamed account it also deletes that
  account on the server (no secret needed); naming the garden, signing in or *Keep a safe copy
  again* turns it off. U11's silent account must not be created while it is on.
- **Signing in on a device with an unnamed account** signs that unnamed device out on the server
  first (the server then deletes the orphaned account), as "Bring it in" would (plan §2.6). A device
  with no progress (no plant, pressed flower, log entry or session) takes the account's garden
  (`link('remote')`, which keeps a backup); one with progress is left `paused: unlinked` and the
  sheet shows the plan's holding message with no destructive choice; U11 adds the choice.
- **The sheet grows inside the Garden data sheet.** `garden-data.ts` and `tools.ts` offer their
  sheet and their entry through a small link at the end of `garden-data.ts`, each call behind a
  literal `if (import.meta.env.VITE_API_URL)`, so the default build drops the calls and the link. (A
  link module of its own became a separate chunk in the accounts build, fetched even without
  `?accounts`.) The
  account chunk imports `src/ui/account-sheet.ts` (its own chunk and CSS file), which renames the
  entry and the sheet's title, moves the export and import rows into a section of its own, and adds
  its parts. The dialog stays `dialog[data-dialog="data"]`, so the UI's focus return, page lock and
  closing fade apply unchanged (a dialog added later would miss the close listeners that
  `ui/index.ts` attaches at start).

## Consequences
- The default build is byte-identical to before (devlog 253 compares every file).
- A person who signs out offline with *Sign out anyway* leaves the device's token valid on the
  server: the device stays in the list on other devices until removed there.
- Signing out in a tab that does not hold the sync lock cannot see `unsynced` (only the syncing
  tab can); it signs out without asking. The other tab adopts the fresh garden with a backup.
- After deleting, other devices of the account answer `unknown_device` and show "This device was
  signed out"; the server cannot say the account is gone (it answers the same for both).
- The garden key, the password and the token are never written to storage, logged or put in a URL;
  the key lives in memory until "I've kept it", so closing the sheet by accident shows it again.
