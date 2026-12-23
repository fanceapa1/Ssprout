# 270 · R2: Opening a garden says so

## What
Choosing a garden for the first time left the old one on screen with no sign for several seconds.
- The chosen card is `aria-busy` at once; after 150 ms it reads "Opening…" with a turning brush
  ring, the stage shows "Opening the Greek coast…" and the live region says it. A second choice wins.
- A garden that cannot be painted (offline, a chunk that will not load) keeps the old one up, goes
  back to it and says why (ADR 0429). Before, it faded to bare paper.
- Found on the way: offline, the light of a new garden asked for its painters for ever, so the
  switch never finished. It now gives up.
- Found on the way: a resize during a switch left the old frame over the new garden for good.
  `setScenery` now waits for every init.
- The pending state is `sceneryHost.opening`, so the visit UI gets the stage label with no work.
- Speed is unchanged.

## Left open
- A download that stalls without failing stays "Opening…".
- `src/main.ts`: one line (`opening: sceneryHost.opening`).
