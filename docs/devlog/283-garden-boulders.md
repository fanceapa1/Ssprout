# 283 · AJ4: The garden's boulders

## What
Row AJ4 of `docs/research/art-refresh.md`, under ADR 0430. The eleven boulders round the pond were smooth eggs
with camouflage blotches on grey ellipses. Now they are set stones (docs/systems/scene.md › Boulders):
- `src/scene/boulder-forms.ts` (new) holds each stone's form as data and cuts it inside `rockOutline`;
  `src/scene/paint-boulder.ts` (new) paints it. `sprites.ts` keeps the tufts.
- Pale tops, faces darker away from the sun, splits, beds or sheeting joints, lichen, moss climbing from the foot.
- Granite and blue-green schist, mixed round the pond. Where a foot stands in the water it is dark and wet.
- The shade under a stone follows its ground line. Nothing is a detached ellipse any more.

## Why this way
- **The outline stays.** Reflections and boxes read `rockOutline`, so the stone is cut from it: straight runs
  between corners on its curve, and blunt ends a little inside its points. Birds perch at the same height.
- **Forms by hand, not by seed.** Eleven stones in one view: seeded planes looked alike or fell in odd places.
- **Five wet layers a stone**, each with many marks, since drying is what costs.
- `GARDEN_ROCKS` was unused and is gone.

## Rounds
Six in an offline preview of the same marks (not kept) and two in the app. What was wrong on the way: lens shapes with
pointed ends; a chalk line along every lip; moss dabs as large as leaves; pepper and tick marks on the granite; domes.

@@COST@@

## Left
- **The midday shadow over the engawa's front post.** The boulder's own shade no longer reaches the post. What is
  still there is the light plate's pool (`rockShadow` in `src/ambience/cast.ts`), which is not this task's file:
  its ellipse for `rock-lobe` runs to about x 1335 and the post stands at 1322.
- The stepping stones are still flat ovals: the review gives them to AJ5 with the path they lie in.
