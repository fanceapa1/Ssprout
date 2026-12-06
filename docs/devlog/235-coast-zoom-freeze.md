# 235 · GO5b: The coast's first zoom, creatures no longer freeze it

## What
The owner's Chrome still froze on the first zoom in (frames of 196 and 131 ms, long tasks 120, 196,
53, 120 ms) after GO5. A profile with paint timing hooks (a throwaway build, not committed)
attributed each long task to one creature's whole set painted in one idle callback: the rock thrush
142 ms, the gull 73, the tortoise 48, and the cat's and the lizard's single sprites 10–28 ms. First
appearances showed the same sets painted inside a frame (thrush 130, lizard 75, gull 52, tortoise 37).
Fixes: ADR 0392 (every set a sprite at a time) and ADR 0394 (a first appearance waits for its
sprites). No pixel changed: the recordings of all 24 converted sets equal those of the old one-call
painters (pins taken from the old code, in an archive of the previous commit).

## How it was measured
Production build served by `vite preview`, Chrome for Testing with its Metal GPU, 1470 × 694 at DPR
2, state seeded with 15 plants (go5's `states/`), `?dev&scenery=<id>`. The natural roster on stage:
`fauna.setHour(14)`, `setTime('noon')`, `fauna.step(150)`, then any of the owner's kinds still missing
are spawned (coast: cat, green lizard, rock crab, damselfish, gull, cicada, bee, butterfly, tortoise,
rock thrush; oasis: strider, Sahara frog, bunting, dove, butterfly, bee; Japanese garden: koi, strider,
butterfly, dragonfly, bee, bird). The painting settles, then the first animated zoom to 2.5 about the
centre, recorded to the end of the detail repaint plus 1 s. Long tasks (`longtask`), rAF intervals.
"Arrival" is the 4 s after the roster is brought in (the step itself, a dev call, left out). Old and new
build alternated, one run per lock. Runs with the 1-minute load over 8 were dropped; the machine was
busy (another agent), so the numbers rest on **4 runs per build for the coast, 3 for the oasis and 2
for the Japanese garden** (loads 2.9–7.5), medians below. Scripts and raw runs: session scratchpad `go5b/`.

## Before and after (medians; range in brackets)
| first zoom in | coast before | coast after | oasis before | oasis after | Japanese before | Japanese after |
|---|---|---|---|---|---|---|
| runs | 4 | 4 | 3 | 3 | 2 | 2 |
| worst frame (ms) | 133 | 33 | 83 [83–100] | 50 [33–50] | 33 | 33 |
| long tasks over 50 ms | 2 | 0 | 4 | 1 | 0 | 0 |
| longest task (ms) | 148 [143–152] | none | 100 [99–110] | 58 [57–59] | none | none |
| frames over 33 ms | 2 [2–5] | 1 [0–3] | 5 [4–6] | 1 [0–1] | 0.5 | 0 |
| detail repaint (ms) | 2706 | 2652 | 2957 | 2867 | 1480 | 1367 |

| roster arriving (4 s) | coast before | coast after | oasis before | oasis after |
|---|---|---|---|---|
| longest task (ms) | 250 [247–253] | none | 64 [53–64] | none (99 in 1 of 3) |
| worst frame (ms) | 17 (33 in 1 run) | 17 | 33 | 33 [33–83] |

- Coast: the first zoom has no long task and no frame over 33.4 ms in 4 of 4 runs; the glide itself
  was already 16.8 ms. The arrival's 250 ms task (the thrush, lizard, gull and tortoise sets drawn
  for the first time) is gone.
- Oasis: the thrush-like sets were the bunting and dove (15–24 ms a piece now). What is left in the
  zoom is one 57–59 ms task: the oasis's own light plate (`oasisShadows`, one glaze set; GO5 left it, it
  was 105 ms). It is not a creature. In one of three after-runs the arrival showed a 99 ms and an 87 ms
  task 3–5 s after the roster came in; not attributed (not the sprite queue: its calls are under 30 ms).
- Japanese garden: nothing to fix, the same or better.

## What is left
- The oasis's light plate, one 58 ms task at the zoom's start (the coast pattern of ADR 0390 would split it).
- The creatures left whole (under 10 ms each at this window, up to 4× that on a phone): dolphin, koi,
  frog, bee, butterfly, dragonfly, iwana, strider, goat's per-pose sprite, the firefly and martin cups
  (still in the frame). Phone not measured in this task.
- A single sprite is 8–30 ms (the lizard's body 28); a slice is 8 ms plus the piece under way, so the
  idle callbacks are 10–30 ms and the sharpening after a zoom takes as long as before (2.7 s).
- The sky plates at the opening (devlog 234 rank 3) and the phone's world strip are untouched.

## Tests
- `fauna/creatures/pieces-sets.test.ts`: 24 sets painted in pieces against recording pins from the old code.
- `fauna/art-cache.test.ts`: `paintSet`, `getPartsSoon` (null while queued, the other resolution's copy,
  a key painted before drained, clear). `fauna/first-paint.test.ts`: a thrush draws nothing until
  painted, then draws; off by default. `fauna/lazy-creatures.test.ts`: the running app staggers.
- Test stubs of `ArtCache.get` also stub `getParts`/`getPartsSoon` (octopus, dev bench).
- The fauna unit directory (40 files, 460 tests) passes; e2e `fauna`, `lazy-creatures`, `sceneries`,
  `camera` one at a time. The full unit suite was left to the coordinator.

Shared files touched: `src/fauna/sprite.ts` (`paintSet`, `getPartsSoon`, `stagger`),
`src/fauna/system.ts` (one line), the 23 creature draw sites; `docs/ARCHITECTURE.md`, `docs/systems/fauna.md`.
Not `src/main.ts`, `src/scene/**`, `src/camera/**`.
