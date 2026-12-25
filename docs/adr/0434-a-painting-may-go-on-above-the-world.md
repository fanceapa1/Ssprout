# ADR 0434: A painting may go on above the world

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
- `paintMargins(p, rng, above)` does not lift the top of a picture that shows the world from over its top; its sides are lifted all
  the way up, with the same field and flow. A picture inside the world is painted mark for mark as before.
- Under a painting that goes on above the world, a close view near the world's top starts one unit above it, so it keeps
  the crowns as solid as the overview shows them.

### Rejected
- **A composition in which the crowns end inside.** The trees would be up to 170 units shorter, on every screen.
- **The crown tops on the sky plates.** Painted four times, and at 0.7 px a unit they are soft next to a sharp trunk
  in a close view.
- **Every garden painted taller** (as ADR 0432): the others have nothing there.

## Consequences
- A phone's wide oasis (390 × 844) has 18 % more pixels, nearly all of them bare: 1.89 instead of 1.83 MB stored, about 1 % more
  paint time.
- A desktop window sees what it saw: there the crowns still fade toward the world's top.
- What goes on above the world must end within `above` (the oasis's test holds the crowns to it).
