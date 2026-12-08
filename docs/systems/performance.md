# Performance: measuring the garden

How to measure what a person feels on the owner's laptop. The cost budgets themselves live with
their systems (the sharpening budget: docs/systems/ambience.md, ADR 0396; plates: daylight.md).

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
