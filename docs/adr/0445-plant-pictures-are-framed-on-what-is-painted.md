# ADR 0445: Plant pictures are framed on what is painted

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0094 (the shared plant view), ADR 0221 (prewarming), devlog 25 (growth framing)

## Context
A picture of a plant laid the species' nominal box in its frame, the anchor at 97 % of the height. Paint
below the anchor (lily pads, a wide shrub's foot, a cast shadow) was cut, and a plant that fills little of its
box stood tiny at the bottom: the water lily was almost entirely gone from its card. The box is made for
standing plants in the garden, not for pictures, and changing 70 boxes would move plants people have grown.

## Decision
- The plant view measures first. `frameInk` lays the box so that the painted part (`SpriteBounds`) is in the
  middle of the frame with 7 % bare on every side (`FRAME_MARGIN`).
- `species` framing measures the full-grown plant of that seed, painted small (96 px on its long side), and
  enlarges it at most 3× (`MAX_SPECIES_ZOOM`). A young plant keeps that frame and grows into it.
- `growth` framing measures the present step, at most 8×, as before.
- `keepInside` then moves or shrinks what a frame draws, a cross-fade between two steps included, if it still
  reaches the margin.
- Pressed flowers and species the view does not know use the same two functions, and are painted from the
  same random stream as the plant in the garden, so a pressed flower is the flower that stood there.

## Consequences
- One more small sprite per picture. It is painted in the view's worker like the others.
- A prewarm runs in two rounds: the measure, then the sprites it sizes (`plantViewMeasure` replaces
  `plantViewSprites`).
- `plant-pictures.spec.ts` paints every species of every garden at every size the app uses and fails when paint
  comes near an edge.
