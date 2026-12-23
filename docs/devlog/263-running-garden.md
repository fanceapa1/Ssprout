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
and are meant to record the same as before (the cat's and the lizard's pins hold; the other sets: see *Left*).

## State (work in progress)
Implemented and rebased on `main` (the view store and the fish-canvas fix, devlog 261, are in). **Not
finished**: see *Left*.

### Numbers so far
Installed Chrome, headless, 1470 × 752 at DPR 2, 40 plants, one run each, load 2.4–4.2. Both builds ran the
same plan (the first close view of the profile paints its detail). "After" is a build before the rebase.

| frames over 20 / over 33 ms, worst (ms) | before | after |
|---|---|---|
| Japanese garden, zoom in | 22 / 4, 39 | 11 / 0, 29 |
| Japanese garden, pan | 8 / 0, 29 | 4 / 0, 32 |
| oasis, zoom in | 24 / 5, 68 | 13 / 1, 34 |
| oasis, pan | 15 / 1, 73 | 12 / 0, 25 |
| coast, zoom in | 28 / 3, 46 | 12 / 1, 35 |
| coast, pan | 10 / 0, 28 | 7 / 0, 27 |
| canvases after 3 simulated minutes, garden / oasis / coast (MB) | 197 / 170 / 188 | 136 / 127 / 125 |

- Three koi: 11.6 ms of a synced frame before, 0.6 after (noisy, one run each).
- At rest the frame interval's p95 is 18 ms before and after, the same as a blank page's. With flying
  creatures on the stage the garden is not calm and draws every frame: idle main-thread use is 13–14 %
  before and after there. A calm stage was seen at 5–9 %.
- The waterfall's "after" run was spoiled by a bug since fixed (the dipper's swimming sprite was left as an
  undrained generator and its set was painted again in every frame, 285 ms each).
- An earlier after-build measured 0 and 15 plants too, but it had the close views cached, so its zooms do
  not compare with the before runs.
- Memory did not grow over the 3 minutes in any run (at most 5 MB, the fish sheet in a close view, now
  shrunk again).

## Left
- Typecheck, unit tests and the named e2e specs on the rebased tree. The recording pins of the 24 creature
  sets **have not passed yet** since the painters became generators (they failed while the thrush, the
  bunting, the dipper and the owl held undrained parts; fixed, not re-run).
- `night-edge.spec.ts` › freed at noon failed once: a change waited for a skipped frame. `calm()` now
  answers false while a change waits; the spec is not re-run.
- Passed on an earlier tree: e2e fauna 6, camera 16, ambience 6, switch-light 2, close-view 3,
  parallel-sessions 7, plants 7 of 8 (the eighth lost its server to another job on the same port). Still to
  run: plants, offscreen, polish, lantern-flicker, scene, sceneries, fauna-waterfall, fauna-oasis, night-edge.
- The final measurement, all four gardens, on the rebased build.
- Over target and not touched here: the next phase's sky and light plates painted in one idle task (150–290 ms)
  and a scenery switch (6–9 frames over 33 ms). Opening's paint workers (ADR 0426, devlog 262) move those
  plates off the main thread; measure again once that is merged.

Shared files touched: `src/render/{renderer,types}.ts` (the calm check), `src/ambience/cast.ts`
(`lights` may return parts), `src/widget/favicon.ts`, `src/plants/{view,draw,wither}.ts`. Not `src/main.ts`.
