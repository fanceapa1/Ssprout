# 298 · AO2, AO3: The oasis's water and its palms

## What
Rows AO2 and AO3 of `docs/research/art-refresh.md`, under ADR 0430. Same composition, slots, perches and creature places.
- **Basin** (`paint-basin.ts`): a tank of mud brick under worn lime instead of a block with ruled joints. The water has a
  depth: silt and the steps going down, the bluff, two towers and the nearest palms lying on it, level light over it.
- **Corner** (`paintHeap`): the brown blot is a heap of fallen earth and bricks, with the perch stones in it.
- **Channels** (`paint-seguia.ts`): clay banks that swell and crumble, lining stones, silt, rushes; the falls part into strands.
- **Oued** (`paint-oued.ts`): clear water over gravel, a deep thread along a cut bank, palms and reeds mirrored, gravel bars,
  salt and dried mud, stands of reed.
- **Low sun** (`light.ts`): rose on the open water and the sun's broken path on the basin.
- **Palms** (`paint-trunk.ts`): the printed diamond lattice is now a column of cut leaf stubs, dark on the left, with fibre,
  roots and an offshoot; some palms keep a skirt of dead fronds. The grove's discs are fig, pomegranate and olive in single leaves.

## Why this way
- **Shared layers.** The old water dried some 1,000 small washes one by one. Now each part is three to six layers, which
  pays for all the new marks.
- **No `clip()` on an edge you can see**: a layer is trimmed with `destination-in` (`layMarks`'s `keep`), or a point is moved
  onto the wall it would cross.
- **What is mirrored goes wet into the water's own layer.** Multiplied over the green afterwards, the red towers turned grey.
- **The sky lies lighter on the basin** (`OASIS_SKY.waterAlpha`, about 0.6 of the default). The turquoise plate of ADR 0301 stays,
  but at full strength it covered the new reflections.
- `mirrorInto` and `sliver` are copies of the garden pond's, so the oasis's chunk does not pull another garden's painter.
- `palm-paint.ts` is untouched: the date palm species still uses its lattice.

## Rounds
Six for the water and four for the palms, in an offline preview. Wrong on the way: towers as brown boxes; bars banded like a
contour map; mud like a honeycomb, then like crazy paving; a bar with two blots that looked like a face; stubs like cut glass, then like a
pine cone; rose glaze ending in a line across the big bar.
