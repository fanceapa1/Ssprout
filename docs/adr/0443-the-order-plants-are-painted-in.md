# ADR 0443: The order plants are painted in

- Status: accepted
- Date: 2026-12-24
- Amends: ADR 0111 (number of workers, what `init` holds back), ADR 0165 (what a new detail view asks for)

## Context
A page opened during a session goes to the growing plant and stays there for the whole focus (ADR 0440).
The camera's new view dropped the queued sprites of the plants in it, because their size had changed, and asked
for them again at the same priority. They went behind every plant outside the view, which kept its earlier place.
With 50 plants, 2 of 14 plants in view were drawn after a minute on a machine without a GPU. The live version opens on the
whole garden, so it did not show there.

## Decision
- Four turns: the growing plant sharp, the plants in the view small, the same ones sharp, the rest. "In the view" is
  the view the camera goes to. A request in turn sets the priority exactly, up or down.
- The next growth steps come after the plants in view: a step lasts a minute or more, and one that is due is asked for
  as `now`.
- Waiting seedlings take their turn with the finished plants, never before the growing one.
- The first requests go from the growing plant outward, and the system can be drawn from then on.
- Four workers where there are at least 6 cores. In a browser that draws without a GPU a worker mostly waits (about
  85 % of a sprite's time is one blocked canvas call), so more of them paint more.

## Consequences
- A plant in a close view is painted twice, small and sharp. Zooming out finds many of the small ones there; those the
  96 MB budget dropped are painted again.
- Plants show one by one at the opening instead of together after up to 8 s.
