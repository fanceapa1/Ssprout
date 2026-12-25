# ADR 0448: A painting may go on above the world

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0432 (the painting's last rows run on), ADR 0185 (the paper margins' top)

## Context
A phone at rest shows some hundred units above the world. Two of the oasis's palms reach up to about 160 units over
it. Their crowns were faded by the paper margin over the top 77 units, cut at y 0, and their last rows were
then smeared into dark blots by the run-on. The Japanese garden's tallest tree (y 47) and the waterfall's woods
(y 140) end inside.

## Decision
- `SceneArt.above` (units; oasis 180, left out elsewhere): how far the painting goes on above the world.
- `paintViewFor` starts the painted rect up there **only for a view that shows something above the world**.
  Such a painting covers the views inside the world too, so it is kept from then on. The rect is part
  of the paint cache's key, so the two are never mistaken for each other.
- Nothing runs on above a painting that goes on there itself.
- `paintMargins(p, rng, above)` does not lift the top of such a garden; the sides are lifted all the way up.

### Rejected
- **A composition in which the crowns end inside.** The trees would be up to 170 units shorter, on every screen.
- **The crown tops on the sky plates.** Painted four times, and at 0.7 px a unit they are soft next to a sharp trunk
  in a close view.
- **Every garden painted taller** (as ADR 0432): the others have nothing there.

## Consequences
- A phone's wide oasis (390 × 844) has 18 % more pixels, nearly all of them bare: 1.89 instead of 1.83 MB stored, about 1 % more
  paint time.
- A window that shows the world's top (16:10) sees the crowns solid up to its edge, no longer faded.
- What goes on above the world must end within `above` (the oasis's test holds the crowns to it).
