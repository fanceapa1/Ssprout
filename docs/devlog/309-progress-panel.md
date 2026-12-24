# 309 · Progress: what studying added up to

## What
Task R6 of the UI revamp (docs/research/ui-revamp.md §8.2, §14): the Progress panel with its week, month and all
time, the tasks, every plant, and the pressed flowers as a view inside it. docs/systems/progress.md.
It is a `PanelDef`; the page does not open it yet.

## Decisions where the design was silent or did not fit
- **All time scrolls after about eight months, not twelve.** Twelve columns in 360 px are 30 px wide: too narrow for a
  finger (44 px) and for a time like *41:05*.
- **A bar of a month opens that week, one of all time that month.** The design says a press lists "that day's
  sessions"; a month's sessions would be a list of sixty.
- **Hovering a plant changes the line above the grid**, instead of a tooltip, which the scrolling panel would clip.
- *Nothing this week.* in place of a total, as in the calendar. Without a finished session only the one sentence shows.
- The arrows are *Previous week* and *Next week* and stop at the first session and at the present.
- The pressed flowers are a new file (`progress/pressed.ts`); `herbarium.ts` is untouched, because the switch (R3) is
  moving it at the same time.

## Tests
- Unit: `model` (against the dev history in three gardens, over both daylight-saving days and a month's end) and
  `progress` (the panel in a real panel host).
- `tests/e2e/progress.spec.ts` is written and has not run: it needs the panel on the page. Run it at `E2E_CLOCK` 17:00,
  00:30 and 23:50 then.

## Left
- Wiring, and the e2e above. Then `herbarium.ts` and its CSS can go, with the specs that open its dialog.
