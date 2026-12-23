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
and the recordings of all 24 sets, the cat and the lizard keep their pins.

## Before and after
The installed Chrome, headless, 1470 × 752 at DPR 2, a warm visit with 40 plants at 14:00. One run each, before
and after in turn in one session (load 2.9–7.5, other apps running). "Before" is `0a90d76`. Frames over
20 / over 33 ms, and the worst frame:

| | garden | waterfall | oasis | coast |
|---|---|---|---|---|
| zoom in, before | 24 / 1, 35 | 14 / 1, 34 | 22 / 4, 67 | 26 / 2, 35 |
| zoom in, after | 12 / 0, 31 | 18 / 4, **52** | 11 / 0, 33 | 22 / 0, 33 |
| pan, before | 8 / 0, 28 | 9 / 1, 40 | 14 / 1, 68 | 8 / 0, 23 |
| pan, after | 6 / 0, 31 | 9 / 0, 32 | 8 / 0, 27 | 8 / 0, 25 |
| creatures arriving, before | 3 / 0, 26 | 8 / 0, 30 | 6 / 0, 22 | 19 / 3, 36 |
| creatures arriving, after | 5 / 0, 25 | 4 / 1, 36 | 2 / 0, 26 | 4 / 0, 29 |
| at rest: main thread, before → after | 13.1 → 13.4 % | 12.4 → 13.0 % | 13.3 → 13.6 % | 14.0 → 10.9 % |
| at rest: GPU (whole machine), before → after | 54 → 47 % | 48 → 42 % | 42 → 43 % | 42 → 38 % |
| canvases after 3 simulated minutes (an earlier session) | 197 → 137 MB | 196 → 134 MB | 170 → 129 MB | 188 → 128 MB |

What it says, and what it does not:
- **Zooms and pans meet 33 ms in three gardens of four.** The waterfall does not: its iwana set is still one
  40 ms piece (`paintIwana` is not in parts), and the frames over 33 ms vary from run to run (before: 5 and 1).
- **At rest little changes while something flies**, which at 14:00 with 40 plants is nearly always: then the
  garden draws all 60 frames. Every other frame showed on a calm coast (139 of 241 frames drawn). The gain
  from the bitmaps and the sheet is GPU work, seen most with koi: three of them cost 11.6 ms of a synced
  frame before and 0.6 after (one noisy run each).
- **Without plants** (after only): the resting garden and coast draw 121–123 of 241 frames, at 21–24 % GPU against
  42–48 with 40 plants. With 15 plants the numbers are those of 40. The first visit to the waterfall, the oasis and
  the coast without plants was busy (37–65 % of the main thread, up to 3 frames over 33 ms) in its first seconds.
  Not looked into; the pre-paint of the other gardens (ADR 0339) runs then.
- **p95 is 18–21 ms.** A blank page measures 17–18.5 here, so 17 cannot be told apart from a full 60 a second.
- Idle main-thread use is under the 15 % asked for. Memory did not grow over the 3 minutes (at most 5 MB, once).
- The tab icon's 85–96 ms ticks were seen in one run on a heavily loaded machine.

## Left
- **The day's next phase** paints its sky plate in one idle task of 150–290 ms and its light plate in 60–95, and
  **a scenery switch** has 5–11 frames over 33 ms (one of 150–213). Both miss the target. The paint workers of
  devlog 262 take these plates off the main thread; measure again once they are merged.
- `paintIwana` in parts (the waterfall's zoom), and the crab, the sawagani and the wagtail (8–12 ms a piece).
- Fewer full frames while one small creature flies: redraw only its part of the stage.
- The paper texture is held twice (16 MB).

## Tests
Unit: `render/renderer` › calm frames, `fauna/sheet`, `fauna/art-cache` › the frame's sheet, `ambience/night-edge`
› the four bands, `plants/view` › the part that can show. `fauna/creatures/pieces-sets` and `pieces` hold the pins
of all 24 sets, the cat and the lizard; they caught two mistakes of the conversion on the way (undrained
flight sprites of four birds, the owl's wings).
The full suite before the last rebase: 3828 of 3830 passed; `audio/coast-bed` and `species/damask-rose` timed out
under load. After it: typecheck, 347 tests of the touched areas and `coast-bed` pass; `damask-rose` passes with a
longer timeout (its 20 s is too short on a busy machine, twice). E2e, after it: fauna 6, camera 16, ambience 6,
night-edge 2, switch-light 2, close-view 3, parallel-sessions 7. On the tree before it: plants 8, offscreen 3, polish 7,
lantern-flicker 1, scene 5, sceneries 13, fauna-waterfall 4, fauna-oasis 4. Looked at: koi close up and the garden at
night. The creatures in motion at half rate were not judged by eye.

Shared files touched: `src/render/{renderer,types}.ts` (the calm check), `src/ambience/cast.ts`
(`lights` may return parts), `src/widget/favicon.ts`, `src/plants/{view,draw,wither}.ts`. Not `src/main.ts`.
