# 316 · Fingers on the garden

**Why.** The owner: "most of the garden is not visible on mobile [...] at the very least have a very well functioning zoom/drag mechanic".

**What.** ADR 0444.
- An upright phone rests on 1100 of 1600 units (600 before), zooms out to all of them and in as close as before. One constant: `REST_W`.
- One finger drags at rest too, with momentum, soft edges and a spring back; a pinch zooms and drags at once; double tap in and out; a held double tap zooms with one thumb.
- A plant takes a finger within 20 px at any zoom. *Choose a spot* shows all spots at once, and a tap means the nearest circle; two circles pressed quickly no longer begin.
- A phone paints the whole width at once (`margin` in `main.ts`). No strip, no edge at x = 1100.
- Two tests outside the camera changed with the wider view: the strip's width in `scene/system.test.ts`, a phone's crop in `plants/system.test.ts`.

**Measured.** MEASURED

**Left.**
- The painting past its edges (above, below, beside) needs the painting session: the ground's straight end, the mirrored sky's cut-outs, streaks at night, the coast's sky at the sides. With the
  cut-outs gone `SKY_ABOVE` can grow and the whole garden sit lower.
- `tall-screens.spec.ts` measures the middle 420 units only: at the oasis's side the palms are cut at the world's top.
- Not tried on a real iPhone. Safari's gesture events are stopped in code, not tested in Safari.
