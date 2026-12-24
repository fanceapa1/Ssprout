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
PENDING

## Looked at
PENDING

## Left
PENDING
