# ADR 0428: The page answers at once: native trackpads, kept nodes, short image URLs

- Status: accepted
- Date: 2026-12-23
- Amends: ADR 0131 (who scrolls the page), ADR 0208 (the sheets' images), ADR 0222 (the sheet's cards)

## Context
The page around the garden was measured with real input (`scripts/perf/ui.ts`, devlog 264). Its own
script was small. What cost time was work repeated for nothing, and scrolling that ran on the main
thread, where every slow garden frame became a scroll hitch.

## Decision
- **A trackpad scrolls natively.** Its events are already fine-grained and carry their own momentum;
  easing them again added lag and tied the scroll to the main thread. `smoothWheel`
  (`scroll-math.ts`) tells one from a notched wheel: Apple trackpads (and the Magic Mouse) report
  three `wheelDelta` units a pixel, elsewhere a wheel turns in whole notches of 120. The first event
  is left alone, so the browser scrolls the rest of the swipe off the main thread. Events within
  120 ms belong to the same swipe. Notched wheels, keys and jumps keep the eased scroll of ADR 0131.
- **Scrolling measures nothing.** The page's length, the path's stops and a note's size are kept from
  the last layout and forgotten when the size they depend on changes.
- **Nodes are kept.** The planting sheet has one card per species, built ahead with the previews; a
  change of time edits what differs. The plan line's strokes stay and a tick moves the ink's edge.
  The calendar draws again only when the log, the sessions, the schedules, the view, the day or the
  minute changed.
- **Images shared by CSS properties are `blob:` URLs** (`blob-url.ts`): the paper slips, the grain, the
  sheets' masks and washes (30 to 57 KB a section as data URLs). A data URL in a custom property is
  parsed again whenever an element using it is restyled, and `showModal()` restyles the whole page. A sheet's
  new images are loaded before they replace the last ones, so nothing blinks. Without blob URLs the
  data URLs remain.
- **Cards below the sheet's fold are skipped** (`content-visibility: auto`).

### Rejected
- **Native scrolling for every wheel.** A notched wheel jumps 100 px at a time; the owner asked for
  the glide (ADR 0131).
- **`content-visibility` on the dock's sections.** Their heights follow the state (a session begins,
  the calendar turns to the month) and a skipped section keeps its old one, so the page and the guiding
  path would shift under the reader.
- **Baking the hover's shadow into the slips.** The first time Chrome draws a new filter its GPU
  process compiles a shader (200 to 500 ms, once, then kept on disk). Daily visits do not pay it.

## Consequences
- No change of look.
- A new image set through a custom property on many elements uses `blobUrl`.
- A new input of the calendar's drawing must be added to the list `render` compares.
- `sprout.ui.dockReady()` also waits for the sheets' images.
