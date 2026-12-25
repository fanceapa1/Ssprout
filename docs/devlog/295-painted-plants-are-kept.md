# 295 · Painted plants are kept

**Why.** Each visit painted every plant again. In a browser without GPU drawing the full Japanese garden (50 plants) took
half a minute and more; in the installed Chrome seconds.

**Where the time went** (all species, one worker, per wet layer and canvas call).
- With a GPU a sprite at the overview is 30 to 230 ms: reading back and drying its wet layers. Trees are the slowest, and
  flowers of many small layers (balloon flower: 149).
- Without one, on a busy page, 85 % was waiting: the first drawing call after a canvas is sized asks the page's thread for
  memory and gets it when the page's frame is over. Eight species took 7.8 s next to a busy page and 0.6 s next to a still one.
- Bringing the result to the page costs next to nothing (a transferred bitmap).

**What.** (ADR 0433)
- Painted sprites stay in an IndexedDB of their own, with a version per species. Read, decoded and written in the workers.
- The sprite workers' canvases keep their memory between layers: the eight species in 0.6 s next to the busy page too.
- The painters (630 KB of the worker's 685) load only when something must be painted.
- Pictures in panels come back after a lost GPU: a killed GPU process clears the page's canvases in main memory too, which the
  played loss in `gpu-loss.spec.ts` does not do. Tried by killing the GPU process of an installed Chrome.

No picture changes: the pixels of all 70 species are the same at 0.85, 1.7, 2.4 and 3.4 px per unit, and the paint version is the same.

**Numbers.** Seconds from navigation until every plant on view stands, before → after, one opening each on a busy laptop (load 30 to 70), so
only large differences count; those without a GPU are from builds before the last change below. A garden holds about 50 plants; 150 are three full gardens, one on view, with a session (75 sprites, small and sharp).

| | first visit | repeat visit |
|---|---|---|
| no GPU, 1470 × 752, 50 | 36.6 → 9.8 | 33.4 → 3.3 |
| no GPU, 1470 × 752, 150 and a session | 66.7 → 34.9 | 59.8 → 3.8 |
| no GPU, 390 × 844 at DPR 3, page 4× slower, 20 | 31.8 → 11.1 | 11.9 → 1.5 |
| the same, 50 | 29.5 → 9.7 | 27.8 → 2.1 |
| the same, 50, two workers (after only) | 14.4 | 2.7 |
| installed Chrome, 1470 × 752, 50 (median of 5) | 5.2 → 5.1 | 3.4 → 1.6 |
| installed Chrome, 390 × 844 at DPR 3, page 4× slower, 50 | 4.3 → 7.0 (boot 3.0 → 5.1, so mostly load) | 4.3 → 2.0 |

- With a session and 20 plants without a GPU the first visit did not get faster (25 to 42 s before, 28 to 33 s after); the repeat visit did, 20 → 4 s.
- The first version was slower than before on a first visit in the installed Chrome (7 to 11 s): each look into the store waited for the other
  workers' writes. Now what is there is listed once at the opening, and writes that wait go together.
- Frames over the first 8 s: p95 17 ms before and after on the desktop; on the small slow page 17 and 17 ms on a first visit, 17 and 33 ms on
  a repeat one (one reading), where all plants now arrive within a second.
- Stored: 50 plants 1.5 MB at the overview, 7 MB with a session's close view. Sprites in memory are the same.

**Left.**
- The landscapes' workers wait in the same way (13 of 58 s in `setTransform` in one opening without a GPU). `acquireWork` or one
  call of `useRoomyCanvases` in `src/scene/paint-worker.ts` would end it, but both files are in the paint version: for the next
  release that repaints.
- Not tried on a real phone.
