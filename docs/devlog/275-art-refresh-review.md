# 275 · G0: Art review of the older gardens

## What
Shot the four gardens side by side, named what makes the coast richer, and wrote ranked, atomic tasks for
the Japanese garden, the waterfall, the oasis, the oldest plants and the simplest creatures:
`docs/research/art-refresh.md`. The rule for repainting released art is ADR 0430. Docs only.

## Decisions
- The Japanese garden goes first: it is the oldest, the plainest and what every new visitor sees.
- Composition, slots and silhouettes stay. Shared painters are frozen, and each task gets its own file, so
  six painters can work at once.
- The oasis already takes longer to paint than the coast, so its tasks should come out level.

## Looked at
60 garden pictures: each garden at 1470×752 DPR 2, whole and at zoom 2.2 in six places, noon and night, empty and
with 15 plants, and at 390×844; every species at full growth; 15 creatures in the studio. Taken with a
scratch script, not `npm run shots`, which shoots the desktop at DPR 1.

## Found on the way (not fixed)
- The midday sky plate paints over the engawa's wall.
- A staircase edge in the waterfall's mist and on its cliff's top left, in close views.
- A hard straight line under the painting on phones at noon, in all four gardens.
- Parts over 20 ms: tree-left 137, ledges 114, footpath 64, ksar 56, oued 38.

## Left
- Sunrise, sunset, rain and mist were not shot. Creatures were judged in the studio, not in the gardens.
- Step times come from one reading on a loaded laptop, on the dev server; stored PNG sizes were not measured.
- Reference facts are mostly general knowledge; the painter checks the ones a drawing leans on.
