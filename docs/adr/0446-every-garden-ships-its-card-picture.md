# ADR 0446: Every garden ships its card's picture

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0399 (the coast's shipped picture), ADR 0339 (pre-painting), ADR 0285 (thumbnails)

## Context
On a first visit the waterfall's and the oasis's cards were blank until their overviews were painted, about 6 s
for the oasis. On a phone the picture that then came was wrong: a phone paints the upright strip it shows, and
the card laid that strip in a wide picture with bare paper on both sides.

## Decision
- All four gardens have a `still` (`thumb.webp`, 640 × 400 for the three new ones, 93 kB together).
- Whether a garden is painted ahead is a separate field: `prepaint: false` for the coast (ADR 0399's reason
  holds); the others are pre-painted as before, only their cards do not wait for it.
- `prepaintThumbnail` never makes a card from a painting that does not cover the card's view.
- The key of stored thumbnails carries a version (2), so the strips phones have stored are not shown again.

## Consequences
- A still does not follow its painters. Retake it when a garden's overview changes visibly, as ADR 0399 says
  (device pixel ratio 2, noon, no plants).
