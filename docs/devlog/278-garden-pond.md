# 278 · AJ3: The garden pond and its shore

## What
Repainted the Japanese garden's pond, reflections and shore (row AJ3 of `docs/research/art-refresh.md`). Same
outline, slots, camera and motion.
- **Water** (`src/scene/paint-pond.ts`): dark green under the far bank, sky-pale in the middle, the warm bed and its
  stones showing near the front. One wet layer instead of bands with lifted stripes.
- **Reflections**: boulders hang from their foot and pale with depth; trunks waver; crowns are loose level dabs.
  Trees are mirrored at 0.62 of their height, so both groups now reach the water.
- **Shore** (new `src/scene/paint-shore-garden.ts`, step `shore` after the path): the white rim is gone. A moss lip
  overhangs a dark line, ten low stones and sedge stand between the boulders, and a pebble beach lies where the path arrives.

## Decisions
- The coast's `rock-kit` is not imported: it would pull the coast into every visitor's page. The few helpers needed are copied.
- The pond reserve now clears exactly to `waterEdge`, which water and shore share.
- `rockOutline` stays in `paint-pond.ts` unchanged: the waterfall and the boulder sprites use it.

## Rounds
1. Reflections as stacked strokes looked like scan lines, trunks like beads. Now they are shapes hung from the shore.
2. Crowns as solid shapes looked like lily pads; then like duckweed. Now thin, pale, level dabs.
3. The moss was lime; the pebbles were dark crumbs. Both are lighter and greyer.
4. Contour lines showed in the depth washes. More and thinner washes.

## Measured
Dev server, headless, loaded laptop, 1470×752 DPR 2, before → after:
- Pond steps together (reserve, water, reflections, detail, shore), three paintings each: 154 to 193 ms → 261 to 272 ms.
  About +100 ms, or 4 % of the garden's 2.6 s. That is over 25 % for these steps on their own.
- Longest part of these steps: 14.5 to 19.6 ms → 16.8 to 22.3 ms. The first drying pass of the water is the long one.
- The stored painting (PNG): 5.82 MB → 6.05 MB (+4 %).

## Looked at
`before-*` and `after-*` (scratch, not kept): overview, front, far, left and right close views, sunset, night, rain, mist,
15 plants, 390×844 at noon and night. Koi stand out on the pale middle and over the bed; a deep one stays faint, as before.

## Left
- Boulder shadows still lie on the lip as grey ellipses: AJ4.
- The light stripes that drift over the water come from `water.ts` (shared), not touched.
- The two pale corners of bare paper left of the pond belong to the banks: AJ5.
