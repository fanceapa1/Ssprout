# 246 · GO5d: The coast's first zoom, measured in the installed Chrome

## What
The first zoom in the coast still froze once in the owner's Chrome (94–139 ms, attributed by
`long-animation-frame` to one `IdleRequestCallback` of the light's detail painting), after three
tasks had reported it fixed from their measurements (devlogs 234, 235, 239). This task reproduced it,
found the cause and removed it (ADR 0398). No pixel changed: no pin was re-pinned.

## The cause
A light plate's detail starts from the phase's grade wash, which the light keeps when it paints the
plate. **A plate from the paint cache comes without it.** On a repeat visit (every visit after the
first) the first close view built the wash field (three noise grids and a pond mask, 640 × 400) and
the wash in one call before its first part: `gradeOf` took 57 ms at noon in every run, the callback
58 ms (budget 3–4 ms), 124 ms at night. **The second zoom had the wash kept** (`gradeOf` 0 ms): that
is all it had cached that the first lacked.

**Why the earlier measurements missed it:** they used a fresh browser context per run, so the plates
were painted in the page and the wash was kept. With `--cold` the same build's first zoom had a worst
frame of 32 ms and no long task. Not the GPU: Chrome for Testing and the installed Chrome both
render with Metal. Playwright's default headless shell renders with SwiftShader: every frame of a zoom
is a 50–75 ms long task there, before and after alike (1 run each), so it measures nothing here.

Breakdown (Node, coast): mottle grid 7 ms, bloom 9–11, the lights' edge noise 25, the pond mask 18–22,
the wash 13–19. The edge noise and the pond mask are read only around a lantern; the coast has no
lights.

## What changed (ADR 0398)
- `washField` builds the edge grid and the pond mask when first read (`WashField.lightParts()` builds
  them in parts for a grade with lantern).
- `noiseGridParts` (`src/paint/noise.ts`), `washFieldParts`, `gradePlateParts` (`lighting.ts`): the
  same work pausing about every 40 000 samples or pixels (about 2 ms).
- The detail job (`cast.ts`) starts with the wash in parts when the light has none; with the wash
  kept it paints exactly as before.

Shared files: `src/ambience/cast.ts`, `src/ambience/lighting.ts`, `src/paint/noise.ts`. Not
`src/main.ts`.

## How it was measured
`scripts/perf/first-zoom.ts` (docs/systems/performance.md): the installed Google Chrome, new headless
mode (Metal GPU), a fresh temporary profile per run, 1470 × 752 at DPR 2, `vite build --sourcemap` +
`vite preview`, the page opened at 14:00 local time. A first visit plants 15 and waits until the paint
cache has stored everything; a reload is the measured visit (light plates: 2 cache hits, 0 painted);
zoom to 2.5 about world (1100, 700) animated, 5 s recorded, overview, the same zoom again. Builds
alternated in one locked session, one run each in turn; load 3.4–5.7.

## Before and after
Coast, 4 runs each, alternated. Worst frame median [range]; per run: frames over 33 ms, long tasks.

| | before, first zoom | after, first zoom | before, second zoom | after, second zoom |
|---|---|---|---|---|
| worst frame (ms) | 67.5 [65–68] | 29.5 [29–31] | 22 [20–38] | 20.5 [20–98] |
| frames over 33 ms | 1, 1, 1, 1 | 0, 0, 0, 0 | 0, 0, 1, 0 | 2, 0, 0, 0 |
| long tasks (ms) | 57, 57, 57, 57 | none | none | none |
| worst frame's script | `IdleRequestCallback` 58 ms, `ambience.ts` `idleSoon` (the detail step) | — | — | — |

The 98 ms frame (after, second zoom, one run) had no script and no rendering attributed to it.

The coast at night (23:00, 1 run each): before, worst 134 ms, long tasks 123 and 59 ms (the detail
step 124 ms; the 59 ms is a paint-cache store, `persist.ts`, of a plate painted in idle time); after,
worst 36 ms, no long task.

Time until the light's detail is sharp (first zoom, from the zoom's start): oasis 1.59/1.61 s before,
1.59/2.10 s after; Japanese garden 2.19/1.60 before, 2.21/1.77 after; coast at night 2.21 before, 1.76
after. The wash's parts land over a few idle callbacks; the scene's own detail painting still ends last.

### The other gardens (2 alternated runs each)
| | oasis before | oasis after | Japanese garden before | Japanese garden after |
|---|---|---|---|---|
| first zoom: worst (ms) | 73, 65 | 30, 30 | 68, 67 | 32, 35 |
| first zoom: long tasks | 58, 57 | none | 59, 58 | none |
| second zoom: worst (ms) | 22, 20 | 20, 33 | 29, 21 | 23, 36 |

Both had the same freeze (the detail step, 57–59 ms), now gone. In this setup the oasis's first zoom
showed no task from `oasisShadows`: its 60–70 ms task was this one.

## Tests
`src/ambience/grade-parts.test.ts` (the parted grid, field and wash record what the one-call forms
do; the lights' parts only when asked; none for the coast), `src/ambience/cast-cached-detail.test.ts`
(a detail over a cached plate builds its field and wash in parts and records the hashes pinned from
the old code painting at once). TESTING.md › GO5d.

## Left
- The owner's 71 and 50 ms frames did not show here at a load of 3–6: no frame other than the detail
  step went over 40 ms in a first zoom. Under heavier load (13, one run) frames of 114–257 ms with no
  script attributed showed in both zooms.
- A plate painted in idle time (`prepare` of the next phase) is stored with a 59 ms `persist.ts`
  callback once per new phase; not a zoom's cost, not touched.
