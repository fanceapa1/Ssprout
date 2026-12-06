# ADR 0394: A creature's first appearance waits for its sprites, painted in idle time

- Status: accepted
- Date: 2026-12-06
- Amends: ADR 0391, 0392 (where a set is painted the first time), ADR 0188

## Context
A creature drawn for the first time, with no resolution of its art cached, painted its whole set
inside that frame. Even in pieces (ADR 0392) the pieces were drained at once: 130 ms for the rock
thrush, 75 for the green lizard, 52 for the gull, 37 for the tortoise at the owner's window; 200 to
630 ms on a phone at 4x throttling. Arrivals land at random, often at a glide's start, so the
freeze looked like part of the zoom's lag (devlog 234 rank 5, devlog 235).

## Decision
- **`ArtCache.getPartsSoon(key, make)`** is `getParts` for a creature that may wait. With
  `ArtCache.stagger` on, a key never painted before is queued for the idle queue (`paintPending`,
  a piece at a time) and `null` is returned until its pieces are in. A copy at another resolution
  still draws as before (ADR 0188); a key painted before and since evicted is drained at once, so a
  creature already on view is never left out of a frame.
- **The creatures' `draw` use `getPartsSoon` and return while it is null.** The creature moves and
  is announced as before; it appears when its sprites are in (about 0.1 to 0.5 s on a desktop, a
  few times that on a phone).
- **Only the running app staggers.** `createFaunaSystem` turns `stagger` on for its sim; the
  default is off, so the studio, the benches, `FaunaSim` in unit tests and every recording pin paint
  in the frame as before.
- Creatures that keep `get` (the small sets, the goat) and the firefly and the martins' cups
  keep painting in the frame.

## Consequences
- A first appearance costs a piece per idle callback (8–30 ms) instead of one long frame.
- The slice that sharpens art after a zoom is unchanged: 8 ms of pieces per idle callback.
- A creature spawned by the dev API or arriving in a screenshot run appears a few callbacks later;
  `fauna.settleArt()` paints the queue at once.

### Rejected
- **Painting a creature's set ahead of its arrival.** It needs the key and maker of each creature
  outside its `draw`, a second path in every definition; the queue already gives the same result.
- **Staggering every cold key including evicted ones.** A creature on view could vanish while
  two zooms in a row repaint its set.
