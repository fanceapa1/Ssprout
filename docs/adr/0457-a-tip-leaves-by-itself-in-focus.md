# ADR 0457: A tip leaves by itself in focus

- Status: accepted
- Date: 2026-12-25
- Decided by: project owner (a tip shown during focus leaves after 20 seconds and comes back in the break)
- Amends: ADR 0124 (which tip speaks), ADR 0211 (a tip stayed until it was used or dismissed)

## Context
Tips show during focus too, and stood there with their control until they were used or dismissed. For a whole first session
the note about the bell was the only thing on the page that still asked for attention.

## Decision
- **In focus a tip stands for twenty seconds, then fades out with its control.** Nothing else moves or comes back on the way.
- **Leaving is not dismissing.** The tip is not retired: it stands again in the break, while paused and at rest, where it belongs there.
- **One tip in a block of focus.** No other takes its place, also when it was used or dismissed.
- Only time on screen counts: not while the page is hidden, a message speaks or a panel lies over its place. It stops while a
  pointer is on the tip or pressed, or the focus is in it, and at least two seconds are left after that.
- **A pause and a switch go on with the same turn**: the tip has what it had left, and none if it had left already. The next break, or
  the end, gives a new one. A page opened or reloaded in the middle of a block keeps quiet until then.
- Outside focus tips are as they were: until used or dismissed.

### Rejected
- **Remembering the turn over a reload.** Something more to store, only to show the rest of twenty seconds.
- **No tips in focus.** The floating timer's button is there only while the timer runs.
- **A timer of its own.** The app's clock, looked at once a second, is enough and is what tests move.

## Consequences
- `tip-turn.ts` holds the rule, without the page. `tips.ts` tells it what is on screen and who points at it.
- The floating timer's tip has its control only in focus: it comes back in the next block, not in the break.
- Tips are not in a live region, so one that returns is not read out again.
