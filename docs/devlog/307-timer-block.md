# 307 · The timer block and the Sessions panel

## What
Task R4 of the UI revamp (ADR 0440, docs/research/ui-revamp.md §6.1, §6.3–6.7, §7, §9.1): the one timer block for every state,
its fade, the paused veil, the strip on a phone's pages and the Sessions panel. New files in `src/ui/session/`; the page still
shows the pill and the Study panel. How they work: docs/systems/ui.md › The timer block.

## Where it differs from the design
- **On a phone the block stands above the navigation during a session too**, 32 px higher than §7.1 says. The pictures leave the
  navigation out while a session runs, but §7 fades it with the controls, and without it Progress, Calendar and More could not be reached.
  So the block sinks by 62 px plus that height, to the same 36 px from the bottom.
- **A break on a phone on its side has *Pause* and *End***, not only *Skip break*. With one session nothing there opens Sessions,
  where §6.4 puts them, and there is room.
- **The wash grows with long names.** The fixed ellipse of §9.1 falls to 0.35 behind the end of a 40-letter task, against its own rule.
- A waiting row's ⋯ unfolds its two buttons under the row. A floating menu would have to come from the account chunk.
- *Go there* stands in the block's second line, beside *Growing in the rocky waterfall*, as §3.2 says; not among the buttons.
- On the blue of a break the buttons keep their light colours at night, as `desk-break-night` shows.
- **At least 0.82 under small text, not 0.80.** White on the break's blue at 0.80 over white paper measures 4.45 : 1, not the 4.65 of
  §9.1, which is under AA. The gradient's stops are unchanged; only the text's limit moved.
- *Done* after a reload needs to know what ran when the app was closed. The session's id is noted in `localStorage`, outside the garden's data.
- The words of §12 are in `SPOKEN`, so today's page already says *Session ended.* and *Japanese Iris is planted. 75 minutes.*
- Fixed on the way: switching to a session with less time left no longer says "30 minutes left".

## Wiring
In `src/ui/index.ts`, after `createPanels`:
```ts
const sessions = createSessions(ctx, { panels, start: (opener) => openPlanting(opener) });
panels.add(sessions.def);
const timer = createTimer(ctx, {
  layout,
  panels,
  start: (opener, from) => openPlanting(opener, from && startPrefill(from)),
  sessions: (opener) => panels.open('sessions', { opener }),
});
stage.canvas.after(timer.veil);
stageEl.after(timer.el, timer.strip);
```
- `theme/index.css`: `../session/timer.css` and `../session/sessions.css` in place of `../timer.css`.
- `refresh`, the controller's tick and `setMode`: `timer.render(); sessions.render();`. After Begin: `timer.focusTarget()?.focus(…)`.
- `UI.quiet` is `timer.quiet`; `state().panel` is `timer.phase()`, `confirm` `timer.confirming() ? 'cancel' : null`, `sessions` `sessions.state()`.
- Three starts refused: `panels.open('sessions')` in place of `sessions.showLimit()`.
- `panels`' `garden()` includes `timer.el`, never `timer.strip`.
- The `session:complete` line and announcement in `index.ts` go: the block says both.
- Hold the fade for dialogs and the plant card (`timer.quiet.hold`); open panels hold it already.
- Then delete `pill.ts`, `timer-panel.ts`, `session-list.ts` with its test, `schedule-card.ts`, `src/ui/timer.css`, the `plain` mode of
  `quiet.ts`, and remove `.skip` in `tests/e2e/timer.spec.ts`. `plan-line.ts` stays while the start panel and the calendar use it.

## Left
- The specs ui-session, parallel-sessions, session-rules, core-loop and marks still drive the old page: they change with the wiring.
- The digits were looked at in today's typeface; look again with the new one (R12).
