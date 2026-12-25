# ADR 0448: The painting is mounted on the page

- Status: accepted
- Date: 2026-12-25
- Replaces: the full-window garden of ADR 0440 (its panels, timer states and fading stay), the garden's edge of ADR 0132
- Amends: ADR 0444 (where a phone's painting stands), ADR 0432 (what shows below the world)

## Context
The owner chose the garden as "a painting mounted on the paper page", on desktop too: the timer and the controls
beside it, never over plants. In the full window the timer needed a pale wash over the painting, the camera had to
keep the growing plant out of it, and a phone rested with a lot of sky and paper round the garden.

## Decision
- The canvas has the size of the painting. `src/ui/shell/mount.css` computes it in CSS alone from the window: it is there
  before the first script, and no panel, fade or address bar (`svh`) changes it.
  - desk: above a strip of 148 px, at most 2.05 times as wide as high, on a tall window at most square;
    an upright window or one under 900 px has a strip of 212 px, with a row for the timer and one for the menu under it;
  - phone: 8 px from the sides, 1.13 times as high as wide, less where the timer needs the room;
  - rail: the whole height at the left, 1.45 times as wide as high, a column of at least 290 px beside it.
- An upright mount rests on 1100 units with the world's foot at its own, and about 240 units of sky above at most.
- The painting's torn edge is four still strips of the page's paper over the canvas's sides, each a small layer (devlog 328), not a mask on the canvas: the canvas
  is redrawn many times a second, and a mask on it would be applied each time.
- The timer, the menu, the zoom, the bar for choosing a spot, and on a phone the plant's card stand on the paper.
  Only messages, tips, markers, a plant's name and the desk's plant card lie on the painting.
- The camera frames the growing plant in the middle of the painting. `wash.ts` and the search for a free part are gone.

## Consequences
- Fewer pixels to draw: 73 % of the window at 1440 × 900, 48 % at 390 × 844.
- `viewport.cssW/H` and all stage pixels are the mount's, not the window's. Code that mixes them with
  `getBoundingClientRect` adds the stage's own position (`growingBox`, the quiet line).
- On a wide window the painting is cropped more above and below; choosing a spot comes closer where one lies outside.
