# ADR 0427: What a running frame costs: bitmaps for sprites, one sheet for the fish, calm frames at half rate

- Status: accepted
- Date: 2026-12-23
- Amended: 2026-12-24 (devlog 272): what counts as calm, and frames drawn in part; 2026-12-25 (devlog 316): a phone moved off its resting view; 2026-12-25 (devlog 336): focus, and the faded page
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
  system is calm and the camera rests, the renderer draws every other frame. The limits (creatures:
  see the amendment); no rain; no plant fading, blooming, wilting or being watered; no painting cross-fading, and no change (a new light, the store, the camera at rest somewhere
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

### Amended 2026-12-24
Measured, draw by draw (`scripts/perf/motion.ts`), the first rule let too much through: it knew a creature
by its anchor only. At half rate a koi's fins stepped 4–8 device px between drawn frames, the cat's legs 8,
a crab's claw 2–4, a leaping frog 36, and a closer view multiplied everything by its zoom.
- **At half rate nothing sharp steps more than one device px.** A creature's pace is that of the corner of
  its pictures that moves fastest (`src/fauna/look.ts`), under 30 device px a second; a quick fade and wings
  in the air are never calm. What is left at half rate at the overview steps about a pixel at most: the plants' sway,
  reflections, mist, motes, the pond's shimmer, the coast's swell, foam and boat.
- **Only a view no closer than the overview rests at half rate.** A closer one gets every frame. (Until 2026-12-25 only the
  overview itself did; since ADR 0444 a phone is dragged and pinched out, and drew twice as many frames from then on.) Frames in part stay at the overview.
- **A frame may be drawn in part** (`System.patch`, `FrameInfo.area`). Between two whole frames only the parts
  round the fast creatures are composited again, every layer inside a clip, the rest of the stage as the last whole
  frame had it. More than four parts, or a quarter of the stage: the whole stage.

### Amended 2026-12-25 (devlog 336)
In focus the camera frames the plant closer than the overview, so the rule above drew every frame, whole, for the whole session.
- **Closeness is measured in CSS px a world unit, not against the overview**: half rate up to `CALM_SCALE` = 2.3. A phone in focus
  (1.0–1.9) is about as close as a desktop overview (0.75–1). The creatures already judge themselves in the view's px.
- **Parts work in every view**, and one outside it costs nothing.
- **While the controls are faded, every third frame** (`EASED_FRAME_MS`), up to `EASED_SCALE` = 1.9. Soft things then step about one CSS px at most.
- A view that reaches past the overview is calm only when no creature stands out there (`restless`): the fauna does not judge those.

### Rejected
- **Falling water at half rate while the page is faded.** 100–150 units a second is 3–5 CSS px a step in focus.
- **A layer of its own for the flyers** (a second canvas over the stage). The light plate and the paper multiply
  what is under them, and plants stand in front of birds: over the finished picture they would look pasted on.
- **One clip of several rects.** It is a mask, and each layer is then blended over their whole bounding box.
- **30 frames a second always.** Wings, falling water and a glide show it.
- **Blending the light plate and the paper into one picture at rest.** One full-screen blend less by
  day, but off by one level where the two round, and one more thing to rebuild every few seconds.
- **Merging the plants' shadows into the ground.** They fall on the plants behind them.

## Consequences
- A new system that draws every frame should answer `calm()`, or the garden never rests at half rate.
- A creature's `draw` uses only images, transforms and clips, or its reach is unknown and the whole stage is drawn.
- A system whose draw is costly should leave out what `FrameInfo.area` cannot show: a part has a full pass's script cost otherwise.
- A scenery's motion that falls or runs sets `SceneryMotion.fast`.
- New per-frame sprites: seal them. New creatures made of parts: compose on the sheet, never on a
  canvas of their own that is redrawn every frame.
- No pinned hash changed.
