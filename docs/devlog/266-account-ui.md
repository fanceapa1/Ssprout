# 266: A1, the conventional account UI

- Task: the account half of `docs/research/accounts-ux.md` (ADR 0425), in two stages.
- Status: stage one (kit, host seam, account button and menu) done; the dialogs follow.

## Stage one
- `src/ui/kit/`: dialog, field, form, menu, tabs, avatar, badge, toast, inline question. Friends and
  visits build on it, so it landed first.
- The host seam (`offerAccountHost`, `whenAccountHost` in `garden-data.ts`): dialogs added later get
  the page lock and focus return that the UI gives its own.
- The account button: *Log in* / *Sign up* from 1100 px, a person icon below that, an avatar once
  there is a username. Its room beside the tools is kept before the chunk loads (`account/room.ts`).
- Until the dialogs land, its buttons open the old "Garden & sign-in" sheet: nothing is a dead end.

## Notes
- Toast time is real time, also under `?uitime`: a spec can read a toast.
- A dialog whose press began inside and ended outside does not close: selecting a field's text used
  to be able to do that.
- Studio entries draw the real elements through an SVG `foreignObject`; web fonts do not load there.
