# ADR 0426: The big paintings paint in workers; a first visit shows a draft first

- Status: accepted
- Date: 2026-12-23
- Amended: 2026-12-24 (devlog 286): paintings are painted in main memory and checked before they are stored
- Amends: ADR 0227 and 0251 (what the paint version hashes), 0228 (the scene's paint cache), 0232 (boot order), 0236 (daylight plates), 0337 and 0339 (a switch's light, the pre-paint), 0341 (lazy painters), 0396 (the scene's share of a frame)

## Context
Opening a garden painted everything on the main thread: the landscape in 20 ms slices (2.7 s of
painting stretched over 4–5 s), each slice handing over with a timer, then the sky plates inside the
first garden frame, then the light plate, then the paper. Nothing of the garden showed until the whole
painting was done. Two things made it much worse for a person than in the measurements (devlog 262):

- **Timers.** Chrome wakes the timers of a tab that is not showing (behind another tab, a covered or
  minimised window) once a second, and gives it no frames. Every slice of the painting and every boot
  stage then waited for the next second. The measuring browser had that throttling switched off.
- **The wrong garden.** `?scenery=<id>` only makes a garden available. The scripts that thought they
  measured the coast had the Japanese garden on view.

## Decision
- **Paint workers** (`src/scene/paint-workers.ts`, `paint-worker.ts`, `paint-jobs.ts`): up to three
  module workers, started when a job finds none free, back to one after 15 quiet seconds. A job is plain
  data (`scene`, `sky`, `light`, `paper`) naming a registered scenery; the worker loads that garden's
  painters and runs the same calls the main thread would, then transfers the pictures as bitmaps and
  sends the paint cache's PNGs after them (`PaintCache.putBlob`). The main thread neither paints, reads
  back nor encodes. Jobs have an urgency (`first`, `view`, `ahead`) and can be cancelled.
- **The main thread stays the fallback.** No OffscreenCanvas in workers, a worker that dies, a job
  that fails, a scenery the registry does not know (the studio's own scenes) and unit tests paint as
  before (`paintWorkers()` is null until `main.ts` starts them; `?dev&nopaintworkers` turns them off).
- **A first look.** When the cache's index does not hold the landscape, the scene also asks for a
  *draft*: the same painting at 0.4 of the scale and draft quality. It shows as soon as it and the
  hour's sky are there; the painting cross-fades in over it. `SystemContext.drawable()` lets a system be
  drawn while its `init` is still under way, so `ready()` keeps meaning "painted".
- **The boot follows the first look** (`SceneSystem.whenShown()`): plants, wildlife, ambience and the
  light no longer wait for the finished painting or for the moving water's sprites.
- **No timers between slices.** `nextTask()` (`src/paint/task.ts`) hands over with a message, which a
  hidden tab runs at once; the boot's waits skip the frame when the tab is hidden.
- **The paint version hashes what the cached pictures are painted by**, not whole folders: the import
  closure of the paint jobs, the scene's painter, the thumbnails and the cache's format (127 files
  instead of 215). `core`, `render`, `plants`, `fauna` and `ambience` were hashed whole, so a change
  to the saved state or a creature's behaviour made every visitor's next visit a first visit: 40 of the
  merges since 20 November did, 22 with the new rule.
- The camera's detail painting and the pre-paint of the other gardens use the workers too.

### Amended 2026-12-24: painted in main memory
On an Android phone the waterfall had no sky and a flat cliff. Leaving out every `drawImage` with
`multiply` under a clip gives the phone's picture down to its faint strokes; leaving out every clipped
draw, or the big layers, does not. All clipped washes were laid on GPU canvases, on either thread, so the
phone's GPU is the likely cause and the workers are not (not yet confirmed on the phone).
- **`createPainter` paints on a canvas in main memory** (`PAINTED_ON`: `willReadFrequently`): the wet layers
  already were. The browser's own rasteriser paints, the same on every device.
- What is drawn from it afterwards is a GPU copy or a bitmap, laid without a clip.
- Left on the GPU: the coast's moving swell is multiplied under the sea's outline on the stage itself. Where
  the fault exists, only that faint moving shade is missing: in two still frames at phone size 0.03 % of the
  pixels differ without it, by 12 of 255 at most. Cutting it out on a sheet of its own would cost every frame.

### Amended 2026-12-24: checked before it is stored
Nothing looked at a picture before it was stored, so a bad one came back on every visit.
- **Only what is certain counts** (`src/paint/sound.ts`). Before a landscape or a plate is painted, a wash is laid with
  `multiply` under a clip over that very canvas, read back and cleared: the fault of the phone, where it would
  strike. Afterwards the canvas is lost or not, and an overview is wholly bare or not (a close view may show only sky, a plate).
- **A picture with a fault is never stored.** A worker's is thrown away and the page paints it. The page's own shows
  at its full size when the canvas drops clipped washes, as some of a garden is better than less of it. Only a landscape
  that cannot be had, or shows nothing, is painted again at half the scale. The page remembers: that size is not tried
  again after a resize, nor a worker that was wrong once.
- `?dev&paintinfo` puts a readout over the garden, with a clipped wash tried on that device's own GPU.

### Rejected
- **Judging a painting by its washes** (was each to be seen where it was laid?). A wash may leave no trace for good
  reasons: off the crop, under later paint, very pale. In close views it accused a sound oasis and a sound waterfall.
- **Letting a GPU paint once it passes a trial.** Main memory turned out as fast (within 5 %, devlog 286), so a
  trial could only bring the fault back.
- **Splitting one landscape between workers.** Marks and blurs cross any seam, and the marks are
  multiplied onto what is under them: neither strips nor layers give the same pixels.
- **Shipping a small picture of each garden in the build.** The fastest first look, but a second copy
  of the art to keep in step with the painters. The draft comes from the painters themselves.

## Consequences
- The finished picture is the same pixels (`tests/e2e/paint-workers.spec.ts`). No pin changed.
- A painter must not touch the DOM (none does): it may run in a worker.
- On a first visit the painting's chunk of a garden loads in a worker, not in the page.
