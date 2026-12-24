# 280 · AP1: The six first plants, repainted

## What
Violet, white clover, maidenhair fern, wild strawberry, forget-me-not and dandelion: the first plants
every new visitor grows. Their leaves were see-through ovals over one another and their flowers one
front-facing stamp. Now the leaves are solid, with a lit and a shaded half, veins and a cast shade, and
the flowers have their real parts. One commit a species; new files only in `src/plants/lib/`
(`wildflower-paint.ts` and a `<id>-paint.ts` each). The frozen `small-*` helpers are untouched.

## Same plants
The plan functions did not change, so a grown plant keeps its stems, leaves, flowers, colours and growth
windows. Size, anchor, bloom colour and stages are the same. Mean painted size over 60 seeds stays within
3 px of the old one in the 86 px box, except the fern (below).

## Checked against the real plants
- **Violet**: five petals (two up, two bearded at the sides, a veined lip) and a spur at the back, which
  now shows on the flowers seen in profile. Leaves stay heart-shaped with a scalloped margin, as in
  *Viola grypoceras*; the narrow-leaved *V. mandshurica*, which "sumire" also names, would have been
  another plant in people's gardens.
- **White clover**: blunt, notched leaflets with a pale chevron pointing at the tip; the florets open
  from below, then turn down and brown.
- **Maidenhair fern**: kujakushida (*Adiantum pedatum*) has black stalks that fork into a level fan of
  fingers with one-sided leaflets. The old drawing set the side branches up the stalk, as another
  maidenhair does. The planned branches are now the fan's fingers.
- **Wild strawberry**: coarse teeth, a vein to each; five petals, a dome of pistils, many stamens; the
  fruit hangs from a thrown-back calyx.
- **Forget-me-not**: blunt stalkless leaves, a yellow eye in a white star, pink buds in the curled tip.
- **Dandelion**: lobes that point back to the base, strap florets with a toothed tip, thrown-back bracts,
  fruits on beaks under parachutes in the clock.

## Decisions
- Marks are opaque and share a wet layer per depth. Drying is what costs, so this leaves room for the
  detail. `settle` then dries two mottled washes onto the plant alone, or it looks like cut paper.
- Petals open out of the hanging bud, in its direction.
- **The fern changes most**: about 6 px wider, with bare stalks under the fans where leaflets used to
  hang. Same fronds, same places, same bronze young one.

## Paint cost
Median of 9 seeds at growth 1 and 1.6×, best of 3 runs, old and new in the same headless Chrome on a busy
laptop. The budget is 1.5×.

| species | before | after | ratio |
|---|---|---|---|
| violet | 12.7 ms | 12.1 ms | 0.95 |
| white clover | 22.9 ms | 18.0 ms | 0.79 |
| maidenhair fern | 13.9 ms | 16.7 ms | 1.20 |
| wild strawberry | 16.8 ms | 13.9 ms | 0.83 |
| forget-me-not | 23.1 ms | 12.3 ms | 0.53 |
| dandelion | 13.8 ms | 14.0 ms | 1.01 |

## Tests
`src/plants/lib/wildflower-paint.test.ts`: every mark inside the box (40 seeds), nothing popping in or out as
the plant grows (each fast stretch is halved until it is slow, or found to be a jump), and the leaf forms. `smallSuite` follows marks by their rng, which plain fills do not have,
so this covers them as a whole outline, not one by one. It found
two real pops that ten-step growth strips had not shown: leaflets appearing at full size, and the fern's fan
changing sides while its tip unrolled. The recorder (`small-recorder.ts`, tests only) copies
outlines directly now: these plants record five to six times as much as before.

## Looked at
Growth strips (10 steps, 2 seeds) and 10 to 13 seeds of each species on sheets, against the old drawing. In
the Japanese garden with 15 plants: noon, sunset and night at 1470×752 DPR 2, three close views at noon and
one at night, noon at 390×844, and the six pressed flowers. The drawing rounds used a small software canvas
in node, checked against Chrome on the old violet and fern.

## Left
- The violet's petals show faint straight facets at the closest zoom.
- The clover's crescents are lost at overview size, and its pale heads stay quiet on pale paper.
- Two clocks or flowers planned at the same spot still overlap; moving them would change the plan.
- Not looked at: rain and mist, the waterfall garden (violet, strawberry and fern also grow there).
