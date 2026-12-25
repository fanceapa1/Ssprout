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
- **No `clip()` on an edge you can see**: a layer is cut by its shape (`layMarks`'s `keep`, now `cutTo` of ADR 0435), or a point is moved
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

## Cost
The overview at 1.84 px per unit in headless Chromium, old and new in turn, median of 4, on a busy laptop:

| | before | after |
|---|---|---|
| whole garden | 4844 ms | 4037 ms (−17 %) |
| `basin` + `seguia` + `oued` | 1082 ms | 456 ms |
| `grove` + `big-palms` | 1010 ms | 785 ms |
| `ground` + `foreground` | 270 ms | 157 ms |
| stored painting (PNG) | 10.06 MB | 10.15 MB (+1 %) |

Canvas calls: 10.3 → 6.2 million; pixels read back for drying: 78.7 → 73.2 million (before the foreground's small layers). The longest parts over 20 ms (45 in
`grove`, 43 in `seguia`) are pauses that wait for canvas calls queued earlier on a loaded machine; the tests' limits per part hold.

## Looked at
`before-*` and `after-*` (scratch, not kept): the overview at noon, sunset, night and in rain, with 15 plants, on a phone (390 × 844),
and close views of the basin, its corner, the channels, the last run and the oued.

## Tests
`water.test.ts`: the tank's hand-cut lines, reeds clear of slots and stands (new); the wash-corner test went with the washes.
`veg.test.ts`: fewer pauses without a canvas call. Four files' pins in a commit of their own; noon's and night's light pins
moved only because the low suns are painted first and warm the paint caches. The full unit suite and e2e were left to CI (load rule of that night).

## Left
- The sun's path on the basin is faint: a light plate can only darken, so it shows where the water is painted pale.
- Creatures' reflections do not exist here, and the towers' horns are lost in the water.
- The small falls are combed a little evenly when seen at three times.
- The head ditch behind the beds (`paint-plots.ts`) is still a flat ribbon.

## Joined with 297
- The new water has no `clip()` left, so nothing of 297's basin, channels and oued was kept; `layMarks` cuts with `cutTo`, with the
  same pixels as before. The houses, the bluff, the walls and the low sun's light use 297's holds.
- Whole paintings at 1.84 px a unit, compared in Chrome: the joined oasis is this one but for 0.16 % of its pixels, along 297's edges;
  the other three gardens are 297's to the pixel.
- The rock's grain lies differently than before this entry, with the same marks: each layer draws its flow offset from the painting's
  one generator, and the ground and the grove before it now have fewer layers.
- Paint time in the installed Chrome, by turns with the release before, median of 6: 4827 → 4241 ms (−12 %); least 4496 → 4143 ms.
- The garden cards' stills were taken again.
