# 236 · GO6: The coast platform's back edges and its beds

## What
A second pass on the coast's rock platform (devlog 229, ADR 0388) after the owner's "it's unclear
whether the plantable area is a shore or a rocky platform" and "the floor/steps/walls still look
unfinished". Looked at in the owner's window (1470 × 694) in three rounds, then in the other three lights,
at 1440 × 900 and on a phone (390 × 844). Shots in the session scratchpad, `go6/go6-*.png`.

## The back edges (`paint-platform.ts › paintKerb`)
The two diagonals that run away from the viewer (the cliff's foot to the top headland, the top
headland's foot to the bastion) and the lower terrace's short one met the water with a thin dark
line only. A face on that side cannot be seen, so the height is told by a kerb of set blocks on the
rim: each block stands 3.6–5.6 units proud, its top lit (a lit arris on the sea side), its landward
face in shade, a soft joint at its end, its shadow on the floor to the lower right; one in seven is
missing. The raised tops stand over the drop's dark line and the water. The water's shade beyond
the edge is darker and wider (26 units) with ragged edges, so no shallow tint lies under the rim.
Paint only: `SHORE_EDGE`, the motion's clips, slots, ground and anchors are unchanged.

## The beds (`paint-land.ts › dug`, `paintBedEdges`)
The pill shapes are painted as dug plots: each end cut squarer by its own amount, the far rim
wandering, the near rim kept on the coping (`BEDS` itself is unchanged, so the slots' test holds).
The edging stones vary in size (one in seven larger), about a third are sunk low, runs of two to
four are missing; soil spills over the near rim onto the gravel; the damp side toward the coping is
darker.

## Pins moved
`land.test.ts` (overview and detail) and `rock.test.ts` (overview).

## Paint cost
Dev server, 1470 × 694, DPR 1, overview with 15 plants, one paint (ms / longest part / parts):
`platform` 24–25 / 5.4–5.5 / 555 (devlog 229) → 38.6 / 6.4 / 720; `beds` 114–118 / 4.5–5.0 / 313 →
116.5 / 4.0 / 313; `land` and `walls` unchanged (240.8 / 20, 300.4 / 7.5). About +15 ms. The
"before" figures are devlog 229's, not re-measured on this `main`.

## Tests
`src/scenery/coast` (14 files) and `cat.test.ts` with one worker: all pass after the re-pins.

## Left
- The middle and lower terraces still have no face of their own over the sea; the kerb carries it.
- Beds: no rake lines visible at the overview and no weeds at the rims; the soil reads as one
  granulated wash from afar.
- Sunrise, night and 1440 × 900 looked at once: the kerb holds in all of them. The owner-window
  shots are DPR 1 (the shots script gives DPR 2 to phones only).
