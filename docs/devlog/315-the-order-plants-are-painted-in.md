# 315 · The order plants are painted in

**Why.** Opened during a session, the new page goes to the growing plant and stays there. With 50 plants, 2 of the 14 plants in the view stood there
after a minute (Playwright's Chromium, which draws without a GPU). The zoom had dropped the queued sprites of exactly those plants, because their size changed, and asked for
them again behind every plant outside the view.

**What.** (ADR 0443)
- The growing plant sharp, the plants in the view small, then sharp, then the rest. Waiting seedlings take their turn with the others.
- At the opening plants are asked for from the growing plant outward and shown as they land, not after up to 8 s.
- Four sprite workers from 6 cores on.
- When the sprites in view filled the 96 MB budget, the growing plant's next steps were evicted, asked for and painted again without end
  (live too). They count as in use now.

**Numbers.** A returning visitor with 50 plants, a session running, seconds from navigation until 14 plants stand there (live: any 14, new: all 14 in view); 390 × 844 with a 4× slower CPU: 6 plants.

| | live | before | after |
|---|---|---|---|
| 1470 × 752, no GPU | 30.9 | over 60 | 26.1 |
| 1470 × 752, installed Chrome | 3.7 | 6.6 | 4.5 |
| 390 × 844, no GPU | 17 | over 45 (at 412 × 915) | 40.7 (5 of 6 at 28) |

Without a session (no GPU): all 50 at 34.7 s; live had 34 at 44 s.

**Left.**
- Without a GPU each wet layer of a sprite blocks for some 40 ms in the call after its work canvas is resized (`acquireWork`, src/paint): 85 % of a sprite's
  time. Thin-stemmed species take 7 to 20 s each, which is why a phone view full of susuki stays slower than live. Not resizing
  the pooled canvases would help every sprite, but it changes the paint version, so everyone's stored paintings would be painted again.
- The new page's plants start 3.5 s later than live on the slow phone (first script to first sprite), not looked into.

**Known limit.** On a phone size (390x844) with a 4x slower CPU and no GPU drawing, 50 plants and a session
running, every plant in view stands after 41 s, where the page before showed as many after 17 s. The plants there
are the slowest to paint. With GPU drawing both are equal (4 s and 8 s). The rest of the gap is in `src/paint`
(`acquireWork`); changing it repaints every stored garden, so it waits for the next change of the paint version.
