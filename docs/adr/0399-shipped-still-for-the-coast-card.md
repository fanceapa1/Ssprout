# ADR 0399: The coast's card is a shipped picture, and the coast is not pre-painted

- Status: accepted
- Date: 2026-12-23
- Amends: ADR 0339 (pre-painting the gardens not on view), ADR 0285 (garden thumbnails), and ADR 0001's "no image assets" for this one file

## Context
The coast was released to everyone. Under ADR 0339 the Gardens section pre-paints every garden not
on view and makes its card from that painting. For the coast that would mean its painters and its
creature set (the largest lazy chunk) and about 2 s of painting for every visitor who scrolls to the
cards, opened or not. The release's condition is that a visitor who never opens the coast neither
downloads nor paints it. Without a painting the card would be a blank wash.

## Decision
- A scenery may name a `still`: a picture of itself at the thumbnail framing. The coast's is
  `src/scenery/coast/thumb.webp` (448 × 280, its own midday overview without plants).
- The Gardens section uses the still as the card's `painted` source and never calls
  `paintOverview` for that garden: no pre-paint, no creature prefetch. It shows on save-data too.
- Once the garden has been on view, its live and stored thumbnails replace the still as usual.

## Consequences
- The first switch to the coast paints it then, a few seconds, as a first visit does. Later switches
  take the painting from the paint cache.
- The picture does not follow the painters. Retake it when the coast's overview changes visibly: on
  the production build, open `?dev&scenery=coast` at a device pixel ratio of 2, show the coast at
  noon, await `sprout.ui.gardenThumbsReady()` and save the card canvas as WebP.
- The service worker's precache lists every file the entry reaches (ADR 0229), so it still fetches
  the coast's chunks (and the still) in the background, as it did before the release.
