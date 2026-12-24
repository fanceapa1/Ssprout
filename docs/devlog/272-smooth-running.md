# 272 · P4: The open garden, smoother

What devlog 263 left: the waterfall's zoom, the full redraws for one small flyer, and half rate that nobody had
judged. Readings: the installed Chrome, headless, 1470 × 752 at DPR 2, warm visits with 40 plants at 14:00,
the builds in turn; medians, with the lowest and highest in brackets.

## 1. The waterfall's zoom
**P2 had not made it worse.** Six zooms a build: 5.5 frames over 33 ms before P2 (2–8), 4 after (0–4); the worst
frame 42 ms in both (36–53 and 32–53). The one run each in devlog 263 was chance.

**The iwana was not the cause.** Sliced, it changed nothing: still four pieces of 40 ms a zoom. The queue's timing
(`art().slow`) named them: the house martin's wings, two sprites of 37–40 ms for each of two birds. That timing also
missed every set made in one go; it covers them now, and showed the koi, the frog, the dragonfly, the butterflies
and the dolphin at 14–26 ms on a loaded machine.

Now painted in small pieces, same marks, same order, same seeds: the martin and its cups, the iwana and yamame,
the koi, both butterflies, the dragonfly, the frog, the dolphin, the legs of both crabs and the sawagani's shell.
Pins for the sets that had none were taken from the painters before the change, and hold.

| zoom in at the waterfall, 6 each | before (P2) | after |
|---|---|---|
| frames over 33 ms | 4 (4–7) | 0 (0–1) |
| frames over 20 ms | 10.5 (5–30) | 1.5 (0–10) |
| worst frame, ms | 51 (41–72) | 21 (20–35) |

Left: pieces of 8–14 ms in the damselfly, the dipper, the wagtail and the bunting. No frame passes 33 ms for them.
