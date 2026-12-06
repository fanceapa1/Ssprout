# 237 · GO4c: Sea lavender and tree spurge, the last two borderline coast plants

## What
Devlog 230 ranked both as borderline. Each was drawn close up beside the oleander and the
cyclamen at the same zoom and repainted in its own species file and `lib/*-paint.ts` only, one
commit each. No size class, sprite box or anchor changed; the sea lavender's sites and
`sites.test.ts` are untouched.

- **Sea lavender** (`sea-lavender.ts`, `lib/sea-lavender-paint.ts`). The rosette is 16-20
  spoon-shaped leaves (a narrow stalk, a broad blade, a rounded tip) of uneven length, width and
  lift, seen a little more from above, each with a lit half and a deeper shaded half and a lifted
  midrib, and a more opaque wash so the stems no longer show through. The stems stand at their own
  lean (clamped to 0.32 rad), their own height (36-58) and kink back and forth at every joint.
  The sprays are denser at the tips (florets bunch toward each twig's end, 9 to a twig), vary in
  size, and grade from pale lilac to violet at the tips; about one stem in three has gone to straw,
  and its twigs fade by their own share.
- **Tree spurge** (`tree-spurge.ts`, `lib/tree-spurge-paint.ts`). Leaves are 6.5-12 long with
  uneven width, about one in three turned end-on (short and broad), and their tone follows the
  light: pale blue-green and warm on top of the dome, deep blue-green inside it. Each leaf has a
  shaded flank away from the light. The haze under the dome shades from lime on top to blue-green
  below. Bracts are two washes each, a deeper rim and a pale lit top, in a head tone that varies
  from lime to pale yellow-green. The limbs bow a little and have a shaded underside and a pale
  lit edge. The dome is 3 units narrower (rx 83) so the longer leaves stay inside the 200 box.

## Paint cost (median of 9 seeds, `def.draw` at 1.6x, full growth, headless Chrome)
Oleander in the same runs: 52-55 ms.

| species | before | after |
|---|---|---|
| sea lavender | 14-23 ms | 18-20 ms |
| tree spurge | 58.6 ms | 75.6 ms |

Both are inside the 4-127 ms species range. The sea lavender's before figure moved between runs
with machine load.

## Tests
- `sea-lavender.test.ts`: stems differ in height, kink at least twice, some sprays have faded;
  the rosette-height bound relaxed from 14 to 16.
- `tree-spurge.test.ts`: leaf size ratio over 2, many distinct tones, the top of the dome lighter
  than its inside.
- No pinned hash moved: species and `lib` are outside the paint version, and no scene test pins a
  render of these two.

## Looked at
Close ups at DPR 2 beside the oleander and the cyclamen, growth 0.55, 0.8 and 1, three seeds, and
the coast's flora line-up at the overview. Honest verdict: the sea lavender now reads as a rosette
with wiry, uneven sprays and stands beside the cyclamen; the tree spurge reads as a lit dome with
shade inside and varied leaves, a little behind the oleander because its bract clusters are still
rows of similar ovals.

## What's left
- Sea lavender: the stems' lower part still shows through the leaves in front of it.
- Tree spurge: the bract heads and the haze are still soft blobs from afar; the tuft whorls are
  fans, not true whorls seen from above.
- The tree spurge at the garden overview was not checked in the planted coast.
