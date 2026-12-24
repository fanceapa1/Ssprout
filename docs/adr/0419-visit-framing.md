# ADR 0419: How a visit is framed: a guest object, one history entry, a page that steps aside

- Status: accepted
- Date: 2026-12-23
- Builds on: ADR 0417, ADR 0418, ADR 0425
- Amends: ADR 0418 (the hit test answers during a visit)

## Context
`docs/research/accounts-ux.md` §9 says what a visit looks like. The view store (ADR 0418) puts a
friend's garden on the stage, but the UI keeps reading your own store. So a click on a friend's plant
found nothing, a plant card would have offered *Rename* and "50 minutes of study", and lines about
your garden would have appeared over theirs. The visit UI loads only with accounts on, and the
default build must not carry it.

## Decision
- **One object says that a visit is on:** `ctx.guest` (`GuestGarden` in `ui/context.ts`), set only by
  the visit UI. The parts on the stage read `viewedState(ctx)`: the guest's state, else your store. The
  card asks the guest for its facts, so a visit's words stay in the lazy chunk.
- **Your own page steps aside, it is not greyed out.** Sections and tools that act on your garden are
  hidden and come back as they were. Lines and tips about your garden wait until you are home.
- **Whatever plants a seedling goes home first.** `openPlanting` calls `guest.goHome()`, then opens the
  sheet. Only a planned session's *Start* can reach it, since *Start studying* is hidden.
- **A visit is one history entry**, without a change of address. Back goes home; going home another way
  removes the entry; a visit to a second friend adds none. A reload opens your garden: a link to a
  friend's garden would need an answer for people who may not see it.
- **`Esc` is decided after the event.** A press that a card, menu, dialog or field uses never also ends
  the visit.
- **A garden that loads after you closed the list, or asked for another friend, is dropped.**
- **The stage keeps its size.** The page moves down by the bar's 52 px. A smaller stage would repaint
  every plate on the way in and out.
- **Their gardens use the Gardens cards** (`createGardensSection(ctx, choices, source)`). Pictures are
  taken from the stage and never stored, so they cannot end up as yours.
- **Your daylight, not theirs:** their hour would tell where they live.

## Consequences
- The default build carries the seam (`ctx.guest`: 336 bytes, 195 gzipped, measured 2026-12-23), none of
  the visit's code.
- A new part of the UI that reads `deps.store` for something on the stage must use `viewedState`.
- A friend's other garden shows its bare painting on its card until it has been on the stage.

## Alternatives
- **Hand the UI the view store:** the timer, sessions and settings read the same store and would have
  shown a friend's empty ones.
- **An address per visit** (`?visit=<id>`): shareable, but it needs the states above.
