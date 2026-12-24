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

## 3. What moves at half rate
P2 judged a creature by its anchor. Measured picture by picture (`scripts/perf/motion.ts`: the page's frames pumped by
hand, 60 a second), overview, DPR 2. Device px between two drawn frames; at the full rate it is half of that.

| at half rate before | largest step | now |
|---|---|---|
| koi: fins and tail / body | 4–8 / 0.8 | full rate while they beat |
| cat: legs, head, tail | 8–9 | full rate |
| frog leaping; bird, bee, butterfly, dragonfly setting off | 10–50 | full rate from the second frame |
| strider's stroke | 4–6 | full rate |
| dolphins | 2–16 | full rate |
| rock crab: claw | 2–4 | full rate; a slow pick stays at half, 1.3 (95th percentile) |
| cicada, 4 px wide | 1.3 | full rate, or under 0.7 |
| water: reflections, mist, shimmer, rings | 0.6–1 | half rate |
| coast: rings, foam, swell crests | 1.1 (crests: 0.6 at the 95th percentile) | half rate |
| plants in the wind | 0.2 | half rate |
| light and glints | do not move, they fade | half rate |
| boat | under 0.3 | half rate |
| falling water (waterfall, oasis) | – | full rate, as before |
| everything in a closer view (2.5×) | 2–20 | full rate |

The clouds are painted into the sky and do not move. The line is about one device px, half a CSS px: a step the eye
cannot tell from no step at a normal distance.

Looked at: seven display frames in a row, close up, before and after. Before, the koi stood still in every second one
(changed pixels: 56, 0, 59, 0, 67, 0); the cat walking now moves in each (1215–1267). No seam and no trace round a part. Nobody has
watched it live yet: headless Chrome was pumped by hand.

The first frame of a leap still comes 17 ms late: that something is about to move is not known before it does.

## Left
- The waterfall and the oasis draw every frame whole. Their falls could be a part too.
- A quiet garden with a koi or a crab in view now draws 60 frames where P2 drew 30: smoother, for about 5 points of GPU (23 to 28 % on a quiet coast, one run each).

## Tests
Unit: `fauna/look`, `render/renderer` › calm frames, `plants/shadow` › the reach, `fauna/creatures/pieces-sets` (9 new pins).
E2e: `partial-frames` (new): a swallow over the plants, each frame drawn in part against the same moment drawn whole: 0–14 px off of
about 2900 changed; with parts half as wide, on purpose, 430. A creature's old place left out does not show there (it lies
in the picture's bare margin); the unit test catches that one. `camera` › cost at rest compared a close view with an
average that now held partial frames: it measures in the rain, where every frame is whole.
