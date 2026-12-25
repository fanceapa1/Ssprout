# ADR 0433: Painted plants are kept between visits

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0111 (what a sprite worker does), 0227 (what is kept), 0431 (which canvases survive a lost GPU)

## Context
Every visit painted every plant again: a sprite is 30 to 900 ms of drying wet layers, a garden of 50 plants with a session
75 of them. In a browser without GPU drawing a worker's time was mostly waiting: after a canvas is given a size, its first
drawing call asks the page's thread for memory and waits for the page's frame to end. A plant has 5 to 150 wet layers, each sized anew.

## Decision
- **A store of its own** (`src/plants/sprite-store.ts`): lossless PNGs with their measured bounds in the IndexedDB
  `studysprout-sprites`, 40 MB. The sprite workers read, decode, encode and write; the page's thread does nothing for it.
  Its entries do not compete with the landscapes in `studysprout-paint`, and survive a new paint version.
- **A version per species** (`sprite-version.ts`, `__SPRITE_VERSIONS__`): a hash of the species' file, `paint-sprite.ts` and all they
  import, plus the browser. Repainting one species drops only its sprites; a change of the paint engine drops all.
- **What goes first**: other versions, then growth steps before the last, then finished plants, the longest unused first.
- **The painters load with the first sprite that must be painted**: a visit that finds all its plants does not load them (630 KB).
- **Work canvases keep their memory** (`roomy-canvas.ts`, in the sprite workers only): set to a new size they are cleared and
  clipped, and get new memory only when too small or far too large. A layer drawn scaled is cut out first, since a part of a
  canvas ends otherwise than a whole one. Pixels are the same for all 70 species at 0.85, 1.7, 2.4 and 3.4 px per unit.
- **A panel's plant picture is shown from a bitmap** and shown again on `contextrestored` (`picture.ts`): a killed GPU
  process clears the page's canvases in main memory too, only bitmaps stay.

### Rejected
- **The paint cache for sprites.** One version for all its entries, no room for bounds, and its writes run on the page's thread.
- **One painting for plants of a species.** Each plant's seed gives it its own form.
- **The same work canvases in `acquireWork`.** Cleaner and good for the landscapes as well, but it changes the paint
  version: everyone's stored paintings would be painted again. For a release that repaints anyway.

## Consequences
- `paint-sprite.ts` holds what decides a sprite's pixels and nothing else: an edit there repaints every plant once.
- A full garden takes about 1.5 MB at the overview and 7 MB with the close view of a session.
- `?nopaintcache`, the dev server, a private window without IndexedDB and a species of `?fixtures` paint as before.
