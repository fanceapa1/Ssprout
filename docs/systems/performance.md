# Performance: measuring the garden

How to measure what a person feels on the owner's laptop. The cost budgets themselves live with
their systems (the sharpening budget: docs/systems/ambience.md, ADR 0396; plates: daylight.md).

## Opening the app (`scripts/perf/startup.ts`)
```sh
npx vite build
npx tsx scripts/perf/startup.ts --dist dist --runs 3 --profiles <scratch dir>
```
It serves the build itself (`--dist old,new` alternates builds in one session) and opens every garden
(`--scenery coast,…`) in the installed Chrome, 1470 × 757 at DPR 2, twice per fresh temporary profile:
**cold** (nothing stored) and **warm** (15 plants, the paint cache filled, the browser started again).
`--screen phone,desktop` picks the window (phone: 390 × 844, DPR 3, a 4× slower CPU); **first paint** and the **KB** asked for (text gzipped)
are printed too. Compare `visible` and `whole` only between builds with the same layout: they are shares of what changes on screen.
- **visible**: half of the finished picture's contrast is on screen over the garden, read from a
  screencast, so nothing in the page is asked to draw or read back for it. **whole**: 95 %.
- **usable**: the *Start studying* button is there; the UI is wired by the same task. The warm visit then
  clicks it and prints the time to the sheet.
- **painted**: `ready()`, `plantsReady()` and `scenePainted()` have all resolved.
- Long tasks before the later of whole and painted, their time over 50 ms (blocking), and with
  `--verbose` every long animation frame with its scripts at their source line. `--frames <dir>` keeps
  the screencast.
- `--background` opens the page behind another tab, with Chrome's background throttling on, which
  Playwright otherwise switches off. There is no screencast then: read `usable`, `api` and `painted`.

Three things made earlier opening numbers too good (devlog 262): `?scenery=<id>` alone leaves the
Japanese garden on view (the scripts now put the garden into the stored state, `viewScenery`), the
throttling of tabs that are not showing was off, and the time was read from boot marks, before the
painting had faded in.

## The first zoom of a repeat visit, in the installed Chrome (`scripts/perf/first-zoom.ts`)

```sh
npx vite build --sourcemap
npx vite preview --host 127.0.0.1 --port 4389 --strictPort &
npx tsx scripts/perf/first-zoom.ts --scenery coast --runs 4 --dist dist --profiles <scratch dir>
```

Each run starts the installed Google Chrome (`channel: 'chrome'`, new headless mode; `--headed` for a
window) with a fresh temporary profile in `--profiles`, removed afterwards; never the owner's
profile. At 1470 × 752 CSS px and DPR 2 (the owner's window), at a pinned local time (`--at`, default
14:00), it:
1. opens `?dev&scenery=<id>`, plants 15 (`--plants`) and waits until the paint cache has stored the
   landscape and the light plates (a first visit);
2. reloads: the **warm visit** people make every day, with plates from the paint cache;
3. records the first animated zoom (`--zoom` 2.5 about world `--x`/`--y`, default 1100, 700) for
   5 s, the zoom out, then the second zoom.

Per zoom it prints the worst frame (`performance.now()` in a `requestAnimationFrame` callback, devlog
239), frames over 33 and 50 ms, long tasks, and every long animation frame over 40 ms with its
scripts (invoker, function, duration, and with `--dist` the source line from the build's maps).
`--cold` skips step 1. `--json` writes the runs to a file.

## The open garden (`scripts/perf/running.ts`)

```sh
npx vite build --sourcemap --outDir <dir>
npx tsx scripts/perf/running.ts --dist <dir> --sceneries coast --plants 0,15,40 --memory
```

It serves the build itself (`--port`), in the installed Chrome with a fresh profile, plants and stores each
garden first, then opens it again and records, per garden and plant count: `idle` (4 s), `zoom` (to 2.5),
`pan`, `out`, `arrive` (every creature of the garden's roster brought in, 0.4 s apart), `grow` (a session at 20×),
`phase` (16:00 to 18:00 in 6 s, through the sunset) and `switch`. `--only` picks some; `--memory` adds
the canvases and the heap before and after three rounds of a minute of wildlife, the clock at 60× and a
zoom, with the line that made each big canvas; `--profile` adds the main thread's largest functions.
`--screen phone` with `--only idle,focus,break,drag,pinch` records what a person does on a phone. `rendererCpu` says nothing there: the
slowed CPU is a spinning one. Read `busy`.

- **`busy`** is the main thread's share of the wall time (CDP `TaskDuration`), `rendererCpu` and `gpuCpu` the
  two processes' CPU time (`SystemInfo.getProcessInfo`), `gpu` the machine's GPU use (`ioreg`). A blank page
  is not zero there: other apps use the GPU too. Compare builds in one session.
- **Read `gpuCpu` and `gpu` for a garden at rest.** Its script is about 1 ms a frame; what makes it lag on a
  busy machine is what the frame asks of the GPU process (ADR 0427).
- **`frames`** counts the display's frames, not the garden's: 240 in 4 s also while the garden draws 80. **`drawn`** counts the garden's own
  (600 at most): half of `frames` while everything is calm, a third in a session with the controls faded.
  **`patches`** of them redrew only the parts round the fast creatures. `--only fly` puts one butterfly in the air.
- One run says little: `--plants 40,40,40` records three warm visits; alternate the builds.
- `window.sprout.fauna.art().slow` lists the creature pieces, and sets made in one go, that took over 8 ms from
  the idle queue: what to split next (`paintSpriteParts`). `zoom` prints them. Ask it before suspecting a creature.
- The frame interval of a *blank page* measured this way has a p95 of 18.1–18.5 ms: the clock is read
  in the callback, a little late now and then. So 18 is a full 60 a second.
- `?scenery=<id>` only offers a garden. The script puts it on view with `showScenery` and opens it again.
  (`first-zoom.ts` before devlog 262 did not: its "coast" was the Japanese garden.)
- `sprout.mute({ fauna: '*' })` leaves a system out: the quickest way to see what one costs.

What a frame may not do, each found once here: redraw a canvas of its own and blit it (upload and a pass
each; use the fauna's sheet), blit a painted canvas instead of its bitmap (`sealed`), read a GPU canvas
back (it waits for the frame), compose a picture larger than the canvas it lands on.

## Is half rate smooth enough (`scripts/perf/motion.ts`)

```sh
npx vite build --minify false --outDir <dir>
npx tsx scripts/perf/motion.ts --dist <dir> --sceneries japanese-garden,coast --zooms 1 --min 0.5
```

Pumps the page's frames by hand, 60 a second, and matches every `drawImage` with the nearest one of the same
picture in the frame before. For what moved at half rate it prints the largest step in device px, the 95th
percentile and how many steps passed 1.5 px, with the functions that drew it. `--creatures` brings each kind in alone.
**The rule: a sharp thing drawn at half rate steps one device px at most** (half a CSS px at DPR 2). Read the 95th
percentile: a leap's first instant is one large step in either case, and the coast's glints and the shoal are
many copies of one picture, where the nearest is often a neighbour.

## Why fresh-profile and headless-shell numbers mislead
- **A fresh profile is a cold paint cache.** Every plate is painted in the page, and what the
  painting keeps (a light plate's grade wash) is there for the first zoom. A repeat visit takes the
  plates from the cache without it; the first close view then built it in one 57–124 ms call that no
  fresh-profile measurement saw (devlog 246, ADR 0398: with `--cold` the same build's worst frame was
  32 ms). Measure the warm visit.
- **Playwright's default headless shell renders with SwiftShader** (software GL): every frame of the
  zoom is a 50–75 ms long task, before and after any change, so it measures nothing here. The
  installed Chrome (`channel: 'chrome'`) in new headless mode renders with the Metal GPU like a
  window and reproduced the owner's freeze.
- The second zoom finds everything the first one built: compare the two, and suspect a cache when
  only the first is slow.
- Under load Chrome runs several frames' callbacks back to back with old timestamps: read
  `performance.now()`, not the callback's timestamp (devlog 239). Note the 1-minute load with each set
  and alternate before and after builds in one session.

## The page around the garden (`scripts/perf/ui.ts`)

```sh
npx vite build --sourcemap
npx vite preview --host 127.0.0.1 --port 4414 --strictPort &
npx tsx scripts/perf/ui.ts --dist dist --profiles <scratch dir>            # the numbers
npx tsx scripts/perf/ui.ts --dist dist --profiles <scratch dir> --trace    # who forces layout, the GPU
```

Drives the page with real mouse, wheel, touch and keyboard input at 1470 × 752 (`desktop`) and at
390 × 844 at DPR 3 with a 4× slower CPU (`phone`): scrolling, hover, every sheet, the calendar, a plant's card, a
session from the sheet to its tick, resizing. The garden has 15 plants, 35 days of history and two
schedules. Per interaction: the slowest input event to its next paint (Event Timing, 16 ms at least,
in steps of 8), the worst and p95 frame, long tasks, and the layouts, style passes, script and task
time of the page's main thread (garden included). The `idle` and `session tick` steps freeze the
garden, so what they show is the page's own.

- Every interaction is tried once and the browser restarted before measuring. The first time Chrome
  draws a filter, a mask or a blend it had not drawn before, its GPU process compiles a shader: a frame
  of 200 to 770 ms with no long task (`CrGpuMain … AddRecording` in the trace). `--cold` keeps that in.
- `mouse.wheel` arrives as a notched wheel, so these steps measure the eased scroll. A trackpad scrolls
  natively (ADR 0428) and is not measured here.
- `--trace` slows everything a little: take numbers without it.
