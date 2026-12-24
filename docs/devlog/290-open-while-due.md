# 290: The page opens while a planned session is due (integ-H)

A visitor who opened the page while a planned session was due got the painted landscape and nothing else: no controls,
no dock, no plants, no creatures.

## Why
`createUI` makes the waiting cards before the tooltips. With something due, the cards report a change as they are made,
`ctx.changed()` calls `tips.schedule()`, and `tips` does not exist yet: "Cannot access … before initialization". The
throw ends the boot, so what comes after the UI never runs.

## When
- One due, one overdue but inside its window, or several; with none, one or three sessions in progress; with or without `?dev`.
- Not when the plan is still ahead, was missed, or comes due on a page that is already open.
- A reload does not help. It lasts until the window closes (the session's length, 30 min when open, plus 30 min), and a
  repeating plan brings it back each time. The saved garden stays as it was.
- Since `18f538a3`, the commit that brought the calendar; first deployed on 2026-10-23.

## What was done
- `ctx.changed()` does nothing until every part of the UI exists; `createUI` already calls it once at the end.
- E2E: a visitor's page (no `?dev`) opened with two sessions due, with 0, 1 and 3 in progress. The older specs let a
  session come due on an open page, so none of them saw this.

## Left
- No unit test: `createUI` needs a real canvas and layout, and no unit test makes one today.
