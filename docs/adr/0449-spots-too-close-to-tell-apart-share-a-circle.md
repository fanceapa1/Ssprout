# ADR 0449: Spots too close to tell apart share a circle

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0444 (all of a plant's spots at once on a phone)

## Context
With all of a plant's spots in one view, a phone of 390 px had neighbours 8 to 19 px apart: in the Japanese garden 695 of 950
plant-and-spot pairs stood under 36 px from the next, and 295 under 24 px. A tap meant the nearest circle, but nobody can aim at that.

## Decision
- With a finger no two targets are closer than 36 px, at any zoom but the closest, where every spot stands alone (at least 29 px, on a small phone on its side). The step opens as far out as keeps them 44 px apart, and no closer than 0.8 px per world unit.
- Spots that are closer share one circle with their number. It opens and never chooses.
- Spots out of view have a mark on the painting's edge, which brings them in.
- With a mouse every spot keeps its own circle. One out of view is not shown, but Tab reaches it and brings it in.

### Rejected
- **Always close enough for every pair.** The nearest two are 32 units apart: the view would show 270 of 1600 units.
- **A list of spots in words.** The painting is the map; "in the meadow" names twenty spots.
- **Moving circles apart from their spots.** A circle would no longer say where the plant goes.

## Consequences
- A spot may take two presses more. Circles merge and part while a pinch goes on.
- Specs on a phone choose a spot with `pickSpot`.
