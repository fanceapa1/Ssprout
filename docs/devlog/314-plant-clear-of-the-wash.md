# 314 · The growing plant stands clear of the timer's wash

**Why.** The camera kept the plant 24 px from the timer block, but the pale (by night dark) area behind the block reached
145 to 190 px further, and an ellipse had to grow in both directions to hold a long task name. At 844 × 390 with a name of 40 letters
the azalea at `meadow-1` could not be seen, not even in bloom.

**What.**
- The wash is dense under the text and ends in a soft edge of a fixed reach. Its shape is in `session/wash.ts` alone; the
  stylesheet draws it as a mask it is given.
- `focusFrame` measures that wash over the plant (at most 15 %), leaves room for the longer text of *Done*, and near the painting's edges
  tries other places and distances, down to the whole garden. It never shows bare paper; where nothing is clear, some wash lies over the plant's foot.
- On a phone on its side a long name ends in an ellipsis.
- On a phone the name in *Done* stands beside its tick, one line less.
- `focus-frame.test.ts`: every spot of the four gardens in six windows, a violet and the largest plant of the spot, a short and a long name.

**Left.** Of 417 pairs of spot and plant, some wash lies over the foot (never the upper half) of 3 at 1440 × 900, 8 at 1280 × 720, 12 at
844 × 390, 21 at 390 × 844 and 54 at 360 × 640. At 844 × 390 a tree at the painting's right edge is partly under the navigation while that shows.
