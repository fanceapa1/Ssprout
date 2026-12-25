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

