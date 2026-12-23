# ADR 0427: What a running frame costs: bitmaps for sprites, one sheet for the fish, calm frames at half rate

- Status: accepted (work in progress: devlog 263)
- Date: 2026-12-23
- Amends: ADR 0391 and 0392 (creature sprites in pieces), 0184 and 0350 (the night edge), cost only

## Context
At rest the main thread was never the open garden's problem: a frame is about 1 ms of script. The
work was in Chrome's GPU process. With 40 plants at night it used most of a CPU core and the frames
came at 30 a second on a busy machine, against a process at rest without the wildlife (devlog 263).
Three things made it:

- **Creature sprites were canvases.** A small painted canvas lives in main memory, and every frame
  that blits it sends its pixels to the GPU again. The falls, the oasis and the coast had already met
  this and turn their water sprites into bitmaps; the creatures, the plants' shadow, the pond's
  shimmer and the weather's sprites never did.
- **Each koi (and iwana) composed itself in one shared scratch canvas**, cleared and drawn again for
  the next fish. Every reuse makes the browser copy the canvas and run a pass of its own: three koi
  cost more than everything else in the garden together.
- **Everything was drawn 60 times a second**, also when the fastest thing on the stage was a
  swaying leaf.

The other cost was single sprites: the cat's coat and the green lizard's body are 10–38 ms each, and a
sprite was the smallest piece (ADR 0391), so the first zoom kept a few 35–41 ms frames (devlog 239).

## Decision
- **`sealed(canvas)`** (`src/paint/seal.ts`) turns a finished canvas into an `ImageBitmap`, which stays on
  the GPU. Every sprite a frame blits goes through it. Where the browser cannot, the canvas is used as
  before.
- **The frame's sheet** (`ArtCache.openSheet` / `cell` / `closeSheet`): a creature that composes itself
  from parts first gets a cell on one canvas (`Creature.sheet`), all of them before any is laid down,
  so the canvas is drawn once and read from. Outside a frame (the studio's sheets, tests) `cell`
  composes on the spot.
- **Calm frames.** `System.calm()` says that nothing it draws moves fast or fades. While every
  system is calm and the camera rests, the renderer draws every other frame. The limits: a creature
  slower than 50 device px a second (one on the wing counts four times), so under two pixels between
  frames; no rain; no plant fading, blooming, wilting or being watered; no painting cross-fading, and no change (a new light, the store, the camera at rest somewhere
  new, a repainted background) waiting for the next frame. The
  waterfall and the oasis's falls are never calm: their water runs 100–150 units a second.
- **A sprite may pause inside its marks** (`paintSpriteParts`): the cat, the lizard, the owl, the dipper, the
  heron, the bunting, the rock thrush, the gull, the kajika, the yamasemi, the dove and the tortoise, and the
  oasis's and the waterfall's own shadows, are painted by generators over the engine's `parts`. Same marks, same order, same seeds.
- **The night edge is drawn in four bands** round its bare middle, by clipping, so the sampling and the
  pixels are the same and two thirds of two full-screen blends are saved.
- **The plant view composes only what can show** (`visiblePart`). A seed framed by growth is a picture of
  4320 × 3312 (57 MB) for a window a tenth of it; the cross-fade, and on a cancelled session the dried twin
  made per pixel for every frame of the wilt, worked on all of it and two such buffers stayed for good.
- The tab icon is painted on a CPU canvas (`willReadFrequently`): reading a GPU canvas back made the
  timer's tick wait for the garden's frame (85–96 ms).

### Rejected
- **30 frames a second always.** Wings, falling water and a glide show it.
- **Blending the light plate and the paper into one picture at rest.** One full-screen blend less by
  day, but off by one level where the two round, and one more thing to rebuild every few seconds.
- **Merging the plants' shadows into the ground.** They fall on the plants behind them.

## Consequences
- A new system that draws every frame should answer `calm()`, or the garden never rests at half rate.
- A scenery's motion that falls or runs sets `SceneryMotion.fast`.
- New per-frame sprites: seal them. New creatures made of parts: compose on the sheet, never on a
  canvas of their own that is redrawn every frame.
- The pictures are meant to be the same; no pinned hash is taken again.
