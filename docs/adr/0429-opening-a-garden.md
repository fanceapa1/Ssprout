# ADR 0429: Opening a garden says so, and a failed one is undone

- Status: accepted
- Date: 2026-12-23
- Builds on: ADR 0243, ADR 0341, ADR 0418

## Context
A garden opened for the first time is painted then (about 8 s for the coast on desktop, 4 s on a
phone, devlog 265). The renderer keeps the old garden's last frame meanwhile, so nothing seemed to
happen. A garden whose painters could not be fetched cross-faded to bare paper.

## Decision
- The scenery host owns the pending state (`host.opening`: `get`, `subscribe`), not the card, so
  every way into a garden (a card, a session switch, a visit) is shown the same way. The latest
  switch wins.
- A system may be `required` (the scene is). When its init fails, the renderer keeps the old frame
  and reports `sceneryFailed()`; the host goes back to the last garden that painted (or leaves the
  visit) and reports `offline` or `failed`. The choice is not kept.
- The ambience stops waiting for a light plate whose painters will not load (it asked for ever).
- `setScenery` resolves once every init is done, including one a resize started meanwhile.
- **Going back always ends** (amended 2026-12-25, devlog 299). The scene keeps the garden it left in memory until the
  renderer says the switch is over (`System.arrived`), so going back needs no cache, worker or network. If something there
  fails all the same, the host lets the cover go (`renderer.uncover()`): a live garden without it, not a still picture.
- Back online, the systems whose init failed are initialised again.
- The UI shows nothing for the first 150 ms (`ui/opening.ts`), so a painted garden does not flash.

## Consequences
- The store names the chosen garden from the click on; a failed one is put back.
- No progress bar: the painting has no measure of what is left that would be honest.
- During a switch the paintings of two gardens are in memory.
- A download that stalls without failing stays "Opening…"; choosing another garden leaves it.
