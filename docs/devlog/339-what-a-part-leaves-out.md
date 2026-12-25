# 339 · What a frame in part leaves out

**Why.** `partial-frames` failed by chance in its closer case (a dragonfly at 1.6×): 30 to 103 px off, too few pixels changed, or too few
frames in part. Every push was a coin toss. The question first: is something drawn wrong in the closer views (devlog 336), or not?

**What the pixels were.** The case repeated with every visiting creature, 716 frames drawn in part: the Japanese garden and the coast, desktop
(1 to 3×) and phone (1 to 2.3×), at half rate and at the faded page's third. Of each: the part frame, the same moment drawn whole, the parts' boxes, and
where every creature stood and how fast it was.
- 589 patches of pixels were off. **Every one lay on a creature the calm limit calls slow** (under 30 device px a second): none on a fast
  one, none inside a part, none where no creature stood. No sprite arrived between the two pictures.
- Mostly thin outlines, a creature up to half a device px behind: a strider and its rings 1–36 px, a koi up to 47, a butterfly under
  reduced motion 188, a heron 247 (406 at the faded page's rate).
- All under reduced motion, as the test runs: the creatures are slower there, the limit is the same. The 103 px of the old run left no
  picture; it lies within what these residents reach in a single frame.
- The coast's goats walk in four pictures of one size. A step swaps the picture and moves no corner, so the new pose may show one display
  frame late (550 px at most, 17 ms).

So **nothing was left out or misplaced**, and the closer views keep their parts. What is late is there at the next whole frame, 17 ms later (33 ms
at most while faded). The test let residents and visits roam beside the dragonfly, and a heron alone broke its 60 px. It also lost
half its steps to frames that were whole by turn, and the dragonfly hovered.

**Changed.** Only the test and a dev hook, `sprout.system(id)`.
- The same thirty plants, and one creature, alone, steered by the test over them: twelve looks, the same to the pixel every time.
- Each frame is judged by itself: more than 40 px changed, fewer than 5 % of them off. Measured: 0 off in every frame.
- Proved by breaking the renderer, undone after: one part left out in one frame reads 113 of 113 and 134 of 134 off; a box measured in the
  overview instead of the view fails eleven of the twelve looks at 1.6× (and passes at 1×, which is why the closer case stays).

**Repeats** of the closer case, at 20ed70a2: 40 of 40 with three workers and four busy loops beside them (load 16 to 20), 20 of 20 alone.

**Left for the painting session.** `fauna/look.ts` counts a changed picture as fast only for what flies (`wings`). Counting it for goats too
would show each step on time, for a part of its own four times a stride. Nobody will see the difference.
