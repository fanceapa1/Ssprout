# 231 · GO4b: The three coast plants still left as placeholders

## What
Devlog 230 left the ice plant, the peacock's tail and the Jerusalem sage (its stems and whorls).
Each was drawn close up beside the oleander and the cyclamen at the same zoom, judged for flat
fills, even outlines, geometric repeats, no light and shade, hard edges, and repainted, one commit
each, in species code and the species' own `lib/*-paint.ts` only. No sizes, boxes, anchors or
sprite boxes changed. Looked at: each growth stage, three to six seeds, the garden overview at
1.2 times, and the three planted in the coast at the overview (1470 x 694).

- **Ice plant** (`ice-plant.ts`, `lib/ice-plant-paint.ts`). The mat is built of tufts: each of
  4–6 fat, club-shaped, three-sided fingers has a lit face, a shaded face split at a keel, a
  pointed tip, some a rose blush at the tip, and rises at its own angle (steep at the crown,
  low at the rim), so some point at the viewer and look short and blunt. The daisies are
  gathered in 3–4 drifts per lobe (a density field, overlap allowed) with bare leaf between;
  each has 17–25 thin rays graded from a pale centre ring to magenta tips with a yellow eye,
  some stay half open, about one in five is seen edge on as a fan of rays, and neighbours
  glaze in three layers so overlaps deepen. The mat's edge is trailing fingers in groups of
  uneven length, and the lobe outlines carry bumps (the wobble no longer repeats every 12 bins).
  The flower count fell (about 2.7 per unit of lobe radius) and flowers are larger.
- **Peacock's tail** (`peacocks-tail.ts`). Each fan is a thin olive-brown wash with chalk and olive
  zones laid ring by ring (their own radii, alpha and breaks, following the fan's curve), the
  throat shaded, a rolled pale rim with a translucent lifted edge, sun from above, and a soft
  shade thrown only on the fans and stone behind it. The fan's sides are curved (the straight
  apex-to-rim edges made grey wedges). The blue puddle blobs are gone: the stone is a faint
  warm patch. The far look is unchanged: the same pale sea-tinted fill over the frond, and the
  mean ink lightness at 1.2 and 2.5 times is 172 / 172 (before 168 / 169) at the same coverage.
- **Jerusalem sage** (`jerusalem-sage.ts`, `lib/jerusalem-sage-paint.ts`). Stems have their own
  lean (up to 0.32 rad, pulled back inside the box) and a curve of up to 0.65 rad over nine
  segments, tip-weighted or even, and heights from 72 to 118. Two small leaf pairs stand on each
  stem. Whorls differ in size (4.6–9.2), flower count (6–17), squash, and how many flowers are
  open (a cap and a spread of lags). One stem in four has its top whorl still in bud, one in four
  its lowest whorl gone over (faded to dry tan, smaller, some flowers fallen, a darker calyx).
  The felted mound is untouched.

## Paint cost (median of 9 seeds, `def.draw` at 1.6x, full growth)
The machine was loaded by other jobs during the second set (oleander 53 ms idle, 122 ms then),
so the after column is normalised by the oleander's time in the same run.

| species | before | after |
|---|---|---|
| ice plant | 17.4 ms | about 26 ms |
| peacock's tail | 5.7 ms | about 9 ms |
| jerusalem sage | 38.9 ms | about 41 ms |

All inside the 4–127 ms species range. The sage's extra leaf pairs paint in groups of 14
(`paintLeaves` takes the group size), which kept its cost down.

## Tests
- `ice-plant.test.ts`: drifts (counts per patch vary more than chance), half-open and edge-on
  shares, tufts of fingers.
- `peacocks-tail.test.ts`: chalk and olive zones on every full-grown fan, inside the frond.
- `jerusalem-sage.test.ts`: lean, curve, uneven heights, differing whorls, buds and gone-over
  whorls; the old "every whorl open" and "upright" checks relaxed (each stem still has a whorl in
  flower, lean ratio under 0.6).
- A test canvas has no gradients, so the ice plant's `ramp` falls back to one colour there.
- No pinned hash moved: species and `lib` are outside the paint version (`UNCACHED_DIRS`), and
  no scene test pins a render of these three.

## What's left
- The sage's mound is still blotchy (dark leaf patches over a pale wash); the whorls read as
  fans of hoods more than whorls.
- The peacock's tail fans are regular rings; a per-fan colour drift would help.
- Honest verdict beside the oleander: the ice plant and the peacock's tail now read as painted
  and hold at the overview; the sage is clearly better but its mound is the weakest part.
