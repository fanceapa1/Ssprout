# 310 · The calendar as a panel

## What
Task R7 of the UI revamp (docs/research/ui-revamp.md §6.9, §14): the calendar, the plan editor and its pickers in the new look, as
one panel for the shell. On a desk it keeps its hours; on a phone, upright or on its side, the day and the week are lists with a
*Plan a session* button. The model (`calendar-model.ts`) and its tests are unchanged. How it works: docs/systems/calendar.md.

## Decisions
- **The editor hides the calendar and gives it back.** A view covers the panel's body, and a covered element loses its scroll. So the
  calendar keeps its scroll and focus itself. The same switch stops all drawing while the panel is closed.
- **A block shows whole lines only.** Its height decides how many, instead of three sizes by length. In a week the name comes first; the time shows
  from three lines on, because the hours beside it say it already.
- **The now line is the first child of its column**, under opaque blocks.

## Where it differs from the spec
- §6.9 shows no title. The bar has a short one (*21 – 27 Dec*), or nobody could tell the month after a few presses on *next*.
- On a phone's day, previous and next turn the week, because the strip has the days.
- *How long?* also takes another length: until now a plan could have any length in fives, and existing plans do.
- The buttons of the question are *Only this one*, *This and later ones* and *Cancel*; the spec gives only the question.
- The time picker opens beside the panel when there is no room under its field (1280×720).
- The month on desk also has the minutes under the dots, as before. A plan that passed has no mark in the month.
- The line *3 blooms · 2 h studied* is gone: Progress says it.

## Tests
- Unit: `calendar.test.ts` (the panel in jsdom), `pickers.test.ts`, `calendar-model.test.ts`.
- In Chromium on a bare page with the shell: scroll and focus over Back, the popovers (Esc, a second press, a press outside), following now with and
  without reduced motion, turning a phone during a pick, 200 % text at four sizes. Pictures of every view by day and by night.
- `calendar.spec.ts` is rewritten case for case for the wired page. **It has not run yet**: it needs R3's debug API, R4's timer block and R5's panel.
  The three cases about the waiting card and its slip now read the timer block.

## Left
- Wiring, in `ui/index.ts` (R3's), in place of `createCalendar`, `createScheduleSheet` and their `panels.add`:
  ```ts
  const calendar = deps.schedules ? createCalendarPanel(ctx, { scheduler: deps.schedules, layout, startNow: startFrom }) : null;
  if (calendar) panels.add(calendar.def);
  // state():  calendar: calendar?.peek() ?? null,  scheduleSheet: calendar?.editorState() ?? null
  // UI:       calendar: calendar?.api ?? null
  ```
  The schedule sheet leaves `pages` too, and `types.ts` takes `ScheduleSheetState` from `./schedule-editor`.
- Then delete `schedule-sheet.ts`. `calendar-art.ts` goes when the plant card and `stage-camera.studio.ts` (R9) stop using it, and the `.due-*` rules at the end of
  `calendar.css` with `schedule-card.ts` (R4).
- `scripts/perf/ui.ts` presses `.cal-view` and `.cal-step:last-child`: now `.cal-tab` and `.cal-nav [data-act="next"]`.
- `hover.css` sets `translate: none !important` under reduced motion, which also moves the shell's tooltips. It goes with R13.
- SPEC §13 and ARCHITECTURE › Calendar still describe the old section (R13).
