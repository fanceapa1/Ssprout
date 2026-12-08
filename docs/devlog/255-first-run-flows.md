# 255 · U11: The first-run flows

## What
The moments where an account comes to exist and where two gardens meet, built so that a person
never sees them as decisions and never loses a minute. Details: `docs/systems/accounts.md › The
lifecycle` and `› The sheet`; decisions: ADRs 0400, 0411, 0414, and an amendment to 0409.

- `src/account/lifecycle.ts` (new): the silent account at the first finished session (retries,
  one account across tabs, the switch `SILENT_ACCOUNTS`), the naming tip's facts and retirement,
  re-registration after `unknown_device` for an unnamed account, `signedIn(record)` (holds the
  device's own account until the garden is settled), `preview()` (the real merge, not applied),
  `choose('combine' | 'remote' | 'local' | 'leave')`, `backupFile(key)` (a backup as the export).
- `src/account/sync.ts` (engine, two small additions, ADR 0409 amendment): `link('local')`, and a
  pulled garden that replaced the base is taken whole when nothing is unsent, else `replaced`.
- `src/account/index.ts`, `debug.ts`: wiring; `sprout.account.lifecycle` (`status`, `settled`,
  `namingOffered`, `preview`, `choose`, `backups`).
- `src/core/tips.ts`: the tip `name-garden` (exists only with `TipContext.accounts`; relevant with
  `naming`, no active session, 3 sessions or 60 minutes); `allTips` lists only the tips the build
  has. `format.ts`: its priority, group and sides.
- `src/ui/account-sheet*.ts`: the holding note is gone; the meeting (`data-part="meet"`) for
  `unlinked` and `replaced`, with the numbers, the choices (two ask twice), a file before choosing
  and the copy offered after; sign-in and recovery go through the lifecycle; opening the sheet
  follows the tip.
- Wording for an unplaced session (`format.ts › completionLine`, `widget/notifications.ts`,
  `widget/title.ts`, `widget/tab.ts`).
- Outside the owned paths, a line each: `src/ui/garden-data.ts` (`offerTipFacts`,
  `accountTipFacts`: the seam for the tip, next to the sheet's), `src/ui/index.ts` (the facts in
  `tipContext`; the completion line through `completionLine`), `src/ui/hints.ts` (the facts for
  the ⓘ list). `tests/e2e/accounts-sheet.spec.ts`: the one test of the holding note now checks the
  meeting. `src/main.ts` is not touched.

## Each flow, as a person meets it
1. **First visit, first session:** nothing new. When the session finishes, the garden is kept safe
   in the background; the sheet's line later says *Kept safe · … · only this device can open it.*
   Offline, nothing shows and it tries again (5 s → 5 min, `online`, visible, the next visit).
2. **The third session (or the first hour):** one note by the Garden & sign-in tool: *Your garden
   is growing. Give it a name to keep it on every device.* Tapping the tool opens the sheet on the
   naming form; the note never comes back.
3. **Signing in with a garden of its own:** the sheet shows *This device has its own garden*, a small
   table (Here, the garden's name, Together), what combining will do, and *Bring them together* /
   *Use only moss* / *Keep this garden as it is, and sign out*. A copy can be saved as a file first;
   every change keeps one and offers it after.
4. **An import (or a reset) while signed in:** *Two versions of your garden*, the same table, and
   *Bring them together* / *Keep this one, on every device* / *Put back the garden from your other
   devices*.
5. **The server forgot the device:** unnamed: nothing shows, a new account takes the garden. Named:
   *This device was signed out. Sign in to keep it in step.*; signing in again is in step at once.
6. **A session with no spot in the garden:** *Your Violet for “Latin” went into your herbarium — the
   garden had no free spot for it.*; the notification says the same; an unseen one titles the tab
   `Pressed · Study Sprout`.

## Copy and rules decided beyond the plan
- Headings *This device has its own garden* and *Two versions of your garden*; leads *Your garden
  named moss has its own too. Nothing changes until you choose how they meet.* and *The garden here
  is not the one your other devices keep — a garden from a file, or a fresh start, does this.
  Nothing changes until you choose.*
- *Bring them together* (the plan's "Bring it into my garden": two gardens meet, neither is "mine"),
  *Use only moss* (the plan's "Use only my garden from the other device"), *Keep this garden as it
  is, and sign out*, *Keep this one, on every device*, *Put back the garden from your other
  devices*; for an unnamed account, *Keep this one safe instead* and *Put back the copy kept safe*.
- Second steps: *This device's 42 plants and 9 h 40 min studied go into a copy, and moss takes their
  place here.* (and the like for the other two). Combining needs none: it loses nothing.
- Copies: *Before anything changes, a copy of this device's garden is kept here for a while. To keep
  it for good, save it as a file.* and after: *… is kept as a copy here for a while. Save it as a file
  to keep it for good; Import a garden brings it back.* "For a while" because the engine keeps three.
- After combining: *Your gardens are together: 59 plants, 13 h 40 min studied.* and, counted, only
  the notes that would puzzle: *One plant went to your herbarium: both gardens had a plant in its
  spot, and the newer one stays.* · *One seedling moved to a free spot: both gardens had one growing
  in the same place.* · *One seedling found no free spot: it keeps growing out of sight, and goes to
  your herbarium when it blooms.* · *One session growing on another device was paused; it waits for
  you in Study.* The same lines in the future tense stand under the numbers before choosing.
- The `replaced` status line: *This garden is not the one kept for you — nothing is replaced until
  you choose.* (U9's said "came from a file", untrue on a device that received a replacement).
- The tip retires itself at the next start after it was offered (once means one idle stretch), and
  when the sheet opens while it is relevant; opening the sheet early does not use it up.
- The device's own unnamed account is kept until the meeting is settled (U9 deleted it before
  signing in), so *Keep this garden as it is* really puts the device back as it was.
- A device in step that receives a replaced garden takes it whole (with a backup); one with unsent
  study is asked.

## Default build
`vite build` of `main` (477d6fe) and of this branch without `VITE_API_URL`, 153 non-map files each:
**147 byte-identical**; no account chunk; none of `acct-`, `studysprout:account`, `account-wanted`,
`Garden & sign-in` in any file. What differs: the entry chunk (+498 bytes: the naming tip's
definition, which never shows or lists without the account layer since core cannot read the build
flag; the empty tip facts; the unplaced wording) and the chunk that holds the widget's title and
notification code (+265 bytes, the wording), plus the hashes that name them in `studio` (+2 bytes),
`index.html`, `studio.html` and `sw.js`.

## Tests
- `src/account/lifecycle.test.ts` (19, the real server on PGlite, fake timers on a manual clock):
  the trigger and each case where it must not fire, retries, two tabs, the switch; the tip's timing
  and retirement; the preview against `mergeGardens`; each choice for a sign-in and for a
  replacement, on both devices, with the backup's content; offline choices; `unknown_device` for an
  unnamed and a named account. Invariants held on every combined or replaced garden: every log id
  of both sides kept, `focusedMinutes` per id never smaller, every session in progress kept, total
  minutes the sum.
- `src/core/tips.test.ts` (+5), `account-sheet-model.test.ts` (+5: the table, the words in both
  meetings, the voice over every line, counted notes), `account-sheet.test.ts` (+4, one rewritten:
  the meeting's flows, focus, the file), `format.test.ts`, `notifications`, `title`, `tab` (+1
  each).
- `tests/e2e/accounts-flows.spec.ts` (6): a new visitor kept safe with nothing shown; the tip after
  the third session leading to naming, never twice; a sign-in that combines (numbers, both devices
  end with everything, the own account gone); use only the account's garden (the file brings the
  old one back); an import made the garden on every device; an unnamed account removed on the
  server, re-registered in silence.
- Results, after the last rebase on `main` (477d6fe): the full unit suite, 327 files and 3,732 tests,
  pass; the whole accounts project, 25 of 25 (flows 6, sheet 12, harness 7) with the shot run;
  default project `smoke`, `session-rules` and `ui-menu` (tips and the ⓘ list): 15 of 15.

## Shots
`u11-tip-*`, `u11-meet-*`, `u11-combined-*` (`-phone` 390×844, `-desktop` 1470×752), taken by the
flows spec with `U11_SHOTS=<dir>`, looked at against the sheet's other states and the planting
sheet. After the first look: the table's columns wrapped badly on a phone (a long name, "Togeth/er"):
four even columns there, only the name breaks; the combined minutes no longer break across lines;
the tip shot waits for the completion line to finish (tips wait for it). Least happy with the
meeting on a phone: the table and three choices with their lines make a long column before the
person reaches the copy-as-a-file row.

## Gaps
- **Engine:** `device-removed` does not survive a reload, so after one a named device signed out
  elsewhere looks fresh (and would get a silent account at its next session; nothing is lost and
  signing in merges it). A persisted mark would fix it. The engine's status is per tab: a sign-in in
  a tab that does not hold the sync lock shows no meeting until that tab syncs.
- **Tips:** the tips system does not say what it showed, so "once" is one idle stretch.
- **Widget card:** the floating window's card still says "has bloomed" for an unplaced session (it
  remembers the session, not the event).
- **Held account:** a reload during the meeting loses the held unnamed record; that account then
  waits for the idle rule.
- **Server:** none found for these flows. `DELETE /v1/me` with `{}` deletes an unnamed account as
  the idle job would, which the tests use.
