# 316 · Fingers on the garden

**Why.** The owner: "most of the garden is not visible on mobile [...] at the very least have a very well functioning zoom/drag mechanic".

**What.** ADR 0444.
- An upright phone rests on 1100 of 1600 units (600 before), zooms out to all of them and in as close as before. One constant: `REST_W`.
- One finger drags at rest too, with momentum, soft edges and a spring back; a pinch zooms and drags at once; double tap in and out; a held double tap zooms with one thumb.
- A plant takes a finger within 20 px at any zoom. *Choose a spot* shows all spots at once, and a tap means the nearest circle; two circles pressed quickly no longer begin.
- A phone paints the whole width at once (`margin` in `main.ts`). No strip, no edge at x = 1100.
- Two tests outside the camera changed with the wider view: the strip's width in `scene/system.test.ts`, a phone's crop in `plants/system.test.ts`.

**Measured.** Installed Chrome, 390 × 844 at DPR 3, CPU slowed 4 ×, 50 plants, the Japanese garden, 3 runs each, live build → this one (medians):
| | first visit | repeat visit |
|---|---|---|
| painted | 1926 → 1718 ms | 842 → 829 ms |
| longest task | 189 → 189 ms | 195 → 191 ms |
| peak memory while opening, renderer + GPU process | 1300 → 1151 MB | 1040 → 937 MB |
| the same with a pinch and three flicks | 1617 → 1489 MB | 1314 → 1287 MB |
| stored in the browser | 15.9 → 10.1 MB | 23.4 → 14.9 MB |
| sharp after a pinch to the closest view | 916 → 1130 ms | 292 → 308 ms |

Pinch and flick: 17 ms a frame, 95 % under 21 ms, no frame over 33 ms.

**After the review.**
- Off its resting view a phone drew every frame, also with everything calm; now every other one, as at rest (ADR 0427 amended).
- Tablets and phones on their side: pinched out past the limit the painting slid to the upper left; it shrinks about its middle.
- A card that closed during a fling made the view jump by up to 254 px. A lost `pointerup` made the next drag a pinch.
- A phone turned in a session keeps its closeness and frames the plant again.

**This release changes the paint version** (`viewport.ts`, `thumbnail.ts` and the four sceneries' `index.ts` are hashed): every
visitor's gardens are painted once more on the first visit after it.

**Left.**
- The painting past its edges (above, below, beside) needs the painting session: the ground's straight end, the mirrored sky's cut-outs, streaks at night, the coast's sky at the sides. With the
  cut-outs gone `SKY_ABOVE` can grow and the whole garden sit lower.
- `tall-screens.spec.ts` measures the middle 420 units only: at the oasis's side the palms are cut at the world's top.
- Not tried on a real iPhone. Safari's gesture events are stopped in code, not tested in Safari.
