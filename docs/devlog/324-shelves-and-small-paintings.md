# 324 · Starting a session and the gardens, on paper

## What
- **Choose a plant** is a set of shelves: plants at their own widths, true to each other in height, on a drawn line, their names under
  it. The chosen one has the brush ring; those that need longer are pale, under a heading that says how long.
- **New session**: the room under the questions is no longer a hole. On a phone some of the plants this time can grow stand on the
  line over the footer; on desk the chosen plant stands there, large, over its name.
- **Gardens**: four small paintings with a torn edge, the title beside each, no cards. The garden on view is stamped.

## Why/decisions
- One scale per shelf, not for the whole page: beside a pine a violet would be a dot. A shelf's height grows with its tallest plant,
  gently (power 0.35), so trees still stand higher than herbs.
- The plant view says where it drew the plant (`PlantFrame`), measured from the paint. Reading pixels back on opening would cost the
  click what ADR 0222 saved.
- The torn edge of a small painting is cut into its canvas, not a CSS mask, because the list scrolls.

## Tests
- `shelf.test.ts` (scale, ground, width), `start-panel.test.ts`, `gardens-section.test.ts`.
- `plant-pictures.spec.ts` reads the paint on the screen: nothing between a plant and the panel cuts it, and every word has 6 % to spare.

## Left / for others
- On a phone the picture of the garden on view can show its stones and nothing else: seen when a page covered the garden within about a
  second of its painting being ready, and the picture was taken then. A first visit straight to Gardens was fine. The likely cause, not
  proven: nothing is drawn under a phone page, so the painting's fade-in stands still. `drawOverview` in `main.ts` should refuse until it is over.
- The four shipped pictures still have the old washed edges inside the torn one.
