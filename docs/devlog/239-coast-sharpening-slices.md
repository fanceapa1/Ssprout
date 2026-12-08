# 239 · GO5c: The coast's sharpening after a zoom shares one budget per frame

## What
After a zoom the picture sharpens for three to five seconds and the owner's Chrome still showed 8–19
frames over 33 ms per zoom (devlogs 234, 235 left "a shorter paint slice" open). This task found which
work is in those frames, and gave the three kinds of sharpening one budget per frame (ADR 0396). No pixel
changed: no pin was re-pinned.

## How it was measured
Production build (`vite build`, `vite preview`), Chrome for Testing with its Metal GPU, 1470 × 694 at
DPR 2, a fresh context per run, `?dev`, `showScenery(<garden>)`, `setTime('noon')`, `fauna.setHour(14)`,
15 plants, the garden's roster stepped in and every unlock kind still missing spawned (coast: cat, green
lizard, rock crab, damselfish, cicada, gull, tortoise, bee, goat, butterfly, rock thrush). Overview,
settled; zoom to 2.5 at world (1100, 700) animated, the 4 s after the call are recorded; then the
overview again, and a second zoom to 2.5 at world (600, 650). Builds alternated inside one session, one
run each in turn, under the shared lock; the 1-minute load is in the tables.

**The frame interval is `performance.now()` in a `requestAnimationFrame` callback, not the callback's
timestamp.** Under load Chrome runs the callbacks of several frames one after another with their old
vsync times, so the timestamps read 16.7 ms while the frames really took 25–45 ms. The earlier
devlogs' frame counts used the timestamps and undercount a busy main thread.

## What the frames held
A throwaway build logged every slice of the three kinds (scene detail, light plate detail, creature
sprites) with `performance.now()`. In the coast's first zoom (one run):
- the scene's detail repaint ran 99 slices, mean 21.2 ms, max 34: a slice was 20 ms plus the part that
  crossed it. Every frame that held one took 25–33 ms (the owner's 26–33 ms frames).
- the creatures' sprites: 36 callbacks, mean 15.6 ms, max 30: a callback is 8 ms plus a piece, and one
  piece (the cat's, the lizard's) can be 28 ms.
- the light plate's detail: 9 callbacks of 7.5 ms (done 1 s after the rest, not the problem).
- Frames of 35–50 ms were a scene slice and a creature piece or a light part in the same frame: their
  budgets added up (20 + 8 + 8).

## What changed
ADR 0396. `src/paint/frame-budget.ts`: 15 ms of sharpening per frame for the three kinds together,
each keeping a share (scene 6, light 4, creatures 4) while it has work; a kind with nothing left awaits
the next frame (after it has been drawn); a part longer than the frame is debt for the next frames.
`paintScene` takes a `share` (the scene's detail repaint only), `paintDetailStep` and
`ArtCache.paintPending` take the smaller of their own budget and the share. Shared files:
`src/scene/background.ts`, `src/scene/system.ts` (the detail's `produce`), `src/ambience/ambience.ts`,
`src/fauna/system.ts`, new `src/paint/frame-budget.ts`; not `src/main.ts`.

How the numbers were chosen (coast, 2 runs each, then 4): a 12 ms budget made the frames smooth but
sharpening 0.5–1.4 s longer; 15 and 18 ms gave the same time to sharp as the old code. 15 was kept.

## Before and after
Coast, medians of **4 runs each, alternated** (load 2.8–4.2), range in brackets. "Frames over 25" are the
intervals over 25 ms in the 4 s after the zoom starts, "over 33" those over 33.4 ms. "Sharp" is the time
from the zoom's start until the last of the three kinds finished.

| | before, first zoom | after, first zoom | before, second zoom | after, second zoom |
|---|---|---|---|---|
| frames over 33 ms | 8 [8–13] | 4 [2–5] | 2 [0–2] | 0 [0–2] |
| frames over 25 ms | 37 [31–40] | 20 [16–22] | 35 [28–36] | 2 [1–3] |
| worst frame (ms) | 47 [42–50] | 41 [35–43] | 34 [33–36] | 30 [26–43] |
| long tasks over 50 ms | 0 | 0 | 0 | 0 |
| sharp, all three done (s) | 4.49 [4.44–4.51] | 4.55 [4.35–4.60] | 3.47 [3.43–3.49] | 3.38 [3.31–3.49] |
| creature sprites done (s) | 3.78 | 3.22 | none to paint | none to paint |
| light plate done (s) | 2.17 | 2.45 | 1.72 | 1.57 |

Sharpening takes **no longer overall** (4.49 → 4.55 s, 3.47 → 3.38 s); the light plate lands up to
0.3 s later in the first zoom, the creatures' sprites 0.5 s earlier. The scene's detail painting, the
last of the three, finishes at the same time.

What is left in the first zoom's frames over 33 ms: a creature's single sprite of 28–38 ms that cannot be
split without touching the creature's art (the cat's, the lizard's), and now and then one scene part of
33–37 ms (the end of the paint). They stay: 4 frames, worst 41 ms.

Shorter slices alone (scene 6 ms, light and creatures 4 ms, no ledger; the same four rounds):

| | first zoom | second zoom |
|---|---|---|
| frames over 33 / over 25 / worst | 2 / 11 / 37 | 0 / 5 / 33 |
| sharp (s) | 5.27 | 4.25 |

Fewer slow frames, but sharpening **0.8 s longer** (every yield costs idle time and the kinds still land
in one frame): rejected for that.

### The other gardens (3 alternated runs each, no worse)
| | oasis before | oasis after | Japanese garden before | Japanese garden after |
|---|---|---|---|---|
| first zoom: over 33 / over 25 / worst | 5 / 44 / 63 | 5 / 13 / 69 | 4 / 29 / 38 | 1 / 3 / 34 |
| second zoom: over 33 / over 25 / worst | 3 / 49 / 69 | 1 / 2 / 70 | 3 / 22 / 38 | 0 / 2 / 31 |
| sharp, first / second (s) | 4.02 / 3.96 | 3.98 / 3.70 | 2.75 / 2.65 | 2.75 / 2.57 |
| load | 2.5–4.7 | 3.0–7.1 | 4.9–7.2 | 4.7–8.6 |

The oasis's 60–70 ms long task is its own light plate's one-glaze shadows (`oasisShadows`, an
unconverted painter; devlog 235), the same before and after. The Japanese garden's light plate lands up
to 0.4 s later (1.6 → 2.0 s).

## Tests
- `paint/frame-budget.test.ts` (GO5c.1): the ledger's rules; `scene/paint-slices.test.ts`: the same
  canvas calls with a share, and a wait for the next frame when it has none left (the recording hash
  differs from run to run with the canvas pool's state, so the calls, reads and pixels are compared).
- Pins unchanged. After the last rebase on `main` (schema v5): `tsc --noEmit` clean; the unit suite with
  one worker, 292 files, 3130 tests, all passed; e2e one spec at a time: `camera` 16, `fauna` 6,
  `sceneries` 13, all passed.

## Left
- A creature's single sprite of 28–38 ms (the cat's, the lizard's body) stays a 33–45 ms frame; it
  needs a smaller sprite or a split in the art.
- The oasis's and the waterfall's own shadows as parts (devlog 234).
- The headless numbers are lower than the owner's window (heavier frames); the relative change is what
  carries over. Worth one look in the owner's Chrome.
