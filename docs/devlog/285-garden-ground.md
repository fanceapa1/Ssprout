# 285 · AJ5: The garden's ground, path and stepping stones

## What
Row AJ5 of `docs/research/art-refresh.md`, under ADR 0430: the last old-looking part of the Japanese garden. The
lawn was lime lobes with hard top edges, equal grass ticks and flat brown ovals on bare paper.
- **A moss garden** (docs/systems/scene.md › Ground): low mounds from sunlit yellow-green to blue-green shade, short
  dabs of moss close up, wisps, seedlings and a few fallen maple leaves. New `src/scene/ground-forms.ts` (where the
  light falls) and `src/scene/paint-garden-ground.ts` (the painters). The pale bank corners left of the pond are gone.
- **The path**: worn earth, gravel in drifts, moss creeping in. Six cut stones with a near edge, a worn top and moss
  at the foot, inside the same ellipses as before.
- **Tufts**: background and foreground ones share one drawing, so plants stand among the same grass.
- **Shadows** (`src/ambience/cast.ts`): a boulder's or a shrub's shadow is its foot swept away from the sun. It starts
  under the stone at every hour and keeps off the water, the boulders in front and the engawa's post.

## Why this way
- **One light field, no bank shapes.** Every bank shape had an outline, which is what read as stage flats. Now washes,
  dabs and grass ask the same function how light a place is, so the modelling agrees at every zoom.
- **Calm at the slots.** Dabs lose over half their strength where a plant may stand, and nothing else grows there.
- **`rockShadow` returns a shape, not an ellipse.** The waterfall uses it too, so its boulders change with it. The old
  test that pinned the sunset's tilt to the bit went with the ellipse; the mirror test stays.
- The waterfall still paints `paintStones` and `paint-ground.ts`; the garden's own old painters are deleted.

## Rounds
Three offline previews and three in the app. Wrong on the way: blots like fish scales; mounds too faint to see; moss
round the stones like clover leaves; a ruled far bank; stones like bars of soap; shadows falling on the next boulder.
`close-view.spec.ts` then found a step of 2.8 levels down the left margin (limit 2.2, 1.7 before): the ground there was
loaded more than the old one, so the margin's front showed. It is thinner toward the sides now: 1.75.

## Cost
CPU ms on the overview at 1.84 px per unit, median of 4, old and new interleaved, alone on the machine:
- The six ground steps (banks, meadow, grass, path, tufts, stones) **645 → 616**; the whole garden 1607 → 1378. Much of
  that last gap is pauses that fall in other steps, so read it as "no slower".
- One long part of about 100 ms stays: the browser rasterising the page canvas. It fell in `water-detail` (114) and now
  falls in `path` (100). `grass` has one of 25 (26 before). Our own parts are 11 or less.
- Stored painting (PNG): 9.03 → 9.45 MB (+5 %).

## Looked at
`before-*` and `after-*` (scratch, not kept): overview and close views of the lawn, path, bank and house at noon; sunrise,
sunset, night, rain, mist; 0 and 15 plants; 390×844 at noon and night.

## Tests
`ground-forms.test.ts` (new), `cast.test.ts` (shadows start under the stone), hashes re-recorded in
`paint-slices.test.ts` and `cast-detail-parts.test.ts`. docs/TESTING.md AR5.

## Left
- The far trees' midday crown pools and the pool in front of the deck are still flat grey washes.
- Plants' own shadow blots are grey ovals beside the new boulder shadows.
- Shrubs have a painted foot shade and a cast shadow, which overlap at noon.
