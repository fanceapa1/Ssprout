# ADR 0455: What a session says at its edges

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0124 (which tip speaks first), ADR 0443 (what is painted ahead), the words of ADR 0440's timer block

## Context
Someone who studied with the app for an exam found a running session calm, and its edges less so: the end question named only the
loss, *Done* did not say it had ended last night, nothing told when one is free, a phone beside the laptop went dark, and the first
words on the page were about a permission. An iPhone's Safari tab has no notifications at all, and the note promised them. On a
slow machine *Done* stood over bare ground: once the 2.6 s of the bloom were over and the full plant was not painted yet, nothing was drawn (4 s in a
measured case).

## Decision
- **Until.** Beside the name in focus: the clock time the whole session ends. It moves while paused. A break keeps its own line.
- **The end question** says first what is kept: *Your 38 min still count. The azalea won't bloom this time.*
- **Done** says when it ended only if nobody was looking (the page was hidden or closed, or the end came over a minute late), and
  what today adds up to only when there is more than this session. Both come from the log.
- **The screen stays on** through the Screen Wake Lock API while a session runs on a visible page. On by default, a switch in More. The choice is
  about a device, not a garden, so it is a key of its own in the browser's storage: no schema change, not exported, not synced.
- **The note about notifications** waits until a time is chosen and then goes before the panel's other notes, because the browser asks at Begin. Without
  notifications another tip, `keep-open`, says to keep the page open.
- **The full plant is asked for from the session's first frame**, at the overview's size. A bloom fades from the last painted stage straight to it, and until it is
  painted the plant stands as it was.
- *Plant another* is *Another subject*: what people want, not what the garden does. Without an account More says the garden lives on this device.

### Rejected
- **Holding *Done* back until the flower is painted.** The timer would say something untrue for as long.
- **The lock's choice in the settings.** They are shared between devices, and a phone and a desk may differ.
- **Always saying today's total.** After the first session it repeats the line above it.

## Consequences
- One more sprite is painted and kept per session.
- After a jump the plant no longer runs through every stage before it blooms.
- The lock costs battery; the switch is there for that. Safari may want a tap after a reload before it grants it.
