# 291 · SM1: Seams of the wider phone view

**Why.** A phone rests at 1100 units across and pinches out to all 1600 (ADR 0444). It shows edges nobody saw before.
ADR 0432 is amended; no painting changed, so nobody repaints.

| Seam | Cause | Now |
|---|---|---|
| Bright bands at night, a grey box in rain; an upright line in a close view left of the pond | light and weather covered the resting view, not the camera's | they cover what the camera shows; rain falls in `weatherArea` |
| 4: the ground ends in a level band | an even fade over some 50 units | tongues up to 320 units long, crisp here and soft there |
| 6: upright streaks at night | the light plate's last row, stretched | the row spreads into itself (`spreadOf`) |
| 3, 1, 2: a mirror's axis in the sky, a second moon, cut-outs upside down | the sky was mirrored above its plate | its top 120 units dissolve into an even wash of its own colours |
| 11: a pale line along y 1000 in close views | two pictures that each cover a part of one device row; only a GPU shows it | painting, strips and glaze meet on whole device rows (`laidDown`) |
| 10: a hard cut past the sides while a finger pulls | nothing was drawn there | the mirror image, until the view springs back (`pastSides`) |

**Numbers** (levels of 255, before → after; Japanese garden unless named).

| | before | after |
|---|---|---|
| edges of the resting view, pinched out: night, sunset, rain | 76, 21, 8 | 2 at most |
| unevenness of the ground 80 to 105 units below the world, noon, four gardens | 1.4 to 1.5 | 6.9 to 7.3 |
| streaks of the night's light above the world | 1.25 | 0.45 |
| the sky's rows against their mirror image (correlation), noon and night | 0.93, 0.93 | 0.30, 0.44 |
| pale line in ten close views over y 1000, on a GPU | 3.9 to 15.6 | 0.1 to 0.4 |

**How it is measured.** `tall-screens.spec.ts` looks at the mounted painting in its canvas's own px, pinched out to the whole
garden: at rest the painting ends at the world's bottom. A row that is not on the canvas is an error (two cases had passed
on empty rows). A step is the median over 40 parts of the line, so a stone that ends just above it does not count.

**Left.**
- The e2e browser draws in software, where the pale line of seam 11 does not show; its case guards only against coarser faults.
  Mounted, a close view stops at the world's bottom, so the line could show only pinched out or while a finger pulls.
- The waterfall's dipper (seam 8) flies downstream until it is off the view, on a pinched-out phone over bare paper.
