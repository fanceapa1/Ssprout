# 264 · P3: The page around the garden answers at once

## What
The owner said the lag was out of hand. This task took the page around the garden: scrolling, hover,
the sheets, the plant card, the calendar, the timer's tick, resizing. It measured every one of them with
real input (`scripts/perf/ui.ts`, new, docs/systems/performance.md) and removed the repeated work it
found (ADR 0428).

## What the measurements said
- **On a quiet laptop with a warm browser the page was already near its targets**, so most of the lag
  the owner feels is not made by the page's own script. What the page added:
  - A trackpad's swipe was eased a second time (about 120 ms behind the fingers) and scrolled from the
    main thread, so every slow garden frame was a scroll hitch.
  - Every refresh of the state (a tip retired, a letter typed) rebuilt the calendar; every step of the time
    slider rebuilt 25 species cards.
  - Opening or closing a sheet restyles the whole page, and each restyle parsed about 250 KB of images
    written into CSS properties.
  - The first pointer move over the garden read back every plant's bitmap: 58 ms on a loaded machine.
- **The first use of an effect stalls the GPU.** Chrome compiles a shader the first time it draws a new
  filter or blend: frames of 200 to 770 ms with no script in them. It happens once per browser profile. A
  daily visit does not pay it, a first visit does. Not fixed.

## What changed
Scrolling (`smooth-scroll.ts`, `scrollbar.ts`, `wayfinding.ts`, `tips.ts`), the planting sheet, the plan
line, the calendar, the images (`blob-url.ts`, `paper.ts`, `backdrop.ts`), the dock's drawing spread over
frames (`near-view.ts`), the resting sprout's animation paused off screen. Outside `src/ui`: a few lines
of `src/plants/system.ts` (a plant's hit mask is read only when the pointer is in its box).

## Before and after
Medians would need more runs: this is **one run each**, back to back for the desktop, on a quiet machine
(load 3 to 4), warm visit. "Paint" is the slowest input event to its next paint (16 ms is the least it can
say).

| desktop, 1470 × 752 | paint before | after | worst frame before | after | style time before | after |
|---|---|---|---|---|---|---|
| open the planting sheet | 56 | 40 | 35 | 23 | 26 | 14 |
| type a name | 32 | 24 | 30 | 18 | 14 | 4 |
| time slider, 6 steps | 32 | 16 | 22 | 18 | 18 | 8 |
| hover the plan cards | 40 | 24 | 18 | 18 | 10 | 3 |
| hover anything else | 16–24 | 16–24 | 20 | 24 | | |
| the calendar's views | 24 | 24 | 20 | 19 | 33 | 15 |
| scroll down, with a wheel | 16 | 16 | 56 | 61 | 57 | 54 |
| Begin | 48 | 48 | 465 | 99 | 17 | 13 |

| phone, 390 × 844, CPU 4× slower | paint before | after | worst frame before | after | style time before | after |
|---|---|---|---|---|---|---|
| open the planting sheet | 152 | 128 | 90 | 62 | 72 | 42 |
| type a name | 56 | 32 | 33 | 26 | 35 | 10 |
| choose a time | 104 | 64 | 53 | 28 | 32 | 22 |
| time slider, 6 steps | 56 | 32 | 44 | 26 | 35 | 13 |
| open the schedule sheet | 80 | 64 | 60 | 41 | 54 | 20 |
| the calendar's week | 88 | 88 | 65 | 58 | 46 | 28 |
| choose a spot | 184 | 152 | 129 | 103 | 102 | 45 |
| Begin | 168 | 120 | 384 | 108 | 98 | 49 |

Scrolling: p95 18 ms on the desktop, 18.8 on the phone. Idle: no style pass, no layout and no script
from the page in 3 s with the garden held still. A tick costs about 1 ms.

## Out of reach here
- **Scrolling's first frame** (56–61 ms, before and after): the first main frame of a scroll takes 42 ms
  with no single piece over 20 ms. Not explained.
- **Begin** (99 ms, one frame): 85 ms of it is the garden's own frame (`render/renderer.ts`).
- **Phone at 4×**: the planting sheet (128 ms) is the first styling and layout of what the sheet shows;
  choosing a spot (152) and Begin (120) carry a garden frame of 50 to 85 ms.
- **p95 17 ms**: 18 with the garden running.

## Looked at
Screenshots of 15 desktop and 12 phone states, before and after, compared by pixels and by eye. Identical,
but for the garden's moving parts, the seeded outline of a planned block (its id is random) and one
intended change: the planting sheet's two columns on a phone are now equal. They followed their
longest word before.

## State of the checks
- Typecheck and the full unit suite passed (332 files, 3792 tests) before the last commits, which touch only
  a spec, the perf script and docs.
- Specs that passed: calendar, tips-scroll, tips-dismiss, overlays, backdrops, deferred-dock, camera,
  plant-card-phone, parallel-sessions, ui-session, v2-acceptance, polish.
- **Open: four specs failed here on the loaded laptop, cause not known yet.** Three timed out at 60 s
  waiting for plant paintings: ui-shell › "Your plant" shows the session plant growing… (4 of 4 runs), ui-start-flow › plant cards… (4 of 4,
  once for a real fault, since fixed), planting-previews (1 of 4 runs, both tests; the others took 28 to 42 s). wayfinding › with reduced motion the path is simply
  there… found one running animation in 2 of 4 runs. An A/B against `main` was queued and had not run. Until
  it has, treat them as possible regressions of this branch.
- marks › the sprout marks… failed on a check for `svg` in a URL that is now a blob; the check was changed
  and has not been run again.

## Left open
- A real trackpad was not driven: `smoothWheel` is unit-tested on the values macOS, Windows and Linux
  report.
- The shader stall of a first visit.
