# 240 · GO8: The coast's foot: rock pools, the lowest wall, the ledge, raked beds

## What
The last of the owner's list for the coast's plantable ground ("it's unclear whether the plantable
area is a shore or a rocky platform … I prefer the rocky platform", "the entire floor/steps/walls in
the plantable area still look unfinished"), after devlogs 229 and 236: the bottom third of the
picture. Looked at in the owner's window (1470 × 694) in four rounds against a shot of `main`, then
at sunset and night, at 1440 × 900 and on a phone. Shots in the session scratchpad, `go8/go8-*.png`.
ADR 0397 records the decisions.

## The window's foot
At 1470 × 694 the stage shows y 208–932 (not 210–960: the stage is 94 % of the window), and its
bottom dissolve starts at y ≈ 823, ± 24 along its ragged line. The rock pools (y 849–892) lay a
quarter to two thirds into it; the beach's back, the lower terrace's front and the whole lowest
wall (y 834–903) are in it too. The painting's own bottom margin (166 units) lifted the same strip
by up to 40 % again, which is what turned the lowest wall into a pale outline.

## 1. The rock pools (`pool-shapes.ts`, `paint-shore.ts`, `paint-rocks.ts`, `paint-water.ts`)
- Each pool is a basin: its bowl and two or three lobes that square its corners, measured from its
  centre (`basinReach`). The water, the rim, the shelf's hole and its wet rings follow that outline,
  so none is an oval. Each lobe stays inside the bowl's box: the octopus and the crab read a pool as
  the ellipse of its region's bounds, and `POOL_WATER` stays the bowl's ellipse (inside the basin).
  A first try with deep lobes (kidney shapes) put the octopus's ellipse over the rock and left the
  crab no free rim beside a water plant (their tests, which this task may not edit, caught it).
- They sit 30–40 units higher (centres y 818–834, water down to y 845), in a shelf whose top
  (`SHELF_TOP`, the beach's back) rises 10–25 units between x 90 and 600. Their water reaches at most
  a fifth into the dissolve at 1470 × 694 and less in every other landscape window (test).
- The painting: a deeper far wall (a third of the bowl's depth) dark and wet at the waterline; the
  water deep blue-green in the middle, pale and warm over the near ledge, floor stones with their
  shade, weed tufts, broken streaks of sky; the rock round each pool wet and dark, a stronger lit lip
  on the near rim, stones the sea left round it. The shelf's slabs start at its new top, with
  shorter cracks and more pits; its opaque underlayer reaches its new top (without it the sea's
  wash showed through as a teal band).

## 2. The lowest wall and its footing (`margins.ts`, `paint-land.ts`)
- The coast's margin field takes its own bottom ramp, 66 units deep (`COAST_BOTTOM`), with the
  shared noise, sides and top: nothing lifts the lowest wall or its footing; the picture lets go
  from y ≈ 925.
- A footing under the lowest wall (`paintFooting`): large foundation blocks set along its foot,
  each a lit top over a face in light shade with a dark contact line, a gap at the flight; packed
  earth in front.
- In the owner's window the wall's lower half is still in the stage's own dissolve (ADR 0132, not
  the painting's); it is painted whole and fades only there. At 1440 × 900 it stands clear.

## 3. The ledge (`platform.ts`, `paint-platform.ts`, `layout.ts`)
The middle terrace's back edge ran down to the left in one 200-unit diagonal with only its kerb.
It now steps out once: from its west corner (750, 660) a rim runs east to (812, 668), and a low
bedded face (22–32 units, under half the top headland's) drops to a foot over a sliver of sea;
the rim in front of it (the next back edge) hides its east end and keeps only its narrow shade.
Painted with the headlands' painter (its own bedding, `LEDGE_FORM`); its water shade, reflection
and foam are clipped to the sliver (`LEDGE_WATER`). No laps on it: `FACE_FEET` are still the two
headlands', so the motion's cost is unchanged. `SHORE_EDGE` changed, so the sea's motion clips,
depth contours and the wildlife's water follow it; no scrub spot lies on the ledge.

## 4. The beds at the overview (`paint-land.ts`)
Furrows wider and darker along each bed's long axis, a lit ridge above each, the damp near half
darker, a weed tuft or two at a rim. At the overview they read as raked plots and stay quieter than
any plant.

## Slots and anchors moved
`pool-1` (230, 868) → (204, 820), `pool-2` (400, 876) → (370, 833), `pool-3` (566, 876) → (498,
834), with their pools, each toward one end so the crab has rim beside the plant; on the narrower
beach: `beach-2` (300, 814) → (310, 792), `beach-3` (450, 806) → (450, 804), `beach-4` (580, 830) →
(590, 832) (its swash and the beach's right end), `scrub-2` (80, 826) → (80, 818). Ids, counts,
habitats, sizes and sites kept. The wildlife's east beach spot spans x 370–540 (was 380–620). Four
beach-end stones by the flight moved up with the sand.

## Pins moved
`water.test.ts`, `rock.test.ts`, `land.test.ts`, `daylight.test.ts` (all four phases) and
`parts.test.ts` (the shore), and the coast's light-plate detail pins in `src/ambience/cast-detail-parts.test.ts` (the plate follows the shoreline). New tests: the pools' framing and the footing's margin
(`coast.test.ts`), the basins (`shore.test.ts`), the ledge (`rock.test.ts`).

## Paint cost
Dev server, 1470 × 694 at DPR 1, the overview with 15 plants, three paints each in fresh browser
contexts (no paint cache), `sceneStats().timings`; medians (total ms / longest part ms / parts):

| Step | Before (`b27ca87`) | After |
|---|---|---|
| `beach` | 57.3 / 5.5 / 165 | 51.7 / 4.4 / 159 |
| `pools` | 17.9 / 1.2 / 289 | 15.3 / 0.8 / 289 |
| `land` | 238.6 / 20.4 / 680 | 237.8 / 21.0 / 680 |
| `walls` | 304.0 / 7.6 / 689 | 306.7 / 7.1 / 744 |
| `beds` | 113.8 / 4.6 / 313 | 139.0 / 4.0 / 359 |
| `platform` | 29.1 / 5.3 / 720 | 31.8 / 6.4 / 996 |
| `shore-rocks` | 195.9 / 9.5 / 778 | 200.0 / 7.0 / 785 |
| `shore` | 58.3 / 4.8 / 480 | 57.6 / 4.6 / 513 |
| `margins` | 26.4 / 7.3 / 47 | 25.4 / 6.8 / 47 |

The touched steps: about 1041 → 1065 ms (+24). The beds' ridges and rim weeds cost most (+25); the
footing about +3, the ledge +3, the stones round the pools +4. The beach and the pools got cheaper
(−8: a narrower beach, smaller pools). No longest part grew past 7.1 ms; `land`'s 20 ms first part is
the earlier steps' raster settling (devlog 229).

## Studio
`coast-shore/pool` and `coast-water/pool` frame the new pools, `motion` its pools box,
`coast-rock/platform` names the ledge, and `coast-land/foot` is new (the wall on its footing).

## Tests
the coast's tests, the octopus's and the rock crab's, and `VITEST_WORKERS=1 npm test` after the last rebase;
e2e `sceneries` (13), `scene` (5), `fauna` (6) and `studio` (38) one at a time with one worker: all passed. The full unit suite: 3188 passed; the three server files failed only on a dependency missing from this worktree's copied `node_modules` and passed (45) once it was added.

## Left
- In a 1470 × 694 window the stage's dissolve still takes the lowest wall's foot and the pools'
  lower edge; only a different framing could clear them (ADR 0384 keeps the sky).
- The ledge is small at the overview (about 30 px); the kerb in front of it carries most of it.
- Out of scope and untouched: the cliff, the pine, the olive, the village, the sky, the sea's
  colours, plants and creatures.
