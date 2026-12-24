# 288: Tall screens: no line where the painting ends, and a dark garden without its paper margin (X1)

AX1 of `docs/research/art-refresh.md`, and the wish of §2.2 in the UI revamp's plan. ADR 0432.

## What it was
Two lines, not one, in all four gardens on upright phones:
- **Below, hard:** the painting's last rows still carry pigment and stopped at the world's bottom edge, above *Start studying*. The
  sun's glaze stopped there too. It showed at every hour.
- **Above, faint:** the sky plates go on past the world's top, but the sun's glaze did not, nor did the thin wash of the Japanese
  garden's own sky. Strongest by day in sun weather.

`tests/e2e/tall-screens.spec.ts` measures the step in the picture across both edges, in levels of 255: at noon 7.8 to 8.8 above and 27 to 37
below before; at most 1.2 at any hour after.

## What was done
- `src/scene/run-on.ts`: the painting's last rows bleed on into paper; the sky is mirrored above its own top (a folded phone's
  screen, 344 × 882, sees past it when the garden fills the window); pictures that meet do so on whole device rows.
- `sunEnds` in `src/ambience/sprites.ts`: the sun's glaze past the world, painted once a tall view needs it.
- `edge: 'none'` for `addAmbience`: no ragged paper margin from sunset to sunrise. The default is as before. By day nothing needed
  the switch: the stage's dissolve is the UI's own CSS mask. `?dev&edge=none` shows it.

## Left
- Fading the stage's bottom and what lies over it on a full-window phone belongs to the UI revamp.
