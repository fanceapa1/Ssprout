# ADR 0397: The coast's foot: pools above the dissolve, a shallow bottom margin, the middle terrace's ledge

- Status: accepted
- Date: 2026-12-08
- Builds on: ADRs 0384 (the wide window gives up the foreground), 0387 (the coast's margins), 0388
  (the platform's faces)
- Amends: ADR 0384's pool places (y 866–874 → 818–834)

## Context
The owner's window is 1470 × 694. Its stage shows the world from y 208 to 932 (the stage is 94 % of
the window), and the stage's bottom dissolve starts at y ≈ 823 (± about 24, the ragged line). ADR
0384's foreground rule kept slots in the first 30 % of the dissolve at 1470 × 750; at 694 the rock
pools (y 849–892) lay 25–70 % into it, as pale ovals. The painting's own bottom margin (the shared
field, 166 units deep) lifted the lowest wall's face (y 834–903) by up to 40 % on top of that, so the
wall turned to a pale outline. The middle terrace's back edge ran down to the left in one 200-unit
diagonal with a kerb, so between the top headland and the bastion nothing showed the drop.

## Decision
- **Pools**: each pool is a basin: its bowl (an ellipse) and two or three lobes that square its
  corners, each lobe inside the bowl's box (`Pool.lobes`, `pool-shapes.ts`). The painted water, the
  rims, the shelf's holes and wet rings follow the basin; `POOL_WATER` (the motion's clip, the
  octopus's and the crab's pools) stays the bowl's ellipse, which lies inside the basin, so the
  creatures' ellipse model still holds. The beach's back rises 10–25 units between x 90 and 600
  (`SHELF_TOP`), and the pools sit 30–40 higher (centres y 818–834), their lowest water within a
  fifth of the dissolve in every landscape window, 1470 × 694 included (`coast.test.ts`). Their slots
  move with them, toward one end of their pool so the crab keeps a free stretch of rim beside a
  water plant; four beach slots and `scrub-2` move a few units, so all stay on sand and clear of the
  swash.
- **Bottom margin**: the coast's margin field takes a bottom ramp 66 units deep (`COAST_BOTTOM`)
  instead of the shared 166, with the shared noise, sides and top. The lowest wall and its new
  footing (a course of foundation blocks and packed earth) are not lifted at all; the picture lets
  go below them, from y ≈ 925. The stage's own dissolve is the app's (ADR 0132) and unchanged.
- **The ledge**: the middle terrace's back edge steps out once (`LEDGE_FACE`): from its west corner
  (750, 660) a rim runs east to (812, 668), and a low face (22–32 units, under half the top
  headland's) drops to a foot over a sliver of water; the rim in front of it (the next back edge)
  hides its east end. It obeys ADR 0388: its foot runs down to the right, so this view sees it. No
  swell breaks on it (`FACE_FEET` keeps the two headlands), so the motion's cost is unchanged.

Rejected: moving the coast's focus down (the sky over the hill and the chapel's dome would go
under the corner buttons, ADR 0384); moving the pools higher still (the beach would be 15–25 units
deep and its slots would have no room); a fourth `PLATFORM_FACES` entry (its laps would add blits).

## Consequences
- In a 1470 × 694 window the lowest wall's lower half still lies in the stage's dissolve; it is
  painted whole, and fades only by the stage's edge.
- `BACK_EDGES` has four runs; the one in front of the ledge keeps only its narrow shade.
- The sea's shape changed (the ledge and its sliver), so water, rock, land, shore, daylight and the
  parts pins moved (devlog 240).
