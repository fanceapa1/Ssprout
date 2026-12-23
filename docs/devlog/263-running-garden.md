# 263 · P2: The open garden runs lighter

## What
The owner: "the lag has gotten out of hand". This task owns the running cost of an open garden: idle
frames, zoom and pan, creatures, a growing plant, the day's phases, a scenery switch and memory, in every
garden (ADR 0427). Opening is P1 (devlog 262), the UI's own cost P3.

## What it was
Measured with `scripts/perf/running.ts` (docs/systems/performance.md), then taken apart with
`sprout.mute` and a synced per-frame cost (a frame, then a wait for the GPU).
- **The wildlife cost more than the rest of the garden together, in Chrome's GPU process.** Night,
  the Japanese garden, 40 plants: 80–90 % of a core for the GPU process, 20 % without creatures, about 46 %
  when their sprites were bitmaps. With other apps using the GPU the same frame came at 30 a second. Three
  koi alone took 11.6 ms of a frame (18.4 against 6.7), two or three iwana 4.8.
- **The plant view held 57–114 MB** after one session: a seed framed by growth is a 4320 × 3312 picture. A
  cancelled session composed all of it, read it back and recoloured it per pixel for every frame of the wilt.
- **Single sprites of 10–34 ms** in the sharpening after a zoom: the cat and the lizard (known), and also
  the owl (34), the dipper (26), the kajika, the bunting, the heron, the rock thrush, the gull.
- **The oasis's own shadows**, one 58–72 ms task after every zoom and pan (left open by devlog 234).
- The tab icon's PNG: read from a GPU canvas, it made the timer's tick wait for the garden (85–96 ms).

## What changed
See ADR 0427. In short: `sealed` bitmaps for every sprite a frame blits; koi and iwana compose on one sheet
a frame, and only those in view; `System.calm()` and every other frame while nothing fast moves; the night
edge in four bands; twelve creatures' sprites and the oasis's and the waterfall's shadows pause inside their
marks; the plant view composes only what can show; the tab icon on a CPU canvas.

The marks were turned into parts mechanically (`p.wash` → `yield* p.parts.wash`, `M.dry` → `yield* M.dryParts`),
and the recordings of all 24 sets and both light plates keep their pins.

RESULTS

## Tests
TESTS

Shared files touched: `src/render/{renderer,types}.ts` (the calm check), `src/ambience/cast.ts`
(`lights` may return parts), `src/widget/favicon.ts`, `src/plants/{view,draw,wither}.ts`. Not `src/main.ts`.
