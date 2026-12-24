# 287: The GPU goes, the garden stays (F1)

A crashed GPU process left the garden blank but for a few boulders, until a reload. ADR 0431.

## What was done
- What is kept is in main memory: the painting's copies, plates, paper, night edge, weather and creature sprites.
- What is composed on the GPU notes `gpuEpoch()` and is composed again after a loss (`src/paint/gpu-loss.ts`).
- The stage, the plant panel and the floating timer watch their canvas; the stage also looks at its paper when the page
  is shown again. Losses in a row are answered later and later.

## Seen in the installed Chrome
- Its GPU process crashed in 40 cases: each garden, at phone size and on desktop, at rest, with a session, close up, at
  night, and in a page frozen like a hidden tab. The garden was back in all of them, 0.9 to 2.3 s after the crash.
- Five crashes, 3 s apart: back each time, and the page's CPU never above 55 % after the first. Chrome quits itself at the sixth.
- Frames at rest, zooming and panning are as before in all four gardens. On the way they were not: the coast's caustics,
  a pattern made from a picture in main memory, took it to 15 frames a second.

## Left
- Headless Chrome never hides a tab: the "hidden" case was a frozen page that was told it was hidden.
- The floating timer was tried in the test harness's frame, not in its own window.
