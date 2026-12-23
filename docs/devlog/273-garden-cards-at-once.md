# 273 · R3: The Gardens cards fill sooner

## Why
A first visitor who scrolled to Gardens on the public site saw blank cards: the last one filled
after 39 s on a loaded laptop. The fill took one garden after another, so the coast's shipped
picture (ADR 0399) waited behind two paintings, and each 8 ms slice of a painting waited for an
idle callback, which a busy page grants about four times a second.

## What
- A card within 400 px of the window takes what needs no painting at once (`Thumbnails.show`):
  its stored thumbnail, else the shipped still. This does not wait for the garden to be ready,
  for a session to end or for another garden's painting.
- While a card in the window is waiting for its picture, painting takes one slice a frame instead
  of one per idle callback, and so does the garden on view's live take. Cards in the window are
  filled first. Otherwise nothing changed (amends ADR 0339).
- A waiting card shows a pale landscape wash (CSS only), not a near-white blank.
- No new picture assets, and nothing is painted that was not painted before.
- Also: the label of a garden being opened (ADR 0429) hung 6 px past each edge of a 390 px stage,
  its padding being outside `max-width`. It now keeps 16 px.

## Times
Production build of `main` at e713cb9 against this change, first visit, no `?dev`, headless Chromium
with the GPU, the machine to itself, one reading each. Seconds from scrolling to Gardens (at about
1 s) until the card has its picture, before → after:

| | coast | Japanese (live) | waterfall | oasis |
|---|---|---|---|---|
| 1440×900 @2 | 11.1 → 0.10 | 3.3 → 3.3 | 5.6 → 5.5 | 11.1 → 11.0 |
| 1440×900 @2, CPU 4× slower | 40.2 → 0.17 | 8.8 → 8.9 | 21.2 → 20.5 | 40.1 → 38.4 |
| 390×844 @3, CPU 4× slower | 34.7 → 0.20 | 12.7 → 12.8 | 21.7 → 21.3 | 34.7 → 33.8 |

Median and 95th percentile frame times (17 ms) and long tasks were the same before and after.

Only the coast's card got faster in a way anyone would notice. The other cards are not held up by
idle waiting on a page like this: idle callbacks come about once a frame anyway. Their time is the
garden's own start (nothing is pre-painted until it is done) and then the painting itself. The frame
pacing only matters where a busy page starves idle callbacks down to the 250 ms timeout, which these
readings did not reproduce.

## Left open
- Waterfall and oasis need the painting itself to move off the page's thread or get cheaper.
- During a session the pre-paint still pauses, so cards never seen stay washes until it ends.
- A garden already being painted is finished before one that has just come into the window.
