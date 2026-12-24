# 262 · P1: The app opens fast

## What
The owner read 18.3 s and 10.1 s to the end of the boot on fresh origins in his own Chrome, and a coast
still blank after 8 s on a returning one, where our headless readings said about 3 s. This task found
why the two differed, wrote a script that measures what a person sees, and moved the big paintings off
the main thread with a draft shown first (ADR 0426). No pin changed.

## Why the earlier numbers were too good
1. **A tab that is not showing.** Chrome wakes the timers of a hidden or covered tab once a second and
   gives it no frames. The boot and every slice of the landscape handed over with `setTimeout`.
   Playwright starts Chrome with that throttling off. With it on and the page behind another tab
   (`--background`), the old build gives the owner's kind of numbers: the coast's boot ends at
   **14.4 s** cold (4.3 s in front). This matches his readings; whether his tab was covered at the time
   was not checked.
2. **The wrong garden.** `?scenery=coast` only makes the coast available. `first-zoom.ts` (devlog 246)
   opened it that way and measured the Japanese garden for every `--scenery`. Both scripts now put
   the garden into the stored state first; devlog 246's per-garden table should be read as three runs of
   the Japanese garden.
3. **Marks, not pictures.** `sprout:boot:landscape` came before a 1.2 s fade-in from bare paper.

## How it was measured
`scripts/perf/startup.ts` (docs/systems/performance.md): the installed Chrome, new headless, a fresh
temporary profile per run, 1470 × 757 at DPR 2, 14:00, the queue's measuring slot (the machine to
itself, load 3–7), `main` with the frame-cost work (devlog 263) and this branch on top of it alternated, 2
runs per garden, means. Warm is a new browser on
a profile with 15 plants and a filled paint cache.

## Before and after (ms)
| | visible landscape | usable | fully painted | longest task | time over 50 ms |
|---|---|---|---|---|---|
| Japanese garden, cold | 3176 → **1458** | 375 → 239 | 2842 → 2292 | 263 → 84 | 650 → 42 |
| Rocky waterfall, cold | 3630 → **1606** | 294 → 228 | 3204 → 2750 | 203 → 72 | 441 → 22 |
| Ksar oasis, cold | 4905 → **2316** | 329 → 202 | 4458 → 4342 | 229 → 74 | 474 → 24 |
| Greek coast, cold | 4868 → **1821** | 324 → 214 | 4360 → 4266 | 300 → 72 | 645 → 29 |
| Japanese garden, warm | 936 → **576** | 293 → 252 | 938 → 996 | 202 → 82 | 152 → 46 |
| Rocky waterfall, warm | 1072 → **591** | 322 → 258 | 967 → 1238 | 216 → 70 | 176 → 28 |
| Ksar oasis, warm | 1035 → **521** | 302 → 217 | 953 → 1151 | 204 → 58 | 154 → 13 |
| Greek coast, warm | 1578 → **522** | 329 → 220 | 1522 → 1288 | 228 → 75 | 187 → 28 |

Behind another tab (1 run): the coast's boot ends at 14.4 → 4.1 s cold and 2.1 → 0.4 s warm; fully
painted 14.8 → 9.6 s and 3.4 → 2.3 s. What is left there is Chrome running a hidden tab's threads at low
priority.

**While the garden runs** (15 plants, 2 runs, the installed Chrome; from the action until 2.5 s after it):
| | longest task | frames over 33 ms |
|---|---|---|
| a day phase first seen (night) | 196 → none | 2 → 0 |
| a day phase first seen (sunset) | 107 → 89 | 2 → 1 |
| first switch to the coast | 330 → none | 22–25 → 0–2 |
| first switch to the oasis | 173 → none | 12 → 0–1 |

The first switch itself takes 4.4 → 3.1 s (coast) and 4.4 → 3.3 s (oasis).

A fourth paint worker made no opening faster.

**The picture.** With software rendering (the e2e browser) the frame with workers equals the one without
them, byte for byte. In the installed Chrome the GPU does not paint the same frame twice even on one
thread: two main-thread runs differ in up to 0.07 % of the bytes by up to 18 of 255 levels (oasis,
coast; 2 in the other two gardens), and worker against main thread differs in up to 0.26 % by up to 14,
17 in an earlier run.

Against the targets: usable under 1 s, visible under 1.5 s warm and under 3 s cold are met in every
garden. **No task over 50 ms is not met**: one to three are left, 52–88 ms and once 111 ms (below).

## What changed
- **Paint workers** for the landscapes, sky and light plates, the paper, the camera's detail and the
  pre-paint of the other gardens; PNGs encoded there. The main thread is the fallback.
- **A draft first** on a first visit; the boot follows the first look, not the finished painting; the
  coast's moving water no longer holds the landscape back.
- **`nextTask`** instead of timers between slices and boot stages.
- **The first landscape fades in over 0.35 s**, not 1.2 s.
- **Fewer repaints after a deploy**: the paint version hashes what paints cached pictures. Of the merges
  since 20 November, 22 would have emptied visitors' caches instead of 40.
- **Long tasks**: the boot's first stage in a task of its own; the oasis's skyline and the coast's shore
  distance computed with less (the same numbers: 27 140 points and the whole skyline compared); every
  creature's `needs` asked one per task before the first fauna frame; the tortoise's walls ruled out by
  their boxes; the water's sprites made while the first look is on its way.

## Tests
`scene/paint-workers.test.ts`, `scene/paint-away.test.ts`, `paint/persist.test.ts` › a picture a worker
encodes, `paint/paint-version.test.ts`; e2e `paint-workers` (the same pixels with and without workers).
`sprout.freeze()` now also waits for plates a worker still paints, then draws the still frame again.
TESTING.md › P1.1–P1.3.

## Left
- **The dock's first drawing**, 53–88 ms in one `IntersectionObserver` callback (`ui/near-view.ts` runs
  every near sheet at once): the longest task of most openings. `src/ui` is P3's.
- The modules' evaluation on a warm start, up to 74 ms, and now and then one of the first frames (111 ms once).
- **Without a GPU the finished painting comes later**: in the software-rendered e2e browser the Japanese
  garden is `ready()` at 3.0 s instead of 1.9 s (the end of the boot at 1.4 instead of 1.9 s), since the
  draft and the painting share the processor. E2e runs get slower by that much per page load.
- A cold oasis shows its draft latest (2.2 s): the draft costs about half the painting, since its marks
  are laid by the same code whatever the scale.
- With 15 plants the picture is *complete* no sooner on a warm visit (1.0–1.3 s against 0.95–1.5 s): what waits is
  behind the first look (the plants' sprites, the light).
- The first change to sunset, one 89 ms task.
- Not looked at in the owner's own Chrome.

Shared files touched: `src/main.ts`, `src/render/renderer.ts` and `types.ts` (`drawable`, `settled`),
`src/ambience/cast.ts`, `system.ts`, `plate-cache.ts`, `src/fauna/system.ts`, `sim.ts`,
`creatures/tortoise.ts`, `src/ui/index.ts` and `page-paper.ts` (the page's tile from a worker).
