# ADR 0389: The coast's scenery pine is its own painting, its crown inside the owner's window

- Status: accepted; supersedes 0380
- Date: 2026-12-06
- Builds on: ADRs 0382 (perches on painted wood, in view), 0384 (the wide window gives up the foreground)

## Context
ADR 0380 made the leaning pine at the beach's west end the `aleppo-pine` species' tree, pruned
below its fork and drawn at 1.8× its box. In the owner's window (1470 × 694, the overview shows
world y 193–963) that tree was a thin pole with the sea showing through its washes, and its crown
stood above the window's top edge: only a pale ghost of needles showed in the corner. The
species' tree cannot be fixed from the scenery: its crown sits where its plan puts it, its trunk is
as thin as a garden sprite's, and its marks are sized for a sprite. Making it shorter makes it
thinner still.

Three things box the crown in, in that window:
- **The corner button** ("Start studying") covers world x 12–262, y 220–279.
- **The chapel's dome** (232, 285–300) and **the village's centre** (houses right of x 196).
- **The paper margin** lifts the painting toward paper left of x ≈ 80.

## Decision
- **The scenery pine is painted from its own data** (`coast/pine.ts`, `PINE_FORM`, fixed): a
  trunk from the rock (166, 762) leaning left and easing upright to its fork (96, 420), 46 units
  wide above its flared foot and 25 at the fork; five limbs (a flat bare one to the left, the birds' perch, and four into
  the crown); four dead stubs; a twig into each clump; and eleven flat needle clumps in tiers, the
  umbrella crown (y 264–426, x −92 to 228), lit on top.
- **The crown lies under the corner button and left of the chapel.** Its clumps' centres are at
  y 288 and lower, so it shows below the button in the owner's window and whole at 1440 × 900. It covers the
  village's left end (houses left of x 196) and the far hill's edge; the chapel and the village's
  centre stay clear (`veg.test.ts`).
- **The painter** (`paintPine` in `paint-veg.ts`): the trunk and limbs over an opaque underlayer
  (nothing shows through the bark), a grey-brown body, rust plates where the outer bark has flaked,
  grey flakes, fissures along the stem and short breaks across it, the shaded side (away from the
  upper-left light) and a lit edge, the limbs and the trunk's top in the crown's shade, roots
  gripping the rock with a dark contact; then the clumps: a dense core and a cluster of tufts over
  an opaque middle, each outline edged unevenly with needles that stand up on top and droop
  beneath, a dark flat underside, deep shade under the lowest tufts, the upper tufts lit
  yellow-green on the sun's side. The wood in three layers and the crown in two (`mixBatch`: marks
  of several pigments wet together and dried once), so the step costs less than the species' tree.
- `PINE_TRUNK`, `PINE_BRANCHES` and `PINE_PADS` keep their names and shapes, now computed from
  `PINE_FORM` (nine samples a piece of wood, the needles over its upper side counted on a 4-unit
  grid of the clumps). `PINE.top` is the fork.

## Consequences
- The scenery pine and a planted Aleppo pine are no longer the same tree; a change to the species
  does not move the scenery.
- The pine keeps one perch, on its lower limb's bare stretch as before, now at (76, 449); the
  crown's wood is under its needles and gives none. Every pine consumer reads the same names (the light's shadow,
  the night's stars, the sky, bay and shallows regions, the cicada's bark).
- The veg and daylight hashes moved (devlog 232). The motion's mask of the trunk on the beach (the
  waves run behind it) follows the painted half widths.
