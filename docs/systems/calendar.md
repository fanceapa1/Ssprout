# Calendar & scheduling

The **Calendar** panel (ADRs 0005, 0170–0177, 0440) shows what was studied, what is growing and what is planned, by
day, week or month. A planned session waits for one press on Start at its time; nothing starts on its own.


```
core/schedule.ts             the model: a rule + per-occurrence notes; recurrence, status, prefill, validation (pure)
core/schedule-reducer.ts     schedule/* reducers; planEdit / planRemove ("only this one" / "this and following")
core/schedule-controller.ts  createScheduler: the API, the due tick, `schedule:due`
ui/calendar-model.ts         ranges, items, overlap layout, month marks, opening window (pure)
ui/calendar-panel.ts         createCalendarPanel: the panel for the shell, the calendar and the editor inside it
ui/calendar.ts · calendar.css   the views: hours on desk, lists on phone and rail, one month for both; all the styles
ui/schedule-editor.ts        *Plan a session*, a view pushed into the panel; `pickerSurface`
ui/pickers.ts                its day and time pickers, in the calendar's formats (ADR 0192)
ui/calendar-fixture.ts       a made-up week for the studio and the tests
ui/start-panel.ts            applyPrefill / clearPrefill (the prefilled start)
widget/notifications.ts      the soft notification on `schedule:due`
dev/schedule-debug.ts · fill-history.ts · local-time.ts   sprout.schedule, sprout.calendar (local-time: forward-only time-of-day jumps)
ui/calendar.studio.ts        studio section `calendar`
```

## Wiring (`main.ts`)
```ts
const surfaces = createTimerSurfaces({ controller, store, bus, clock });
const scheduler = createScheduler({ store, clock, bus, ticker: surfaces.internals.ticker }); // worker ticks (ADR 0174)
const ui = createUI({ …, schedules: scheduler });   // fills the calendar, mounts the card, links starts
```
Without `schedules` the UI keeps the calendar placeholder hidden (ADR 0130).

## The model (ADRs 0170–0171)
`state.schedules: Schedule[]` — `{ id, name, date: 'YYYY-MM-DD', time: 'HH:MM', lengthMinutes | null,
planId | null, repeat: 'none' | 'daily' | 'weekdays' | 'weekly', until | null, notes, createdAt }`.
Dates and times are local wall time. `notes[date]` records what happened to one occurrence: `skipped`,
`dismissed`, `sessionId` (started from it) or overrides (`name`, `time`, `lengthMinutes`, `planId`).
Occurrences are expanded on the fly: `expandSchedules(list, { from, to })` walks calendar days, so a
9:00 daily stays at 9:00 across DST. No schema bump: `schedules` is optional in v2 documents.

| Repeat | Occurs on |
|---|---|
| `none` | its date |
| `daily` | every day from its date |
| `weekdays` | Monday–Friday from its date (a weekend start first occurs the next Monday) |
| `weekly` | the weekday of its date |

Edits (`planEdit`, `planRemove`): one-offs change in place; "only this one" writes a note (a move to
another day skips this one and adds a one-off); "this and following" updates the rule at the first
occurrence and splits the series later (`until` + a new schedule carrying the later notes); a new
repeat always means "this and following".

## Status (ADR 0172)
`occurrenceStatus(o, { now, inProgress, log })`, derived, never stored:

| Status | When |
|---|---|
| `upcoming` | before its time |
| `due` | from its time until **its length (30 min when open) + 30 min** (`dueUntil`) |
| `missed` | after that, never started |
| `dismissed` | "Not this time" |
| `started` / `done` / `ended` | linked session in progress / bloomed / ended early |

A closed tab needs nothing: on return the card shows what is due and the calendar what passed.
The cards are drawn while `createUI` is still putting the page together, so `ctx.changed()` does nothing until
every part exists; `createUI` calls it once at the end.

## The scheduler (`createScheduler`)
`add(input)`, `edit(ref, edit, scope)`, `remove(ref, scope)`, `dismiss(ref)`, `link(ref, sessionId)`, `linkByName(sessionId)`,
`get(ref)`, `occurrences(range)`, `due()`, `next(horizonDays?)`, `check()`, `onChange(fn)`, `onTick(fn)`,
`setTicker`, `setSeed`, `dispose` — `ref = { scheduleId, date }`. Ticks only while a schedule exists;
`check()` emits `schedule:due { occurrence }` once per occurrence per page and calls `onChange` when
the set of due occurrences changes.

## At the scheduled time (ADRs 0173, 0174, 0176)
1. The worker tick finds it due → `schedule:due` → the notifier shows "It’s time for “<name>”." if the
   page is not attended (same policy as breaks, ADR 0091).
2. The **timer block** offers it while no session runs: *Planned for 15:00*, its name, *Start* and *Not this time*
   (docs/systems/ui.md › The timer block). During a session it waits, with one notification.
3. **Start** opens the planting sheet with `startPrefill(o)` applied to the draft: the name; the
   length and plan when given (else the remembered total and the plan offered for it, `planToOffer`); plant and spot are
   chosen now. The draft keeps `link`.
4. **Begin** → `controller.start(…)` → `scheduler.link(link, newSessionId)`. The occurrence is
   `started`, then `done` when the session blooms; the calendar draws it as that session's block with
   "as planned". Without a `link` it is `scheduler.linkByName(newSessionId)`: a plan of the same name, due or at most two hours ahead
   (`planStudied`, the nearest), is linked in the same way. A linked session given up before the plan's time frees the plan again (ADR 0456).
5. **At three in progress** the card says so and offers **See them** (the limit note and Switch).

## The panel
```ts
const calendar = createCalendarPanel(ctx, { scheduler, layout, startNow });
panels.add(calendar.def);          // id 'calendar'; open('calendar', { view: 'plan' }) opens the editor
calendar.render();                 // after a state change; it also follows the store and the scheduler by itself
calendar.api                       // UI.calendar: state(), setView(), go(); works before the first opening
```
- **Closed, it draws nothing** (`hide` / `show`), and `api.state()` still answers for what it would show. Opening it is a fresh
  look: the hours open at now, and a calendar left on today opens on today even if that is another day by then.
- **The editor covers it and gives it back as it was**: the same day, the same scroll, and the focus on the entry that was pressed.

## The calendar's views
- *Day*, *Week*, *Month*; previous, *Today*, next. The chosen view is kept in `localStorage` (`studysprout:calendar-view`).
  Until one is chosen the layout decides: the week on `desk`, the day on `phone` and `rail`. The week starts on the locale's first day
  (Sunday in en-US, Monday in en-GB, Monday when unknown; ADR 0183).
- **It is drawn as a printed almanac** (ADR 0447): fine rules between days and hours, dates in the display face, no filled boxes. Red is for
  today (the small seal over the day's name), the now line and what grows now. The chosen day of a strip or a picker has the brush ring.
- **Entries**: in the hours a stroke at the left, as long as the session: ink when done, red while it grows, grey when it ended early, still
  empty (an outline) for a plan or a waiting session, fainter when the plan passed. In the lists the plant stands before the name, and a plan has
  an empty square there. *Passed*, *Waiting* and *Ended early* are said in words, and the accessible name always says the state.
- **Month**: the day's plants stand in it (three on desk, one on a phone; more become one and the number), a sprout for one that grows, an empty
  square beside the date for plans to come. A plan that passed leaves no mark. The arrow keys walk the days (as in the day picker) and turn the
  month; a press opens the day.

### Hours (desk)
- An hour timeline. A day opens near now (today, waking hours), at the first item, or at 8:00; a week at its earliest item, unless that
  leaves now out of sight (from 6:00 on, an hour to spare below it): then near now too (`weekOpeningMinute`). The bar and the week's names stay while it scrolls.
  An hour is 3.5 rem in a day and 3 rem in a week; `HOUR_PX` in `calendar.ts` must agree with `--cal-hour`.
- **The now line is drawn first and lies behind the blocks, which are opaque**, so it never crosses words.
- **Whole lines only**: a block knows from its height how many lines it holds (`--lines`). A week's block has the name first, then
  *Passed* or *Ended early*, or the time when there is room.
- **A name never breaks inside a word**: a long word ends in "…". Side by side in a week a block has one line of its name; too narrow
  for four letters it shows its time, and with three or more abreast its stroke alone (container queries). The accessible name is always whole.
- Blocks are laid out side by side when they overlap (`layoutColumns`), at their drawn size: at least 26 minutes tall in a day, 44 in a week
  (`MIN_BLOCK_MS`, ADR 0183). A week's block, and a day's that shares its place, grows to be read whole on hover and focus, leftwards at the end.
- Pressing an empty time opens the editor with it, snapped to 30 minutes. *Plan a session* is the way without a mouse.
- **Today's day follows now** (ADR 0191): opened with now in the window, every redraw checks a band (4 %–72 % of the window) and glides (1.4 s;
  at once under reduced motion) back to now − 90 min when now leaves it. A wheel, a touch move, a scrolling key on the hours or a scroll we did
  not make stops following; Today, another day or another view resets it. Past midnight it turns to the new day, still following. Pure:
  `followTarget`, `glideScroll`, `FOLLOW`. Events from a timeline a redraw replaced, and scrolls during our own glide, are ignored.
- **The timeline is a 24-hour wall-clock face** (ADR 0210), also on a 23 or 25 hour daylight-saving day: the hours, the now line, blocks
  (`daySpan`, `layoutDay`), the opening window and following all count local wall minutes (`wallMinute`, `dayMinute`). The skipped spring hour
  is an empty band; both passes of the repeated autumn hour fold onto one band and sit side by side.
- The hours are redrawn every minute; keyboard focus on a block, a day or the hours is put back on the same control.

### Lists (phone, rail)
- *Day*: a strip with the week of the day on view, then the day's entries as rows with their plant's picture. The arrow keys choose on the strip;
  previous and next turn its week. *Nothing on this day.* when it is empty.
- *Week*: the seven dates in the margin with their rows beside them; a date opens its day. *Nothing this week.*
  It opens at the day on view (today, until another is chosen); a week the arrows turn to opens at its first day, or at today. The bar stays in place above it.
- A saved plan is brought into view (`Calendar.reveal`): its day or week if another is shown, a scroll (at once under reduced motion), the
  focus on its row, and a deeper ground until the next redraw. The live region says *Planned: …* or *Plan changed.*
- *Plan a session* stands after the list, and on an upright phone it stays above the navigation while a long list scrolls.
- Pictures come from `ctx.previews` (painted in the worker), on canvases with `PAINTED_ON`, at the size Progress uses, so a plant is
  painted once for both.

## The editor
*Plan a session* is a `PanelView` (id `plan`) with its own footer; on desk the panel narrows to 440 px for it.
- Name, *Day*, *Time*, *Repeat*, *How long?* (*Decide later*, 25, 50, 90, or another length in fives) and, once a length is chosen, *Breaks*.
- **Save plan** is in the footer. A change of one occurrence of a repeat asks there: *Change only this one, or this and all later ones?* A new
  repeat always applies from that day on and asks nothing. *Remove* asks too. Esc takes back the question, then leaves the editor.
- **Only *Save plan* saves** (ADR 0450). Return in the name goes on to the day, on touch it puts the keyboard away; in the length it takes the number.
- ***Today* and *Tomorrow*** stand over the day and the time. Another day also moves the time, to `nextHalfHour` today and `usualTime` on any other
  day, unless the person chose it: in the picker, by pressing an hour of the calendar, or because the plan has one already.
- **Under an empty name** stand the last names (`recent-names.ts`, docs/systems/ui.md).
- *Start now* shows for today's plans. **A plan that passed** has it at the top, with *Move to tomorrow*, which saves at once (also what else was
  changed in the form) for this one only, and is not there when the repeat has its own plan tomorrow. The name takes the focus on a new plan, but not on touch, where the keyboard would cover the form.

### Its pickers (ADR 0192)
Each is a field (a button named by its label and value, `aria-expanded`, `data-value`) that opens on a `PickerSurface`: a popover under the field on
`desk` (beside the panel when there is no room under it), a view of its own on `phone` and `rail`. Without a surface it unfolds in place.
A day field narrower than 12 rem (every phone) shows the short form, *Thu, Dec 24*, so the number is never cut.
- **day**: a month grid (`role=grid`, `aria-selected`, `aria-current="date"`, full-date names); arrows by day and week, Home / End, PageUp /
  PageDown by month (Shift: year), Enter or Space chooses, Esc closes;
- **time**: radio groups for Hour (12, 1 … 11 or 00 … 23), Minutes in fives (an odd one keeps its button) and, on a 12-hour clock, the locale's
  AM / PM; arrows choose; Done or Esc closes.
Esc in a picker never closes the editor. Values stay `YYYY-MM-DD` / `HH:MM`.

## Debug API (`?dev`)
`sprout.schedule`: `add(input?)` (defaults: "Planned session", the next minute, open length, once),
`list()`, `occurrences(from?, to?)` (dates or ms; default this week), `due()`, `get(key)`,
`jumpToDue(scheduleId?)` (jumps the dev clock to the next occurrence and runs the check), `jumpPast(key)`
(past its window → missed), `edit(key, edit, scope?)`, `remove(key, scope?)`, `check()`,
`fillHistory(days = 30, seed?)` (a realistic log), `demo({ days?, hour? })` (moves the dev clock forward to
the next 16:10, today or tomorrow, so it always opens at the same time of day with the 15:40 daily
due; adds 35 days of history and three schedules). `sprout.advanceTo('HH:MM')` pins the time of day
before anything else that depends on the hour (docs/TESTING.md › Conventions).
`sprout.calendar`: `state()` (`{ view, date, weekStartsOn, title, days, follow, items: [{ id, kind, status, date,
title, occurrence, occurrenceStatus }] }`), `setView(view)`, `go(date)`.
`sprout.ui.state()` also has `calendar`, `due` (`{ due: keys, mode: 'start' | 'limit' | null, slip }`) and
`scheduleSheet` (`{ mode, date, time, ask, occurrence }`).

Screenshots: `npm run shots -- --eval "sprout.reset(); sprout.schedule.demo(); sprout.setTime('noon'); sprout.calendar.setView('week'); await sprout.ui.openPanel('calendar')"`.

## Tests
Unit: `core/schedule` (recurrence, exceptions, DST in Europe/London, due / missed / done, prefill,
validation), `core/schedule-reducer` (reducers, edits and removals by scope), `core/schedule-controller`
(due tick and event, closed-tab return, dismiss, link → done / ended, refs), `core/persistence` (schedules
round-trip, validation, v2 without schedules), `core/tips` (`schedule`), `ui/calendar-model` (ranges, DST
week, items and merging, overlap layout, opening window, taps, month marks), `ui/prefill`,
`widget/notifications` (scheduled), `widget/ticker` (the worker drives the scheduler), `dev/fill-history`,
`ui/calendar-model` › following now, `ui/calendar-model` › daylight-saving days on the wall-clock
face (both 2026 changes in Europe/London), `ui/pickers` (formats, time parts, grid keys, the pickers in
jsdom), `ui/calendar` (the panel in jsdom: views by layout, lists, month marks, keyboard, the editor as a view, its questions).
E2E: `tests/e2e/calendar.spec.ts` (`calendar · a daylight-saving day` runs in Europe/London and
jumps the dev clock to the next last Sunday of October, 25 Oct 2026).