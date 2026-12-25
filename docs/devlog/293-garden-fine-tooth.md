# 293 · PV1: The Japanese garden, close up

## What
People can zoom and pan everywhere now, so the first garden was gone over view by view (zoom 1, 1.5, 2.5 and 3; 1470×752
and 390×844; noon, sunset, night, rain; 0 and 15 plants; creatures) and the faults fixed, worst first.
- **Borrowed scenery** (AJ6 of `docs/research/art-refresh.md`): two flat bands became three ridges, mist, a wood with
  cedars and a temple roof. New `src/scene/paint-hills.ts` (docs/systems/scene.md › Borrowed scenery).
- **The sky stops at the ridge.** Its plate hung 40 units below it, as a cream band at noon, scallops at sunset and a
  dark smudge at night, and trunks changed colour where it ended. Hills, trunks and house are left out of it now; no
  star hangs on a crown; the setting sun has a smooth edge (all gardens).
- **Smooth edges**: boulders, stepping stones and the pond were staircases close up (below).
- **Pond**: reflections were dark rectangles and a ghost of a whole tree; they pale and narrow with depth. Grass and moss
  stand before the near waterline, which was a ruled brown line.
- **Shrubs**: a trunk showed through one; the one by the house was a ghost under the paper margin with a full shadow.
- **The waterfall** shares the boulder and stepping-stone painters, so its stones have smooth edges too (pins recorded again).
  Its reflections keep the old washes (`mirrorInto` without `soft`).
- **Plants' shadows** (all gardens): grey ovals with a hard rim are soft now.

## The staircase
On an `OffscreenCanvas` Chromium clips without antialiasing: a slanted edge has 2 alpha levels under `clip()`, 48 as a fill.
Everything painted under a clip has a stepped outline, in every garden. `cutTo` (`pavilion-kit.ts`) paints over the edge
and cuts the layer once. Done for this garden's large shapes only.

## Cost
Counted on the recording canvas (calls and pixels, not time: the laptop was too busy to time anything). Overview at 1.5 px
per unit: calls 1.452 → 1.462 M, dried pixels 25.7 → 26.1 M (+1 %). `hills` costs the same as before with a longest part under
half the old one (230 → 98 kpx). A close view on the hills: +1 % calls, the same pixels. The stored PNG was not measured.

## Looked at
`before/` and `after/` pictures of 17 views (scratch, not kept).

## Tests
`paint-hills.test.ts` (new); hashes in `paint-slices.test.ts` recorded again. docs/TESTING.md AR6.1.

## Left
- Still under a clip: the shore's edge stones, the engawa's wall, birds, heron, koi and other creatures, the other gardens.
- The moon's path on the pond is a stack of equal pale ovals (`ambience/cast.ts › waterPath`), and stars are soft bulbs close up.
- Shrubs have a painted foot shade and a cast shadow that overlap at noon (`ambience/cast.ts`).
- In rain at noon the sky stays bright blue and shadows stay sunny.
- Balloon flower and cosmos petals are see-through; grass tufts are one shape in three sizes.
- A bird's feet stand a unit or two above a boulder's crown.
- The garden's card picture (`thumb.webp`) shows the old hills until it is taken again.
