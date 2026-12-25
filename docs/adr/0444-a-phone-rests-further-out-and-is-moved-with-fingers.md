# ADR 0444: A phone rests further out and is moved with fingers

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0123 (600 units on a phone), 0160 and 0162 (limits, zoom 1 as the floor), 0164 (touch gestures), 0168 and 0432 (how far below the world)

## Context
"Most of the garden is not visible on mobile [...] at the very least have a very well functioning zoom/drag mechanic"
(the owner, 2026-12-25). An upright phone showed 600 of 1600 units, could not zoom out and could not be dragged at rest.

## Decision
- **The resting view is one constant**, `REST_W` = 1100 units (600 to 1600). It stays zoom 1 and the overview. The painting stands halfway
  between the top bar and the timer (`phoneTop`), with at most `SKY_ABOVE` = 600 units of sky: beyond, the mirrored sky shows cut-outs.
- **A phone may zoom out to all 1600 units** (`minZoomOf`), and in as close as before. Closeness is measured from the cover view
  (`coverZoom`), so framings, *Choose a spot* and the closest view are the same whatever `REST_W` is.
- **A phone reaches both sides at every zoom.** Up and down it stays placed until the painting is larger than the screen.
- **Fingers** have their own model (`src/render/hand.ts`): 1:1, a pinch zooms and drags in one step, iOS's slowing down (time constant 0.5 s) and
  resistance (0.55), a critically damped spring back. The mouse, the wheel and the keys are untouched.
- **A finger's target is 40 px at any zoom.** A tap beside a small plant waits 320 ms, as it may be the first of a double tap on the ground.
- **A phone paints the whole width at once**, so a drag never meets an unpainted side.
- **Choosing a spot shows all of the plant's spots at once**, and a tap means the nearest circle.

### Rejected
- **The whole garden at rest.** 244 px of painting over 200 px of bare paper on a 390 × 844 phone, with plants a few px high. One pinch away.
- **Zoom 1 = the whole garden, the rest a pose above it.** Every use of "overview" (caches, breaks, *Whole garden*) would need two meanings.
- **A gesture library.** The camera already has the maths; the model is one small file.

## Consequences
- The overview is painted at 0.7 px per unit on a phone (1.3 before) and is softer while a pinch goes in, until the detail lands.
- What the painting does past its edges shows more often: above, below, and beside it during a pull.
- Upright tablets keep their view and limits, with the new touch model.
