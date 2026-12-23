# 266: A1, the conventional account UI

- Task: the account half of `docs/research/accounts-ux.md` (ADR 0425), in two stages.
- Status: done. The "Garden & sign-in" sheet of ADR 0412 is gone, with its words.

## Stage one: what friends and visits build on
- `src/ui/kit/`: dialog, field, form, menu, tabs, avatar, badge, toast, inline question.
- The host seam (`offerAccountHost`, `whenAccountHost` in `garden-data.ts`): dialogs added later get
  the page lock and focus return that the UI gives its own.
- The account button: *Log in* / *Sign up* from 1100 px, a person icon below that, an avatar once
  there is a username. Its room beside the tools is kept before the chunk loads (`account/room.ts`).

## Stage two: the dialogs (`src/ui/account/`)
- Sign up, log in, reset password, recovery code, two gardens, Settings (Account, Devices, Data), log
  out, delete, and *Automatic backup* in Garden data. The sign-up tip points at the button.
- Garden data and `tools.ts` are the default build's again: no renamed entry.
- A guest's import asks nothing: their backup follows it. A guest's backup that stopped for any other
  reason is combined, which loses nothing.
- Every case of the old sheet's specs moved to `accounts-auth`, `accounts-settings`, `accounts-flows`
  or `ui/account/dialogs.test.ts`.

## What practice changed in the spec
- *Password changed. …* shows on the Settings tab, not as a toast: a toast waits behind the dialog.
- *Profile* is in the menu only once the friends task has added that tab.
- Keeping this browser's garden at the choice ends with its own toast.

## Found on the way
- **A check on leaving a field can cost the click.** The error line pushes the button down between
  press and release, and the browser then sends no click. `checkOnLeave` waits for the click.
- The menu hangs from its right edge: its width changes when the bold font arrives.
- The browser's own `max-width` keeps a `<dialog>` narrower than a phone; kit dialogs lift it.
- A closed dialog keeps the focus until the next frame, so "nothing is focused" is not enough to
  decide that focus is lost.
- Toast time is real time, also under `?uitime`: a spec can read a toast.
- Studio entries draw the real elements through an SVG `foreignObject`; web fonts do not load there.

## Left
- *Logged out on this device* is said only while the page lives, not after a reload (as before).
