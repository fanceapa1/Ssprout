# 232 · GO2: The coast's pine, the olive beside it and the cliff behind them

## What
Two of the owner's complaints after looking at the coast (`?dev&scenery=coast`) in their window:
"the tree in the foreground is still a placeholder" and "the wall behind the trees is still looking
unfinished". Taken over from a stopped first attempt (one unreviewed commit): its pine data and
cliff strata were kept and reworked, its crown painter and some of its cliff marks redone. Looked
at in the owner's window (1470 × 694) in five rounds, then at sunrise, sunset and night, at
1440 × 900 and on a phone (390 × 844). Final shots in the session scratchpad, `go2/go2-*.png`
(DPR 2); the "before" shot is plain `main`.

## The pine (ADR 0389, `pine.ts`, `paint-veg.ts`)
On `main` the scenery pine was the `aleppo-pine` species' tree at 1.8×: a thin pole with the sea
showing through its washes and its crown above the window's top edge. A species' sprite cannot be
made into a foreground tree from the scenery, so the pine is now its own painting from fixed data:
- A trunk with weight (46 units wide above a flared foot, 25 at the fork) leaning out from its rock
  to a fork at (96, 420); five limbs (the flat bare one on the left keeps the birds' perch), four
  dead stubs, a twig into each clump; eleven needle clumps in tiers, y 264–426, under the corner
  button and left of the chapel, over the village's left end only.
- The wood over an opaque underlayer: grey-brown body, rust plates where the bark has flaked, grey
  flakes, fissures and cross breaks, the side away from the light in shade with a lit edge, the
  limbs and the trunk's top in the crown's shade, roots gripping the rock.
- The crown: each clump a dense core and a cluster of tufts whose outlines are edged unevenly with
  needles (standing up on top, drooping beneath), a dark flat underside, deep shade under the
  lowest tufts, the upper tufts lit yellow-green on the sun's side. The first attempt's needle fans
  read as asterisk stamps and its sky holes as white blossoms; both are gone.
- The motion's mask of the trunk on the beach (the waves run behind it) follows the painted widths.

## The olive (`paint-veg.ts`)
Kept from the first attempt: the crown in masses (a soft cloud per tuft, shade in its lower right,
a darker heart in the shaded ones), a silver sheen on the lit tops, the foot in dug earth with a
dark contact and grass. Redone: its three round black hollows read as punched holes; now two
narrow hollows along the flutes, dark under the upper rim, with a lit lower lip. The masses'
shade is lighter, so the crown stays silver-green beside the darker pine.

## The cliff (`paint-rocks.ts`, `shapes.ts`)
Kept: strata in their own tones broken at the deep fissures, hollows (`CLIFF_HOLLOWS`), plants in
the cracks (`CRACK_PLANTS`), damp streaks, overhangs casting shade, two larger fallen blocks.
Redone after looking:
- The strata's joints made a masonry grid: they are now 40–170 apart, three in four run only part
  way, steeper, a shaded side on a third and a lit edge on two in five.
- The shade planes behind the terrace are stronger, and the last block (right of the olive) gets a
  plane and a grey weathering wash: it was a blank pale slab in the owner's window.
- The rim's lit lifts were pale boxes with ruled sides; they are ragged and lost downward.
- Overhangs east of x 880 are longer, their undercut darker, with a second, softer cast shade.
- Ochre weathering high on the face and grey lower down; the damp streaks darker and more of them.
- The crack grass is blades in one batched layer (the shared grass tuft paid two pixel reads in
  one part each, breaking the one-read-per-part rule).
- `MAQUIS`: thickets of two to six bushes of mixed size along the rim with bare rock between,
  small and sparse over the goats' way (it read as a row of beads).

## Slots, anchors, perches
No slot or id moved. The pine's one perch is on its bare lower limb at (76, 449), in view and on
painted wood. Goat ways, ledge scrub and the cliff-top slot are untouched; the hollows and crack
plants keep off them (`rock.test.ts`).

## Paint cost
Dev server, 1470 × 694 at DPR 1, the overview without plants, `sceneStats().timings`, `main` and
this branch alternated in one session (five paints each, first-paint outliers left out):

| Step | Before (`main`): total / longest part / parts | After |
|---|---|---|
| `promontory` | 130–133 / 6.4–8.0 / 542 | 129–142 / 6.5–8.4 / 423 |
| `maquis` | 113–115 / 6.3–6.9 / 204 | 71–77 / 5.6–6.8 / 275 |
| `pine` | 46–51 / 6.3–7.2 / 134 | 37–45 / 8.0–10.1 / 175 |
| `olive` | 43–49 / 8.5–10.4 / 29 | 61–69 / 8.8–9.6 / 92 (before merging the hollows and the earth) |

The four steps cost about 300 ms against 335 on `main`. Where the cost went:
- `mixBatch` (`rock-kit.ts`) wets marks of several pigments into one layer and dries it once.
  The promontory went from about 36 drying passes to 19, which pays for the cliff's new marks.
- The maquis' clump layers are grouped by place (`near` in `paint-veg.ts`), so the cushions'
  layer no longer spans the whole land at full resolution.
- The pine paints its wood in three layers and its crown in two (was a skeleton, a bark wash, an
  accent and the crown in thirds).
- The olive is dearer by its masses, sheen and hollows.

The promontory's detail view now paints in 415 parts (the guard in `rock.test.ts` goes from 450 to
380): fewer layers, so fewer parts, each as short as before.

## Pins and tests
Re-pinned: `veg.test.ts` and `rock.test.ts` (overview and detail), `daylight.test.ts` (all four
phases: the plates draw the pine's shadow and the stars round its pads). No wildlife pin moved.
New tests (from the first attempt, kept): the pine's form and its crown in the owner's window
(`veg.test.ts`), the hollows and crack plants off the goats' ways, scrub and slots (`rock.test.ts`).
Studio: `coast-veg/pine`, `/olive`, `/maquis` described anew, `coast-rock/cliff` added.

## Left
- The pine's crown is held to the corner by the button, the chapel and the village; at the
  overview its left third dissolves into the paper margin by design (ADR 0387), so it reads
  smaller than a free-standing umbrella pine would.
- The crown's clumps all have the same flat-bottomed build; a few tilted or broken ones would read
  less regular close up.
- The cliff's scree at the foot is still a row of similar stones, and its last block (x 1450–1530,
  before the margin's fade) is still the palest stretch of the face.
- The olive's lower trunk, painted by the species' helpers, is still a little see-through close up.
- The olive costs about 15 ms more than on `main`.
