# ADR 0456: A session begun by hand counts as its plan

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0173 (only a session started from a plan was linked to it)

## Context
Someone planned *Past papers* for 20:30, began it with *Start studying* at 19:21 and studied 80 minutes. The page did not notice: *Done* offered
the same plan again, the tab said it was time to study, and the calendar called the plan passed.

## Decision
- When Begin starts a session that did not come from a plan, `scheduler.linkByName(sessionId)` links it to the plan it is: **the same name**
  (letter case and spaces aside), **from two hours before its time until it passes** (`dueUntil`), not started or done already. Of several
  the nearest in time. From there on it is a session started from that plan: *started*, then *done*, never due.
- **Given up before the plan's time, the plan waits again**, whether the session was begun by hand or from the plan. After its time it has ended,
  as before, and another try by the same name still counts.
- It is said nowhere at Begin. The calendar shows it, and nothing asks for the plan again.

### Rejected
- **Any hour of the same day.** A plan for the evening and a session of that name in the morning are often two sessions.
- **A question** ("Is this your plan for 20:30?"). One more thing between a person and studying; the name already answers.
- **Linking at the end.** The plan would come due in the middle of the session that is it.
- **Asking for the same length.** A plan started from its own button may be shortened too.

## Consequences
- No new data: it is the note `sessionId` that a planned start writes.
- Two plans of one name within two hours: the first session takes the nearest, the next one the other.
- *Not this time* stays the answer for that plan, also when a session of its name follows.
