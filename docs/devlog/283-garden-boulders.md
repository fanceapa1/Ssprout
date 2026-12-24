# 283 · AJ4: The garden's boulders

## What
Row AJ4 of `docs/research/art-refresh.md`, under ADR 0430. The eleven boulders round the pond were smooth eggs
with camouflage blotches on grey ellipses. Now they are set stones (docs/systems/scene.md › Boulders):
- `src/scene/boulder-forms.ts` (new) holds each stone's form as data and cuts it inside `rockOutline`;
  `src/scene/paint-boulder.ts` (new) paints it. `sprites.ts` keeps the tufts.
- Pale tops, faces darker away from the sun, splits, beds or sheeting joints, lichen, moss climbing from the foot.
- Granite and blue-green schist, mixed round the pond. Where a foot stands in the water it is dark and wet.
- The shade under a stone follows its ground line. The sprites hold no detached ellipse any more.

## Why this way
- **The outline stays.** Reflections and boxes read `rockOutline`, so the stone is cut from it: straight runs
  between corners on its curve, and blunt ends a little inside its points. Birds perch at the same height.
- **Forms by hand, not by seed.** Eleven stones in one view: seeded planes looked alike or fell in odd places.
- **Five wet layers a stone**, each with many marks, since drying is what costs.
- `GARDEN_ROCKS` was unused and is gone.

## Rounds
Ten in an offline preview of the same marks (not kept) and four in the app, the last two in AJ3's new shore, at noon,
sunset, night and in rain, with 0 and 15 plants, and at 390×844. What was wrong on the way: lens shapes with
pointed ends; a chalk line along every lip; moss dabs as large as leaves; pepper and tick marks on the granite; domes.

## Cost
CPU ms on the overview at 1.84 px per unit, median of 4, old and new interleaved, alone on the machine, both with
AJ1 to AJ3 in: the `sprites` step (boulders and foreground tufts) **217 → 178** (longest part 5 → 6), the whole
garden 1642 → 1597. The background painting is untouched; the boulders are held in the sprite atlas, whose boxes are the same
(their PNGs together 551 → 487 kB).

## Tests
`paint-boulder.test.ts` (new), `paint-slices.test.ts` (three hashes re-recorded), docs/TESTING.md AR4.

## Left
- **The midday shadow over the engawa's front post.** The boulder's own shade no longer reaches the post. What is
  still there is the light plate's pool (`rockShadow` in `src/ambience/cast.ts`), which is not this task's file:
  its ellipse for `rock-lobe` runs to about x 1335 and the post stands at 1322.
- The stepping stones are still flat ovals: the review gives them to AJ5 with the path they lie in.
