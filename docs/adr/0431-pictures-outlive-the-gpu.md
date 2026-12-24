# ADR 0431: Pictures outlive the GPU

- Status: accepted
- Date: 2026-12-24
- Amends: ADR 0228 and 0427 (what a finished picture is kept in), 0207 and 0163 (composed plates)

## Context
When a browser loses its GPU process, every canvas on the GPU comes back blank. On Android that can happen
to a page in the background. The garden was then a sheet of paper with a few boulders until a reload:
the layer caches, the painting's copy, the sky and light composites, the paper and the masks were each drawn
once and never looked at again (devlog 287).

## Decision
- **What is kept is in main memory.** Paintings, plates, the paper, sprites and the page's still pictures are
  painted on canvases there (`PAINTED_ON`), and what a frame blits is a bitmap made from one (`sealed`). Both
  survive; the browser uploads them again.
- **What is composed on the GPU notes its epoch** (`gpuEpoch()`, `src/paint/gpu-loss.ts`): layer caches, the sky and
  light composites, the light at device resolution, rim masks, reflections, growth cross-fades, the creatures'
  sheet. When the epoch has moved on, its owner composes again at the next use, on a new canvas. At rest this is
  one comparison of numbers.
- **`watchGpu` moves the epoch**: when the stage's context is restored, and when the page is shown again and
  the middle of the paper cache is clear, for a browser that says nothing. The plant panel and the floating timer
  watch their own canvas.
- **A GPU that keeps failing is let be.** Two losses within a minute are answered at once, then after 1, 2, 4… up to 30
  seconds; losses meanwhile are answered together.

### Rejected
- **Listening on every canvas.** Their events come in no order: one cache was drawn from another still blank.
- **Reloading the page.** It loses an open sheet, and starts again the work that may have cost the GPU.
- **Painting again.** Nothing painted is lost, so nothing needs it; a painting under way goes on.

## Consequences
- A new picture that is drawn once and kept: `PAINTED_ON`, then `sealed`. A new composition that is kept
  between frames: compare the epoch. A `createPattern` needs a copy on the GPU: from a picture in main memory the
  coast's caustics took every frame from 17 to 66 ms. `tests/e2e/gpu-loss.spec.ts` fails for a bitmap made from a GPU canvas and
  for a garden that does not come back.
- The paint version changes, so every visitor paints once more.
