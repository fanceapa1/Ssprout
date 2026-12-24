# 276 · AJ1: The Japanese garden's trees and shrubs

## What
The largest shapes of the first garden are painted again (`docs/research/art-refresh.md`, AJ1; rules in
ADR 0430). `src/scene/paint-trees.ts` is new inside; the layout, the pads and `foliageFor` are untouched.
- **Crowns**: thinned sprays of small leaves, dark at the heart and light on the sun's side, with sky and
  branch line between them, instead of see-through flakes. Maple leaves on the big tree, plain ones on the others.
- **Wood**: trunks with a lit and a shaded flank, broken grain, a knot, moss at the foot; limbs leave their parent
  along its grain and thin out; one bough a pad with a twig to each spray; roots on a soft mossy rise.
- **Shrubs**: clipped azalea domes, wider than tall, with a shaded foot and stems.

## Why/decisions
- **Opaque leaves.** Sprays and wood dry with `source-over`, so the hill, the grass and the trunk no longer show
  through a crown. The sky plate still multiplies over everything, so crown greens are mixed lighter and yellower
  than they should look; the first round without that read as dark pines.
- **One layer for many marks.** The old crown dried three washes a clump, 17 clumps on the big tree.
- **A slice test changed.** It asked for over 500 parts in the big tree, which counted those dryings. It now asks
  for over 100 and that no part does more than 15 % of the tree's calls or pixels.
- Nothing is imported from the coast: that would load the coast's chunk for every visitor.

## Rounds
Four rounds in the app and about ten in an offline preview of the same marks (not kept). What was wrong on the way:
polygon facets and umbrella-like tiers; a hard green disc under each tree; parallel twigs like stakes; black pepper
in the moss; a rim line round the shrubs.

## Cost
CPU ms per step on the overview at 1.84 px per unit, median of 5, old and new interleaved on a quiet machine:

| | before | after |
|---|---|---|
| the four trees | 308 (longest part 5) | 150 (5) |
| the four shrubs | 38 (4) | 20 (3) |
| the whole garden | 1792 | 1566 |
| the overview as PNG | 8.51 MB | 8.59 MB |

The review's 402 ms and 137 ms part for the big tree were one reading on a loaded machine; here it was 175 ms, now 84.
About 40 ms of the garden's gain shows in the pavilion's step, which nobody changed: a step also pays for canvas
calls queued before it.

## Tests
`paint-trees.test.ts` (new), `paint-slices.test.ts` (three hashes re-recorded), docs/TESTING.md 1.2a.

## Left / for others
- The far trees' reflections are still pale blobs from the pads (AJ3 owns the pond).
- The ground round the mossy rises is still the old lawn (AJ5).
- The shrub at (1548, 694) is mostly under the paper margin, as before; it shows a little more now.
