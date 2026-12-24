# 277 · AJ2: The engawa, repainted

## What
Row AJ2 of `docs/research/art-refresh.md`, under ADR 0430. The house was glazes over glazes: the midday sky
ran down its wall, the meadow showed through the room, and the roof was slate with ruled lines. Now it is a
solid corner of a house with somebody living in it (docs/systems/scene.md › The engawa).
- `src/scene/paint-pavilion.ts` is new throughout, with its helpers in `pavilion-kit.ts`. `pavilionFrame`,
  the lantern, the eave line and the open bay are where they were.
- The sky plates are cut round the house (`pavilionSolids`, clipped in `paintSkyPlate`), in all four lights.
- Stars were also left as paper on the roof by the light plate: `SkyLayout.stars.behind` skips them.
- `light.ts` lights the panes the painter draws (`shojiPanes`), and the warmth round them stays on the wall
  instead of spilling into the open bay.

## Why this way
- The cut lies a hair inside the painted edge. The plate has 0.7 px per unit, so a cut on the edge itself
  showed a pale rim round the roof in close views; a trace of sky on dark bark does not show.
- Soft shades are many thin nested strips in one wet layer (`fall`, `spot`), not a glaze each: one drying pass.
- Posts are painted without a clip: a clip's coarse steps show on an upright edge.
- The helpers are a copy. The coast's `rock-kit.ts` would bring that garden's chunk to every page.

## Evidence
Pictures (scratch, `AJ2/before-*` and `after-*`): 1470×752 at DPR 2, whole and at zoom 2.2 and 3.6 on the roof,
wall and deck; noon, sunset, sunrise, night, rain; 0 and 15 plants; 390×844 at noon and night. Five rounds.

| | Before | After |
|---|---|---|
| `pavilion` step, median of 6 | 207 ms | 105 ms |
| Longest part of the step | 5.7–12.3 ms | 5.6–11.2 ms |
| All steps, median of 4 | 2.73 s | 2.75 s |
| Stored painting (PNG, 2940 px wide) | 9.33 MB | 9.42 MB |

One laptop, dev server, headless, other jobs running. The phone's overview does not reach the house: nothing
changes there.

## Left
- The boulder by the front post throws its midday shadow across the post's foot (the light plate paints ground
  shadows over whatever stands there). It did before too.
- The roof and deck lines do not share one vanishing point. The frame is fixed, so they stay.
- The house has more contrast than its neighbours until the trees, the pond and the boulders are repainted.
