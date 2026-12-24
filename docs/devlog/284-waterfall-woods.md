# 284 · AW2: The waterfall's woods, leaning trees and ferns

## What
The green along the waterfall's cliff is painted again (`docs/research/art-refresh.md`, AW2; rules in ADR 0430).
The three painters moved from `paint-veg.ts` to the new `waterfall/paint-woods.ts`; layout and slots are untouched.
- **Crown woods**: fir, cedar and broadleaves in stands with gaps, a hazed row behind, trunks and forked limbs you
  can see, roots down the rock, turf and low shrubs over the lip.
- **Leaning trees**: a pine with needle tufts and a maple with light through it, on trunks with a lit and a shaded
  side, each spray on its own limb.
- **Ferns**: sword ferns of uneven size, fronds that arch over and taper at both ends, a light and a dark half.

## Why/decisions
- **Opaque leaves**, as in the Japanese garden's trees (276). The few helpers are copied: `paint-trees.ts` keeps
  them private, and nothing is imported from the coast.
- **Two sets of leaf tones.** The sky plate multiplies over what stands above the skyline only. The old woods used
  one set, which drew the skyline as a dark line through every crown.
- **The trees are a fixed list**, no longer drawn at random: the stands and the low places over the three crown
  slots are chosen.
- Moss at the ledges' ends is gone from this step: the ledges paint their own since AW1.

## Rounds
Five in an offline preview over AW1's cliff, then two in the app: the second made the greens quieter and the
ferns smaller, so the plants stay the brightest. Wrong on the way: a hedge of one thickness along the lip; ferns like dark palms; Christmas-tree firs; roots all the same wishbone; a zigzag shade under the lip;
pine pads as flat plates.

## Cost
CPU ms on the overview at 1.84 px per unit, median of 4, old and new interleaved on a quiet machine, both over
the new cliff:

| | before | after |
|---|---|---|
| crown woods | 262 (longest part 7) | 88 (6) |
| leaning trees | 33 (1) | 10 (1) |
| ferns | 23 | 17 (1) |
| the whole garden | 2137 | 1887 |
| the overview as PNG | 8.32 MB | 8.40 MB |

About 40 ms of the garden's gain shows in the stepping stones' step, which nobody changed: a step also pays for
canvas calls queued before it. Measured before the paint workers (P1) merged, and not repeated after.

## Tests
`paint-woods.test.ts` (new); `veg.test.ts` pins re-recorded; docs/TESTING.md AW2.1. On `main` with the paint
workers: full unit suite, and e2e `prepaint`, `fauna-waterfall`, `lazy-painters`, `paint-workers` (the workers
paint the woods pixel for pixel like the main thread). Looked at again there: noon, sunset, night, close, 15 plants.

## Left / for others
- At sunset the crowns turn copper under the sky plate while the turf under the skyline stays green. It was so
  before; only a plate that follows the woods would change it.
- The rock's top 4 units show the sky's tint where no turf covers them (the plate hangs 4 units under the skyline).
- The stepped edge at the cliff's top left is the distance task's (AW3).
