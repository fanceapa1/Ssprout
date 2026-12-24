# 306 · The switch to the full window

## What
Task R3 of the UI revamp (docs/research/ui-revamp.md §14). The garden fills the window and nothing scrolls. The
garden's name, the navigation, one timer block and the panels stand on it, in the three layouts. The old screens
moved into the panels as they are. The dock, the guiding path, the backdrops, the page's smooth scroll and
scrollbar, the timer pill and "Your plant" are gone. How it fits together: docs/systems/ui.md › Page layout.

## Decisions
- The old timer panel stands in the timer's place under the new hooks (`session/old-timer.ts`). R4 replaces that file
  and its stylesheet, one mount in `index.ts`.
- The old sheets became `Page`s: same bodies, no dialog, shown by `ctx.openPage`. They keep `data-dialog`.
- Covering the garden is told by `ui.onCover`, which the design's contract did not have: `UIDeps` was to stay as it is, so
  the page cannot call the renderer itself.
- `quiet` still runs in its `plain` mode; the full fade comes with R4. An open panel, dialog or plant card holds the controls.
- The painted night margin is off in the app (`edge: 'none'`); `?dev&edge=paper` brings it back for its test.
- `near-view.ts` went too: its last users were the dock and "Your plant". Panels mount on opening.
- `stage-edge.ts` stays with its test, though nothing on the page uses it: tests in `src/ambience` and `src/scenery`
  compare the night margin with it.

## Tests
- `shell.spec.ts` in the three layouts; unit: `shell/*`, `dom`, `visit`. The page was looked at in the real app at 1440×900, 390×844 and 844×390.
- When the screens were joined (devlogs 307–312) the old interiors named here were removed again.

## Left / for others
- Specs of the other screens still name the old markup; each belongs to its screen's task.
- R4: with the full fade, a touch that wakes the controls arrives at the stage with `defaultPrevented`; `stage-camera.ts`
  must not treat it as a tap.
- R9: the canvas still says `touch-action: pan-x pan-y` at the overview; it can be `none` now.
- R13: `page-paper.ts` is only used by `paper.ts`; `stage-edge.ts` once the night margin goes.
- Not tried on a real phone (address bar, safe areas).
