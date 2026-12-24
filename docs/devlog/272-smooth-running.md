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

## 2. One small flyer no longer costs the whole stage
A frame between two whole ones now redraws only the parts round the fast creatures, up to four, every layer inside a
clip (ADR 0427, amended). Tried first with one butterfly to see whether it pays, then kept.

| 4 each; before is this branch after part 1 | garden, at rest | garden, one butterfly | coast, at rest | coast, one butterfly |
|---|---|---|---|---|
| GPU busy (whole machine), before | 45.5 % (44–47) | 44 % (42–47) | 40 % (23–41) | 39.5 % (38–41) |
| after | 37.5 % (36–40) | 33 % (33–35) | 33 % (28–33) | 33 % (31–35) |
| main thread, before | 11.7 % (11.1–12.6) | 11.7 % (9.4–13.4) | 11.9 % (8.6–12.4) | 11 % (9.9–12.6) |
| after | 11.3 % (11.2–12.3) | 10.3 % (8.7–12.6) | 11 % (8.6–12.3) | 11 % (9.5–12.5) |

All 60 frames a second come in both. The first version cost the main thread 2–3 points: a part ran the whole
stage's script again. Plants, the coast's sea and creatures that cannot touch the part are now left out.
The waterfall and the oasis gain nothing: their falls are never calm, so every frame is whole.
