# 294 · PV2: The waterfall garden's lower half

## What
Rows AW3, AW5 and most of AW4 of `docs/research/art-refresh.md`, under ADR 0430. The lawn lobes, egg boulders, pale pool
rim, oval stones and flat ridges are gone (docs/systems/scenery.md › Waterfall › Painting):
- **Pool and shore** (`water-form.ts`, `paint-pool.ts`): shade from the cliff, a deep green heart, the bed's cobbles
  toward the viewer; banks with a moss lip, stones, gravel and sedge.
- **Boulders** (`sprites.ts`): dark volcanic river stones, mossy on the banks, wet at the water.
- **Ground and trail** (`land-forms.ts`, `paint-land.ts`): one light field, moss close up, a damp trail with needles and
  leaves, the garden's cut slabs under moss.
- **Stream** (`paint-stream.ts`): cobbles, a channel that cuts outward at the bends, light drawn along the flow, riffles.
- **Distance** (`paint-distance.ts`): two forested ridges, mist, stands of cedar, thickets on the far banks.

Geometry, slots, perches and creature places are unchanged.

## Why this way
- **The garden's boulder painter takes a look** (`BoulderLook`: form, stone, moss, seed name). It lights from the
  upper left and this garden from the upper right, so the form is turned over and the finished picture flipped. The
  Japanese garden's own pins did not move.
- **The ground's painter is a copy** of the garden's idea, not a shared module: another task works there now.
- **The staircase in the mist was the sky plate's clip.** Its washes ended in a hard line at the plate's few pixels per
  unit. The clip is deeper now and the edge comes off once, in a soft ramp (`softenEdge`). The same ramp, five units
  long, runs along the rock: the stepped edge at the cliff's top left and the sky strip on bare rock.
- The hash pins are one commit, last.

## Rounds
Four in an offline preview, three in the app. Wrong on the way: banks with torn-paper edges; stones in the moss like buns;
hedges on straight feet with little legs; ferns like clover; cedars like a picket fence; a flat dark ribbon where the cliff
meets the pool; the ridge's crest in steps (it was painted at draft resolution); a frog hovering over a stone cut too low.
Two older faults went too: a bright thread of the falls ran on over the pool, and the evening glaze of the far ridge
spread past it into dark peaks.

## Cost
CPU ms on the overview at 1.84 px per unit, the slower of two readings, old and new in turn, **on a busy laptop**, so read it as "about
the same": whole garden 3172 → 3243 (+2 %). Pool, stream and shores 313 → 339; the ground's steps 829 → 900; boulders
290 → 256. Our longest part is 18 ms; the 53 ms part of `grass` (44 before) and the 103 ms one of `gorge` (127 before)
are pauses for canvas calls queued by earlier steps. The overview as PNG: 8.40 → 9.06 MB (+8 %). The far ridge moved to
full resolution after this reading.

## Looked at
`before-*` and `after-*` (scratch, not kept): overview and close views at noon; sunset, night, rain; 0 and 15 plants;
390×844 at noon, sunset and night.

## Tests
`boulders.test.ts`, `water-form.test.ts`, `land-forms.test.ts` (new); step lists and three pins in `rocks`, `veg` and
`water.test.ts`; docs/TESTING.md PV2.1–3. The full unit suite and e2e were left to CI (load rule of that night).

## Left
- At sunset the turf and the stream stay green and blue under a copper sky: only the pool mirrors the sky (`sky-light.ts`).
- The falls themselves (the rest of AW4) are as they were: flat-cut streaks and a cloudy foam.
- `waterfall/thumb.webp`, the garden's still, shows the old painting until the stills are taken again.
- The slabs come from the garden's painter, so their near edge is lit from the left.
- Plants' own shadow blots are grey ovals, as in the other gardens.
